//! Background airing watcher: asks AniList which watched episodes aired since the last check and toasts each one.

use crate::anilist::client::AniList;
use crate::db::Db;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// The longest the watcher ever sleeps, so a list the app never refetched is still checked now and then.
const SAFETY_NET: Duration = Duration::from_secs(6 * 3600);
/// The shortest, so a burst of episodes at the same minute is one wake rather than several.
const MIN_WAKE: Duration = Duration::from_secs(60);
/// Waited past an episode's airing time before asking, since AniList publishes the schedule row a moment later.
const WAKE_BUFFER: i64 = 90;
/// Let the list cache populate before the first check.
const STARTUP_DELAY: Duration = Duration::from_secs(30);
/// Must equal the `perPage` in `AIRING_QUERY`; a full page is the only signal that the answer was truncated.
const PAGE_SIZE: usize = 50;
/// How long an `aired:` dedupe key is kept; generous, since the checkpoint only ever moves forward.
const AIRED_KEY_TTL_SECS: i64 = 30 * 24 * 3600;

const AIRING_QUERY: &str = "
query ($ids: [Int], $from: Int, $to: Int) {
  Page(perPage: 50) {
    airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
      episode
      airingAt
      media { id title { romaji english native } isAdult genres }
    }
  }
}";

/// Woken by a list refresh, so a show added a minute ago is scheduled without waiting out the current sleep.
static REPLAN: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// One kv row per muted title, valued with the title it was muted under, so Settings can list it with no request.
pub(crate) const MUTE_PREFIX: &str = "airing_mute:";

/// The titles the user muted, as `(media id, stored title)` in kv key order.
pub(crate) fn mutes(db: &Db) -> Vec<(i64, String)> {
    db.kv_prefixed(MUTE_PREFIX)
        .into_iter()
        .filter_map(|(key, title)| Some((key.strip_prefix(MUTE_PREFIX)?.parse().ok()?, title)))
        .collect()
}

pub(crate) fn muted_ids(db: &Db) -> HashSet<i64> {
    mutes(db).into_iter().map(|(id, _)| id).collect()
}

/// A mute applies only while new-episode notifications are on, since Settings lists the mutes under that switch.
pub(crate) fn is_muted(db: &Db, media_id: i64) -> bool {
    db.kv_get("airing_notify").as_deref() != Some("0")
        && db.kv_get(&format!("{MUTE_PREFIX}{media_id}")).is_some()
}

pub fn replan() {
    REPLAN.notify_one();
}

/// Sleeps until the earliest `(status, airingAt)` still ahead of the checkpoint, or the safety net when none is.
fn plan_next_wake(entries: &[(&str, Option<i64>)], last_check: i64, now: i64) -> Duration {
    let next = entries
        .iter()
        .filter(|(status, _)| *status == "CURRENT" || *status == "REPEATING")
        // Past the checkpoint already means the list has not been refetched since; the safety net covers that.
        .filter_map(|(_, at)| at.filter(|t| *t > last_check))
        .min();
    match next {
        Some(at) => Duration::from_secs((at + WAKE_BUFFER - now).max(0) as u64)
            .clamp(MIN_WAKE, SAFETY_NET),
        None => SAFETY_NET,
    }
}

/// The watched entries' next airing times, as `plan_next_wake` takes them; a muted one still wakes, to pass its checkpoint.
fn schedule_from_cache(db: &Db, viewer: Option<&Value>) -> Vec<(String, Option<i64>)> {
    let Some(user_id) = viewer.and_then(|v| v.get("id").and_then(|i| i.as_i64())) else {
        return Vec::new();
    };
    let Some(lists) = db
        .cached_list(user_id, "ANIME")
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
    else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for group in lists.as_array().into_iter().flatten() {
        for entry in group.get("entries").and_then(|v| v.as_array()).into_iter().flatten() {
            let status = entry.get("status").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let at = entry.pointer("/media/nextAiringEpisode/airingAt").and_then(|v| v.as_i64());
            out.push((status, at));
        }
    }
    out
}

