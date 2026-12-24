//! The detection and scrobble loop: watch, parse, match, and write progress once the threshold has passed.

use crate::db::Db;
use crate::sync::{LockExt, RwLockExt};
use crate::playback::detection;
use crate::playback::recognition::{matcher, parser};
use crate::playback::relations::{self, Relations};
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub const POLL_INTERVAL: Duration = Duration::from_secs(5);
/// Fallback threshold when no episode length is known.
const DEFAULT_THRESHOLD: Duration = Duration::from_secs(15 * 60);
/// Threshold for manga chapters (reading is faster than watching).
const MANGA_THRESHOLD: Duration = Duration::from_secs(5 * 60);
/// How long a due session defers to a higher-ranked Karasu; keep it longer than `jellyfin::FRESH`.
pub const YIELD_GRACE: Duration = Duration::from_secs(3 * 60);
/// The screen-off poll cadence, Android only; safe because the deadline is wall clock or position, not ticks.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const HIDDEN_POLL_INTERVAL: Duration = Duration::from_secs(15);
/// How long a refused start of the Android tracking service is left alone before the next attempt.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const SERVICE_RETRY: Duration = Duration::from_secs(60);
/// How often the loop reports its own tick count, and only while verbose logging is on.
const POLL_REPORT: Duration = Duration::from_secs(5 * 60);

#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct NowPlaying {
    pub process: String,
    pub streaming: bool,
    /// "ANIME" or "MANGA" — for manga, `episode` carries the chapter number
    #[serde(rename = "mediaType")]
    pub media_type: String,
    #[serde(rename = "rawTitle")]
    pub raw_title: String,
    #[serde(rename = "parsedTitle")]
    pub parsed_title: String,
    /// The season the parse carried; half of a correction's key, so the picker has to send it back.
    pub season: Option<u32>,
    /// The episode as resolved: the source's number plus any correction offset, then the relations redirect.
    pub episode: Option<u32>,
    /// The source's number with the correction's offset, before any redirect; where the match picker starts counting.
    #[serde(rename = "countedEpisode")]
    pub counted_episode: Option<u32>,
    /// The episode as the source reported it; re-resolving from the shifted one would shift it again.
    #[serde(rename = "sourceEpisode")]
    pub source_episode: Option<u32>,
    /// AniList media ID on a successful match against the list
    #[serde(rename = "mediaId")]
    #[specta(type = Option<crate::commands::Num>)]
    pub media_id: Option<i64>,
    #[serde(rename = "matchedTitle")]
    pub matched_title: Option<String>,
    /// Whether this match came from the user's own correction; drives the "undo" affordance, nothing else.
    pub overridden: bool,
    /// Current list progress of the matched entry
    pub progress: Option<u32>,
    #[serde(rename = "totalEpisodes")]
    pub total_episodes: Option<u32>,
    /// The episode's own name where the source had one, for the card; never part of any key.
    #[serde(rename = "episodeTitle")]
    pub episode_title: Option<String>,
    /// Episode length in minutes, kept from matching so nothing re-parses the cached list for it.
    #[serde(skip)]
    pub duration_min: Option<u32>,
    /// `coverImage.large` for the Discord presence card; the frontend draws covers from its own cache.
    #[serde(skip)]
    pub cover_url: Option<String>,
    /// Playback position in seconds, refreshed every poll when the source reports one; the deadline check reads it.
    #[serde(skip)]
    pub position_sec: Option<u32>,
    /// The file's own duration in seconds, which beats the entry's rounded minutes when both exist.
    #[serde(skip)]
    pub duration_sec: Option<u32>,
    /// The progress a save of this entry still waiting in the offline queue carries.
    #[serde(skip)]
    pub queued: Option<u32>,
    /// The source says playback is paused, refreshed every poll like the position; the presence stops its timer.
    #[serde(skip)]
    pub paused: bool,
    /// List status of the matched entry when detection started.
    #[serde(skip)]
    pub list_status: String,
    /// Detected by a site-neutral rule, so its session always asks and never lifts a gap block by itself.
    #[serde(skip)]
    pub generic: bool,
}

impl NowPlaying {
    /// The progress an episode is judged against: the list's, or a queued save's where that is further on.
    fn standing(&self) -> u32 {
        standing(self.progress, self.queued, self.total_episodes, &self.list_status).unwrap_or(0)
    }
}

/// Currently detected playback, shared by commands and the scrobbler.
pub struct PlaybackState(pub Mutex<Option<NowPlaying>>);

/// Why an auto-update will not happen, as a code the frontend translates rather than a sentence.
#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum BlockReason {
    /// At or behind the list's progress; forcing it would lower progress, so the card offers no button.
    AlreadyWatched { episode: u32, progress: u32 },
    /// Detected well ahead of the list; forcing moves progress forward, so the card keeps its button.
    EpisodeGap { episode: u32, progress: u32 },
    /// Past the entry's last episode, so it belongs to another entry; the way out is a correction, not a force.
    PastEnd { episode: u32, total: u32 },
    /// The source reported a season the matcher could not use, and nobody has said which entry it is.
    UnknownSeason { season: u32 },
    /// The API refused the update, so a retry is the right offer and the message is the server's own.
    Failed { message: String },
}

impl std::fmt::Display for BlockReason {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            BlockReason::AlreadyWatched { episode, progress } => write!(
                f,
                "episode {episode} is already watched according to your list (progress {progress})"
            ),
            BlockReason::EpisodeGap { episode, progress } => {
                write!(f, "episode gap: detected {episode}, but your progress is {progress}")
            }
            BlockReason::PastEnd { episode, total } => {
                write!(f, "episode {episode} is past the entry's last one ({total})")
            }
            BlockReason::UnknownSeason { season } => write!(
                f,
                "season {season} cannot be placed on AniList without a correction"
            ),
            BlockReason::Failed { message } => write!(f, "{message}"),
        }
    }
}

impl BlockReason {
    /// Whether "Update now" may override this; forcing forward or retrying is fine, going backward is not.
    pub fn forceable(&self) -> bool {
        matches!(
            self,
            BlockReason::EpisodeGap { .. } | BlockReason::Failed { .. }
        )
    }
}

/// Who a `Yielding` session is waiting for, for the card.
#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct YieldTarget {
    pub platform: detection::jellyfin::Platform,
    pub device: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Phase {
    Watching,
    /// Due, but an outranking Karasu gets the first write; not a `Blocked`, so "Now" forces straight through.
    Yielding(YieldTarget),
    Pending,
    Updating,
    Updated,
    /// Written to the offline queue, not yet accepted by AniList; `Updated` is a claim about the server.
    Queued,
    Blocked(BlockReason),
    Cancelled,
}

/// What a write did; `Queued` is not success, so no caller may treat it as landed.
#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    Landed,
    Queued,
    /// Refused here before sending; a real block reason, so the card translates it and offers no futile retry.
    Refused(BlockReason),
}

#[derive(Debug, Clone)]
pub struct Session {
    /// Whose list this session was matched against; it writes to no other.
    pub user_id: Option<i64>,
    pub media_id: i64,
    /// "ANIME" or "MANGA"
    pub media_type: String,
    /// Episode or chapter number
    pub episode: u32,
    pub total: Option<u32>,
    /// List status of the entry when detection started
    pub list_status: String,
    /// Wall-clock start of this session in ms since epoch; drives the Discord presence progress bar.
    pub started_ms: i64,
    /// When the auto-update is due (None = auto-update disabled)
    pub update_at: Option<Instant>,
    pub update_at_epoch_ms: Option<u64>,
    /// When that deadline was armed (ms since epoch), set together with it and re-stamped by a yield; the ring needs both ends.
    pub armed_at_epoch_ms: Option<u64>,
    pub phase: Phase,
    /// When the wait began, moved along with every pause, so a block that lifts counts the time already watched.
    pub began: Instant,
    /// Consecutive empty polls; a pause looks like a stop, so the session is held rather than dropped.
    pub missed_ticks: u32,
    /// Since when the source reports a pause, up to the last tick; the wait stands still meanwhile.
    pub paused_at: Option<Instant>,
    /// Whether the due point asks before writing: the confirm setting as `cautious` leaves it, re-read every tick.
    pub asks: bool,
    /// Whether the settings let the wait end in anything, re-read every tick; switched off, the card promises nothing.
    pub live: bool,
    /// What the card counts down by while watching; the source's position decides there wherever it reports one.
    pub clock: Clock,
}

/// The clock a watching session is due by, as the card is told it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Clock {
    /// The deadline the session was armed with.
    Wall,
    /// Where playback stands, both ends in epoch ms.
    Position { armed_ms: u64, due_ms: u64 },
    /// By position too, but paused, so it stands still.
    Held,
}

/// How far the position may move the end before the card hears of it; Jellyfin's clients report only every ten seconds.
const POSITION_DRIFT_MS: u64 = 15_000;

impl Session {
    /// Takes over what the settings say about the wait now; true when the card has something new to show.
    fn follow_switches(&mut self, settings: &crate::commands::ScrobbleSettings) -> bool {
        let live = self.update_at.is_none()
            || !counting_down(self)
            || armed_now(settings.enabled, settings.gap_auto, &self.phase, true);
        std::mem::replace(&mut self.live, live) != live
    }

    /// Takes over where playback stands as the card's clock; true when that moves the countdown it shows.
    fn follow_position(&mut self, now: &NowPlaying, delay_min: u32, now_ms: u64) -> bool {
        if self.update_at.is_none() || self.phase != Phase::Watching {
            return false;
        }
        let clock = match position_wait(now.position_sec, now.duration_sec, now.duration_min, delay_min) {
            None => Clock::Wall,
            Some(_) if now.paused => Clock::Held,
            Some((left_ms, whole_ms)) => {
                let due_ms = now_ms + left_ms;
                Clock::Position { armed_ms: due_ms.saturating_sub(whole_ms), due_ms }
            }
        };
        let moved = match (self.clock, clock) {
            (Clock::Position { due_ms: shown, .. }, Clock::Position { due_ms, .. }) => shown.abs_diff(due_ms) > POSITION_DRIFT_MS,
            (shown, clock) => shown != clock,
        };
        if moved {
            self.clock = clock;
        }
        moved
    }

    /// Both ends of the wait as the card counts it, or none while nothing will come of it.
    fn wait_shown(&self) -> Option<(u64, u64)> {
        if !self.live || !counting_down(self) {
            return None;
        }
        match self.clock {
            Clock::Position { armed_ms, due_ms } if self.phase == Phase::Watching => Some((armed_ms, due_ms)),
            Clock::Held if self.phase == Phase::Watching => None,
            _ => self.armed_at_epoch_ms.zip(self.update_at_epoch_ms),
        }
    }
}

impl Session {
    /// Judges a session again after the list moved; true when the card has something new to show.
    fn follow_list(&mut self, now: &NowPlaying, settings: &crate::commands::ScrobbleSettings, at: Instant) -> bool {
        // A count taken back mid-episode must not be written again, so only a rewatch begun meanwhile lifts "already watched".
        let rewatch_begins = now.list_status == "REPEATING" && self.list_status != "REPEATING";
        let follows = match &self.phase {
            Phase::Watching | Phase::Blocked(BlockReason::EpisodeGap { .. } | BlockReason::PastEnd { .. }) => true,
            Phase::Blocked(BlockReason::AlreadyWatched { .. }) => rewatch_begins,
            _ => false,
        };
        if !follows {
            return false;
        }
        self.total = now.total_episodes;
        self.list_status = now.list_status.clone();
        let phase = block_reason(now, self.episode, now.standing()).map_or(Phase::Watching, Phase::Blocked);
        if phase == self.phase {
            return false;
        }
        let gap = |p: &Phase| matches!(p, Phase::Blocked(BlockReason::EpisodeGap { .. }));
        let still_a_gap = gap(&phase) && gap(&self.phase);
        self.phase = phase;
        // A gap that only counts from elsewhere keeps the deadline it has.
        if !still_a_gap {
            let waited = at.saturating_duration_since(self.began);
            let wait = auto_arm(settings.enabled, settings.gap_auto, &self.phase, threshold(now, settings.delay_min));
            self.update_at = wait.map(|d| self.began + d);
            self.update_at_epoch_ms = wait.map(|d| epoch_ms_in(d.saturating_sub(waited)));
            self.armed_at_epoch_ms = wait.map(|_| epoch_ms_in(Duration::ZERO).saturating_sub(waited.as_millis() as u64));
        }
        true
    }

    /// Moves the deadline along while the source reports a pause; true when a pause began or ended, for the card.
    fn hold_pause(&mut self, paused: bool, at: Instant) -> bool {
        let was = self.paused_at;
        // A yield waits for the other device, whatever this one's player does.
        self.paused_at = (paused && !matches!(self.phase, Phase::Yielding(_))).then_some(at);
        if let Some(since) = was.filter(|_| !matches!(self.phase, Phase::Yielding(_))) {
            let away = at.saturating_duration_since(since);
            self.began += away;
            self.update_at = self.update_at.map(|due| due + away);
            for stamp in [&mut self.update_at_epoch_ms, &mut self.armed_at_epoch_ms] {
                *stamp = stamp.map(|ms| ms + away.as_millis() as u64);
            }
        }
        was.is_some() != self.paused_at.is_some()
    }
}

/// Running scrobble session (shared between the loop and commands).
pub struct ScrobbleSession(pub Mutex<Option<Session>>);

/// Whether a finished update still belongs to the session in state, which the loop may have replaced meanwhile.
fn applies_to(session: &Session, user_id: Option<i64>, media_id: i64, episode: u32) -> bool {
    session.user_id == user_id && session.media_id == media_id && session.episode == episode
}

/// What a match rests on beside the title: whose list it is, and which of the lists have ever been read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Basis {
    user_id: Option<i64>,
    anime: bool,
    manga: bool,
}

impl Basis {
    fn read(db: &Db) -> Self {
        let user_id = cached_user_id(db);
        let has = |media_type| user_id.is_some_and(|id| db.cached_list_fetched_at(id, media_type).is_some());
        Basis { user_id, anime: has("ANIME"), manga: has("MANGA") }
    }

    /// Whether what plays has to be matched again: another account, or a list that has only now arrived.
    fn outdates(&self, now: &Basis) -> bool {
        self.user_id != now.user_id || (now.anime && !self.anime) || (now.manga && !self.manga)
    }

    /// Whether a session begun under `self` is over: it was matched against another account, or before its list was there.
    fn ends(&self, now: &Basis, session: &Session) -> bool {
        let arrived = if session.media_type == "MANGA" { now.manga && !self.manga } else { now.anime && !self.anime };
        session.user_id != now.user_id || arrived
    }
}

/// Whether the session is about what is on screen; a title without a match leaves the one before it held, not shown.
fn is_playing(session: &Session, now: Option<&NowPlaying>) -> bool {
    now.is_none_or(|np| np.media_id == Some(session.media_id) && np.episode == Some(session.episode))
}