/// One planning pass, which every wake and every list refresh runs: how long to sleep, from the cache alone.
fn plan_pass(db: &Db, now: i64) -> Duration {
    let viewer = cached_viewer(db);
    let off = db.kv_get("airing_notify").as_deref() == Some("0");
    // With nothing to announce the checkpoint moves here, or the next show started replays every episode since.
    if off || watching_ids(db, viewer.as_ref()).is_some_and(|ids| ids.is_empty()) {
        let _ = db.kv_set("airing_last_check", &now.to_string());
    }
    let last = db
        .kv_get("airing_last_check")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    let schedule = schedule_from_cache(db, viewer.as_ref());
    let borrowed: Vec<(&str, Option<i64>)> =
        schedule.iter().map(|(s, at)| (s.as_str(), *at)).collect();
    plan_next_wake(&borrowed, last, now)
}

pub fn spawn(app: AppHandle) {
    // Supervised so a panic cannot silently end the airing checks; the repeated startup delay is the first backoff.
    crate::logging::supervise("airing", move || {
        let app = app.clone();
        async move {
            // Before the delay, so a show started in the first seconds is not asked about for the time the app was closed.
            plan_pass(&app.state::<Db>(), now_secs());
            crate::schedule::plan("airing", STARTUP_DELAY);
            tokio::time::sleep(STARTUP_DELAY).await;
            // A replan only re-times the sleep; only a slept-through wake is a reason to ask AniList again.
            let mut due = true;
            loop {
                if due {
                    let _running = crate::schedule::running("airing");
                    check(&app).await;
                }
                let wake = plan_pass(&app.state::<Db>(), now_secs());
                crate::logging::debug("airing", format!("next check in {} min", wake.as_secs() / 60));
                if app.state::<Db>().kv_get("airing_notify").as_deref() == Some("0") {
                    crate::schedule::off("airing");
                } else {
                    crate::schedule::plan("airing", wake);
                }
                // A list refresh can bring an episode closer than this sleep, so it re-times rather than waits it out.
                due = tokio::select! {
                    _ = tokio::time::sleep(wake) => true,
                    _ = REPLAN.notified() => false,
                };
            }
        }
    });
}

fn now_secs() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// The cached viewer blob, parsed once for both readers below.
fn cached_viewer(db: &Db) -> Option<Value> {
    db.kv_get("anilist_viewer")
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
}

/// Whether AniList will raise its own AIRING row: both switches must be on, and anything unknown reads as `false`.
fn anilist_covers_airing(viewer: Option<&Value>) -> bool {
    let Some(options) = viewer
        .and_then(|v| v.get("options"))
        .filter(|v| !v.is_null())
    else {
        return false;
    };
    if options.get("airingNotifications").and_then(Value::as_bool) != Some(true) {
        return false;
    }
    match options.get("notificationOptions").and_then(Value::as_array) {
        None => true,
        Some(list) => list
            .iter()
            .find(|o| o.get("type").and_then(Value::as_str) == Some("AIRING"))
            .and_then(|o| o.get("enabled").and_then(Value::as_bool))
            .unwrap_or(true),
    }
}

/// Media IDs being watched (CURRENT/REPEATING), from cache; `None` when a signed-in account has no readable list.
fn watching_ids(db: &Db, viewer: Option<&Value>) -> Option<Vec<i64>> {
    let Some(user_id) = viewer.and_then(|v| v.get("id").and_then(|i| i.as_i64())) else {
        return Some(Vec::new());
    };
    let lists = serde_json::from_str::<Value>(&db.cached_list(user_id, "ANIME")?).ok()?;
    let mut ids = Vec::new();
    for group in lists.as_array()? {
        for entry in group
            .get("entries")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
        {
            let status = entry.get("status").and_then(|v| v.as_str()).unwrap_or("");
            if status != "CURRENT" && status != "REPEATING" {
                continue;
            }
            if let Some(id) = entry.pointer("/media/id").and_then(|v| v.as_i64()) {
                ids.push(id);
            }
        }
    }
    Some(ids)
}