/// What the card knows about the running session, as an event and as the answer a fresh page asks for.
#[derive(Clone, serde::Serialize, specta::Type)]
pub struct ScrobbleEvent {
    phase: String,
    reason: Option<BlockReason>,
    /// Whether the card may offer "Update now"; emitted so the button and the refusing command cannot drift apart.
    forceable: bool,
    #[serde(rename = "mediaId")]
    #[specta(type = Option<crate::commands::Num>)]
    media_id: Option<i64>,
    episode: Option<u32>,
    #[serde(rename = "updateAtMs")]
    #[specta(type = Option<crate::commands::Num>)]
    update_at_ms: Option<u64>,
    /// When the wait behind `update_at_ms` began; carried exactly when it is.
    #[serde(rename = "armedAtMs")]
    #[specta(type = Option<crate::commands::Num>)]
    armed_at_ms: Option<u64>,
    /// The Karasu a `yielding` session waits for; `None` in every other phase.
    #[serde(rename = "yieldingTo")]
    yielding_to: Option<YieldTarget>,
    /// Whether the due point asks rather than writes, so the countdown does not promise an update.
    asks: bool,
}

/// Whether the card is shown this session's deadline and its arming stamp; a pause stops both.
fn counting_down(s: &Session) -> bool {
    s.paused_at.is_none() && matches!(
        s.phase,
        Phase::Watching | Phase::Blocked(BlockReason::EpisodeGap { .. }) | Phase::Yielding(_)
    )
}

/// The session's phase and block reason in the card's own words, for the diagnostics report.
pub fn phase_words(app: &tauri::AppHandle) -> (String, Option<String>) {
    use tauri::Manager;
    let session = app.state::<ScrobbleSession>();
    let guard = session.0.guard();
    let event = scrobble_event(guard.as_ref());
    let reason = event.reason.map(|r| match serde_json::to_value(&r).ok().and_then(|v| v.get("code").and_then(|c| c.as_str()).map(String::from)) {
        Some(code) => code,
        None => format!("{r:?}"),
    });
    (event.phase, reason)
}

/// What the card is told about a session, or about none.
fn scrobble_event(session: Option<&Session>) -> ScrobbleEvent {
    match session {
        None => ScrobbleEvent {
            phase: "idle".into(),
            reason: None,
            forceable: false,
            media_id: None,
            episode: None,
            update_at_ms: None,
            armed_at_ms: None,
            yielding_to: None,
            asks: false,
        },
        Some(s) => ScrobbleEvent {
            phase: match &s.phase {
                Phase::Watching => "watching",
                // Switched off, nothing here will go second, so nobody is waited for.
                Phase::Yielding(_) if !s.live => "watching",
                Phase::Yielding(_) => "yielding",
                Phase::Pending => "pending",
                Phase::Updating => "updating",
                Phase::Updated => "updated",
                Phase::Queued => "queued",
                Phase::Blocked(_) => "blocked",
                Phase::Cancelled => "cancelled",
            }
            .into(),
            reason: match &s.phase {
                Phase::Blocked(r) => Some(r.clone()),
                _ => None,
            },
            // Everything that is not a block is forceable; that is what the button has always meant outside this phase.
            forceable: match &s.phase {
                Phase::Blocked(r) => r.forceable(),
                _ => true,
            },
            media_id: Some(s.media_id),
            episode: Some(s.episode),
            update_at_ms: s.wait_shown().map(|(_, due)| due),
            armed_at_ms: s.wait_shown().map(|(armed, _)| armed),
            yielding_to: match &s.phase {
                Phase::Yielding(target) if s.live => Some(target.clone()),
                _ => None,
            },
            asks: s.asks,
        },
    }
}

/// The session as the card would have heard it last, for a page that was not listening yet.
pub fn session_state(session: &ScrobbleSession) -> ScrobbleEvent {
    scrobble_event(session.0.guard().as_ref())
}

fn emit_session(app: &AppHandle, session: Option<&Session>) {
    let _ = app.emit("scrobble-state", &scrobble_event(session));
}

fn cached_user_id(db: &Db) -> Option<i64> {
    db.kv_get("anilist_viewer")
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("id").and_then(|i| i.as_i64()))
}

/// The progress the newest queued save of an entry carries; it judges the next episode and is never shown as saved.
fn queued_progress(db: &Db, media_id: i64) -> Option<u32> {
    crate::step::queued_progress(db, cached_user_id(db)?)
        .into_iter()
        .rfind(|(id, _)| *id == media_id)
        .and_then(|(_, progress)| u32::try_from(progress).ok())
}

/// Builds matching candidates from the SQLite list cache; for MANGA, `episodes` carries the chapter count.
pub fn candidates_from_cache(db: &Db, media_type: &str) -> Vec<matcher::Candidate> {
    let Some(user_id) = cached_user_id(db) else {
        return Vec::new();
    };
    let Some(lists) = db
        .cached_list(user_id, media_type)
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
    else {
        return Vec::new();
    };

    let lang = crate::titles::title_language(db);
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    let is_custom = |group: &&Value| group.get("isCustomList").and_then(|v| v.as_bool()).unwrap_or(false);
    // Custom lists come last: they repeat the status lists, except for an entry hidden from those.
    let (custom, status): (Vec<&Value>, Vec<&Value>) = lists.as_array().into_iter().flatten().partition(is_custom);
    for group in status.into_iter().chain(custom) {
        for entry in group
            .get("entries")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
        {
            let Some(media_id) = entry.get("mediaId").and_then(|v| v.as_i64()) else {
                continue;
            };
            if !seen.insert(media_id) {
                continue;
            }
            let media = &entry["media"];
            let mut titles: Vec<String> = Vec::new();
            for key in ["romaji", "english", "native"] {
                if let Some(t) = media.pointer(&format!("/title/{key}")).and_then(|v| v.as_str()) {
                    titles.push(t.to_string());
                }
            }
            for syn in media
                .get("synonyms")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
            {
                if let Some(s) = syn.as_str() {
                    titles.push(s.to_string());
                }
            }
            if titles.is_empty() {
                continue;
            }
            let total_key = if media_type == "MANGA" { "chapters" } else { "episodes" };
            out.push(matcher::Candidate {
                media_id,
                display: crate::titles::pick_json(lang, media.get("title")),
                titles,
                episodes: media
                    .get(total_key)
                    .and_then(|v| v.as_u64())
                    .map(|n| n as u32),
                duration_min: media
                    .get("duration")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as u32),
                cover_url: media
                    .get("coverImage")
                    .and_then(|c| c.get("large"))
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
                progress: entry
                    .get("progress")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0) as u32,
                status: entry
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
            });
        }
    }
    out
}

/// `-1` for a parse with no season, because SQLite treats each NULL in a primary key as distinct.
pub(crate) fn season_key(season: Option<u32>) -> i32 {
    season.map(|s| s as i32).unwrap_or(-1)
}

/// The user's correction for this parse; the table holds a handful of rows, so it is read whole.
pub(crate) fn detection_override(
    db: &Db,
    title: &str,
    season: Option<u32>,
    media_type: &str,
) -> Option<crate::db::DetectionOverride> {
    let key = season_key(season);
    db.detection_overrides()
        .into_iter()
        .find(|o| o.title == title && o.season == key && o.media_type == media_type)
}

/// The episode a correction says this really is, floored at 1 because episode 0 is not a thing to write.
pub(crate) fn shift_episode(episode: u32, offset: i32) -> u32 {
    let shifted = i64::from(episode) + i64::from(offset);
    shifted.clamp(1, u32::MAX as i64) as u32
}

/// The candidates a detection may match: the whole list, or for a generic one only what is being read.
fn match_pool(candidates: &[matcher::Candidate], generic: bool) -> std::borrow::Cow<'_, [matcher::Candidate]> {
    if !generic {
        return std::borrow::Cow::Borrowed(candidates);
    }
    std::borrow::Cow::Owned(
        candidates
            .iter()
            .filter(|c| c.status == "CURRENT" || c.status == "REPEATING")
            .cloned()
            .collect(),
    )
}

/// Why a generic chapter tab is left alone, or None to take it: a manga being read, at most two past its progress.
fn generic_refusal(
    matched: bool,
    chapter: Option<u32>,
    progress: Option<u32>,
    total: Option<u32>,
) -> Option<&'static str> {
    let Some(chapter) = chapter else {
        return Some("no chapter");
    };
    if !matched {
        return Some("no manga you are reading matches it");
    }
    if chapter > progress.unwrap_or(0).saturating_add(2) {
        return Some("more than two chapters past your progress");
    }
    if total.is_some_and(|t| chapter > t) {
        return Some("past the manga's last chapter");
    }
    None
}

/// The list's progress as a new unit counts from it, or a queued save's where that is further on.
fn standing(progress: Option<u32>, queued: Option<u32>, total: Option<u32>, list_status: &str) -> Option<u32> {
    // The queued number is the rewatch's own, so only the list's can still be the last run's.
    progress.map(|p| counted(p, total, list_status)).max(queued)
}

/// `step::counted` in the types detection holds.
fn counted(progress: u32, total: Option<u32>, list_status: &str) -> u32 {
    crate::step::counted(progress.into(), total.map(i64::from), list_status) as u32
}

/// Why a chapter tab without a correction is left alone: the gates, or a label in its guess the entry does not carry.
fn chapter_tab_refusal(
    series: &str,
    entry: Option<&matcher::Candidate>,
    chapter: Option<u32>,
    progress: Option<u32>,
    total: Option<u32>,
) -> Option<&'static str> {
    generic_refusal(entry.is_some(), chapter, progress, total).or_else(|| {
        entry
            .filter(|c| detection::browser::label_beyond_entry(series, &c.titles))
            .map(|_| "a word in the tab that the manga's titles do not carry")
    })
}

/// A generic detection's settings: it always asks, and a gap block it raised never lifts itself.
fn cautious(mut settings: crate::commands::ScrobbleSettings, generic: bool) -> crate::commands::ScrobbleSettings {
    if generic {
        settings.confirm = true;
        settings.gap_auto = false;
    }
    settings
}

/// What `resolve_match` found; a struct rather than a tuple, because six positional fields is a puzzle.
struct Resolved {
    title: Option<String>,
    progress: Option<u32>,
    total: Option<u32>,
    duration_min: Option<u32>,
    cover_url: Option<String>,
    status: String,
}

/// What the cached list knows about a matched id, shared by detection and the correction command.
fn resolve_match(
    candidates: &[matcher::Candidate],
    media_id: i64,
    fallback_title: Option<&str>,
) -> Resolved {
    match candidates.iter().find(|c| c.media_id == media_id) {
        Some(c) => Resolved {
            title: c.display.clone().or_else(|| c.titles.first().cloned()),
            progress: Some(c.progress),
            total: c.episodes,
            duration_min: c.duration_min,
            cover_url: c.cover_url.clone(),
            status: c.status.clone(),
        },
        None => Resolved {
            title: fallback_title.map(str::to_string),
            progress: None,
            total: None,
            duration_min: None,
            cover_url: None,
            status: String::new(),
        },
    }
}

/// What is playing as the card shows it; None only for a generic tab that names nothing being read.
fn build_now_playing(
    db: &Db,
    rules: &[relations::Rule],
    playback: detection::Playback,
) -> Option<NowPlaying> {
    let media_type = if playback.manga { "MANGA" } else { "ANIME" };
    // A source that knows the series supplies the parse; re-parsing could lose its episode or invent one.
    let parsed = match playback.parsed.clone() {
        Some(p) => p,
        None if playback.manga => parser::parse_manga(&playback.media_title),
        None => parser::parse(&playback.media_title),
    };
    let candidates = candidates_from_cache(db, media_type);
    let pool = match_pool(&candidates, playback.generic);

    // The user's own answer comes before the fuzzy sweep, the same precedence `index_files` gives the scanner.
    let forced = detection_override(db, &parsed.title, parsed.season, media_type);
    if let Some(o) = &forced {
        crate::logging::debug(
            "recognize",
            format!(
                "{:?} → your correction: #{} offset {:+}",
                parsed.title, o.media_id, o.episode_offset
            ),
        );
    }
    // Offset before redirect: a correction says which episode this is, relations then decide where it lands.
    let source_episode = parsed.episode;
    let mut parsed = parsed;
    if let (Some(o), Some(ep)) = (&forced, parsed.episode) {
        parsed.episode = Some(shift_episode(ep, o.episode_offset));
    }
    let parsed = parsed;

    let matched = match &forced {
        Some(o) => Some(matcher::Match { media_id: o.media_id, score: 1.0 }),
        None => matcher::best_match(&parsed, &pool),
    };

    // Logged here while the score exists, not in the matcher, where a line per scanned file would rotate the log.
    crate::logging::debug(
        "recognize",
        match &matched {
            Some(m) => format!(
                "{:?} → {:?} ep {:?} matched #{} score {:.2} of {} candidates",
                playback.media_title, parsed.title, parsed.episode, m.media_id,
                m.score, pool.len()
            ),
            None => format!(
                "{:?} → {:?} ep {:?} matched nothing among {} candidates",
                playback.media_title, parsed.title, parsed.episode, pool.len()
            ),
        },
    );

    // The anime-relations episode redirect, anime only.
    let matched = matched.map(|m| {
        if !playback.manga {
            if let Some(ep) = parsed.episode {
                if let Some((new_id, new_ep)) = relations::redirect(rules, m.media_id, ep)
                {
                    // Otherwise invisible, and it reads as a matcher bug when an episode lands on another entry.
                    crate::logging::debug(
                        "relations",
                        format!(
                            "redirect #{} ep {ep} → #{new_id} ep {new_ep}",
                            m.media_id
                        ),
                    );
                    return (new_id, Some(new_ep));
                }
            }
        }
        (m.media_id, parsed.episode)
    });

    let (media_id, episode, resolved) = match matched {
        Some((mid, ep)) => {
            let r = resolve_match(
                &candidates,
                mid,
                // Only when the id is the one this correction forced: a redirect may have moved on to another entry.
                forced
                    .as_ref()
                    .filter(|o| o.media_id == mid)
                    .map(|o| o.display_title.as_str()),
            );
            (Some(mid), ep, r)
        }
        None => (
            None,
            parsed.episode,
            Resolved {
                title: None,
                progress: None,
                total: None,
                duration_min: None,
                cover_url: None,
                status: String::new(),
            },
        ),
    };

    let queued = media_id.and_then(|id| queued_progress(db, id));

    // The user's correction is their word on the series, so only an uncorrected generic tab has to earn its place.
    if playback.generic && forced.is_none() {
        let entry = media_id.and_then(|id| candidates.iter().find(|c| c.media_id == id));
        let from = standing(resolved.progress, queued, resolved.total, &resolved.status);
        if let Some(why) = chapter_tab_refusal(&parsed.title, entry, episode, from, resolved.total) {
            crate::logging::debug(
                "recognize",
                format!("chapter tab {:?} ch {episode:?} left alone: {why}", parsed.title),
            );
            return None;
        }
    }

    Some(NowPlaying {
        process: playback.process,
        streaming: playback.streaming,
        media_type: media_type.to_string(),
        raw_title: playback.media_title,
        parsed_title: parsed.title,
        season: parsed.season,
        episode,
        counted_episode: parsed.episode,
        source_episode,
        media_id,
        matched_title: resolved.title,
        overridden: forced.is_some(),
        progress: resolved.progress,
        total_episodes: resolved.total,
        episode_title: parsed.episode_title,
        duration_min: resolved.duration_min,
        cover_url: resolved.cover_url,
        position_sec: playback.position_sec,
        duration_sec: playback.duration_sec,
        queued,
        paused: playback.paused,
        list_status: resolved.status,
        generic: playback.generic,
    })
}

/// Whether a moved list may change what is detected; an episode already written, asked about or skipped keeps its card.
fn may_rejudge(session: Option<&Session>, now: Option<&NowPlaying>) -> bool {
    let playing = now.and_then(|np| Some((np.media_id?, np.episode?)));
    !session.is_some_and(|s| {
        playing.is_some_and(|(media_id, episode)| applies_to(s, s.user_id, media_id, episode))
            && matches!(
                s.phase,
                Phase::Pending | Phase::Updating | Phase::Updated | Phase::Queued | Phase::Cancelled
            )
    })
}

/// Set when undoing a correction dropped a chapter tab, so the next tick judges every chapter tab again.
static REJUDGE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether an episode's session still waits out its pause grace, which reading in another window must not end.
fn holds_chapter_tabs(session: Option<&Session>) -> bool {
    session.is_some_and(|s| {
        s.media_type == "ANIME"
            && match &s.phase {
                Phase::Updated | Phase::Queued | Phase::Cancelled => false,
                // A block nothing may override protects no write, so it keeps no reader waiting.
                Phase::Blocked(reason) => reason.forceable(),
                _ => true,
            }
    })
}

/// What the loop compares between ticks: the winning source's title, or every chapter tab's, so a change is rejudged.
fn sweep_key(sweep: &detection::Sweep) -> Option<(String, String)> {
    match &sweep.found {
        Some(p) => Some((p.process.clone(), p.media_title.clone())),
        None if sweep.chapter_tabs.is_empty() => None,
        None => {
            let titles: Vec<String> =
                sweep.chapter_tabs.iter().map(|p| format!("{}: {}", p.process, p.media_title)).collect();
            Some(("chapter tabs".into(), titles.join("\n")))
        }
    }
}

/// What is playing for a sweep: the winning source, else the front-most chapter tab of a manga being read.
fn now_from(db: &Db, rules: &[relations::Rule], sweep: detection::Sweep) -> Option<NowPlaying> {
    match sweep.found {
        Some(p) => build_now_playing(db, rules, p),
        // An unrelated chapter page in front must not hide one being read behind it.
        None => sweep.chapter_tabs.into_iter().find_map(|p| build_now_playing(db, rules, p)),
    }
}

/// The grace an episode-gap block can earn its way past by simply continuing to watch.
const GAP_GRACE: Duration = Duration::from_secs(5 * 60);

/// How many empty polls a session survives: long enough for a pause, short enough to let a closed player go.
const EMPTY_TICK_GRACE: u32 = 60;

/// Whether an armed session is still armed this tick; the tick re-reads what the tick decides on.
fn armed_now(enabled: bool, gap_auto: bool, phase: &Phase, has_deadline: bool) -> bool {
    enabled
        && has_deadline
        && match phase {
            Phase::Watching => true,
            // A yield is a wait, not a write: its deadline is the end of the grace and has to fire.
            Phase::Yielding(_) => true,
            Phase::Blocked(BlockReason::EpisodeGap { .. }) => gap_auto,
            _ => false,
        }
}

/// Whether an empty poll ends the session; a pause looks like a stop, so it survives `EMPTY_TICK_GRACE` of them.
fn grace_spent(missed_ticks: u32) -> bool {
    missed_ticks > EMPTY_TICK_GRACE
}

/// Whether to start, stop or leave the tracking service; pure, so tested everywhere but only called on Android.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn service_transition(
    running: bool,
    want: bool,
    foreground: bool,
    last_attempt: Option<Instant>,
    now: Instant,
) -> Option<bool> {
    match (running, want) {
        (true, false) => Some(false),
        (false, true)
            if foreground
                && last_attempt.is_none_or(|t| now.duration_since(t) >= SERVICE_RETRY) =>
        {
            Some(true)
        }
        _ => None,
    }
}

/// Cfg'd pair: Android keeps the foreground service in step with the tick's own reading of the setting.
#[cfg(target_os = "android")]
fn assert_tracking_service(app: &AppHandle, want: bool) {
    static STATE: Mutex<(bool, Option<Instant>)> = Mutex::new((false, None));
    let now = Instant::now();
    let decision = {
        let state = STATE.guard();
        service_transition(state.0, want, crate::background::is_foreground(), state.1, now)
    };
    let Some(on) = decision else { return };
    let (title, body) = {
        let lang = crate::i18n::lang(&app.state::<Db>());
        (
            crate::i18n::text(lang, crate::i18n::Msg::TrackingServiceTitle),
            crate::i18n::text(lang, crate::i18n::Msg::TrackingServiceBody),
        )
    };
    let mut state = STATE.guard();
    match crate::background::tracking_service(on, &title, &body) {
        Ok(()) => {
            *state = (on, None);
            crate::logging::info(
                "scrobble",
                if on { "background tracking service started" } else { "background tracking service stopped" },
            );
        }
        Err(e) => {
            state.1 = Some(now);
            crate::logging::warn(
                "scrobble",
                format!("tracking service {}: {e}", if on { "start refused" } else { "stop failed" }),
            );
        }
    }
}

#[cfg(not(target_os = "android"))]
fn assert_tracking_service(_app: &AppHandle, _want: bool) {}

/// The tick's sleep, slower with the activity paused; only Android reports the difference.
#[cfg(target_os = "android")]
fn poll_interval() -> Duration {
    if crate::background::is_foreground() {
        POLL_INTERVAL
    } else {
        HIDDEN_POLL_INTERVAL
    }
}

#[cfg(not(target_os = "android"))]
fn poll_interval() -> Duration {
    POLL_INTERVAL
}

/// Whether a due session yields to another Karasu, once; afterwards `perform_update`'s live check stops a duplicate.
fn defer_for_peer(
    phase: &Phase,
    snapshot: Option<detection::jellyfin::PeerSnapshot>,
) -> Option<YieldTarget> {
    if matches!(phase, Phase::Yielding(_)) {
        return None;
    }
    let snapshot = snapshot?;
    let own = snapshot.own.as_ref()?;
    let peer = detection::jellyfin::yield_to(&snapshot.peers, own, detection::jellyfin::FRESH)?;
    Some(YieldTarget {
        platform: peer.platform,
        device: peer.device_name.clone(),
    })
}

/// How long until the auto-update arms; a gap block arms only when opted in and never before `GAP_GRACE`.
fn auto_arm(
    enabled: bool,
    gap_auto: bool,
    phase: &Phase,
    threshold: Duration,
) -> Option<Duration> {
    if !enabled {
        return None;
    }
    match phase {
        Phase::Watching => Some(threshold),
        Phase::Blocked(BlockReason::EpisodeGap { .. }) if gap_auto => {
            Some(threshold.max(GAP_GRACE))
        }
        _ => None,
    }
}

/// Why this session may not auto-update; the one place the decision lives, so the button and the write agree.
fn block_reason(now: &NowPlaying, episode: u32, progress: u32) -> Option<BlockReason> {
    // First, because it is the cause where it applies; a wrong-season episode is also "already watched".
    if let Some(season) = unplaceable_season(now) {
        return Some(BlockReason::UnknownSeason { season });
    }
    if episode <= progress {
        return Some(BlockReason::AlreadyWatched { episode, progress });
    }
    // Before the gap, which could be forced or lift itself.
    if let Some(total) = now.total_episodes.filter(|t| *t > 0 && episode > *t) {
        return Some(BlockReason::PastEnd { episode, total });
    }
    if episode > progress + 1 {
        return Some(BlockReason::EpisodeGap { episode, progress });
    }
    None
}

/// A reported season past the first that the matcher could not use and the user has not corrected.
fn unplaceable_season(now: &NowPlaying) -> Option<u32> {
    // `!= 1` rather than `> 1`: season 0 is a Specials folder, and it lands on the main entry the same way.
    let season = now.season.filter(|s| *s != 1)?;
    if now.overridden {
        return None;
    }
    let parsed = parser::Parsed {
        title: now.parsed_title.clone(),
        episode: now.episode,
        episode_marked: now.episode.is_some(),
        season: Some(season),
        release_group: None,
        episode_title: None,
    };
    (!matcher::season_informed(&parsed)).then_some(season)
}

/// What is left of the first two thirds and their whole length in ms, or `None` where the wall clock decides.
fn position_wait(
    position_sec: Option<u32>,
    duration_sec: Option<u32>,
    duration_min: Option<u32>,
    delay_min: u32,
) -> Option<(u64, u64)> {
    // An explicit delay stays on the clock.
    if delay_min > 0 {
        return None;
    }
    let pos = position_sec?;
    let total = duration_sec.or(duration_min.map(|m| m.saturating_mul(60)))?;
    if total == 0 {
        return None;
    }
    let whole = u64::from(total) * 2000 / 3;
    Some((whole.saturating_sub(u64::from(pos) * 1000), whole))
}

/// Whether the position is past two thirds, or `None` where the wall clock decides.
fn position_due(
    position_sec: Option<u32>,
    duration_sec: Option<u32>,
    duration_min: Option<u32>,
    delay_min: u32,
) -> Option<bool> {
    position_wait(position_sec, duration_sec, duration_min, delay_min).map(|(left, _)| left == 0)
}

/// Whether an armed session's wait is over: by the source's position where that decides, else by the wall clock.
fn due_now(session: &Session, now: &NowPlaying, delay_min: u32, at: Instant) -> bool {
    let wall_due = session.paused_at.is_none() && session.update_at.is_some_and(|due| at >= due);
    // A gap block or a yield waits on the wall clock alone; the position is already past due and would end it at once.
    if matches!(session.phase, Phase::Blocked(BlockReason::EpisodeGap { .. }) | Phase::Yielding(_)) {
        return wall_due;
    }
    position_due(now.position_sec, now.duration_sec, now.duration_min, delay_min).unwrap_or(wall_due)
}

/// Threshold until the auto-update: the setting, else two thirds of the episode length, else a fallback.
fn threshold(now: &NowPlaying, delay_min: u32) -> Duration {
    if delay_min > 0 {
        return Duration::from_secs(u64::from(delay_min) * 60);
    }
    if now.media_type == "MANGA" {
        return MANGA_THRESHOLD;
    }
    match now.duration_min {
        Some(min) => Duration::from_secs(u64::from(min) * 60 * 2 / 3),
        None => DEFAULT_THRESHOLD,
    }
}

fn epoch_ms_in(d: Duration) -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    (SystemTime::now() + d)
        .duration_since(UNIX_EPOCH)
        .map(|t| t.as_millis() as u64)
        .unwrap_or(0)
}

fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|t| t.as_millis() as i64)
        .unwrap_or(0)
}


/// Whether writing `episode` moves the list backwards; only a rewatch still at the title's end may start over.
fn would_regress(episode: u32, progress: Option<u32>, total: Option<u32>, list_status: &str) -> bool {
    progress.is_some_and(|p| episode <= counted(p, total, list_status))
}

/// Performs the list update (including status logic and cache patch).
async fn perform_update(
    app: &AppHandle,
    session_user: Option<i64>,
    media_id: i64,
    media_type: &str,
    episode: u32,
    total: Option<u32>,
    list_status: &str,
) -> Result<Outcome, String> {
    let db = app.state::<Db>();
    let api = app.state::<crate::anilist::client::AniList>();
    // Taken whole and first, so the check, the write and the cache patch are all about one account.
    let editor = crate::commands::editor(&db)?;
    let user_id = editor.user_id();
    // The account changed since this was matched; the loop drops the session on its next tick.
    if session_user != Some(user_id) {
        return Err("That update has moved on".into());
    }

    // Read the progress the list holds now, not the session's copy; this is the last point before a write.
    let cached_progress = candidates_from_cache(&db, media_type)
        .into_iter()
        .find(|c| c.media_id == media_id)
        .map(|c| c.progress);
    if would_regress(episode, cached_progress, total, list_status) {
        // The same fact `block_reason` states, in the same vocabulary, so it translates and is not forceable.
        return Ok(Outcome::Refused(BlockReason::AlreadyWatched {
            episode,
            progress: cached_progress.unwrap_or(0),
        }));
    }

    // Then AniList itself, once: another Karasu or the website may have written since the cache was read.
    let live = match &editor {
        crate::commands::Editor::Now(account) => crate::commands::live_entry(&api, &account.token, user_id, media_id).await,
        crate::commands::Editor::Later(_) => None,
    };
    let (progress_now, status_now) = match live {
        Some(Some((progress, status))) => {
            db.update_cached_progress(user_id, media_type, media_id, progress, Some(&status));
            (Some(progress), status)
        }
        // Not on the list: the save below creates the entry.
        Some(None) => (None, list_status.to_string()),
        None => (cached_progress, list_status.to_string()),
    };
    if would_regress(episode, progress_now, total, &status_now) {
        crate::logging::debug(
            "scrobble",
            format!(
                "#{media_id} ep {episode} already at {} on AniList — not writing",
                progress_now.unwrap_or(0)
            ),
        );
        return Ok(Outcome::Refused(BlockReason::AlreadyWatched {
            episode,
            progress: progress_now.unwrap_or(0),
        }));
    }

    let done = total == Some(episode);
    let status = crate::step::status_after(done, &status_now);
    let input = json!({ "mediaId": media_id, "progress": episode, "status": status });

    let result = crate::commands::save_entry_core(app, &db, &api, &editor, input).await?;
    if result.queued {
        // Nothing reached AniList, so nothing may claim it did: no cache patch, no widgets, no `scrobble-done`.
        crate::logging::debug(
            "scrobble",
            format!("#{media_id} ep {episode} queued — not claiming it landed"),
        );
        return Ok(Outcome::Queued);
    }

    // Patch the local cache so the next detection sees the new state
    db.update_cached_progress(user_id, media_type, media_id, episode, Some(status));
    // A scrobble is the other writer of that cache; the widgets follow.
    crate::widgets::refresh(app);
    // Another account has signed in meanwhile; what is on screen now is about its list, not this write.
    if cached_user_id(&db) != Some(user_id) {
        return Ok(Outcome::Landed);
    }
    // Refresh the now-playing display
    {
        let state = app.state::<PlaybackState>();
        let mut guard = state.0.guard();
        if let Some(np) = guard.as_mut() {
            if np.media_id == Some(media_id) {
                np.progress = Some(episode);
                // A finished rewatch is completed now, and must not read as one about to start over.
                np.list_status = status.to_string();
            }
        }
        let _ = app.emit("now-playing", &guard.clone());
    }
    // The presence otherwise refreshes only when detection changes, so the episode text would stay stale.
    crate::discord::sync_current(app);
    let _ = app.emit(
        "scrobble-done",
        json!({ "mediaId": media_id, "episode": episode }),
    );
    Ok(Outcome::Landed)
}