async fn check(app: &AppHandle) {
    let db = app.state::<Db>();
    if db.kv_get("airing_notify").as_deref() == Some("0") {
        return;
    }
    let viewer = cached_viewer(&db);
    let ids = watching_ids(&db, viewer.as_ref()).unwrap_or_default();
    if ids.is_empty() {
        return;
    }
    // Decided once per pass: it is an account setting, and the blob cannot change mid-loop.
    let anilist_has_it = anilist_covers_airing(viewer.as_ref());

    let now = now_secs();
    // First run: only look back a little so we don't spam old episodes.
    let last = db
        .kv_get("airing_last_check")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(now - 3 * 3600);

    let api = app.state::<AniList>();
    let vars = json!({ "ids": ids, "from": last, "to": now });
    let asked_for = viewer.as_ref().and_then(|v| v["id"].as_i64());
    // The token when there is one: an outage refusing unauthenticated requests still answers signed-in ones.
    let token = crate::anilist::auth::load_token();
    let data = match api.query_from("airing", token.as_deref(), AIRING_QUERY, vars).await {
        Ok(data) => data,
        Err(e) => {
            // `From<ApiError> for String` distinguishes a network error from an API one, which is worth recording.
            crate::logging::warn(
                "airing",
                format!("the airing check failed: {}", String::from(e)),
            );
            return;
        }
    };
    // The answer is about the list of an account that has left; the next one's own pass covers the same window.
    if crate::commands::viewer_id(&db) != asked_for {
        return;
    }

    let level = crate::commands::read_content_filter(&db);

    let page: &[Value] = data
        .pointer("/Page/airingSchedules")
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or(&[]);
    // How far this run got: `sort: TIME` is ascending, so a full page is the oldest and the newest are missing.
    let mut reached = last;

    let lang = crate::titles::title_language(&db);
    let muted = muted_ids(&db);
    for sched in page {
        let episode = sched.get("episode").and_then(|v| v.as_i64()).unwrap_or(0);
        let media_id = sched.pointer("/media/id").and_then(|v| v.as_i64()).unwrap_or(0);
        // Before the dedupe: a skipped schedule was still seen, and the checkpoint covers the window, not the notices.
        reached = reached.max(sched.get("airingAt").and_then(|v| v.as_i64()).unwrap_or(0));
        let key = format!("aired:{media_id}:{episode}");
        if db.kv_get(&key).is_some() {
            continue; // already notified
        }
        if !should_toast(sched.get("media"), media_id, &muted, &level) {
            continue;
        }
        let title = crate::titles::pick_json(lang, sched.pointer("/media/title"))
            .unwrap_or_else(|| "Anime".to_string());
        let head = crate::i18n::Msg::AiringTitle;
        let body = crate::i18n::Msg::AiringBody { title: &title, episode };
        // Where AniList raises its own row that one is better, so only the toast, the half it cannot do, is sent.
        crate::alerts::notify::notify_episode(app, head, body, media_id, episode, !anilist_has_it);
        // Either way the episode is done: the toast fired.
        let _ = db.kv_set(&key, &now.to_string());
    }

    // The `aired:` keys only absorb the window-boundary overlap, so anything older than the retention is safe to drop.
    db.kv_prune_older("aired:", now - AIRED_KEY_TTL_SECS);

    // A full page was cut off: stop at the last one seen so later rounds drain the backlog; the -1 keeps a shared second.
    let checkpoint = if page.len() >= PAGE_SIZE { reached.saturating_sub(1) } else { now };
    let _ = db.kv_set("airing_last_check", &checkpoint.to_string());
}