/// Re-spells what is playing in the current title language; the match and the running session stay as they are.
pub fn retitle_now_playing(app: &AppHandle) {
    let db = app.state::<Db>();
    let (media_type, media_id) = {
        let state = app.state::<PlaybackState>();
        let guard = state.0.guard();
        let Some(np) = guard.as_ref() else { return };
        let Some(id) = np.media_id else { return };
        (np.media_type.clone(), id)
    };
    // An off-list correction keeps the label it was saved with; only a cached entry knows its other spellings.
    let Some(title) = respelled(candidates_from_cache(&db, &media_type), media_id) else {
        return;
    };
    let patched = {
        let state = app.state::<PlaybackState>();
        let mut guard = state.0.guard();
        match guard.as_mut() {
            Some(np) if np.media_id == Some(media_id) => np.matched_title = Some(title),
            _ => return,
        }
        guard.clone()
    };
    let _ = app.emit("now-playing", &patched);
    crate::discord::sync(app, patched.as_ref());
    crate::tray_set_now_playing(
        app,
        patched
            .as_ref()
            .map(|n| n.matched_title.as_deref().unwrap_or(&n.parsed_title)),
    );
}

/// The display title the cached list gives `media_id`, in the language the candidates were built with.
fn respelled(candidates: Vec<matcher::Candidate>, media_id: i64) -> Option<String> {
    candidates.into_iter().find(|c| c.media_id == media_id).and_then(|c| c.display)
}

/// Whether a correction stored under this key is the one what plays is looked up by.
fn is_corrected_by(now: &NowPlaying, title: &str, season: Option<u32>, media_type: &str) -> bool {
    now.parsed_title == title && season_key(now.season) == season_key(season) && now.media_type == media_type
}

/// Whether a session outlives a new match: the same episode, already written, asked about or skipped, and still placeable.
fn outlives_match(session: &Session, now: &NowPlaying) -> bool {
    is_playing(session, Some(now))
        && unplaceable_season(now).is_none()
        && matches!(
            session.phase,
            Phase::Pending | Phase::Updating | Phase::Updated | Phase::Queued | Phase::Cancelled
        )
}

/// Re-resolves what is playing after its correction changed, patching `NowPlaying` and re-emitting it.
pub fn requeue_match(app: &AppHandle, title: &str, season_of: Option<u32>, type_of: &str) {
    let db = app.state::<Db>();
    let media_type;
    let parsed_title;
    let season;
    let source_episode;
    let generic;
    {
        let state = app.state::<PlaybackState>();
        let guard = state.0.guard();
        let Some(np) = guard.as_ref() else { return };
        // A correction of another title says nothing about this one, so its session runs on.
        if !is_corrected_by(np, title, season_of, type_of) {
            return;
        }
        media_type = np.media_type.clone();
        parsed_title = np.parsed_title.clone();
        season = np.season;
        generic = np.generic;
        // The number the source gave, never the resolved one: re-resolving a shifted episode would move it again.
        source_episode = np.source_episode;
    }

    let candidates = candidates_from_cache(&db, &media_type);
    let forced = detection_override(&db, &parsed_title, season, &media_type);

    // Same order as `build_now_playing`, and it must stay so: offset first, then the redirect places the number.
    let episode = match (&forced, source_episode) {
        (Some(o), Some(ep)) => Some(shift_episode(ep, o.episode_offset)),
        _ => source_episode,
    };
    let picked = match &forced {
        Some(o) => Some(o.media_id),
        // Cleared: fall back to the matcher's guess, so "undo" returns the guess rather than leaving a hole.
        None => matcher::best_match(
            &parser::Parsed {
                title: parsed_title.clone(),
                episode,
                episode_marked: episode.is_some(),
                season,
                release_group: None,
                episode_title: None,
            },
            &match_pool(&candidates, generic),
        )
        .map(|m| m.media_id),
    };

    let counted_episode = episode;
    // The same redirect the detection pass applies, or the two paths would disagree until the title changed.
    let (picked, episode) = match picked {
        Some(mid) if media_type == "ANIME" => {
            let rules = app.state::<Relations>();
            let rules = rules.0.read_guard();
            match episode.and_then(|ep| relations::redirect(&rules, mid, ep)) {
                Some((new_id, new_ep)) => (Some(new_id), Some(new_ep)),
                None => (Some(mid), episode),
            }
        }
        other => (other, episode),
    };

    let resolved = picked.map(|mid| {
        (
            mid,
            resolve_match(
                &candidates,
                mid,
                forced
                    .as_ref()
                    .filter(|o| o.media_id == mid)
                    .map(|o| o.display_title.as_str()),
            ),
        )
    });

    let queued = picked.and_then(|mid| queued_progress(&db, mid));

    // Without a correction a chapter tab is held to the same gates as at detection, or "undo" would keep a card it drops.
    if generic && forced.is_none() {
        let (progress, total) = resolved.as_ref().map_or((queued, None), |(_, r)| {
            (standing(r.progress, queued, r.total, &r.status), r.total)
        });
        let entry = picked.and_then(|id| candidates.iter().find(|c| c.media_id == id));
        if let Some(why) = chapter_tab_refusal(&parsed_title, entry, episode, progress, total) {
            crate::logging::debug("recognize", format!("chapter tab {parsed_title:?} ch {episode:?} left alone: {why}"));
            *app.state::<PlaybackState>().0.guard() = None;
            let _ = app.emit("now-playing", &None::<NowPlaying>);
            crate::discord::sync(app, None);
            crate::tray_set_now_playing(app, None);
            *app.state::<ScrobbleSession>().0.guard() = None;
            emit_session(app, None);
            // Another chapter tab may be one being read, and the loop's key has not changed to say so.
            REJUDGE.store(true, std::sync::atomic::Ordering::Relaxed);
            return;
        }
    }

    // Patch under the lock, then release it before telling anyone; `discord::sync` takes the session lock itself.
    let patched = {
        let state = app.state::<PlaybackState>();
        let mut guard = state.0.guard();
        if let Some(np) = guard.as_mut() {
            np.overridden = forced.is_some();
            // The resolved number, so `drive_session` starts its next session on the episode the correction names.
            np.episode = episode;
            np.queued = queued;
            np.counted_episode = counted_episode;
            match resolved {
                Some((mid, r)) => {
                    np.media_id = Some(mid);
                    np.matched_title = r.title;
                    np.progress = r.progress;
                    np.total_episodes = r.total;
                    np.duration_min = r.duration_min;
                    np.cover_url = r.cover_url;
                    np.list_status = r.status;
                }
                None => {
                    np.media_id = None;
                    np.matched_title = None;
                    np.progress = None;
                    np.total_episodes = None;
                    np.duration_min = None;
                    np.cover_url = None;
                    np.list_status = String::new();
                }
            }
        }
        guard.clone()
    };

    let _ = app.emit("now-playing", &patched);
    crate::discord::sync(app, patched.as_ref());
    crate::tray_set_now_playing(
        app,
        patched
            .as_ref()
            .map(|n| n.matched_title.as_deref().unwrap_or(&n.parsed_title)),
    );

    // The running session was started for the old match; dropping it makes the next tick build one for the new.
    let state = app.state::<ScrobbleSession>();
    let mut guard = state.0.guard();
    if guard.as_ref().zip(patched.as_ref()).is_some_and(|(s, np)| outlives_match(s, np)) {
        return;
    }
    *guard = None;
    emit_session(app, None);
}

/// Confirms or discards the pending update, for the `scrobble_now` / `scrobble_cancel` commands.
pub async fn confirm_pending(app: AppHandle, accept: bool) -> Result<(), String> {
    confirm_pending_impl(app, accept, None).await
}

/// The toast button's path: confirms only the session the toast was raised for, checked under the same lock.
#[cfg(any(windows, target_os = "linux"))]
pub async fn confirm_pending_for(
    app: AppHandle,
    media_id: i64,
    episode: u32,
) -> Result<(), String> {
    confirm_pending_impl(app, true, Some((media_id, episode))).await
}

async fn confirm_pending_impl(
    app: AppHandle,
    accept: bool,
    expect: Option<(i64, u32)>,
) -> Result<(), String> {
    let playing = app.state::<PlaybackState>().0.guard().clone();
    let data = {
        let state = app.state::<ScrobbleSession>();
        let mut guard = state.0.guard();
        let Some(session) = guard.as_mut() else {
            return Err("Nothing is currently playing".into());
        };
        if let Some((mid, ep)) = expect {
            if !applies_to(session, session.user_id, mid, ep) || session.phase != Phase::Pending {
                return Err("That update has moved on".into());
            }
        } else if !is_playing(session, playing.as_ref()) {
            // The card and the tray name another title by now, and a press there is about that one.
            return Err("That update has moved on".into());
        }
        if !accept {
            session.phase = Phase::Cancelled;
            emit_session(&app, Some(session));
            return Ok(());
        }
        // Nothing left to confirm; the tray item carries no `expect`, so a late press would run the update again.
        match &session.phase {
            Phase::Updated => return Err("That episode is already updated".into()),
            Phase::Updating => return Err("That update is already running".into()),
            _ => {}
        }
        // A block the user may not override stays blocked whatever asked; the card hides the button for these.
        if let Phase::Blocked(reason) = &session.phase {
            if !reason.forceable() {
                return Err(format!("Not updating: {reason}"));
            }
        }
        session.phase = Phase::Updating;
        let d = (
            session.media_id,
            session.media_type.clone(),
            session.episode,
            session.total,
            session.list_status.clone(),
            session.user_id,
        );
        emit_session(&app, Some(session));
        d
    };

    let result = perform_update(&app, data.5, data.0, &data.1, data.2, data.3, &data.4).await;
    let state = app.state::<ScrobbleSession>();
    let mut guard = state.0.guard();
    if let Some(session) = guard.as_mut() {
        if applies_to(session, data.5, data.0, data.2) {
            session.phase = match &result {
                Ok(Outcome::Landed) => Phase::Updated,
                Ok(Outcome::Queued) => Phase::Queued,
                Ok(Outcome::Refused(reason)) => Phase::Blocked(reason.clone()),
                Err(e) => Phase::Blocked(BlockReason::Failed { message: e.clone() }),
            };
            emit_session(&app, Some(session));
        }
    }
    // The caller only needs to know it did not fail; which way it succeeded is already on the card.
    result.map(|_| ())
}

/// Starts the detection and scrobble loop, supervised because its silent death is the least explicable.
pub fn spawn(app: AppHandle) {
    crate::logging::supervise("scrobbler", move || {
        let app = app.clone();
        async move {
        let mut last_raw: Option<(String, String)> = None;
        let mut last_basis: Option<Basis> = None;
        let mut last_list = crate::db::list_revision();
        let mut polls = 0u32;
        let mut polls_since = Instant::now();
        loop {
            // The poll cadence as it happened; a plain `debug`, since deduping a steady count would hide the measurement.
            polls += 1;
            if polls_since.elapsed() >= POLL_REPORT {
                crate::logging::debug(
                    "detect",
                    format!("{polls} polls in the last {} min", POLL_REPORT.as_secs() / 60),
                );
                polls = 0;
                polls_since = Instant::now();
            }
            let (media_detection, jellyfin, mpv, tracking_on, background_wanted) = {
                let db = app.state::<Db>();
                (
                    crate::commands::read_media_detection(&db),
                    crate::commands::jellyfin_config(&db),
                    crate::commands::mpv_ipc_config(&db),
                    crate::commands::read_scrobble_settings(&db).enabled,
                    crate::commands::read_jellyfin_background(&db),
                )
            };
            // The tick re-reads what it decides on: the service is wanted only while all three of these hold.
            assert_tracking_service(&app, tracking_on && jellyfin.is_some() && background_wanted);
            let heartbeat_cfg = jellyfin.clone();
            let mut sweep = detection::detect_playback(media_detection, jellyfin, mpv).await;
            // A chapter tab counts as nothing while an episode's session still waits out its pause grace.
            if sweep.found.is_none() && !sweep.chapter_tabs.is_empty() {
                let hold = holds_chapter_tabs(app.state::<ScrobbleSession>().0.guard().as_ref());
                crate::logging::debug_changed(
                    "detect",
                    "chapter_hold",
                    if hold { "chapter tabs wait for the episode's session" } else { "chapter tabs judged" },
                );
                if hold {
                    sweep.chapter_tabs.clear();
                }
            }
            // Announce this instance to the other Karasus, but only while it tracks a Jellyfin playback and would write.
            if let (Some(cfg), Some(p)) = (heartbeat_cfg.as_ref(), sweep.found.as_ref()) {
                if tracking_on && p.process.starts_with("jellyfin (") {
                    detection::jellyfin::heartbeat(cfg).await;
                }
            }
            let raw = sweep_key(&sweep);
            if REJUDGE.swap(false, std::sync::atomic::Ordering::Relaxed) {
                last_raw = None;
            }
            // Read before the match and handed on to the session, so a switch in between is seen on the next tick.
            let basis = Basis::read(&app.state::<Db>());
            if let Some(before) = last_basis.replace(basis).filter(|b| b.outdates(&basis)) {
                last_raw = None;
                let state = app.state::<ScrobbleSession>();
                let mut guard = state.0.guard();
                if guard.as_ref().is_some_and(|s| before.ends(&basis, s)) {
                    *guard = None;
                    emit_session(&app, None);
                }
            }

            // Patch the position every tick of the same title, or the deadline check judges the start position forever.
            if raw == last_raw {
                if let Some(p) = sweep.found.as_ref() {
                    let state = app.state::<PlaybackState>();
                    let mut guard = state.0.guard();
                    if let Some(np) = guard.as_mut() {
                        np.position_sec = p.position_sec;
                        np.duration_sec = p.duration_sec;
                        np.paused = p.paused;
                    }
                }
            }

            crate::commands::refresh_after_adds(&app);
            // The match and its progress come from the cached list, so a list that moved is read again while the title plays.
            let list = crate::db::list_revision();
            let list_moved = std::mem::replace(&mut last_list, list) != list;
            let relisted = list_moved && raw.is_some() && {
                let now = app.state::<PlaybackState>().0.guard().clone();
                may_rejudge(app.state::<ScrobbleSession>().0.guard().as_ref(), now.as_ref())
            };

            if raw != last_raw || relisted {
                // What detection saw, through `debug_changed`: two alternating sources would otherwise fire this every tick.
                if raw != last_raw {
                    crate::logging::debug_changed(
                        "detect",
                        "playback",
                        format!("playback changed: {last_raw:?} → {raw:?}"),
                    );
                }
                last_raw = raw;
                let now = {
                    let db = app.state::<Db>();
                    let rules = app.state::<Relations>();
                    let rules = rules.0.read_guard().clone();
                    now_from(&db, &rules, sweep)
                };
                *app.state::<PlaybackState>().0.guard() = now.clone();
                let _ = app.emit("now-playing", &now);
                crate::discord::sync(&app, now.as_ref());
                // The tray mirrors the same change: menu row + tooltip.
                crate::tray_set_now_playing(
                    &app,
                    now.as_ref()
                        .map(|n| n.matched_title.as_deref().unwrap_or(&n.parsed_title)),
                );
            }

            drive_session(&app, basis.user_id).await;
            // Every tick, not only on change: `sync` re-sends by fingerprint, which is how a restarted Discord gets a presence.
            crate::discord::sync_current(&app);
            tokio::time::sleep(poll_interval()).await;
        }
        }
    });
}

/// The entry and episode a session can be about; without an account there is no list a write could reach.
fn trackable(now: &NowPlaying, user_id: Option<i64>) -> Option<(i64, u32)> {
    user_id.and(now.media_id.zip(now.episode))
}