/// Whether an aired episode is worth a toast: a filtered title never is, and neither is one the user muted.
fn should_toast(
    media: Option<&Value>,
    media_id: i64,
    muted: &HashSet<i64>,
    level: &str,
) -> bool {
    !muted.contains(&media_id) && !media.is_some_and(|m| crate::commands::media_blocked(m, level))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A muted title gets no toast, and the filter still applies to every other one.
    #[test]
    fn a_muted_title_gets_no_toast() {
        let level = "off";
        let media = json!({ "id": 42, "isAdult": false, "genres": [] });
        assert!(should_toast(Some(&media), 42, &HashSet::new(), level));
        assert!(!should_toast(Some(&media), 42, &HashSet::from([42]), level));
        assert!(should_toast(Some(&media), 42, &HashSet::from([7]), level));
    }

    /// The mutes round-trip through kv, and a stray key under the prefix is skipped rather than read as id 0.
    #[test]
    fn mutes_round_trip_through_kv() {
        let db = crate::db::tests::mem_db();
        db.kv_set("airing_mute:42", "Frieren").unwrap();
        db.kv_set("airing_mute:oops", "Broken").unwrap();
        assert_eq!(mutes(&db), [(42, "Frieren".to_string())]);
        assert!(is_muted(&db, 42));
        assert!(!is_muted(&db, 7));
    }

    /// A muted title still wakes the watcher, so its episode passes the checkpoint and an unmute has nothing to replay.
    #[test]
    fn a_muted_title_still_wakes_the_watcher() {
        let db = crate::db::tests::mem_db();
        let viewer = json!({ "id": 1 });
        let list = json!([{ "entries": [
            { "status": "CURRENT", "media": { "id": 42, "nextAiringEpisode": { "airingAt": 5000 } } },
            { "status": "CURRENT", "media": { "id": 7, "nextAiringEpisode": { "airingAt": 9000 } } },
        ] }]);
        db.cache_list(1, "ANIME", &list.to_string()).unwrap();
        db.kv_set("airing_mute:42", "Frieren").unwrap();
        assert_eq!(
            schedule_from_cache(&db, Some(&viewer)),
            [("CURRENT".to_string(), Some(5000)), ("CURRENT".to_string(), Some(9000))],
        );
    }

    /// A signed-in account whose checkpoint stands at 1000, with this anime list cached when there is one.
    fn db_with_list(list: Option<&str>) -> Db {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", "{\"id\":1}").unwrap();
        db.kv_set("airing_last_check", "1000").unwrap();
        if let Some(list) = list {
            db.cache_list(1, "ANIME", list).unwrap();
        }
        db
    }

    fn checkpoint_after_pass(db: &Db) -> Option<String> {
        plan_pass(db, 9000);
        db.kv_get("airing_last_check")
    }

    const WATCHING: &str = r#"[{"entries":[{"status":"CURRENT","media":{"id":42}}]}]"#;
    const FINISHED: &str = r#"[{"entries":[{"status":"COMPLETED","media":{"id":42}}]}]"#;

    /// Nothing watched still passes the time, or the next show started replays every episode aired since.
    #[test]
    fn nothing_watched_moves_the_checkpoint() {
        let db = db_with_list(Some(FINISHED));
        assert_eq!(checkpoint_after_pass(&db).as_deref(), Some("9000"));
    }

    /// Signed out is nobody watching, so signing in later has no backlog either.
    #[test]
    fn signed_out_moves_the_checkpoint() {
        let db = crate::db::tests::mem_db();
        db.kv_set("airing_last_check", "1000").unwrap();
        assert_eq!(checkpoint_after_pass(&db).as_deref(), Some("9000"));
    }

    /// The checkpoint moves while the setting is off too, or turning it on replays every episode aired since.
    #[test]
    fn notifications_off_moves_the_checkpoint() {
        let db = db_with_list(Some(WATCHING));
        db.kv_set("airing_notify", "0").unwrap();
        assert_eq!(checkpoint_after_pass(&db).as_deref(), Some("9000"));
    }

    /// A list that is not cached or not readable is unknown rather than empty, so its episodes stay ahead.
    #[test]
    fn an_unknown_list_holds_the_checkpoint() {
        assert_eq!(checkpoint_after_pass(&db_with_list(None)).as_deref(), Some("1000"));
        assert_eq!(checkpoint_after_pass(&db_with_list(Some("not json"))).as_deref(), Some("1000"));
    }

    /// With something watched only an answer moves the checkpoint, since a failed request must not skip episodes.
    #[test]
    fn something_watched_leaves_the_checkpoint_to_the_answer() {
        assert_eq!(checkpoint_after_pass(&db_with_list(Some(WATCHING))).as_deref(), Some("1000"));
    }

    /// With new-episode notifications off a mute is inert, as its list in Settings is hidden with the switch.
    #[test]
    fn a_mute_is_inert_while_the_switch_is_off() {
        let db = crate::db::tests::mem_db();
        db.kv_set("airing_mute:42", "Frieren").unwrap();
        assert!(is_muted(&db, 42));
        db.kv_set("airing_notify", "0").unwrap();
        assert!(!is_muted(&db, 42));
    }

    /// Nothing to wait for sleeps the net, so an idle night costs no request at all.
    #[test]
    fn nothing_airing_sleeps_the_safety_net() {
        assert_eq!(plan_next_wake(&[], 1000, 1000), SAFETY_NET);
        assert_eq!(plan_next_wake(&[("CURRENT", None)], 1000, 1000), SAFETY_NET);
        // A finished show's schedule is not ours to wake for.
        assert_eq!(plan_next_wake(&[("COMPLETED", Some(1100))], 1000, 1000), SAFETY_NET);
    }

    /// The earliest episode still ahead of the checkpoint decides, with the buffer AniList needs to publish the row.
    #[test]
    fn the_earliest_episode_plus_the_buffer_wins() {
        let entries = [("CURRENT", Some(5000)), ("REPEATING", Some(3000)), ("CURRENT", Some(9000))];
        assert_eq!(plan_next_wake(&entries, 1000, 1000).as_secs(), 3000 + 90 - 1000);
    }

    /// An episode the last check already covered must not re-wake the watcher; the net covers a list gone stale.
    #[test]
    fn an_episode_already_checked_does_not_rewake() {
        assert_eq!(plan_next_wake(&[("CURRENT", Some(900))], 1000, 1000), SAFETY_NET);
    }

    /// Both ends are clamped: a burst at one minute is one wake, and a far episode still gets a net check.
    #[test]
    fn the_wake_is_clamped_at_both_ends() {
        assert_eq!(plan_next_wake(&[("CURRENT", Some(1001))], 1000, 5000), MIN_WAKE);
        assert_eq!(plan_next_wake(&[("CURRENT", Some(9_000_000))], 1000, 1000), SAFETY_NET);
    }

    /// Lowering `perPage` without `PAGE_SIZE` would silently make the checkpoint never full and always `now`.
    #[test]
    fn the_page_size_matches_the_query_that_produces_it() {
        assert!(
            AIRING_QUERY.contains(&format!("perPage: {PAGE_SIZE}")),
            "AIRING_QUERY no longer asks for {PAGE_SIZE} results per page",
        );
    }

    /// Both switches on is the only state in which Karasu leaves the bell row to AniList.
    #[test]
    fn both_switches_on_means_anilist_covers_it() {
        let viewer = json!({
            "id": 6421433,
            "options": {
                "airingNotifications": true,
                "notificationOptions": [
                    { "type": "FOLLOWING", "enabled": true },
                    { "type": "AIRING", "enabled": true },
                ],
            },
        });
        assert!(anilist_covers_airing(Some(&viewer)));
    }

    /// An entry AniList has never stored reads as on, which is AniList's own default.
    #[test]
    fn an_unlisted_airing_entry_reads_as_on() {
        let listed = json!({
            "options": {
                "airingNotifications": true,
                "notificationOptions": [{ "type": "FOLLOWING", "enabled": true }],
            },
        });
        assert!(anilist_covers_airing(Some(&listed)));

        let no_array = json!({ "options": { "airingNotifications": true } });
        assert!(anilist_covers_airing(Some(&no_array)));
    }

    /// Either switch off is enough to keep the row; neither setting may speak for the other.
    #[test]
    fn either_switch_off_keeps_karasus_own_row() {
        let account_wide_off = json!({
            "options": {
                "airingNotifications": false,
                "notificationOptions": [{ "type": "AIRING", "enabled": true }],
            },
        });
        assert!(!anilist_covers_airing(Some(&account_wide_off)));

        let per_type_off = json!({
            "options": {
                "airingNotifications": true,
                "notificationOptions": [{ "type": "AIRING", "enabled": false }],
            },
        });
        assert!(!anilist_covers_airing(Some(&per_type_off)));
    }

    /// A blob without `options`, or no account at all, must read as "AniList will not cover this".
    #[test]
    fn anything_unknown_keeps_karasus_own_row() {
        assert!(!anilist_covers_airing(None), "signed out");

        let older = json!({ "id": 6421433, "name": "Kyusetzu" });
        assert!(!anilist_covers_airing(Some(&older)), "no options block");

        let explicit_null = json!({ "options": null });
        assert!(!anilist_covers_airing(Some(&explicit_null)));

        let no_flag = json!({ "options": { "notificationOptions": [] } });
        assert!(!anilist_covers_airing(Some(&no_flag)), "flag absent");
    }
}