/// One tick of the scrobble state machine.
async fn drive_session(app: &AppHandle, user_id: Option<i64>) {
    let now_playing = app.state::<PlaybackState>().0.guard().clone();
    let settings = {
        let db = app.state::<Db>();
        let generic = now_playing.as_ref().is_some_and(|np| np.generic);
        cautious(crate::commands::read_scrobble_settings(&db), generic)
    };

    // Phase decision under the lock, the update itself afterwards; no await while holding the mutex.
    let update_data = {
        let state = app.state::<ScrobbleSession>();
        let mut guard = state.0.guard();

        match now_playing.and_then(|np| trackable(&np, user_id).map(|on| (np, on))) {
            Some((np, (mid, ep))) => {
                let is_same = guard
                    .as_ref()
                    .is_some_and(|s| applies_to(s, user_id, mid, ep));

                if !is_same {
                    // Start a new session
                    let threshold = threshold(&np, settings.delay_min);
                    let progress = np.standing();
                    let phase = block_reason(&np, ep, progress)
                        .map(Phase::Blocked)
                        .unwrap_or(Phase::Watching);
                    let armed_in = auto_arm(settings.enabled, settings.gap_auto, &phase, threshold);
                    let mut session = Session {
                        user_id,
                        media_id: mid,
                        media_type: np.media_type.clone(),
                        episode: ep,
                        total: np.total_episodes,
                        list_status: np.list_status.clone(),
                        started_ms: now_ms(),
                        update_at: armed_in.map(|d| Instant::now() + d),
                        update_at_epoch_ms: armed_in.map(epoch_ms_in),
                        armed_at_epoch_ms: armed_in.map(|_| epoch_ms_in(Duration::ZERO)),
                        phase,
                        began: Instant::now(),
                        missed_ticks: 0,
                        paused_at: np.paused.then(Instant::now),
                        asks: settings.confirm,
                        live: true,
                        clock: Clock::Wall,
                    };
                    session.follow_position(&np, settings.delay_min, epoch_ms_in(Duration::ZERO));
                    // The `Blocked` reasons are the most-asked "why didn't it scrobble", so they reach disk.
                    crate::logging::debug(
                        "scrobble",
                        format!(
                            "session #{mid} ep {ep} (progress {progress}) → {:?}, auto {}",
                            session.phase,
                            armed_in.is_some()
                        ),
                    );
                    emit_session(app, Some(&session));
                    *guard = Some(session);
                    None
                } else {
                    // Existing session: a source position beats the wall clock, but only while the auto-update is armed.
                    let session = guard.as_mut().unwrap();
                    // Playing again (or still), so the pause grace starts over.
                    session.missed_ticks = 0;
                    if session.hold_pause(np.paused, Instant::now()) {
                        emit_session(app, Some(session));
                    }
                    if session.follow_list(&np, &settings, Instant::now()) {
                        crate::logging::debug(
                            "scrobble",
                            format!("#{mid} ep {ep} judged again → {:?}", session.phase),
                        );
                        emit_session(app, Some(session));
                    }
                    // A changed setting reaches the card within a tick; otherwise the event goes out only on a phase change.
                    if session.asks != settings.confirm {
                        session.asks = settings.confirm;
                        emit_session(app, Some(session));
                    }
                    if session.follow_switches(&settings) {
                        emit_session(app, Some(session));
                    }
                    if session.follow_position(&np, settings.delay_min, epoch_ms_in(Duration::ZERO)) {
                        emit_session(app, Some(session));
                    }
                    // `enabled` is re-read here, not just at `auto_arm`, so switching tracking off disarms a waiting session.
                    let armed = armed_now(
                        settings.enabled,
                        settings.gap_auto,
                        &session.phase,
                        session.update_at.is_some(),
                    );
                    if !(armed && due_now(session, &np, settings.delay_min, Instant::now())) {
                        None
                    } else if let Some(target) = defer_for_peer(
                        &session.phase,
                        detection::jellyfin::peer_snapshot(detection::jellyfin::FRESH),
                    ) {
                        // Another Karasu goes first; wait, then come back as newly due, and the live check finds its write.
                        session.update_at = Some(Instant::now() + YIELD_GRACE);
                        session.update_at_epoch_ms = Some(epoch_ms_in(YIELD_GRACE));
                        session.armed_at_epoch_ms = Some(epoch_ms_in(Duration::ZERO));
                        crate::logging::debug(
                            "scrobble",
                            format!(
                                "#{} ep {} due, yielding to Karasu on {} for {} s",
                                session.media_id,
                                session.episode,
                                target.device,
                                YIELD_GRACE.as_secs()
                            ),
                        );
                        session.phase = Phase::Yielding(target);
                        emit_session(app, Some(session));
                        None
                    } else if settings.confirm {
                        session.phase = Phase::Pending;
                        crate::logging::debug(
                            "scrobble",
                            format!(
                                "#{} ep {} due, waiting for confirmation",
                                session.media_id, session.episode
                            ),
                        );
                        emit_session(app, Some(session));
                        // The window may be hidden in the tray, so the ask also goes to the desk; fires once per session.
                        let lang = crate::i18n::lang(&app.state::<Db>());
                        let body = crate::i18n::text(
                            lang,
                            if session.media_type == "MANGA" {
                                crate::i18n::Msg::ConfirmChapter { chapter: session.episode }
                            } else {
                                crate::i18n::Msg::ConfirmEpisode { episode: session.episode }
                            },
                        );
                        crate::alerts::notify::notify_scrobble_confirm(
                            app,
                            np.matched_title.as_deref().unwrap_or(&np.parsed_title),
                            &body,
                            session.media_id,
                            session.episode,
                        );
                        None
                    } else {
                        session.phase = Phase::Updating;
                        crate::logging::debug(
                            "scrobble",
                            format!(
                                "#{} ep {} due, updating",
                                session.media_id, session.episode
                            ),
                        );
                        emit_session(app, Some(session));
                        Some((
                            session.media_id,
                            session.media_type.clone(),
                            session.episode,
                            session.total,
                            session.list_status.clone(),
                            session.user_id,
                        ))
                    }
                }
            }
            None => {
                // Nothing detected is a pause as often as a stop, so the session is held, deadline intact, until the grace runs out.
                if let Some(session) = guard.as_mut() {
                    session.missed_ticks = session.missed_ticks.saturating_add(1);
                    if grace_spent(session.missed_ticks) {
                        *guard = None;
                        emit_session(app, None);
                    }
                }
                None
            }
        }
    };

    if let Some((mid, mtype, ep, total, status, user_id)) = update_data {
        // Spawned, not awaited, because the write can take minutes; safe because no phase with a write in flight may arm.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let result = perform_update(&app, user_id, mid, &mtype, ep, total, &status).await;
            let state = app.state::<ScrobbleSession>();
            let mut guard = state.0.guard();
            if let Some(session) = guard.as_mut() {
                if applies_to(session, user_id, mid, ep) {
                    session.phase = match result {
                        Ok(Outcome::Landed) => Phase::Updated,
                        Ok(Outcome::Queued) => Phase::Queued,
                        Ok(Outcome::Refused(reason)) => Phase::Blocked(reason),
                        Err(e) => Phase::Blocked(BlockReason::Failed { message: e }),
                    };
                    emit_session(&app, Some(session));
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{
        applies_to, Basis, armed_now, auto_arm, block_reason, build_now_playing, due_now, cached_user_id,
        candidates_from_cache, cautious, defer_for_peer, detection_override, generic_refusal,
        grace_spent, holds_chapter_tabs, is_corrected_by, is_playing, match_pool, may_rejudge, now_from, outlives_match, position_due, resolve_match, respelled, scrobble_event,
        season_key,
        service_transition, shift_episode, sweep_key, threshold, trackable, Clock, would_regress, BlockReason, Db,
        NowPlaying,
        Phase, Session, YieldTarget, DEFAULT_THRESHOLD, EMPTY_TICK_GRACE, GAP_GRACE,
        HIDDEN_POLL_INTERVAL, MANGA_THRESHOLD, POLL_INTERVAL, SERVICE_RETRY, YIELD_GRACE,
    };
    use crate::playback::relations::Rule;
    use crate::playback::detection::jellyfin::{Peer, PeerSnapshot, Platform, FRESH};
    use std::time::{Duration, Instant};

    fn now_playing(media_type: &str, duration_min: Option<u32>) -> NowPlaying {
        NowPlaying {
            process: "mpv".into(),
            streaming: false,
            media_type: media_type.into(),
            raw_title: String::new(),
            parsed_title: String::new(),
            season: None,
            episode: Some(1),
            counted_episode: Some(1),
            source_episode: Some(1),
            media_id: Some(1),
            matched_title: None,
            overridden: false,
            progress: Some(0),
            total_episodes: Some(12),
            episode_title: None,
            duration_min,
            cover_url: None,
            position_sec: None,
            duration_sec: None,
            queued: None,
            paused: false,
            list_status: "CURRENT".into(),
            generic: false,
        }
    }

    /// Proves a scrobble can only advance progress, never lower it.
    #[test]
    fn a_scrobble_can_only_ever_move_progress_forward() {
        let total = Some(40);
        assert!(would_regress(1, Some(27), total, "CURRENT"));
        assert!(would_regress(27, Some(27), total, "CURRENT"), "the same episode is not progress");
        assert!(!would_regress(28, Some(27), total, "CURRENT"));
        // Forcing over a gap is still allowed: it moves forward.
        assert!(!would_regress(31, Some(27), total, "CURRENT"));
        // Nothing cached to compare against: not our call to refuse.
        assert!(!would_regress(1, None, total, "CURRENT"));
    }

    /// Proves a rewatch is counted from its first episode, and that looking back during it lowers nothing.
    #[test]
    fn a_rewatch_starts_over_once_and_then_only_moves_forward() {
        let rewatch = |progress| NowPlaying { progress: Some(progress), list_status: "REPEATING".into(), ..now_playing("ANIME", None) };
        let block = |np: &NowPlaying, episode| block_reason(np, episode, np.standing());
        // AniList keeps the last run's 12 of 12 until the first save.
        assert_eq!(block(&rewatch(12), 1), None);
        assert!(!would_regress(1, Some(12), Some(12), "REPEATING"));
        assert_eq!(block(&rewatch(12), 5), Some(BlockReason::EpisodeGap { episode: 5, progress: 0 }));
        // Under way it is an ordinary run.
        assert_eq!(block(&rewatch(5), 6), None);
        assert_eq!(block(&rewatch(5), 3), Some(BlockReason::AlreadyWatched { episode: 3, progress: 5 }));
        assert!(would_regress(3, Some(5), Some(12), "REPEATING"));
        // A save still waiting is this run's own, so the next episode follows it.
        let waiting = NowPlaying { queued: Some(1), ..rewatch(12) };
        assert_eq!(block(&waiting, 1), Some(BlockReason::AlreadyWatched { episode: 1, progress: 1 }));
        assert_eq!(block(&waiting, 2), None);
        // A finished title that is not being rewatched stays finished.
        let done = NowPlaying { list_status: "COMPLETED".into(), ..rewatch(12) };
        assert_eq!(block(&done, 1), Some(BlockReason::AlreadyWatched { episode: 1, progress: 12 }));
        // Without a known end nothing says the last run is over.
        assert!(would_regress(1, Some(27), None, "REPEATING"));
    }

    /// Proves `forceable` is one function, so the card's button and the command cannot disagree.
    #[test]
    fn only_a_forward_force_or_a_retry_is_offered() {
        assert!(!BlockReason::AlreadyWatched { episode: 1, progress: 27 }.forceable());
        assert!(BlockReason::EpisodeGap { episode: 9, progress: 2 }.forceable());
        assert!(BlockReason::Failed { message: "timeout".into() }.forceable());
    }

    #[test]
    fn the_block_decision_names_which_way_it_went_wrong() {
        let np = now_playing("ANIME", None);
        assert!(matches!(
            block_reason(&np, 1, 27),
            Some(BlockReason::AlreadyWatched { episode: 1, progress: 27 })
        ));
        assert!(matches!(
            block_reason(&np, 9, 2),
            Some(BlockReason::EpisodeGap { .. })
        ));
        // The ordinary case: the very next episode.
        assert!(block_reason(&np, 3, 2).is_none());
    }

    /// An episode past the entry's end belongs to another entry, so nothing may write it here, gap setting included.
    #[test]
    fn an_episode_past_the_end_is_never_written() {
        let np = now_playing("ANIME", None);
        for (episode, progress) in [(13, 12), (20, 12), (13, 4)] {
            let reason = block_reason(&np, episode, progress).expect("blocked");
            assert!(!reason.forceable(), "{episode} over {progress}: {reason:?}");
            assert_eq!(auto_arm(true, true, &Phase::Blocked(reason), GAP_GRACE), None);
        }
        assert!(block_reason(&np, 12, 11).is_none(), "the last episode is still written");
        let open = NowPlaying { total_episodes: None, ..now_playing("ANIME", None) };
        assert!(block_reason(&open, 13, 12).is_none(), "an entry without a known end has none to pass");
        let zero = NowPlaying { total_episodes: Some(0), ..now_playing("ANIME", None) };
        assert!(block_reason(&zero, 13, 12).is_none());
    }

    /// Proves the gap grace is opt-in, never under `GAP_GRACE`, never earlier than the threshold, and unique to gaps.
    #[test]
    fn a_gap_block_arms_only_when_opted_in_and_never_under_five_minutes() {
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 9, progress: 2 });
        let short = Duration::from_secs(60);
        let long = Duration::from_secs(20 * 60);

        assert_eq!(auto_arm(true, true, &Phase::Watching, short), Some(short));
        assert_eq!(auto_arm(true, true, &gap, short), Some(GAP_GRACE));
        assert_eq!(auto_arm(true, true, &gap, long), Some(long));
        assert_eq!(auto_arm(true, false, &gap, short), None, "opt-in only");
        assert_eq!(auto_arm(false, true, &gap, short), None, "scrobbling off");
        assert_eq!(
            auto_arm(
                true,
                true,
                &Phase::Blocked(BlockReason::AlreadyWatched { episode: 1, progress: 5 }),
                short,
            ),
            None,
            "a backwards write earns no timer"
        );
        assert_eq!(
            auto_arm(
                true,
                true,
                &Phase::Blocked(BlockReason::UnknownSeason { season: 2 }),
                short,
            ),
            None,
            "an unplaced season earns no timer"
        );
    }

    /// Proves an unusable season is reported as the cause, ahead of the "already watched" it also looks like.
    #[test]
    fn a_season_the_matcher_could_not_use_blocks_before_anything_else() {
        let mut np = now_playing("ANIME", None);
        np.parsed_title = "Beyblade: Metal Fusion".into();
        np.season = Some(2);

        assert!(matches!(
            block_reason(&np, 1, 27),
            Some(BlockReason::UnknownSeason { season: 2 })
        ));
        // Not forceable: scrobbling would write to the wrong entry.
        assert!(!BlockReason::UnknownSeason { season: 2 }.forceable());

        // Corrected once, it never asks again.
        np.overridden = true;
        assert!(matches!(
            block_reason(&np, 1, 27),
            Some(BlockReason::AlreadyWatched { .. })
        ));
    }

    /// Proves the offset lets a correction name an episode, for a server that splits one entry into cours.
    #[test]
    fn an_offset_moves_the_episode_and_never_below_one() {
        // Jellyfin S2E1 of a 2-cour entry is episode 13.
        assert_eq!(shift_episode(1, 12), 13);
        assert_eq!(shift_episode(11, 12), 23);
        // A source numbering *ahead* of AniList is the same tool, negated.
        assert_eq!(shift_episode(27, -26), 1);
        // Nonsense cannot produce episode 0, which is not a thing to write.
        assert_eq!(shift_episode(1, -5), 1);
        assert_eq!(shift_episode(1, 0), 1);
    }

    /// Proves a season spelled in the title was matched with it and is not blocked.
    #[test]
    fn a_season_spelled_in_the_title_is_left_alone() {
        let mut np = now_playing("ANIME", None);
        np.parsed_title = "Kusuriya no Hitorigoto 2nd Season".into();
        np.season = Some(2);
        assert!(block_reason(&np, 3, 2).is_none());

        // And season one is never ambiguous: there is nothing to place.
        np.parsed_title = "Frieren".into();
        np.season = Some(1);
        assert!(block_reason(&np, 3, 2).is_none());
    }

    /// The position crosses at exactly two thirds, not a second before.
    #[test]
    fn a_position_is_due_at_two_thirds_of_the_file() {
        // 24 min file: 1440 s, two thirds is 960.
        assert_eq!(position_due(Some(959), Some(1440), None, 0), Some(false));
        assert_eq!(position_due(Some(960), Some(1440), None, 0), Some(true));
    }

    /// The file's own duration beats the entry's rounded minutes.
    #[test]
    fn the_sources_duration_beats_the_entries_minutes() {
        // The entry's minutes say not yet but the file's own duration says due, and the file's truth wins.
        assert_eq!(position_due(Some(810), Some(1200), Some(24), 0), Some(true));
        // Without the source duration the entry's minutes decide.
        assert_eq!(position_due(Some(810), None, Some(24), 0), Some(false));
    }

    /// Proves an explicit delay is never reinterpreted by a position, and no data means no verdict.
    #[test]
    fn a_position_stands_down_for_an_explicit_delay_or_missing_data() {
        assert_eq!(position_due(Some(2000), Some(1440), None, 3), None);
        assert_eq!(position_due(None, Some(1440), Some(24), 0), None);
        assert_eq!(position_due(Some(900), None, None, 0), None);
        assert_eq!(position_due(Some(900), Some(0), None, 0), None);
    }

    /// An explicit delay setting wins over everything the entry knows.
    #[test]
    fn the_configured_delay_beats_the_episode_length() {
        assert_eq!(
            threshold(&now_playing("ANIME", Some(24)), 3),
            Duration::from_secs(180)
        );
    }

    /// Two thirds of the episode, from the length matching already found.
    #[test]
    fn a_known_episode_length_gives_two_thirds_of_it() {
        assert_eq!(
            threshold(&now_playing("ANIME", Some(24)), 0),
            Duration::from_secs(24 * 60 * 2 / 3)
        );
    }

    #[test]
    fn an_unknown_episode_length_falls_back() {
        assert_eq!(threshold(&now_playing("ANIME", None), 0), DEFAULT_THRESHOLD);
    }

    /// Reading is faster, and chapters carry no duration to reason from.
    #[test]
    fn manga_uses_its_own_threshold() {
        assert_eq!(threshold(&now_playing("MANGA", None), 0), MANGA_THRESHOLD);
    }

    fn session(media_id: i64, episode: u32) -> Session {
        Session {
            user_id: Some(1),
            media_id,
            media_type: "ANIME".into(),
            episode,
            total: Some(12),
            list_status: "CURRENT".into(),
            started_ms: 0,
            update_at: None,
            update_at_epoch_ms: None,
            armed_at_epoch_ms: None,
            phase: Phase::Watching,
            began: Instant::now(),
            missed_ticks: 0,
            paused_at: None,
            asks: false,
            live: true,
            clock: Clock::Wall,
        }
    }

    /// A list that moved while the title plays lifts or raises a block, with the time already watched counted.
    #[test]
    fn a_running_session_follows_the_list() {
        let start = Instant::now();
        let at = |sec: u64| start + Duration::from_secs(sec);
        let settings = crate::commands::ScrobbleSettings { gap_auto: false, ..quiet_settings() };
        let np = |progress| NowPlaying { episode: Some(6), progress: Some(progress), ..now_playing("ANIME", Some(24)) };
        let gap = |progress| Phase::Blocked(BlockReason::EpisodeGap { episode: 6, progress });

        let mut s = Session { phase: gap(3), began: start, ..session(1, 6) };
        assert!(!s.follow_list(&np(3), &settings, at(100)), "nothing moved");
        assert!(s.follow_list(&np(4), &settings, at(200)));
        assert_eq!((s.phase.clone(), s.update_at), (gap(4), None), "still a gap, against the new count");
        assert!(s.follow_list(&np(5), &settings, at(300)));
        assert_eq!((s.phase.clone(), s.update_at), (Phase::Watching, Some(at(960))), "two thirds from the start");
        assert!(s.follow_list(&np(6), &settings, at(400)));
        assert_eq!((s.phase.clone(), s.update_at), (Phase::Blocked(BlockReason::AlreadyWatched { episode: 6, progress: 6 }), None));
        assert!(!s.follow_list(&np(5), &settings, at(500)), "a count taken back by hand asks for no write");

        let mut late = Session { phase: gap(4), began: start, ..session(1, 6) };
        assert!(late.follow_list(&np(5), &settings, at(1200)));
        assert!(due_now(&late, &np(5), 0, at(1200)), "watched long enough before the list caught up");
    }

    /// A rewatch started while its first episode already plays counts that episode, and only the start of one does.
    #[test]
    fn a_rewatch_started_mid_episode_counts_it() {
        let start = Instant::now();
        let at = |sec: u64| start + Duration::from_secs(sec);
        let np = |status: &str, progress| NowPlaying {
            episode: Some(1),
            progress: Some(progress),
            total_episodes: Some(12),
            list_status: status.into(),
            ..now_playing("ANIME", Some(24))
        };
        let watched = |progress| Phase::Blocked(BlockReason::AlreadyWatched { episode: 1, progress });
        let mut s = Session { phase: watched(12), list_status: "COMPLETED".into(), began: start, ..session(1, 1) };
        let settings = quiet_settings();
        assert!(!s.follow_list(&np("COMPLETED", 0), &settings, at(60)), "a count taken back is no rewatch");
        assert!(s.follow_list(&np("REPEATING", 0), &settings, at(120)));
        assert_eq!((s.phase.clone(), s.update_at), (Phase::Watching, Some(at(960))), "two thirds from the start");
        assert!(s.follow_list(&np("REPEATING", 1), &settings, at(200)));
        assert!(!s.follow_list(&np("REPEATING", 0), &settings, at(300)), "a count taken back during the rewatch");
        assert_eq!(s.phase, watched(1));
    }

    /// Whatever has written, asked or been skipped stays as it is, and so does the match it belongs to.
    #[test]
    fn a_settled_session_does_not_follow_the_list() {
        let np = |progress| NowPlaying { progress: Some(progress), ..now_playing("ANIME", Some(24)) };
        let failed = Phase::Blocked(BlockReason::Failed { message: "timeout".into() });
        for phase in [Phase::Pending, Phase::Updating, Phase::Updated, Phase::Queued, Phase::Cancelled, failed.clone()] {
            let mut s = Session { phase: phase.clone(), ..session(1, 1) };
            assert!(!s.follow_list(&np(0), &quiet_settings(), Instant::now()));
            assert_eq!((s.phase.clone(), s.update_at), (phase.clone(), None));
            assert_eq!(may_rejudge(Some(&s), Some(&np(0))), phase == failed, "{phase:?}");
        }
        assert!(may_rejudge(None, Some(&np(0))));
        assert!(may_rejudge(Some(&session(1, 1)), Some(&np(0))));
        let before = Session { phase: Phase::Updated, ..session(1, 12) };
        assert!(may_rejudge(Some(&before), Some(&np(0))), "the last episode's result does not hold this one");
        let unmatched = NowPlaying { media_id: None, ..np(0) };
        assert!(may_rejudge(Some(&before), Some(&unmatched)), "a title added while it plays is looked up again");
    }

    /// A pause the source reports stops the wait: nothing is due during it, and the time away does not count after it.
    #[test]
    fn a_reported_pause_stops_the_wait() {
        let start = Instant::now();
        let at = |sec: u64| start + Duration::from_secs(sec);
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 9, progress: 2 });
        for phase in [Phase::Watching, gap] {
            let mut s = Session {
                phase,
                update_at: Some(at(600)),
                update_at_epoch_ms: Some(600_000),
                armed_at_epoch_ms: Some(0),
                ..session(1, 9)
            };
            let mut np = NowPlaying { position_sec: Some(60), ..now_playing("ANIME", Some(24)) };
            assert!(!s.hold_pause(np.paused, at(55)));

            np.paused = true;
            assert!(s.hold_pause(np.paused, at(60)), "the card hears of the pause");
                        assert_eq!(scrobble_event(Some(&s)).update_at_ms, None, "and shows no countdown over it");
            assert!(!s.hold_pause(np.paused, at(700)), "once, not every tick");
            assert!(!due_now(&s, &np, 10, at(700)), "{:?} came due while paused", s.phase);

            np.paused = false;
            assert!(s.hold_pause(np.paused, at(960)));
            assert!(!due_now(&s, &np, 10, at(960)), "fifteen minutes away are not fifteen watched");
            assert!(!due_now(&s, &np, 10, at(1499)));
            assert!(due_now(&s, &np, 10, at(1500)), "nine minutes were still left");
            assert_eq!(scrobble_event(Some(&s)).update_at_ms, Some(1_500_000));
        }
    }

    /// A pause past two thirds of the file is still a watched episode, and a yield waits for the other device either way.
    #[test]
    fn a_pause_holds_neither_a_watched_position_nor_a_yield() {
        let start = Instant::now();
        let np = NowPlaying { paused: true, position_sec: Some(1000), duration_sec: Some(1440), ..now_playing("ANIME", None) };
        let mut watched = Session { update_at: Some(start + Duration::from_secs(600)), ..session(1, 5) };
        watched.hold_pause(true, start);
        assert!(due_now(&watched, &np, 0, start));

        let mut yielding = Session { phase: Phase::Yielding(target()), update_at: Some(start), ..session(1, 5) };
        yielding.hold_pause(true, start);
        yielding.hold_pause(true, start + Duration::from_secs(5));
        assert!(due_now(&yielding, &np, 0, start + Duration::from_secs(5)));
    }

    /// Proves a pause does not end the session; on a media-session-only player a pause looks like a stop.
    #[test]
    fn a_pause_does_not_end_the_session() {
        assert!(!grace_spent(0), "the tick that just happened");
        assert!(!grace_spent(1));
        assert!(
            !grace_spent(EMPTY_TICK_GRACE),
            "still inside the grace at the boundary"
        );
        assert!(
            grace_spent(EMPTY_TICK_GRACE + 1),
            "a player closed for good does eventually let go"
        );
    }

    /// Proves the tick-count constant matches the duration it promises.
    #[test]
    fn the_grace_is_five_minutes_of_polls() {
        assert_eq!(EMPTY_TICK_GRACE * POLL_INTERVAL.as_secs() as u32, 300);
    }

    /// Proves switching automatic tracking off stops a write that is already waiting.
    #[test]
    fn switching_automatic_updates_off_disarms_a_waiting_session() {
        let watching = Phase::Watching;
        assert!(armed_now(true, false, &watching, true));
        assert!(
            !armed_now(false, false, &watching, true),
            "off means off, mid-episode included"
        );
        assert!(
            !armed_now(true, false, &watching, false),
            "nothing to disarm without a deadline"
        );
    }

    /// Proves a refusal is not a `Failed`, which is forceable and untranslatable.
    #[test]
    fn a_refused_write_is_not_offered_a_retry() {
        let refused = BlockReason::AlreadyWatched { episode: 5, progress: 24 };
        assert!(!refused.forceable(), "there is nothing a retry could change");
        let failed = BlockReason::Failed { message: "AniList said no".into() };
        assert!(failed.forceable(), "a server refusal is worth retrying");
    }

    /// No phase carrying a write in flight may arm; that is what makes spawning the write safe (`Yielding` waits before it).
    #[test]
    fn no_phase_with_a_write_in_flight_can_arm() {
        for phase in [Phase::Updating, Phase::Pending, Phase::Updated, Phase::Queued] {
            assert!(
                !armed_now(true, true, &phase, true),
                "{phase:?} must not arm while or after a write"
            );
        }
    }

    /// Proves the gap grace is opt-in at the due point too, and no other blocked phase arms.
    #[test]
    fn only_a_gap_block_arms_and_only_when_opted_in() {
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 9, progress: 5 });
        assert!(armed_now(true, true, &gap, true));
        assert!(!armed_now(true, false, &gap, true));
        let watched = Phase::Blocked(BlockReason::AlreadyWatched { episode: 3, progress: 12 });
        assert!(!armed_now(true, true, &watched, true));
    }

    /// A button without a title of its own acts on what is on screen, never on the session held behind it.
    #[test]
    fn a_held_session_is_not_the_one_on_screen() {
        let held = session(1, 5);
        let on_screen = |media_id, episode| NowPlaying { media_id, episode, ..now_playing("ANIME", None) };
        assert!(is_playing(&held, Some(&on_screen(Some(1), Some(5)))));
        assert!(is_playing(&held, None), "a pause that reports nothing keeps its session");
        assert!(!is_playing(&held, Some(&on_screen(None, Some(5)))), "a file nothing matched");
        assert!(!is_playing(&held, Some(&on_screen(Some(1), None))), "the same entry without an episode");
        assert!(!is_playing(&held, Some(&on_screen(Some(1), Some(6)))));
    }

    /// A correction names an entry without an account too, and a session for it could only end in a failed write.
    #[test]
    fn nothing_is_tracked_without_an_account() {
        let corrected = NowPlaying { overridden: true, progress: None, ..now_playing("ANIME", None) };
        assert_eq!(trackable(&corrected, None), None);
        assert_eq!(trackable(&corrected, Some(1)), Some((1, 1)), "off the list, but there is one to add it to");
        assert_eq!(trackable(&NowPlaying { media_id: None, ..corrected.clone() }, Some(1)), None);
        assert_eq!(trackable(&NowPlaying { episode: None, ..corrected }, Some(1)), None);
    }

    /// The Settings list holds corrections of every title, and removing one of those must leave what plays alone.
    #[test]
    fn a_correction_of_another_title_leaves_the_session_alone() {
        let np = NowPlaying { parsed_title: "Example Show".into(), season: Some(2), ..now_playing("ANIME", None) };
        assert!(is_corrected_by(&np, "Example Show", Some(2), "ANIME"));
        assert!(!is_corrected_by(&np, "Another Show", Some(2), "ANIME"));
        assert!(!is_corrected_by(&np, "Example Show", None, "ANIME"));
        assert!(!is_corrected_by(&np, "Example Show", Some(2), "MANGA"));
    }

    /// A skipped or written episode stays so when the new match is the same one; anything else is judged afresh.
    #[test]
    fn a_settled_episode_outlives_a_match_that_changed_nothing() {
        let np = |media_id, episode| NowPlaying { media_id: Some(media_id), episode: Some(episode), ..now_playing("ANIME", None) };
        let of = |phase| Session { phase, ..session(1, 5) };
        for phase in [Phase::Cancelled, Phase::Pending, Phase::Updating, Phase::Updated, Phase::Queued] {
            assert!(outlives_match(&of(phase.clone()), &np(1, 5)), "{phase:?}");
            assert!(!outlives_match(&of(phase.clone()), &np(2, 5)), "{phase:?} of another entry");
            assert!(!outlives_match(&of(phase), &np(1, 6)));
        }
        let season = Phase::Blocked(BlockReason::UnknownSeason { season: 2 });
        assert!(!outlives_match(&of(season), &np(1, 5)), "naming the entry is what lifts this block");
        let unplaced = NowPlaying { season: Some(2), ..np(1, 5) };
        assert!(!outlives_match(&of(Phase::Cancelled), &unplaced), "without its correction the season is open again");
    }

    /// The deadline outlives its switch, so the card is told when nothing will come of it, and when something will again.
    #[test]
    fn a_wait_that_is_switched_off_is_not_counted_down() {
        let on = quiet_settings();
        let off = crate::commands::ScrobbleSettings { enabled: false, ..quiet_settings() };
        let no_gap = crate::commands::ScrobbleSettings { gap_auto: false, ..quiet_settings() };
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 5, progress: 1 });
        for (phase, setting) in [(Phase::Watching, &off), (gap, &off), (Phase::Blocked(BlockReason::EpisodeGap { episode: 5, progress: 1 }), &no_gap)] {
            let mut s = Session {
                phase,
                update_at: Some(Instant::now()),
                update_at_epoch_ms: Some(9),
                armed_at_epoch_ms: Some(1),
                ..session(1, 5)
            };
            assert!(!s.follow_switches(&on), "nothing was switched");
            assert_eq!(scrobble_event(Some(&s)).update_at_ms, Some(9));
            assert!(s.follow_switches(setting), "{:?}", s.phase);
            let told = scrobble_event(Some(&s));
            assert_eq!((told.update_at_ms, told.armed_at_ms), (None, None));
            assert!(s.follow_switches(&on));
            assert_eq!(scrobble_event(Some(&s)).update_at_ms, Some(9), "switched on again, the wait goes on");
        }
    }

    /// A yield promises a write of its own at its end, which tracking switched off takes back.
    #[test]
    fn a_yield_that_is_switched_off_waits_for_nobody() {
        let mut s = Session { phase: Phase::Yielding(target()), update_at: Some(Instant::now()), ..session(1, 5) };
        assert_eq!(scrobble_event(Some(&s)).phase, "yielding");
        s.follow_switches(&crate::commands::ScrobbleSettings { enabled: false, ..quiet_settings() });
        let told = scrobble_event(Some(&s));
        assert_eq!((told.phase.as_str(), told.yielding_to), ("watching", None));
    }

    /// A phase that waits for nothing has no countdown to take back, so a switch says nothing new about it.
    #[test]
    fn a_switch_changes_nothing_for_a_settled_session() {
        let off = crate::commands::ScrobbleSettings { enabled: false, ..quiet_settings() };
        for phase in [Phase::Pending, Phase::Updating, Phase::Updated, Phase::Queued, Phase::Cancelled] {
            assert!(!Session { phase, ..session(1, 5) }.follow_switches(&off));
        }
    }

    /// The card counts to the second the write comes at, which a source with a position decides, not the wall clock.
    #[test]
    fn the_countdown_follows_the_position_that_decides() {
        // A 24 minute file is due at 960 s; the session itself began when Karasu saw it, ten minutes in.
        let at = |sec| NowPlaying { position_sec: Some(sec), duration_sec: Some(1440), ..now_playing("ANIME", Some(24)) };
        let shown = |s: &Session| (scrobble_event(Some(s)).armed_at_ms, scrobble_event(Some(s)).update_at_ms);
        let start = 10_000_000;
        let mut s = Session {
            update_at: Some(Instant::now()),
            update_at_epoch_ms: Some(start + 960_000),
            armed_at_epoch_ms: Some(start),
            ..session(1, 5)
        };
        assert!(s.follow_position(&at(600), 0, start));
        assert_eq!(shown(&s), (Some(start - 600_000), Some(start + 360_000)));

        assert!(!s.follow_position(&at(605), 0, start + 5_000), "playing on moves nothing");
        assert!(!s.follow_position(&at(605), 0, start + 15_000), "nor does a report a few seconds old");
        assert!(s.follow_position(&at(900), 0, start + 20_000), "a seek does");
        assert_eq!(shown(&s).1, Some(start + 80_000));

        let paused = NowPlaying { paused: true, ..at(900) };
        assert!(s.follow_position(&paused, 0, start + 25_000));
        assert_eq!(shown(&s), (None, None), "a pause stands still");
        assert!(!s.follow_position(&paused, 0, start + 30_000));
        assert!(s.follow_position(&at(900), 0, start + 60_000));
        assert_eq!(shown(&s).1, Some(start + 120_000));

        assert!(s.follow_position(&at(900), 20, start + 60_000), "a set delay runs on the wall clock");
        assert_eq!(shown(&s), (Some(start), Some(start + 960_000)));
    }

    /// A yield and a gap block wait on the wall clock whatever the position says, and so does their countdown.
    #[test]
    fn only_a_watching_session_counts_by_position() {
        let position = Clock::Position { armed_ms: 1, due_ms: 2 };
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 5, progress: 1 });
        for phase in [Phase::Yielding(target()), gap] {
            let s = Session { phase, clock: position, update_at_epoch_ms: Some(9), armed_at_epoch_ms: Some(8), ..session(1, 5) };
            assert_eq!(scrobble_event(Some(&s)).update_at_ms, Some(9));
        }
    }

    #[test]
    fn the_result_applies_to_the_session_it_was_started_for() {
        assert!(applies_to(&session(1, 5), Some(1), 1, 5));
    }

    /// Proves a newer episode swapped in mid-request does not take the result, or it could never be scrobbled.
    #[test]
    fn a_newer_episode_of_the_same_media_does_not_take_the_result() {
        assert!(!applies_to(&session(1, 6), Some(1), 1, 5));
    }

    /// Switching to a different series entirely is the same hazard.
    #[test]
    fn a_different_media_does_not_take_the_result() {
        assert!(!applies_to(&session(2, 5), Some(1), 1, 5));
    }

    /// The same episode under another account is another session, so one account's write never reads as the other's.
    #[test]
    fn a_result_never_crosses_to_another_account() {
        assert!(!applies_to(&session(1, 5), Some(2), 1, 5));
        assert!(!applies_to(&session(1, 5), None, 1, 5));
    }

    /// A sign-out, a switch and a sign-in each end the session matched before and have what plays matched again.
    #[test]
    fn a_change_of_account_ends_the_session_and_matches_again() {
        let db = crate::db::tests::mem_db();
        let signed_out = Basis::read(&db);
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        db.cache_list(1, "ANIME", "[]").unwrap();
        let first = Basis::read(&db);
        db.kv_set("anilist_viewer", r#"{"id":2}"#).unwrap();
        let second = Basis::read(&db);

        let playing = session(1, 5);
        assert!(first.outdates(&second) && first.ends(&second, &playing));
        assert!(first.outdates(&signed_out) && first.ends(&signed_out, &playing));
        assert!(signed_out.outdates(&first));
        assert!(!first.outdates(&first) && !first.ends(&first, &playing), "nothing changed, nothing ends");
    }

    /// Signing in comes before the list arrives, so what already plays is matched again once it has.
    #[test]
    fn the_first_list_of_an_account_matches_what_already_plays() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let before = Basis::read(&db);
        db.cache_list(1, "MANGA", "[]").unwrap();
        let manga = Basis::read(&db);
        assert!(before.outdates(&manga));
        assert!(!before.ends(&manga, &session(1, 5)), "the manga list says nothing about an anime session");
        db.cache_list(1, "ANIME", "[]").unwrap();
        let both = Basis::read(&db);
        assert!(manga.ends(&both, &session(1, 5)));
        assert!(!both.outdates(&manga), "a list that goes away changes no match");
    }

    // --- Yielding to another Karasu ------------------------------------------

    fn peer(id: &str, name: &str, platform: Platform, last_activity: Option<i64>) -> Peer {
        Peer {
            device_id: id.into(),
            device_name: name.into(),
            platform,
            last_activity,
        }
    }

    /// The phone's view: its own row stamped now, the desktop's a few seconds earlier.
    fn phone_sees_desktop() -> PeerSnapshot {
        PeerSnapshot {
            own: Some(peer("phone", "Pixel", Platform::Mobile, Some(1_000))),
            peers: vec![peer("pc", "KYU-PC", Platform::Desktop, Some(996))],
            taken: Instant::now(),
        }
    }

    fn target() -> YieldTarget {
        YieldTarget { platform: Platform::Desktop, device: "KYU-PC".into() }
    }

    /// Proves a yield stays armed and waits on the wall clock alone, like an armed gap block.
    #[test]
    fn a_yielding_session_stays_armed_and_waits_on_the_wall_clock() {
        assert!(armed_now(true, false, &Phase::Yielding(target()), true));
        assert!(!armed_now(false, false, &Phase::Yielding(target()), true), "off means off");
        assert!(!armed_now(true, false, &Phase::Yielding(target()), false));
    }

    /// Proves the phone yields once and then writes, or a present-but-silent desktop would hold it forever.
    #[test]
    fn a_session_yields_once_and_then_writes() {
        let first = defer_for_peer(&Phase::Watching, Some(phone_sees_desktop()));
        assert_eq!(first, Some(target()));
        assert_eq!(defer_for_peer(&Phase::Yielding(target()), Some(phone_sees_desktop())), None);
        // No snapshot, or no own row to judge freshness by: no yield.
        assert_eq!(defer_for_peer(&Phase::Watching, None), None);
        let mut blind = phone_sees_desktop();
        blind.own = None;
        assert_eq!(defer_for_peer(&Phase::Watching, Some(blind)), None);
        // The desktop never waits for the phone.
        let desktop_sees_phone = PeerSnapshot {
            own: Some(peer("pc", "KYU-PC", Platform::Desktop, Some(1_000))),
            peers: vec![peer("phone", "Pixel", Platform::Mobile, Some(1_000))],
            taken: Instant::now(),
        };
        assert_eq!(defer_for_peer(&Phase::Watching, Some(desktop_sees_phone)), None);
    }

    /// Proves the grace outlasts the freshness window, or a session could yield to the same peer again.
    #[test]
    fn the_yield_grace_outlives_the_freshness_window() {
        assert!(YIELD_GRACE > FRESH);
    }

    // --- The Android tracking service ----------------------------------------

    /// Proves a start is only asked for on screen, and after a refusal not again until `SERVICE_RETRY`.
    #[test]
    fn a_start_waits_for_the_foreground_and_backs_off_after_a_refusal() {
        let base = Instant::now();
        let now = base + 2 * SERVICE_RETRY;
        assert_eq!(service_transition(false, true, true, None, now), Some(true));
        assert_eq!(service_transition(false, true, false, None, now), None, "not from the background");
        let just_refused = Some(now - Duration::from_secs(10));
        assert_eq!(service_transition(false, true, true, just_refused, now), None);
        let long_ago = Some(now - SERVICE_RETRY);
        assert_eq!(service_transition(false, true, true, long_ago, now), Some(true));
        assert_eq!(service_transition(true, true, true, None, now), None, "already running");
    }

    #[test]
    fn a_stop_needs_nothing() {
        let now = Instant::now();
        assert_eq!(service_transition(true, false, false, Some(now), now), Some(false));
        assert_eq!(service_transition(false, false, true, None, now), None, "nothing to stop");
    }

    /// Proves the hidden poll is slower than the visible one and still inside the freshness window.
    #[test]
    fn the_hidden_poll_is_slower_than_the_visible_one_and_still_inside_fresh() {
        assert!(HIDDEN_POLL_INTERVAL > POLL_INTERVAL);
        assert!(HIDDEN_POLL_INTERVAL < FRESH);
    }

    /// Schema v12 keys a correction on `(title, season, media_type)` with `-1` for "no season"; found by cargo-mutants.
    #[test]
    fn a_correction_is_found_by_its_whole_key_and_nothing_less() {
        assert_eq!(season_key(None), -1);
        assert_eq!(season_key(Some(2)), 2);
        let db = crate::db::tests::mem_db();
        db.detection_override_set("Frieren", -1, "ANIME", 154587, "Sousou no Frieren", 0).unwrap();
        db.detection_override_set("Frieren", 2, "ANIME", 999, "Frieren S2", 12).unwrap();
        let hit = detection_override(&db, "Frieren", None, "ANIME").expect("the seasonless row");
        assert_eq!((hit.media_id, hit.episode_offset), (154587, 0));
        let s2 = detection_override(&db, "Frieren", Some(2), "ANIME").expect("the season-two row");
        assert_eq!((s2.media_id, s2.episode_offset), (999, 12));
        assert!(detection_override(&db, "Frieren", Some(3), "ANIME").is_none());
        assert!(detection_override(&db, "Frieren", None, "MANGA").is_none());
        assert!(detection_override(&db, "Frieren!", None, "ANIME").is_none());
    }

    /// The matcher's whole candidate set comes out of the SQLite list cache this way; nothing had pinned the shape.
    #[test]
    fn candidates_come_from_the_cached_list_of_the_cached_viewer_only() {
        let db = crate::db::tests::mem_db();
        assert_eq!(cached_user_id(&db), None);
        assert!(candidates_from_cache(&db, "ANIME").is_empty());
        db.kv_set("anilist_viewer", r#"{"id": 6421433, "name": "Kyusetzu"}"#).unwrap();
        assert_eq!(cached_user_id(&db), Some(6421433));
        let lists = serde_json::json!([
            { "isCustomList": true, "entries": [{ "mediaId": 1, "media": { "title": { "romaji": "Dup" } } }] },
            { "isCustomList": false, "entries": [
                { "mediaId": 1, "progress": 4, "status": "CURRENT", "media": {
                    "title": { "romaji": "Cowboy Bebop", "english": "Cowboy Bebop", "native": null },
                    "synonyms": ["Bebop"], "episodes": 26, "chapters": null, "duration": 24,
                    "coverImage": { "large": "https://img.example/bebop.jpg" } } },
                { "mediaId": 1, "progress": 9, "status": "CURRENT", "media": { "title": { "romaji": "Cowboy Bebop" } } },
                { "mediaId": 2, "progress": 0, "status": "PLANNING", "media": { "title": { "romaji": null } } }
            ] }
        ]);
        db.cache_list(6421433, "ANIME", &lists.to_string()).unwrap();
        let out = candidates_from_cache(&db, "ANIME");
        assert_eq!(out.len(), 1, "the custom-list copy, the duplicate and the titleless row all drop: {out:?}");
        let c = &out[0];
        assert_eq!(c.media_id, 1);
        assert_eq!(c.titles, vec!["Cowboy Bebop", "Cowboy Bebop", "Bebop"]);
        assert_eq!((c.episodes, c.duration_min, c.progress), (Some(26), Some(24), 4));
        assert_eq!(c.status, "CURRENT");
        assert_eq!(c.cover_url.as_deref(), Some("https://img.example/bebop.jpg"));
        assert!(candidates_from_cache(&db, "MANGA").is_empty(), "the other type has no cache");
    }

    /// An entry hidden from the status lists arrives in a custom list alone, and a status list's copy still wins.
    #[test]
    fn an_entry_only_a_custom_list_holds_is_a_candidate_too() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id": 6421433, "name": "Kyusetzu"}"#).unwrap();
        let row = |id: i64, progress: u32, title: &str| {
            serde_json::json!({ "mediaId": id, "progress": progress, "status": "CURRENT", "media": { "title": { "romaji": title } } })
        };
        let lists = serde_json::json!([
            { "isCustomList": true, "entries": [row(1, 2, "Stale Copy"), row(2, 7, "Hidden")] },
            { "isCustomList": true, "entries": [row(2, 7, "Hidden")] },
            { "isCustomList": false, "entries": [row(1, 4, "Cowboy Bebop")] }
        ]);
        db.cache_list(6421433, "ANIME", &lists.to_string()).unwrap();
        let found: Vec<_> = candidates_from_cache(&db, "ANIME").iter().map(|c| (c.media_id, c.progress)).collect();
        assert_eq!(found, [(1, 4), (2, 7)]);
    }

    /// The shown title follows the mirrored title language, while the matcher keeps its own romaji-first list.
    #[test]
    fn the_matched_title_follows_the_title_language() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id": 6421433, "name": "Kyusetzu"}"#).unwrap();
        let lists = serde_json::json!([{ "isCustomList": false, "entries": [
            { "mediaId": 154587, "progress": 3, "status": "CURRENT", "media": { "title": {
                "romaji": "Sousou no Frieren", "english": "Frieren: Beyond Journey's End", "native": "葬送のフリーレン" } } }
        ] }]);
        db.cache_list(6421433, "ANIME", &lists.to_string()).unwrap();
        let shown = |db: &Db| resolve_match(&candidates_from_cache(db, "ANIME"), 154587, None).title;

        assert_eq!(shown(&db).as_deref(), Some("Frieren: Beyond Journey's End"), "English is the default");
        db.kv_set(crate::titles::TITLE_LANGUAGE_KEY, "romaji").unwrap();
        assert_eq!(shown(&db).as_deref(), Some("Sousou no Frieren"));
        db.kv_set(crate::titles::TITLE_LANGUAGE_KEY, "native").unwrap();
        assert_eq!(shown(&db).as_deref(), Some("葬送のフリーレン"));
        assert_eq!(respelled(candidates_from_cache(&db, "ANIME"), 154587).as_deref(), Some("葬送のフリーレン"));
        assert_eq!(respelled(candidates_from_cache(&db, "ANIME"), 1), None, "an entry off the list keeps its label");

        let c = &candidates_from_cache(&db, "ANIME")[0];
        assert_eq!(c.titles, vec!["Sousou no Frieren", "Frieren: Beyond Journey's End", "葬送のフリーレン"]);
    }

    fn quiet_settings() -> crate::commands::ScrobbleSettings {
        crate::commands::ScrobbleSettings { enabled: true, confirm: false, delay_min: 0, gap_auto: true }
    }

    /// A tab on a site Karasu does not know asks whatever the settings say, and its gap block never lifts by itself.
    #[test]
    fn a_generic_detection_always_asks_and_never_lifts_a_gap_block() {
        let generic = cautious(quiet_settings(), true);
        assert!(generic.enabled && generic.confirm && !generic.gap_auto);
        let known = cautious(quiet_settings(), false);
        assert!(!known.confirm && known.gap_auto, "a known source keeps the user's settings");
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 46, progress: 44 });
        assert_eq!(auto_arm(generic.enabled, generic.gap_auto, &gap, GAP_GRACE), None);
        assert!(!armed_now(generic.enabled, generic.gap_auto, &gap, true));
    }

    /// The card hears that a session will ask, so its countdown never promises a write that waits for a click.
    #[test]
    fn a_session_that_will_ask_tells_the_card() {
        let asking = Session { asks: true, ..session(1, 5) };
        assert_eq!(serde_json::to_value(scrobble_event(Some(&asking))).unwrap()["asks"], true);
        assert!(!scrobble_event(Some(&session(1, 5))).asks, "a session that writes by itself says so");
        assert!(!scrobble_event(None).asks, "nothing asks while idle");
    }

    #[test]
    fn a_generic_chapter_is_taken_only_near_the_progress_of_a_manga_being_read() {
        assert_eq!(generic_refusal(true, Some(45), Some(44), Some(100)), None);
        assert_eq!(generic_refusal(true, Some(46), Some(44), None), None, "one skipped is still shown, as a gap");
        assert!(generic_refusal(true, Some(47), Some(44), None).is_some(), "a jump is not reading");
        assert!(generic_refusal(false, Some(45), None, None).is_some(), "nothing being read matched");
        assert!(generic_refusal(true, Some(101), Some(100), Some(100)).is_some(), "past the last chapter");
        assert!(generic_refusal(true, None, Some(44), None).is_some());
    }

    /// A manga list with one series being read at chapter 44 and one only planned.
    fn reading_db() -> Db {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id": 6421433, "name": "Kyusetzu"}"#).unwrap();
        let lists = serde_json::json!([{ "isCustomList": false, "entries": [
            { "mediaId": 1, "progress": 44, "status": "CURRENT", "media": {
                "title": { "romaji": "Kusuriya no Hitorigoto" }, "chapters": null } },
            { "mediaId": 2, "progress": 0, "status": "PLANNING", "media": {
                "title": { "romaji": "One Piece" }, "chapters": null } }
        ] }]);
        db.cache_list(6421433, "MANGA", &lists.to_string()).unwrap();
        db
    }

    fn chapter_tab(series: &str, chapter: u32) -> crate::playback::detection::Playback {
        let window = crate::playback::detection::WindowInfo {
            process: "firefox.exe".into(),
            title: format!("{series} - Ch. {chapter} - ExampleReader — Mozilla Firefox"),
        };
        crate::playback::detection::chapter_tabs(&[window]).into_iter().next().expect("a chapter tab")
    }

    #[test]
    fn a_chapter_tab_of_a_series_being_read_is_detected() {
        let np = build_now_playing(&reading_db(), &[], chapter_tab("Kusuriya no Hitorigoto", 45)).unwrap();
        assert_eq!((np.media_id, np.episode, np.progress), (Some(1), Some(45), Some(44)));
        assert_eq!(np.media_type, "MANGA");
        assert!(np.generic);
    }

    /// A rule belongs to the matched entry, so the number before it is what a correction to another entry counts from.
    #[test]
    fn a_redirect_keeps_the_number_it_started_from() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id": 1}"#).unwrap();
        let lists = serde_json::json!([{ "isCustomList": false, "entries": [
            { "mediaId": 1, "progress": 13, "status": "CURRENT", "media": { "title": { "romaji": "Example Show" }, "episodes": 13 } }
        ] }]);
        db.cache_list(1, "ANIME", &lists.to_string()).unwrap();
        let rules = [Rule { src_id: 1, src_start: 13, src_end: None, dst_id: 2, dst_start: 1 }];
        let playback = crate::playback::detection::Playback { manga: false, generic: false, parsed: None, media_title: "Example Show - 14".into(), ..chapter_tab("Example Show", 14) };
        let np = build_now_playing(&db, &rules, playback).unwrap();
        assert_eq!((np.media_id, np.episode), (Some(2), Some(2)));
        assert_eq!((np.counted_episode, np.source_episode), (Some(14), Some(14)));
    }

    #[test]
    fn a_chapter_page_of_an_unrelated_series_is_not() {
        let db = reading_db();
        assert_eq!(build_now_playing(&db, &[], chapter_tab("One Piece", 1)), None, "planned, not being read");
        assert_eq!(build_now_playing(&db, &[], chapter_tab("Berserk", 380)), None, "not on the list");
    }

    #[test]
    fn a_jump_past_the_next_chapters_is_not_detected() {
        let db = reading_db();
        assert_eq!(build_now_playing(&db, &[], chapter_tab("Kusuriya no Hitorigoto", 47)), None);
        assert!(build_now_playing(&db, &[], chapter_tab("Kusuriya no Hitorigoto", 46)).is_some());
    }

    /// Reading on while AniList is unreachable: each queued chapter counts, and AniList's own count stays as it was.
    #[test]
    fn a_queued_save_counts_as_progress_for_the_next_one() {
        let db = reading_db();
        let tab = |chapter| chapter_tab("Kusuriya no Hitorigoto", chapter);
        let block = |np: &NowPlaying| block_reason(np, np.episode.unwrap(), np.standing());
        for chapter in 45..=48 {
            let np = build_now_playing(&db, &[], tab(chapter)).expect("detected");
            assert_eq!(block(&np), None, "chapter {chapter}");
            assert_eq!(np.progress, Some(44), "a queued save is not AniList's answer");
            let save = serde_json::json!({ "mediaId": 1, "progress": chapter, "status": "CURRENT", "scoreFormat": "POINT_10" });
            crate::commands::queue_save(&db, 6421433, &save).unwrap();
            assert_eq!(db.queue_len(6421433), 1, "the later save takes the earlier one's place");
        }
        let again = build_now_playing(&db, &[], tab(47)).unwrap();
        assert!(matches!(block(&again), Some(BlockReason::AlreadyWatched { progress: 48, .. })));
    }

    #[test]
    fn a_correction_takes_a_chapter_tab_past_the_gates() {
        let db = reading_db();
        db.detection_override_set("One Piece", -1, "MANGA", 2, "One Piece", 0).unwrap();
        let np = build_now_playing(&db, &[], chapter_tab("One Piece", 1100)).unwrap();
        assert_eq!((np.media_id, np.overridden, np.generic), (Some(2), true, true));
    }

    #[test]
    fn an_unrelated_chapter_page_in_front_does_not_hide_one_being_read() {
        let sweep = crate::playback::detection::Sweep {
            found: None,
            chapter_tabs: vec![chapter_tab("Berserk", 380), chapter_tab("Kusuriya no Hitorigoto", 45)],
        };
        let key = sweep_key(&sweep).expect("chapter tabs are a key");
        assert!(key.1.contains("Berserk") && key.1.contains("Kusuriya"), "{key:?}");
        let np = now_from(&reading_db(), &[], sweep).expect("the one being read");
        assert_eq!((np.media_id, np.episode), (Some(1), Some(45)));
        assert_eq!(sweep_key(&crate::playback::detection::Sweep::default()), None);
    }

    /// Reading in another window waits until a paused episode's session is written, cancelled or past its grace.
    #[test]
    fn a_live_episode_session_holds_the_chapter_tabs() {
        assert!(holds_chapter_tabs(Some(&session(1, 5))));
        for phase in [Phase::Updated, Phase::Queued, Phase::Cancelled] {
            assert!(!holds_chapter_tabs(Some(&Session { phase, ..session(1, 5) })));
        }
        let watched = Phase::Blocked(BlockReason::AlreadyWatched { episode: 5, progress: 7 });
        assert!(!holds_chapter_tabs(Some(&Session { phase: watched, ..session(1, 5) })));
        let gap = Phase::Blocked(BlockReason::EpisodeGap { episode: 9, progress: 7 });
        assert!(holds_chapter_tabs(Some(&Session { phase: gap, ..session(1, 9) })));
        let reading = Session { media_type: "MANGA".into(), ..session(1, 45) };
        assert!(!holds_chapter_tabs(Some(&reading)), "a chapter does not hold the next chapter");
        assert!(!holds_chapter_tabs(None));
    }

    /// AniList keeps some parts and seasons as entries of their own, so the marker in the tab must pick the right one.
    #[test]
    fn a_part_or_season_in_the_tab_picks_its_own_entry() {
        let entry = |id: i64, part: u32, progress: u32| {
            serde_json::json!({ "mediaId": id, "progress": progress, "status": "CURRENT", "media": {
                "title": { "romaji": "Honzuki no Gekokujou", "english": "Ascendance of a Bookworm" },
                "synonyms": [format!("Ascendance of a Bookworm Part {part}")], "chapters": null } })
        };
        for order in [[entry(3, 3, 44), entry(4, 4, 30)], [entry(4, 4, 30), entry(3, 3, 44)]] {
            let db = crate::db::tests::mem_db();
            db.kv_set("anilist_viewer", r#"{"id": 6421433, "name": "Kyusetzu"}"#).unwrap();
            let lists = serde_json::json!([{ "isCustomList": false, "entries": order }]);
            db.cache_list(6421433, "MANGA", &lists.to_string()).unwrap();
            let part3 = build_now_playing(&db, &[], chapter_tab("Ascendance of a Bookworm Part 3", 45)).unwrap();
            assert_eq!(part3.media_id, Some(3));
            let part4 = build_now_playing(&db, &[], chapter_tab("Ascendance of a Bookworm Part 4", 31)).unwrap();
            assert_eq!(part4.media_id, Some(4));
        }
        // A season the list keeps in one entry still finds it, and the season it names does not block the session.
        let np = build_now_playing(&reading_db(), &[], chapter_tab("Kusuriya no Hitorigoto Season 2", 45)).unwrap();
        assert_eq!((np.media_id, np.season), (Some(1), Some(2)));
        assert_eq!(block_reason(&np, 45, 44), None);
    }

    /// A label in front of the chapter word lands in the guess; only the matched entry can say it is no part of a name.
    #[test]
    fn a_label_the_entry_does_not_carry_is_no_series() {
        let db = reading_db();
        let leaks = |title: &str| crate::playback::detection::chapter_tabs(&[crate::playback::detection::WindowInfo {
            process: "firefox.exe".into(),
            title: title.into(),
        }]);
        let tab = leaks("Kusuriya no Hitorigoto Leaks - Chapter 45 - ExampleSite — Mozilla Firefox").pop().unwrap();
        assert_eq!(build_now_playing(&db, &[], tab), None);
        let theory = serde_json::json!([{ "isCustomList": false, "entries": [
            { "mediaId": 5, "progress": 29, "status": "CURRENT", "media": {
                "title": { "english": "Dysfunctional Family Theory" }, "chapters": null } }
        ] }]);
        db.cache_list(6421433, "MANGA", &theory.to_string()).unwrap();
        let tab = leaks("Dysfunctional Family Theory - Ch. 30 - ExampleReader — Mozilla Firefox").pop().unwrap();
        assert_eq!(build_now_playing(&db, &[], tab).and_then(|np| np.media_id), Some(5));
    }

    #[test]
    fn only_a_generic_detection_is_held_to_what_is_being_read() {
        let all = candidates_from_cache(&reading_db(), "MANGA");
        assert_eq!(match_pool(&all, false).len(), 2);
        let reading: Vec<i64> = match_pool(&all, true).iter().map(|c| c.media_id).collect();
        assert_eq!(reading, vec![1]);
    }
}
