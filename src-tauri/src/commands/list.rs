use crate::anilist::client::{AniList, ApiError, RateSnapshot, RequestLogEntry};
use crate::commands::Json;
use crate::db::Db;
use crate::sync::LockExt;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

// Siblings in the same module tree; `mod.rs` re-exports all of it, so every command keeps its old path.
#[allow(unused_imports)]
use super::*;

/// `advancedScores` is behind `@include` because it is large, cached uncompressed, and off for most accounts.
const LIST_QUERY: &str = "
query ($userId: Int!, $type: MediaType!, $scoreFormat: ScoreFormat, $withAdvanced: Boolean!) {
  MediaListCollection(userId: $userId, type: $type) {
    lists {
      name
      status
      isCustomList
      entries {
        id
        mediaId
        status
        score(format: $scoreFormat)
        progress
        progressVolumes
        repeat
        notes
        updatedAt
        createdAt
        private
        hiddenFromStatusLists
        customLists
        advancedScores @include(if: $withAdvanced)
        startedAt { year month day }
        completedAt { year month day }
        media {
          id
          idMal
          type
          title { romaji english native }
          coverImage { large }
          episodes
          chapters
          volumes
          duration
          format
          countryOfOrigin
          status
          season
          seasonYear
          startDate { year }
          averageScore: weightedScore
          genres
          synonyms
          isAdult
          nextAiringEpisode { episode airingAt }
          previousAiringEpisode { episode }
        }
      }
    }
  }
}";

fn validate_media_type(media_type: &str) -> Result<&'static str, String> {
    match media_type {
        "ANIME" => Ok("ANIME"),
        "MANGA" => Ok("MANGA"),
        _ => Err(format!("Invalid media type: {media_type}")),
    }
}

/// The account's score format from the cached viewer blob, validated so a corrupted blob degrades to ten-point.
pub(crate) fn viewer_score_format(db: &Db) -> &'static str {
    let stored = db
        .kv_get("anilist_viewer")
        .and_then(|blob| serde_json::from_str::<Value>(&blob).ok())
        .and_then(|v| {
            v.pointer("/mediaListOptions/scoreFormat")
                .and_then(|f| f.as_str())
                .map(String::from)
        });
    match stored.as_deref() {
        Some("POINT_100") => "POINT_100",
        Some("POINT_10_DECIMAL") => "POINT_10_DECIMAL",
        Some("POINT_5") => "POINT_5",
        Some("POINT_3") => "POINT_3",
        _ => "POINT_10",
    }
}

/// Whether this media type has advanced scoring on; the flag is the signal, since AniList seeds names even when off.
pub(crate) fn viewer_advanced_scoring(db: &Db, media_type: &str) -> bool {
    let key = if media_type == "MANGA" {
        "/mediaListOptions/mangaList/advancedScoringEnabled"
    } else {
        "/mediaListOptions/animeList/advancedScoringEnabled"
    };
    db.kv_get("anilist_viewer")
        .and_then(|blob| serde_json::from_str::<Value>(&blob).ok())
        .and_then(|v| v.pointer(key).and_then(|f| f.as_bool()))
        .unwrap_or(false)
}

/// The signed-in account from the cached viewer blob; every queue read and write is scoped by it.
pub(crate) fn viewer_id(db: &Db) -> Option<i64> {
    db.kv_get("anilist_viewer")
        .and_then(|blob| serde_json::from_str::<Value>(&blob).ok())
        .and_then(|v| v.get("id").and_then(|i| i.as_i64()))
}

/// One entry's live progress and status; a `Page`, because a `MediaList` root 404s on a missing entry.
pub(crate) const ENTRY_PROGRESS_QUERY: &str = "query ($userId: Int, $mediaId: Int) { Page(perPage: 1) { mediaList(userId: $userId, mediaId: $mediaId) { progress status } } }";

/// Reads the page shape above. `None` is the empty page — not on the list.
pub(crate) fn parse_live_entry(data: &Value) -> Option<(u32, String)> {
    let row = data.pointer("/Page/mediaList/0")?;
    let progress = row.get("progress").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    let status = row
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    Some((progress, status))
}

/// Asks AniList what the entry holds now; the outer `None` is "could not ask", the inner one is the empty page.
pub(crate) async fn live_entry(
    api: &AniList,
    token: &str,
    user_id: i64,
    media_id: i64,
) -> Option<Option<(u32, String)>> {
    match api
        .query_from(
            "live",
            Some(token),
            ENTRY_PROGRESS_QUERY,
            json!({ "userId": user_id, "mediaId": media_id }),
        )
        .await
    {
        Ok(data) => Some(parse_live_entry(&data)),
        Err(e) => {
            crate::logging::debug_changed(
                "scrobble",
                "live",
                format!("live check unavailable: {}", String::from(e)),
            );
            None
        }
    }
}

/// How many edits the signed-in account is waiting to sync; zero when signed out.
pub(crate) fn pending(db: &Db) -> usize {
    viewer_id(db).map_or(0, |u| db.queue_len(u))
}

/// `$scoreRaw: Int`, never `$score: Float`: a bare score is read in the account's format and silently corrupts.
const SAVE_MUTATION: &str = "
mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int, $progressVolumes: Int, $scoreRaw: Int, $repeat: Int, $notes: String, $private: Boolean, $hiddenFromStatusLists: Boolean, $customLists: [String], $advancedScores: [Float], $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput, $scoreFormat: ScoreFormat) {
  SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress, progressVolumes: $progressVolumes, scoreRaw: $scoreRaw, repeat: $repeat, notes: $notes, private: $private, hiddenFromStatusLists: $hiddenFromStatusLists, customLists: $customLists, advancedScores: $advancedScores, startedAt: $startedAt, completedAt: $completedAt) {
    id mediaId status progress progressVolumes repeat notes updatedAt private hiddenFromStatusLists customLists advancedScores
    media { type }
    startedAt { year month day }
    completedAt { year month day }
    score(format: $scoreFormat)
  }
}";

const DELETE_MUTATION: &str = "
mutation ($id: Int) {
  DeleteMediaListEntry(id: $id) { deleted }
}";

/// One request for a whole selection, keyed on list-entry ids; `notes` stays out, since it would destroy every tag.
const UPDATE_ENTRIES_MUTATION: &str = "
mutation ($ids: [Int], $status: MediaListStatus, $scoreRaw: Int, $progress: Int, $progressVolumes: Int, $repeat: Int, $private: Boolean, $hiddenFromStatusLists: Boolean, $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput, $scoreFormat: ScoreFormat) {
  UpdateMediaListEntries(ids: $ids, status: $status, scoreRaw: $scoreRaw, progress: $progress, progressVolumes: $progressVolumes, repeat: $repeat, private: $private, hiddenFromStatusLists: $hiddenFromStatusLists, startedAt: $startedAt, completedAt: $completedAt) {
    id mediaId status progress progressVolumes repeat notes updatedAt private hiddenFromStatusLists
    media { type }
    startedAt { year month day }
    completedAt { year month day }
    score(format: $scoreFormat)
  }
}";

/// Entry ids per request, matching the read side's `Page.media(id_in:)` bound rather than inventing a second number.
const BULK_CHUNK: usize = 50;

#[derive(serde::Serialize, specta::Type)]
pub struct ListResult {
    /// true if the data comes from the local cache (offline)
    #[serde(rename = "fromCache")]
    from_cache: bool,
    /// number of changes not yet synced
    #[specta(type = crate::commands::Num)]
    pending: usize,
    /// When this list was last fetched from AniList, unix seconds; the frontend seeds its own staleness from it.
    #[serde(rename = "fetchedAt")]
    #[specta(type = crate::commands::Num)]
    fetched_at: i64,
    #[specta(type = crate::commands::Json)]
    lists: Value,
}

/// How long a fetched list is served without asking AniList again; own edits patch the cache, so it stays right.
pub(crate) const LIST_FRESH_SECS: i64 = 15 * 60;

/// What a list read does, decided from the cache's age alone so the rule is testable without a database.
#[derive(Debug, PartialEq, Eq)]
enum ListPlan {
    /// Fresh enough: the cache, no request.
    Serve,
    /// Stale but present: the cache now, one request in the background.
    ServeAndRefresh,
    /// Forced, or nothing cached: fetch inline.
    Fetch,
    /// Browsing without an account: an empty list, since AniList has none for user 0 and answers 404.
    NoAccount,
}

fn list_plan(user_id: i64, age_secs: Option<i64>, force: bool) -> ListPlan {
    match age_secs {
        _ if user_id <= 0 => ListPlan::NoAccount,
        _ if force => ListPlan::Fetch,
        None => ListPlan::Fetch,
        Some(age) if age < LIST_FRESH_SECS => ListPlan::Serve,
        Some(_) => ListPlan::ServeAndRefresh,
    }
}

/// Which (user, type) lists a background refresh is already fetching; two mounts must cost one request.
static REFRESHING: std::sync::Mutex<Vec<(i64, &'static str)>> = std::sync::Mutex::new(Vec::new());

pub(crate) fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Caches a fetched list unless an edit overtook it, stale from the start when the score format changed on its way.
fn store_fetched_list(
    db: &Db,
    user_id: i64,
    media_type: &str,
    asked_format: &str,
    lists: &str,
    edits: i64,
) -> Result<bool, String> {
    let stored = db.cache_fetched_list(user_id, media_type, lists, edits);
    if asked_format != viewer_score_format(db) {
        db.cache_mark_stale(user_id, media_type);
    }
    stored
}

/// One list fetch, cached and projected; both the inline path and the background refresh go through here.
async fn fetch_and_cache(
    app: &AppHandle,
    db: &Db,
    api: &AniList,
    token: Option<&str>,
    user_id: i64,
    media_type: &'static str,
) -> Result<(Value, i64), ApiError> {
    let fetched = fetch_list_settled(db, api, token, user_id, media_type).await?;
    // The home-screen widgets render a projection of exactly this cache; a fresh list is the moment it moves.
    crate::widgets::refresh(app);
    crate::alerts::airing::replan();
    Ok(fetched)
}

/// One request: the list and when it was fetched, zero when an edit landed meanwhile and this is the edited copy.
async fn fetch_list(
    db: &Db,
    api: &AniList,
    token: Option<&str>,
    user_id: i64,
    media_type: &'static str,
) -> Result<(Value, i64), ApiError> {
    let edits = db.cached_list_edits(user_id, media_type);
    let score_format = viewer_score_format(db);
    let data = api
        .query_from(
            "list",
            token,
            LIST_QUERY,
            json!({
                "userId": user_id,
                "type": media_type,
                "scoreFormat": score_format,
                "withAdvanced": viewer_advanced_scoring(db, media_type),
            }),
        )
        .await?;
    let lists = data
        .pointer("/MediaListCollection/lists")
        .cloned()
        .unwrap_or_else(|| json!([]));
    match store_fetched_list(db, user_id, media_type, score_format, &lists.to_string(), edits) {
        Ok(true) => {}
        Ok(false) => {
            crate::logging::debug("cache", format!("an edit landed during the {media_type} fetch; keeping the edited copy"));
            let kept = db.cached_list(user_id, media_type).and_then(|p| serde_json::from_str(&p).ok());
            return Ok((kept.unwrap_or(lists), 0));
        }
        // Every cold start then hits the network instead of the cache.
        Err(e) => crate::logging::warn("cache", format!("cannot cache the {media_type} list: {e}")),
    }
    Ok((lists, unix_now()))
}

/// Asks once more when an edit overtook the answer, and only once, so a run of edits is no run of list requests.
async fn fetch_list_settled(
    db: &Db,
    api: &AniList,
    token: Option<&str>,
    user_id: i64,
    media_type: &'static str,
) -> Result<(Value, i64), ApiError> {
    match fetch_list(db, api, token, user_id, media_type).await? {
        (_, 0) => fetch_list(db, api, token, user_id, media_type).await,
        settled => Ok(settled),
    }
}

/// A fetch as the frontend gets it; an overtaken one is the edited copy, which no caller may take for AniList's answer.
fn fetched_result((lists, fetched_at): (Value, i64), pending: usize) -> ListResult {
    ListResult { from_cache: fetched_at == 0, pending, fetched_at, lists }
}

/// Takes a list out of `REFRESHING` when dropped, so a refresh that panics does not leave its list unrefreshable.
struct Refreshing(i64, &'static str);

impl Drop for Refreshing {
    fn drop(&mut self) {
        REFRESHING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|k| *k != (self.0, self.1));
    }
}

/// Refreshes a stale list behind the answer already given; the frontend hears `list-refreshed` and re-reads the cache.
fn spawn_list_refresh(app: &AppHandle, user_id: i64, media_type: &'static str) {
    {
        let mut busy = REFRESHING.lock().unwrap_or_else(|e| e.into_inner());
        if busy.contains(&(user_id, media_type)) {
            return;
        }
        busy.push((user_id, media_type));
    }
    let running = Refreshing(user_id, media_type);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let db = app.state::<Db>();
        let api = app.state::<AniList>();
        let (token, viewer) = credentials(&db);
        // Another account's token would read this list without its private entries.
        if viewer != Some(user_id) {
            return;
        }
        let result = match token {
            Ok(token) => {
                fetch_and_cache(&app, &db, &api, token.as_deref(), user_id, media_type).await.map_err(String::from)
            }
            // Fetched without the bearer, the list would lack its private entries and replace the full copy.
            Err(e) => Err(e),
        };
        drop(running);
        match result {
            Ok((_, 0)) => crate::logging::debug("list", format!("{media_type} is being edited; the next read refreshes it")),
            Ok(_) => {
                use tauri::Emitter;
                let _ = app.emit("list-refreshed", json!({ "userId": user_id, "mediaType": media_type }));
            }
            // The cache the screen already shows stays; the next read past the window tries again.
            Err(e) => crate::logging::debug("list", format!("background refresh of {media_type} failed: {e}")),
        }
    });
}

/// Waits longer after a first add than one paced save takes, so an import fetches its list once and not per row.
const ADD_SETTLE: Duration = Duration::from_secs(10);

/// Lists that took a title their cached copy lacks, with the account and the moment of the last one.
struct FirstAdds(Vec<(i64, &'static str, Instant)>);

static FIRST_ADDS: std::sync::Mutex<FirstAdds> = std::sync::Mutex::new(FirstAdds(Vec::new()));

impl FirstAdds {
    /// A further add to the same list moves its moment, it never adds a second fetch.
    fn note(&mut self, user_id: i64, media_type: &'static str, now: Instant) {
        self.0.retain(|(user, kind, _)| (*user, *kind) != (user_id, media_type));
        self.0.push((user_id, media_type, now));
    }

    /// Takes the lists no add has reached for `ADD_SETTLE`.
    fn settled(&mut self, now: Instant) -> Vec<(i64, &'static str)> {
        let due = |at: Instant| now.saturating_duration_since(at) >= ADD_SETTLE;
        let settled = self.0.iter().filter(|(_, _, at)| due(*at)).map(|(user, kind, _)| (*user, *kind)).collect();
        self.0.retain(|(_, _, at)| !due(*at));
        settled
    }
}

/// Whether a noted list still misses its new title: never fetched, or marked stale and not fetched since.
fn owes_a_fetch(fetched_at: Option<i64>) -> bool {
    fetched_at.is_none_or(|at| at == 0)
}

/// Fetches each list a new title was added to, since the scrobbler matches against the cached copy.
pub(crate) fn refresh_after_adds(app: &AppHandle) {
    let settled = FIRST_ADDS.lock().unwrap_or_else(|e| e.into_inner()).settled(Instant::now());
    let db = app.state::<Db>();
    for (user_id, media_type) in settled {
        if viewer_id(&db) == Some(user_id) && owes_a_fetch(db.cached_list_fetched_at(user_id, media_type)) {
            spawn_list_refresh(app, user_id, media_type);
        }
    }
}

/// The last cached list with no network access, a head start on the fetch; `from_cache` stays false, it is not a fallback.
#[tauri::command]
pub fn cached_media_list(
    db: State<'_, Db>,
    user_id: crate::commands::Num,
    media_type: String,
) -> Option<ListResult> {
    let user_id = user_id.0;
    let media_type = validate_media_type(&media_type).ok()?;
    let (cached, fetched_at) = db.cached_list_with_age(user_id, media_type)?;
    Some(ListResult {
        from_cache: false,
        pending: db.queue_len(user_id),
        fetched_at,
        lists: serde_json::from_str(&cached).ok()?,
    })
}

/// Loads the list: the cache inside the window, the cache plus a background refresh past it, AniList when forced.
#[tauri::command]
pub async fn fetch_media_list(
    app: AppHandle,
    db: State<'_, Db>,
    api: State<'_, AniList>,
    user_id: crate::commands::Num,
    media_type: String,
    force: Option<bool>,
) -> Result<ListResult, String> {
    let user_id = user_id.0;
    let media_type = validate_media_type(&media_type)?;
    let (token, viewer) = credentials(&db);
    // A read still on its way from before a switch: the new account's token would cache this list without its private entries.
    if user_id > 0 && viewer.is_some_and(|v| v != user_id) {
        return Err("Not connected to AniList".into());
    }
    // Only a queue with rows costs a request here; an idle app must be able to read its list for nothing.
    if db.queue_len(user_id) > 0 {
        // Without a bearer AniList refuses the edits, so sending them would only spend requests.
        if let Ok(account) = signed_in(&db) {
            if let Err(e) = process_queue(&db, &api, &account, &|d| report_dropped(&app, d)).await {
                crate::logging::warn("queue", format!("cannot drain the offline queue: {e}"));
            }
        }
    }

    // Read after the drain, so a drained edit is already in the copy served.
    let cached = db.cached_list_with_age(user_id, media_type);
    let age = cached.as_ref().map(|(_, at)| unix_now() - at);
    let serve = |payload: &str, fetched_at: i64, from_cache: bool| -> Result<ListResult, String> {
        Ok(ListResult {
            from_cache,
            pending: db.queue_len(user_id),
            fetched_at,
            lists: serde_json::from_str(payload).map_err(|e| format!("Cache corrupted: {e}"))?,
        })
    };
    match list_plan(user_id, age, force.unwrap_or(false)) {
        ListPlan::NoAccount => Ok(ListResult { from_cache: false, pending: 0, fetched_at: 0, lists: json!([]) }),
        ListPlan::Serve => {
            let (payload, at) = cached.expect("Serve implies a cache");
            serve(&payload, at, false)
        }
        ListPlan::ServeAndRefresh => {
            let (payload, at) = cached.expect("ServeAndRefresh implies a cache");
            spawn_list_refresh(&app, user_id, media_type);
            serve(&payload, at, false)
        }
        ListPlan::Fetch => match fetch_and_cache(&app, &db, &api, token?.as_deref(), user_id, media_type).await {
            Ok(fetched) => {
                if fetched.1 == 0 {
                    spawn_list_refresh(&app, user_id, media_type);
                }
                Ok(fetched_result(fetched, db.queue_len(user_id)))
            }
            // Offline or throttled falls back to the cache; `Auth` does not, since a rejected token must reach the frontend.
            Err(ApiError::Network(_) | ApiError::Retryable(_)) => {
                // Read again, since an edit may have landed while the request was out.
                let (payload, at) = db
                    .cached_list_with_age(user_id, media_type)
                    .ok_or_else(|| "Offline and no local list cache available yet".to_string())?;
                // The cache did not move, but the projection file can still be missing; refreshing is idempotent.
                crate::widgets::refresh(&app);
                serve(&payload, at, true)
            }
            Err(e) => Err(e.into()),
        },
    }
}

#[derive(serde::Serialize, specta::Type)]
pub struct MutationResult {
    /// true if the change was queued offline
    pub(crate) queued: bool,
    #[specta(type = Option<crate::commands::Json>)]
    pub(crate) entry: Option<Value>,
}

/// Core of list saving, also used by the scrobbler: straight to the API when online, into the queue when offline.
pub(crate) async fn save_entry_core(
    app: &AppHandle,
    db: &Db,
    api: &AniList,
    editor: &Editor,
    input: Value,
) -> Result<MutationResult, String> {
    let account = match editor {
        Editor::Now(account) => account,
        Editor::Later(user_id) => return queue_for_later(db, *user_id, "save", &input),
    };
    save_entry(db, api, account, input, &|drained| report_dropped(app, drained)).await
}

/// Puts an edit that cannot be sent now into the queue, and answers that it waits there.
fn queue_for_later(db: &Db, user_id: i64, kind: &str, input: &Value) -> Result<MutationResult, String> {
    queue_push_deduped(db, user_id, kind, &input.to_string())?;
    Ok(MutationResult { queued: true, entry: None })
}

/// The same save without the app, for a widget's button pressed while Karasu is not running; `report` hears of a drain.
pub(crate) async fn save_entry(
    db: &Db,
    api: &AniList,
    account: &Account,
    mut input: Value,
    report: &(dyn Fn(&Drained) + Sync),
) -> Result<MutationResult, String> {
    // The format rides along here rather than from callers, because the scrobbler saves through this path too.
    if let Some(vars) = input.as_object_mut() {
        vars.insert("scoreFormat".into(), json!(account.score_format));
    }
    // A skipped drain takes the failed exit: a live write would otherwise be overwritten by older rows it still holds.
    if db.queue_len(account.user_id) > 0 {
        match process_queue(db, api, account, report).await {
            Ok(drained) if !drained.skipped => {}
            _ => {
                queue_push_deduped(db, account.user_id, "save", &input.to_string())?;
                return Ok(MutationResult { queued: true, entry: None });
            }
        }
    }

    match api.query_from("save", Some(&account.token), SAVE_MUTATION, input.clone()).await {
        // Queued rather than raised for anything that could work later, or the edit is lost outright.
        Err(e) if e.is_retryable() => {
            queue_push_deduped(db, account.user_id, "save", &input.to_string())?;
            Ok(MutationResult { queued: true, entry: None })
        }
        Ok(data) => {
            let entry = data.get("SaveMediaListEntry").cloned();
            // The scrobbler's anti-regression guards read this cache, so it is patched from what AniList accepted.
            if let Some(echo) = entry.as_ref() {
                cache_entry_echo(db, account.user_id, echo);
            }
            Ok(MutationResult { queued: false, entry })
        }
        Err(e) => Err(e.into()),
    }
}

/// Mirrors an entry `user_id` saved into the SQLite list cache; anything absent from the echo is left alone, not blanked.
fn cache_entry_echo(db: &Db, user_id: i64, echo: &Value) {
    let Some(media_id) = echo
        .get("mediaId")
        .and_then(|v| v.as_i64())
        .or_else(|| echo.pointer("/media/id").and_then(|v| v.as_i64()))
    else {
        return;
    };
    let media_type = echo
        .pointer("/media/type")
        .and_then(|v| v.as_str())
        .unwrap_or("ANIME");
    let mut patch = serde_json::Map::new();
    for field in [
        "progress",
        "progressVolumes",
        "status",
        "score",
        "repeat",
        "notes",
        "private",
        "startedAt",
        "completedAt",
        "customLists",
        "hiddenFromStatusLists",
        "updatedAt",
    ] {
        if let Some(v) = echo.get(field) {
            if !v.is_null() {
                patch.insert(field.into(), v.clone());
            }
        }
    }
    // Only where the list query carries them, so an account without category scores keeps a list without them.
    if viewer_advanced_scoring(db, media_type) {
        if let Some(scores) = echo.get("advancedScores").filter(|v| !v.is_null()) {
            patch.insert("advancedScores".into(), scores.clone());
        }
    }
    // A first add has no cached entry to patch, so its list is marked for a fetch, which `refresh_after_adds` starts.
    if !db.cache_patch_entry(user_id, media_type, media_id, &Value::Object(patch)) {
        db.cache_mark_stale(user_id, media_type);
        if let Ok(kind) = validate_media_type(media_type) {
            FIRST_ADDS.lock().unwrap_or_else(|e| e.into_inner()).note(user_id, kind, Instant::now());
        }
    }
}

/// Saves a list entry; offline, the change is queued and synced later.
#[tauri::command]
pub async fn save_list_entry(
    app: AppHandle,
    db: State<'_, Db>,
    api: State<'_, AniList>,
    input: Json,
) -> Result<MutationResult, String> {
    let input = input.0;
    save_entry_core(&app, &db, &api, &editor(&db)?, input).await
}

/// What a bulk edit managed and what stopped it; two fields, because a run can both write hundreds and fail.
#[derive(serde::Serialize, specta::Type)]
pub struct BulkResult {
    #[specta(type = crate::commands::Num)]
    pub updated: usize,
    /// The failure that ended the run; whatever `updated` counts is already written and not undone by it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Splits ids into request-sized chunks; pure, so the bound is tested without a network call.
pub(crate) fn bulk_chunks(ids: &[i64]) -> Vec<Vec<i64>> {
    ids.chunks(BULK_CHUNK).map(|c| c.to_vec()).collect()
}

/// One change for many entries; a struct because the command would otherwise take more than ten arguments.
#[derive(serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BulkSaveInput {
    #[specta(type = Vec<crate::commands::Num>)]
    pub ids: Vec<i64>,
    pub status: Option<String>,
    /// The format-independent raw score, never a float.
    #[specta(type = Option<crate::commands::Num>)]
    pub score_raw: Option<i64>,
    #[specta(type = Option<crate::commands::Num>)]
    pub progress: Option<i64>,
    #[specta(type = Option<crate::commands::Num>)]
    pub progress_volumes: Option<i64>,
    #[specta(type = Option<crate::commands::Num>)]
    pub repeat: Option<i64>,
    pub private: Option<bool>,
    /// Back onto the status lists, for entries a deleted custom list would otherwise leave on no list at all.
    pub hidden_from_status_lists: Option<bool>,
    /// `FuzzyDateInput`, forwarded as an opaque `{year, month, day}` because every part is nullable.
    #[specta(type = Option<crate::commands::Json>)]
    pub started_at: Option<Value>,
    #[specta(type = Option<crate::commands::Json>)]
    pub completed_at: Option<Value>,
}

/// Applies one change to many entries in a few requests, rather than one mutation per entry against the rate budget.
#[tauri::command]
pub async fn bulk_save_list_entries(
    app: AppHandle,
    db: State<'_, Db>,
    api: State<'_, AniList>,
    input: BulkSaveInput,
) -> Result<BulkResult, String> {
    let BulkSaveInput {
        ids,
        status,
        score_raw,
        progress,
        progress_volumes,
        repeat,
        private,
        hidden_from_status_lists,
        started_at,
        completed_at,
    } = input;
    if ids.is_empty() {
        return Ok(BulkResult { updated: 0, error: None });
    }
    // Every field absent is rejected, or AniList would touch every selected entry's `updatedAt` and change nothing.
    if status.is_none()
        && score_raw.is_none()
        && progress.is_none()
        && progress_volumes.is_none()
        && repeat.is_none()
        && private.is_none()
        && hidden_from_status_lists.is_none()
        && started_at.is_none()
        && completed_at.is_none()
    {
        return Err("Nothing to change".into());
    }
    let account = signed_in(&db)?;

    // Anything queued lands first, and a bulk edit cannot be queued itself, so a skipped drain has to refuse.
    if db.queue_len(account.user_id) > 0 {
        let drained = process_queue(&db, &api, &account, &|d| report_dropped(&app, d)).await?;
        if drained.skipped {
            // A stable code, not a sentence; `lib/backendError.ts` turns it into the reader's language.
            return Err("queue.busy".into());
        }
    }

    let mut updated = 0usize;
    let mut failure = None;
    for chunk in bulk_chunks(&ids) {
        let vars = json!({
            "ids": chunk,
            "status": status,
            "scoreRaw": score_raw,
            "progress": progress,
            "progressVolumes": progress_volumes,
            "repeat": repeat,
            "private": private,
            "hiddenFromStatusLists": hidden_from_status_lists,
            "startedAt": started_at,
            "completedAt": completed_at,
            "scoreFormat": account.score_format,
        });
        // No queue for a bulk edit, which would replay per entry; the first failure stops the run but keeps the count.
        match api.query_from("bulk", Some(&account.token), UPDATE_ENTRIES_MUTATION, vars).await {
            Ok(data) => {
                let echoed = data
                    .pointer("/UpdateMediaListEntries")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                updated += echoed.len();
                // Each accepted chunk is mirrored as it lands, so a run that dies halfway leaves the cache agreeing.
                for entry in &echoed {
                    cache_entry_echo(&db, account.user_id, entry);
                }
            }
            Err(e) => {
                failure = Some(String::from(e));
                break;
            }
        }
    }
    Ok(BulkResult { updated, error: failure })
}

#[tauri::command]
pub async fn delete_list_entry(
    app: AppHandle,
    db: State<'_, Db>,
    api: State<'_, AniList>,
    id: crate::commands::Num,
) -> Result<MutationResult, String> {
    let id = id.0;
    let editor = editor(&db)?;
    let input = json!({ "id": id });
    let account = match editor {
        Editor::Now(account) => account,
        Editor::Later(user_id) => return queue_for_later(&db, user_id, "delete", &input),
    };

    // A skipped drain takes the failed exit, or an older queued save replays after the delete and recreates the row.
    if db.queue_len(account.user_id) > 0 {
        match process_queue(&db, &api, &account, &|d| report_dropped(&app, d)).await {
            Ok(drained) if !drained.skipped => {}
            _ => {
                queue_push_deduped(&db, account.user_id, "delete", &input.to_string())?;
                return Ok(MutationResult { queued: true, entry: None });
            }
        }
    }

    match api.query_from("delete", Some(&account.token), DELETE_MUTATION, input.clone()).await {
        Ok(_) => {
            // A deleted entry left in the cache stays a scrobble candidate, and a scrobble would recreate it.
            db.cache_forget_entry_id(account.user_id, id);
            Ok(MutationResult { queued: false, entry: None })
        }
        Err(e) if e.is_retryable() => {
            queue_push_deduped(&db, account.user_id, "delete", &input.to_string())?;
            Ok(MutationResult { queued: true, entry: None })
        }
        Err(e) => Err(e.into()),
    }
}

// --- Local-only profile mode ------------------------------------------------

pub(crate) fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Current profile mode: "anilist" (default) or "local".
pub(crate) fn profile_mode(db: &Db) -> String {
    db.kv_get("profile_mode")
        .unwrap_or_else(|| "anilist".to_string())
}

#[tauri::command]
pub fn get_profile_mode(db: State<'_, Db>) -> String {
    profile_mode(&db)
}

/// Switches into account-free local mode and deletes the token, which survives a reinstall the database does not.
#[tauri::command]
pub fn enable_local_mode(db: State<'_, Db>) -> Result<(), String> {
    // Through the one switch, so nothing of the outgoing account sits behind the account-free list.
    crate::commands::auth::switch_identity(&db, crate::commands::auth::Identity::Local)
}

/// Loads the local list for a media type, shaped exactly like the online `ListResult` so the UI is identical.
#[tauri::command]
pub fn local_fetch_list(
    db: State<'_, Db>,
    media_type: String,
) -> Result<ListResult, String> {
    let media_type = validate_media_type(&media_type)?;
    let lists: Value = serde_json::from_str(&db.local_list_json(media_type))
        .unwrap_or_else(|_| json!([]));
    Ok(ListResult {
        from_cache: false,
        pending: 0,
        // The local list is the database itself; it is always as fresh as now.
        fetched_at: unix_now(),
        lists,
    })
}

/// Saves a local entry; a first add supplies `media` so the list renders offline, later edits may omit it.
#[tauri::command]
pub fn local_save_entry(
    db: State<'_, Db>,
    input: Json,
) -> Result<MutationResult, String> {
    let input = input.0;
    let media_id = input
        .get("mediaId")
        .and_then(|v| v.as_i64())
        .ok_or("mediaId required")?;
    let media_type = input
        .get("mediaType")
        .and_then(|v| v.as_str())
        .or_else(|| input.pointer("/media/type").and_then(|v| v.as_str()))
        .map(str::to_string)
        .or_else(|| db.local_find_type(media_id))
        .ok_or("mediaType required for a new local entry")?;
    validate_media_type(&media_type)?;

    // Absent means "leave it alone" for every field, exactly as it does for AniList; defaulting here reset rows.
    let status = input.get("status").and_then(|v| v.as_str());
    let progress = input.get("progress").and_then(|v| v.as_i64());
    let progress_volumes = input.get("progressVolumes").and_then(|v| v.as_i64());
    let score = input.get("score").and_then(|v| v.as_f64());
    let repeat = input.get("repeat").and_then(|v| v.as_i64());
    let notes = input.get("notes").and_then(|v| v.as_str());
    let media_json = input
        .get("media")
        .filter(|m| !m.is_null())
        .map(|m| m.to_string());
    let private = input.get("private").and_then(|v| v.as_bool());
    let started_at = fuzzy_date_text(&input, "startedAt");
    let completed_at = fuzzy_date_text(&input, "completedAt");
    let ts = now_ms();

    db.local_upsert(crate::db::LocalWrite {
        media_id,
        media_type: &media_type,
        status,
        progress,
        progress_volumes,
        score,
        repeat,
        notes,
        private,
        started_at: started_at.as_deref(),
        completed_at: completed_at.as_deref(),
        media_json: media_json.as_deref(),
        updated_ms: ts,
    })?;

    // Only the facts this call established; echoing the scalars would fabricate values the row may still hold.
    Ok(MutationResult {
        queued: false,
        entry: Some(json!({
            "id": media_id,
            "mediaId": media_id,
            "updatedAt": ts / 1000,
        })),
    })
}

/// A `FuzzyDate` argument as the JSON text the local list stores; null folds into `None`, as AniList treats it.
fn fuzzy_date_text(input: &Value, key: &str) -> Option<String> {
    input
        .get(key)
        .filter(|v| v.is_object())
        .map(|v| v.to_string())
}

/// Deletes a local entry; in local mode the frontend entry id equals the media id.
#[tauri::command]
pub fn local_delete_entry(db: State<'_, Db>, id: crate::commands::Num) -> Result<MutationResult, String> {
    let id = id.0;
    if let Some(media_type) = db.local_find_type(id) {
        db.local_delete(id, &media_type)?;
    }
    Ok(MutationResult { queued: false, entry: None })
}

/// All local rows across both media types with their media metadata, for the sign-in merge's conflict prompt.
#[tauri::command]
pub fn local_all_entries(db: State<'_, Db>) -> Json {
    let rows: Vec<Value> = db
        .local_all()
        .into_iter()
        .map(|r| {
            let media: Value = r
                .media_json
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or(Value::Null);
            json!({
                "mediaId": r.media_id,
                "mediaType": r.media_type,
                "status": r.status,
                "progress": r.progress,
                "progressVolumes": r.progress_volumes,
                "score": r.score,
                "repeat": r.repeat,
                "notes": r.notes,
                // Everything the local row holds, because the merge pushes this and then deletes the local copy.
                "private": r.private,
                "startedAt": Db::fuzzy_date(r.started_at.as_deref()),
                "completedAt": Db::fuzzy_date(r.completed_at.as_deref()),
                "updatedAt": r.updated_ms / 1000,
                "media": media,
            })
        })
        .collect();
    Json(json!(rows))
}

/// What a drain did; more than one number, because a dropped row is something the user typed and will not get back.
#[derive(Clone, Default)]
pub(crate) struct Drained {
    /// Whose queue it was; the report is for that account alone.
    pub user_id: i64,
    pub flushed: usize,
    /// One message per queued edit AniList refused permanently.
    pub dropped: Vec<String>,
    /// Another drain held the lock, so this call did nothing; without it, contention looks exactly like an empty queue.
    pub skipped: bool,
    /// Queued saves left unsent because AniList holds a newer change to the same entry.
    pub overtaken: usize,
}

/// What a queued payload is about, shared by the dedupe and the sync panel so the two cannot disagree.
pub(crate) struct QueueParts {
    /// `mediaId` for a save, the list-entry `id` for a delete; the number spaces overlap, `kind` tells them apart.
    pub subject: i64,
    /// The non-null fields the payload changes, sorted, `scoreFormat` excluded.
    pub fields: Vec<String>,
}

pub(crate) fn queue_parts(kind: &str, payload: &str) -> Option<QueueParts> {
    let value: Value = serde_json::from_str(payload).ok()?;
    let obj = value.as_object()?;
    let subject = match kind {
        "save" => obj.get("mediaId")?.as_i64()?,
        "delete" => obj.get("id")?.as_i64()?,
        _ => return None,
    };
    let mut fields: Vec<String> = obj
        .iter()
        .filter(|(k, v)| {
            k.as_str() != "scoreFormat"
                && !v.is_null()
                // The subject names the entry, it is not a change to it.
                && k.as_str() != if kind == "save" { "mediaId" } else { "id" }
        })
        .map(|(k, _)| k.clone())
        .collect();
    fields.sort_unstable();
    Some(QueueParts { subject, fields })
}

/// The dedupe key: kind, subject and the non-null fields, so a progress edit cannot swallow a status edit.
pub(crate) fn queue_key(kind: &str, payload: &str) -> Option<String> {
    let QueueParts { subject, fields } = queue_parts(kind, payload)?;
    Some(format!("{kind}:{subject}:{}", fields.join(",")))
}

/// Queues a mutation for the account it was made under, dropping any it makes redundant.
fn queue_push_deduped(db: &Db, user_id: i64, kind: &str, payload: &str) -> Result<(), String> {
    if let Some(key) = queue_key(kind, payload) {
        for row in db.queue_all(user_id) {
            if queue_key(&row.kind, &row.payload).as_deref() == Some(key.as_str()) {
                db.queue_remove(row.id);
            }
        }
    }
    db.queue_push(user_id, kind, payload)
}

/// Queues a save a caller gave up waiting for, under the same rules as one AniList could not take.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn queue_save(db: &Db, user_id: i64, input: &Value) -> Result<(), String> {
    queue_push_deduped(db, user_id, "save", &input.to_string())
}

/// Sends what is waiting, for the job that runs once the phone is back online; the count is what still waits.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) async fn flush_waiting(db: &Db, api: &AniList, account: &Account, report: &(dyn Fn(&Drained) + Sync)) -> usize {
    if let Err(e) = process_queue(db, api, account, report).await {
        crate::logging::debug("queue", format!("still waiting: {e}"));
    }
    db.queue_len(account.user_id)
}

/// One drain at a time, process-wide, taken with `try_lock` and skipped rather than awaited behind a sleeping drain.
static DRAIN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Whether a drain is running, readable without touching `DRAIN`, so a status poll can never make a drain skip.
static DRAINING: AtomicBool = AtomicBool::new(false);

/// Sets `DRAINING` for as long as it lives; a `Drop` guard, because `process_queue` has three exits including a panic.
struct DrainMark;

impl DrainMark {
    fn set() -> Self {
        DRAINING.store(true, Ordering::Release);
        DrainMark
    }
}

impl Drop for DrainMark {
    fn drop(&mut self) {
        DRAINING.store(false, Ordering::Release);
    }
}

pub(crate) fn drain_in_flight() -> bool {
    DRAINING.load(Ordering::Acquire)
}

/// The queued row a drain is sending, so a discard cannot claim to have stopped it.
static SENDING: std::sync::Mutex<Option<i64>> = std::sync::Mutex::new(None);

/// Holds `SENDING` for one row; a `Drop` guard, because a drain also ends when its caller stops waiting.
struct Sending;

impl Sending {
    /// Takes the row, unless it is gone; check and claim share one lock, so a discard falls clearly before or after.
    fn claim(db: &Db, id: i64) -> Option<Self> {
        let mut sending = SENDING.guard();
        db.queue_has(id).then(|| {
            *sending = Some(id);
            Sending
        })
    }
}

impl Drop for Sending {
    fn drop(&mut self) {
        *SENDING.guard() = None;
    }
}

/// What a drain has done so far; dropping it reports what was thrown away, however the drain ends.
struct Tally<'a> {
    drained: Drained,
    report: &'a (dyn Fn(&Drained) + Sync),
}

impl Drop for Tally<'_> {
    fn drop(&mut self) {
        if self.drained.overtaken > 0 || !self.drained.dropped.is_empty() {
            (self.report)(&self.drained);
        }
    }
}

/// Sends the queue in order until it is through or AniList cannot be reached; `report` hears of every edit thrown away.
async fn process_queue(
    db: &Db,
    api: &AniList,
    account: &Account,
    report: &(dyn Fn(&Drained) + Sync),
) -> Result<Drained, String> {
    // Only this account's rows: the queue outlives a sign-out, and an unscoped read drains one user's edits onto another.
    let user_id = account.user_id;
    let token = account.token.as_str();
    let mut tally = Tally { drained: Drained { user_id, ..Drained::default() }, report };
    // Someone else is already draining; their pass covers these rows.
    let Ok(_drain) = DRAIN.try_lock() else {
        return Ok(Drained { user_id, skipped: true, ..Drained::default() });
    };
    let _mark = DrainMark::set();
    let rows = db.queue_all(user_id);
    let remote = remote_updates(api, token, user_id, &rows).await?;
    for row in rows {
        let (id, kind, payload) = (row.id, row.kind, row.payload);
        // Discarded or replaced since the rows were read.
        let Some(_sending) = Sending::claim(db, id) else { continue };
        // A save older than what AniList now holds would undo an edit made elsewhere since, so it is not sent.
        let subject = queue_parts(&kind, &payload).map(|p| p.subject).filter(|_| kind == "save");
        let sent_key = subject.map(|m| format!("{QUEUE_SENT_PREFIX}{user_id}:{m}"));
        let own = sent_key.as_ref().and_then(|k| db.kv_get(k)?.parse().ok()).unwrap_or(0);
        if is_overtaken(row.created_at.max(own), subject.and_then(|m| remote.get(&m).copied())) {
            crate::logging::info("queue", "a queued save is older than its entry on AniList; not sending it");
            db.queue_remove(id);
            tally.drained.overtaken += 1;
            continue;
        }
        let mut variables: Value =
            serde_json::from_str(&payload).unwrap_or_else(|_| json!({}));
        // The format is re-stamped at drain time; `advancedScores` cannot be, since the payload lacks its category names.
        if kind == "save" {
            if let Some(vars) = variables.as_object_mut() {
                vars.insert("scoreFormat".into(), json!(account.score_format));
            }
        }
        let mutation = if kind == "delete" { DELETE_MUTATION } else { SAVE_MUTATION };
        let sent = |at: i64| {
            if let Some(key) = &sent_key {
                db.kv_advance_max(key, at);
            }
        };
        // Before the request too: one that is cut off can have landed all the same.
        sent(unix_now());
        match api.query_from("drain", Some(token), mutation, variables).await {
            Ok(data) => {
                sent(data.pointer("/SaveMediaListEntry/updatedAt").and_then(Value::as_i64).unwrap_or(0));
                mirror_drained(db, user_id, &kind, &payload, &data);
                db.queue_remove(id);
                tally.drained.flushed += 1;
            }
            Err(e) if e.is_retryable() => {
                sent(unix_now());
                return Err(e.into());
            }
            Err(e) => {
                let reason = String::from(e);
                crate::logging::warn(
                    "queue",
                    format!("AniList refused a queued {kind} for good; dropping it: {reason}"),
                );
                db.queue_remove(id);
                tally.drained.dropped.push(reason);
            }
        }
    }
    // Kept while anything waits, since an edit can have been queued behind the save just sent.
    if db.queue_len(user_id) == 0 {
        db.kv_delete_prefix(&format!("{QUEUE_SENT_PREFIX}{user_id}:"));
    }
    Ok(tally.drained.clone())
}

/// When a drain last sent a save of a title, so what it left queued is not measured against its own change.
const QUEUE_SENT_PREFIX: &str = "queue_sent:";

/// How far this machine's clock may trail AniList's before a queued save counts as older than the entry it changes.
const CLOCK_SLACK_SECS: i64 = 120;

/// Whether AniList's copy of an entry changed after a save was queued; an entry it does not hold overtakes nothing.
fn is_overtaken(queued_at: i64, remote_updated_at: Option<i64>) -> bool {
    remote_updated_at.is_some_and(|at| at > queued_at + CLOCK_SLACK_SECS)
}

const QUEUE_CHECK_QUERY: &str = "query ($userId: Int, $ids: [Int]) { Page(perPage: 50) { mediaList(userId: $userId, mediaId_in: $ids) { mediaId updatedAt } } }";

/// When AniList last changed each entry a queued save is about; only a failure worth retrying stops the drain.
async fn remote_updates(
    api: &AniList,
    token: &str,
    user_id: i64,
    rows: &[crate::db::QueuedRow],
) -> Result<std::collections::HashMap<i64, i64>, String> {
    let mut ids: Vec<i64> = rows
        .iter()
        .filter(|r| r.kind == "save")
        .filter_map(|r| queue_parts(&r.kind, &r.payload).map(|p| p.subject))
        .collect();
    ids.sort_unstable();
    ids.dedup();
    let mut found = std::collections::HashMap::new();
    for chunk in ids.chunks(50) {
        let variables = json!({ "userId": user_id, "ids": chunk });
        match api.query_from("drainCheck", Some(token), QUEUE_CHECK_QUERY, variables).await {
            Ok(data) => found.extend(read_remote_updates(&data)),
            Err(e) if e.is_retryable() => return Err(e.into()),
            // A refused check must not hold the queue for good; the saves go out as they did before there was one.
            Err(e) => crate::logging::warn("queue", format!("cannot compare the queue with AniList: {}", String::from(e))),
        }
    }
    Ok(found)
}

/// The `mediaId` to `updatedAt` pairs of a check's answer; a row missing either is left out.
fn read_remote_updates(data: &Value) -> Vec<(i64, i64)> {
    data.pointer("/Page/mediaList")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|e| Some((e.get("mediaId")?.as_i64()?, e.get("updatedAt")?.as_i64()?)))
                .collect()
        })
        .unwrap_or_default()
}

/// Mirrors a drained edit into the cache as its live twin does, since the scrobbler's guards read the cache as truth.
fn mirror_drained(db: &Db, user_id: i64, kind: &str, payload: &str, data: &Value) {
    if kind == "delete" {
        if let Some(parts) = queue_parts(kind, payload) {
            db.cache_forget_entry_id(user_id, parts.subject);
        }
    } else if let Some(echo) = data.get("SaveMediaListEntry") {
        cache_entry_echo(db, user_id, echo);
    }
}

/// Tells the user through the bell when a queued edit was thrown away, since a drop is otherwise silent.
pub(crate) fn report_dropped(app: &AppHandle, drained: &Drained) {
    // The account may have changed while the drain ran, and the bell and the toast speak to whoever is signed in now.
    if viewer_id(&app.state::<Db>()) != Some(drained.user_id) {
        return;
    }
    for body in dropped_bodies(drained) {
        // No media id: one report can stand for several titles, and a row opening one of them would misreport the rest.
        crate::alerts::notify::notify(app, "queue", crate::i18n::Msg::QueueTitle, body, None);
    }
}

/// The same report as bell rows alone, for a drain with no app to toast from.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn record_dropped(db: &Db, drained: &Drained) {
    let lang = crate::i18n::lang(db);
    let title = crate::i18n::text(lang, crate::i18n::Msg::QueueTitle);
    for body in dropped_bodies(drained) {
        let body = crate::i18n::text(lang, body);
        if let Err(e) = db.notif_insert("queue", &title, &body, now_ms(), None, Some(drained.user_id)) {
            crate::logging::error("queue", format!("cannot record a dropped edit: {e}"));
        }
    }
}

/// What a drain has to say for itself, if anything: edits AniList overtook, and edits it refused.
fn dropped_bodies(drained: &Drained) -> Vec<crate::i18n::Msg<'_>> {
    let mut out = Vec::new();
    if drained.overtaken > 0 {
        out.push(crate::i18n::Msg::QueueOvertaken { count: drained.overtaken });
    }
    if let Some(first) = drained.dropped.first() {
        out.push(match drained.dropped.len() {
            1 => crate::i18n::Msg::QueueBodyOne { reason: first },
            n => crate::i18n::Msg::QueueBodyMany { count: n, reason: first },
        });
    }
    out
}

/// One queued edit, described rather than replayed; the payload itself never crosses to the frontend.
#[derive(serde::Serialize, specta::Type)]
pub struct QueuedEdit {
    #[specta(type = crate::commands::Num)]
    pub id: i64,
    /// `"save"` or `"delete"`.
    pub kind: String,
    /// The media id for a save, the list-entry id for a delete, `None` when the payload does not parse but still a row.
    #[specta(type = Option<crate::commands::Num>)]
    pub subject: Option<i64>,
    /// The fields this edit changes, for the row's summary line.
    pub fields: Vec<String>,
    #[serde(rename = "queuedAt")]
    #[specta(type = crate::commands::Num)]
    pub queued_at: i64,
}

/// Everything the sync panel renders, at the cost of no AniList request, which is what makes polling it acceptable.
#[derive(serde::Serialize, specta::Type)]
pub struct SyncStatus {
    /// Signed in to AniList; false in local mode, where an empty queue is not the same statement.
    pub connected: bool,
    pub draining: bool,
    pub queued: Vec<QueuedEdit>,
    pub rate: RateSnapshot,
    /// Recent AniList traffic, newest first, so the panel can show what moved the headroom.
    pub recent: Vec<RequestLogEntry>,
    /// Requests per source since the app started, so the panel can say who is spending the budget.
    pub traffic: crate::anilist::client::TrafficSnapshot,
    /// Requests begun and not yet answered, oldest first.
    #[serde(rename = "inFlight")]
    pub in_flight: Vec<crate::anilist::client::InFlightRequest>,
    /// When each background pass runs next.
    pub upcoming: Vec<crate::schedule::ScheduledPass>,
    /// How long each cached list is still served without a request; past that, the next read refreshes it.
    pub lists: Vec<ListFreshness>,
}

#[derive(serde::Serialize, specta::Type, Debug, PartialEq)]
pub struct ListFreshness {
    #[serde(rename = "mediaType")]
    pub media_type: &'static str,
    /// Zero once stale: the next time a screen reads the list, it asks AniList.
    #[serde(rename = "freshForMs")]
    #[specta(type = crate::commands::Num)]
    pub fresh_for_ms: u64,
}

/// The freshness `list_plan` would act on, per list that has a cache at all.
fn list_freshness(stamps: &[(&'static str, Option<i64>)], now: i64) -> Vec<ListFreshness> {
    stamps
        .iter()
        .filter_map(|(media_type, at)| {
            at.map(|at| ListFreshness {
                media_type,
                fresh_for_ms: ((at + LIST_FRESH_SECS - now).max(0) as u64) * 1000,
            })
        })
        .collect()
}

/// The state of the sync, for the panel behind the pending badge.
#[tauri::command]
pub async fn sync_status(
    db: State<'_, Db>,
    api: State<'_, AniList>,
) -> Result<SyncStatus, String> {
    let viewer = viewer_id(&db);
    let queued = viewer
        .map(|user_id| {
            db.queue_all(user_id)
                .into_iter()
                .map(|row| {
                    let parts = queue_parts(&row.kind, &row.payload);
                    QueuedEdit {
                        id: row.id,
                        subject: parts.as_ref().map(|p| p.subject),
                        fields: parts.map(|p| p.fields).unwrap_or_default(),
                        kind: row.kind,
                        queued_at: row.created_at,
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(SyncStatus {
        connected: viewer.is_some(),
        draining: drain_in_flight(),
        queued,
        rate: api.rate_snapshot().await,
        recent: api.request_log().await,
        traffic: api.traffic_snapshot(),
        in_flight: api.in_flight(),
        upcoming: crate::schedule::snapshot(),
        lists: viewer
            .map(|user_id| {
                let stamps = ["ANIME", "MANGA"].map(|t| (t, db.cached_list_fetched_at(user_id, t)));
                list_freshness(&stamps, unix_now())
            })
            .unwrap_or_default(),
    })
}

/// The discard behind the command; the edit being sent right now is refused, since it may already have landed.
fn discard_queued(db: &Db, user_id: i64, id: i64) -> Result<bool, String> {
    let sending = SENDING.guard();
    if *sending == Some(id) {
        return Err("queue.busy".into());
    }
    Ok(db.queue_remove_for(user_id, id))
}

/// Discards one queued edit, scoped to the signed-in account in the DELETE itself since the id may straddle a sign-out.
#[tauri::command]
pub fn discard_queued_edit(db: State<'_, Db>, id: crate::commands::Num) -> Result<bool, String> {
    let id = id.0;
    let user_id = viewer_id(&db).ok_or("Not connected to AniList")?;
    discard_queued(&db, user_id, id)
}

/// Manually triggered sync of the offline queue (e.g. a button in the UI).
#[tauri::command]
pub async fn flush_queue(
    app: AppHandle,
    db: State<'_, Db>,
    api: State<'_, AniList>,
) -> Result<u32, String> {
    let account = signed_in(&db)?;
    let drained = process_queue(&db, &api, &account, &|d| report_dropped(&app, d)).await?;
    Ok(drained.flushed as u32)
}

#[cfg(test)]
mod tests {
    use super::{
        bulk_chunks, is_overtaken, list_freshness, list_plan, mirror_drained, queue_for_later, queue_key, queue_parts,
        read_remote_updates, store_fetched_list, AniList, Db, ListFreshness, ListPlan, LockExt, BULK_CHUNK, CLOCK_SLACK_SECS, LIST_FRESH_SECS,
    };

    fn run<T>(f: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
    }

    fn account() -> super::Account {
        super::Account { token: "one".into(), user_id: 1, score_format: "POINT_10" }
    }

    /// A database signed in as account 1, and the step that signs account 2 in while a request is out.
    fn switched_mid_request() -> (std::sync::Arc<crate::db::Db>, impl FnOnce() + Send + 'static) {
        let db = std::sync::Arc::new(crate::db::tests::mem_db());
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        for user in [1, 2] {
            let list = serde_json::json!([{ "name": "Watching", "entries": [
                { "id": user, "mediaId": 100, "status": "CURRENT", "progress": 3 }
            ] }]);
            db.cache_list(user, "ANIME", &list.to_string()).unwrap();
        }
        let other = db.clone();
        (db, move || other.kv_set("anilist_viewer", r#"{"id":2}"#).unwrap())
    }

    /// A save AniList could not take waits for the account it was made under, whoever is signed in by then.
    #[test]
    fn a_save_that_fails_after_a_switch_is_queued_for_the_account_that_made_it() {
        let (db, switch) = switched_mid_request();
        let api = crate::anilist::client::AniList::answering(500, "{}", switch);
        let input = serde_json::json!({ "mediaId": 100, "progress": 4 });
        let saved = run(super::save_entry(&db, &api, &account(), input, &|_| {})).unwrap();
        assert!(saved.queued);
        assert_eq!((db.queue_len(1), db.queue_len(2)), (1, 0));
    }

    /// The echo of a save lands in the cached list of the account that saved, not in the one now signed in.
    #[test]
    fn a_save_that_lands_after_a_switch_patches_its_own_account() {
        let (db, switch) = switched_mid_request();
        let echo = r#"{"data":{"SaveMediaListEntry":{"id":1,"mediaId":100,"progress":4,"media":{"type":"ANIME"}}}}"#;
        let api = crate::anilist::client::AniList::answering(200, echo, switch);
        let input = serde_json::json!({ "mediaId": 100, "progress": 4 });
        run(super::save_entry(&db, &api, &account(), input, &|_| {})).unwrap();
        let progress = |user| {
            let lists: serde_json::Value = serde_json::from_str(&db.cached_list(user, "ANIME").unwrap()).unwrap();
            lists[0]["entries"][0]["progress"].as_i64()
        };
        assert_eq!((progress(1), progress(2)), (Some(4), Some(3)));
    }

    /// An edit made while the sign-in cannot be read has to be a queue row, or saying that it waits would be untrue.
    #[test]
    fn an_edit_that_cannot_be_sent_now_waits_in_the_queue() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":7}"#).unwrap();
        let out = queue_for_later(&db, 7, "save", &serde_json::json!({ "mediaId": 5, "progress": 3 })).unwrap();
        assert!(out.queued && out.entry.is_none());
        assert_eq!(db.queue_len(7), 1);
    }

    /// A list asked for before the account changed its score format arrives on the old scale, so it must not count as fresh.
    #[test]
    fn a_list_fetched_on_an_outdated_score_format_is_stale_at_once() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":1,"mediaListOptions":{"scoreFormat":"POINT_100"}}"#).unwrap();
        store_fetched_list(&db, 1, "ANIME", "POINT_100", "[]", 0).unwrap();
        store_fetched_list(&db, 1, "MANGA", "POINT_10", "[]", 0).unwrap();
        assert!(db.cached_list_fetched_at(1, "ANIME").unwrap() > 0);
        assert_eq!(db.cached_list_fetched_at(1, "MANGA"), Some(0));
    }

    /// An edit made elsewhere after the save was queued wins; one made before it, or no entry at all, does not.
    #[test]
    fn a_queued_save_is_overtaken_only_by_a_later_change_on_anilist() {
        assert!(is_overtaken(1_000, Some(1_000 + CLOCK_SLACK_SECS + 1)));
        assert!(!is_overtaken(1_000, Some(1_000 + CLOCK_SLACK_SECS)));
        assert!(!is_overtaken(1_000, Some(900)));
        assert!(!is_overtaken(1_000, None));
    }

    #[test]
    fn the_check_reads_each_entry_and_skips_a_row_without_its_stamp() {
        let data = serde_json::json!({ "Page": { "mediaList": [
            { "mediaId": 5, "updatedAt": 77 },
            { "mediaId": 6 },
            { "mediaId": 7, "updatedAt": 99 }
        ] } });
        assert_eq!(read_remote_updates(&data), vec![(5, 77), (7, 99)]);
        assert!(read_remote_updates(&serde_json::json!({ "Page": null })).is_empty());
    }

    /// The panel's countdown ends exactly where `list_plan` stops serving the cache.
    #[test]
    fn list_freshness_runs_out_where_the_plan_starts_refreshing() {
        let now = 10_000;
        let got = list_freshness(&[("ANIME", Some(now - 60)), ("MANGA", None)], now);
        assert_eq!(got, [ListFreshness { media_type: "ANIME", fresh_for_ms: (LIST_FRESH_SECS - 60) as u64 * 1000 }]);
        let at_edge = list_freshness(&[("ANIME", Some(now - LIST_FRESH_SECS))], now);
        assert_eq!(at_edge[0].fresh_for_ms, 0);
        assert_eq!(list_plan(1, Some(LIST_FRESH_SECS), false), ListPlan::ServeAndRefresh);
        assert_eq!(list_freshness(&[("ANIME", Some(0))], now)[0].fresh_for_ms, 0, "a stale-marked list is due");
    }

    fn http(status: &str, body: &serde_json::Value) -> String {
        format!("HTTP/1.1 {status}\r\nConnection: close\r\n\r\n{body}")
    }

    /// A signed-in database, and a client whose server answers through `answer`, which may touch the database mid-request.
    fn rig(answer: impl FnMut(&Db, &str) -> String + Send + 'static) -> (std::sync::Arc<Db>, AniList) {
        let db = std::sync::Arc::new(crate::db::tests::mem_db());
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let (theirs, mut answer) = (db.clone(), answer);
        let api = AniList::at(crate::net::serve_with(move |body| answer(&theirs, body)));
        (db, api)
    }

    fn progress_list(rows: &[(i64, i64)]) -> serde_json::Value {
        let entries: Vec<_> = rows
            .iter()
            .map(|(media, progress)| serde_json::json!({ "id": media * 10, "mediaId": media, "progress": progress }))
            .collect();
        serde_json::json!([{ "name": "Watching", "entries": entries }])
    }

    fn cached(db: &Db) -> (serde_json::Value, i64) {
        let (payload, at) = db.cached_list_with_age(1, "ANIME").unwrap();
        (serde_json::from_str(&payload).unwrap(), at)
    }

    /// The answer was computed before the edits, so it must not put the old progress or the deleted entry back.
    #[test]
    fn a_fetch_does_not_undo_what_landed_while_it_ran() {
        let old = progress_list(&[(1, 3), (2, 5)]);
        let answer = serde_json::json!({ "data": { "MediaListCollection": { "lists": old.clone() } } });
        let (db, api) = rig(move |db, _| {
            db.update_cached_progress(1, "ANIME", 1, 4, None);
            db.cache_forget_entry_id(1, 20);
            http("200 OK", &answer)
        });
        db.cache_list(1, "ANIME", &old.to_string()).unwrap();
        let (shown, at) = tauri::async_runtime::block_on(super::fetch_list(&db, &api, None, 1, "ANIME")).unwrap();
        assert_eq!(cached(&db), (progress_list(&[(1, 4)]), 0), "the edits stay and the list is due again");
        assert_eq!((shown, at), cached(&db), "and that is what the screen gets");
    }

    /// A forced read overtaken by `edits` +1s on title 1, whose cache is behind AniList in titles nobody edited here.
    fn overtaken_read(edits: usize) -> (super::ListResult, (serde_json::Value, i64), usize) {
        let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = asked.clone();
        let (db, api) = rig(move |db, _| {
            let before = count.fetch_add(1, std::sync::atomic::Ordering::SeqCst) as i64;
            if (before as usize) < edits {
                db.update_cached_progress(1, "ANIME", 1, 4 + before as u32, None);
            }
            let lists = progress_list(&[(1, 3 + before), (2, 20), (3, 7)]);
            http("200 OK", &serde_json::json!({ "data": { "MediaListCollection": { "lists": lists } } }))
        });
        db.cache_list(1, "ANIME", &progress_list(&[(1, 3), (2, 5)]).to_string()).unwrap();
        let fetched = tauri::async_runtime::block_on(super::fetch_list_settled(&db, &api, None, 1, "ANIME")).unwrap();
        (super::fetched_result(fetched, 0), cached(&db), asked.load(std::sync::atomic::Ordering::SeqCst))
    }

    /// The merge writes over AniList from this answer, so what changed there must be in it, beside the edit made here.
    #[test]
    fn an_overtaken_read_asks_again_and_returns_what_anilist_holds() {
        let (read, (kept, at), asked) = overtaken_read(1);
        let answer = progress_list(&[(1, 4), (2, 20), (3, 7)]);
        assert_eq!((&read.lists, read.from_cache, asked), (&answer, false, 2));
        assert_eq!(kept, answer);
        assert!(at > 0 && read.fetched_at > 0, "the second answer is AniList's and fresh");
    }

    /// Overtaken twice it is only the edited copy, so it says so and the merge refuses it.
    #[test]
    fn a_read_overtaken_twice_is_marked_as_the_cached_copy() {
        let (read, kept, asked) = overtaken_read(usize::MAX);
        assert_eq!((read.from_cache, asked), (true, 2), "a run of edits is no run of requests");
        assert_eq!(kept, (progress_list(&[(1, 5), (2, 5)]), 0), "the edits stay and the list is due again");
        assert_eq!((read.lists, read.fetched_at), kept);
    }

    /// A first add has no cached entry to patch, so its stale mark must survive the fetch that did not know it.
    #[test]
    fn a_first_add_during_a_fetch_leaves_the_list_due() {
        let old = progress_list(&[(1, 3)]);
        let answer = serde_json::json!({ "data": { "MediaListCollection": { "lists": old.clone() } } });
        let (db, api) = rig(move |db, _| {
            super::cache_entry_echo(db, 1, &serde_json::json!({ "mediaId": 7, "progress": 1 }));
            http("200 OK", &answer)
        });
        tauri::async_runtime::block_on(super::fetch_list(&db, &api, None, 1, "ANIME")).unwrap();
        assert_eq!(cached(&db), (old, 0), "nothing was cached yet, so the answer is kept but not trusted");
    }

    /// With no edit meanwhile the answer is the list, fresh from now.
    #[test]
    fn an_undisturbed_fetch_replaces_the_cache() {
        let new = progress_list(&[(1, 9)]);
        let answer = serde_json::json!({ "data": { "MediaListCollection": { "lists": new.clone() } } });
        let (db, api) = rig(move |_, _| http("200 OK", &answer));
        db.cache_list(1, "ANIME", &progress_list(&[(1, 3)]).to_string()).unwrap();
        db.update_cached_progress(1, "ANIME", 1, 4, None);
        tauri::async_runtime::block_on(super::fetch_list(&db, &api, None, 1, "ANIME")).unwrap();
        let (lists, at) = cached(&db);
        assert_eq!(lists, new);
        assert!(at > 0);
    }

    /// Drains share one process-wide lock and skip behind it, so the tests that drain take turns.
    static ONE_DRAIN: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn drain(db: &Db, api: &AniList) -> Result<super::Drained, String> {
        tauri::async_runtime::block_on(super::process_queue(db, api, &account(), &|_| {}))
    }

    /// Queues one save per payload for the signed-in account, all of them an hour ago.
    fn queue_an_hour_ago(db: &Db, payloads: &[&str]) {
        for payload in payloads {
            db.queue_push(1, "save", payload).unwrap();
        }
        db.0.guard().execute("UPDATE offline_queue SET created_at = created_at - 3600", []).unwrap();
    }

    fn check_answer(rows: &[(i64, i64)]) -> String {
        let list: Vec<_> = rows.iter().map(|(m, at)| serde_json::json!({ "mediaId": m, "updatedAt": at })).collect();
        http("200 OK", &serde_json::json!({ "data": { "Page": { "mediaList": list } } }))
    }

    fn save_answer(media: i64, updated_at: i64) -> String {
        let echo = serde_json::json!({ "mediaId": media, "updatedAt": updated_at, "media": { "type": "ANIME" } });
        http("200 OK", &serde_json::json!({ "data": { "SaveMediaListEntry": echo } }))
    }

    const CUT: &str = "HTTP/1.1 200 OK\r\nContent-Length: 500\r\nConnection: close\r\n\r\n{";

    /// Karasu's own save moved the entry on AniList, whether or not its answer arrived, so what it left queued still goes out.
    #[test]
    fn an_interrupted_drain_does_not_overtake_its_own_queue() {
        let _turn = ONE_DRAIN.guard();
        for first_answer_lost in [false, true] {
            let landed = super::unix_now();
            let mut asked = 0;
            let (db, api) = rig(move |_, _| {
                asked += 1;
                match (first_answer_lost, asked) {
                    (_, 1) => check_answer(&[(7, landed - 7200)]),
                    (false, 2) => save_answer(7, landed),
                    (true, 2) | (false, 3) => CUT.into(),
                    (true, 3) | (false, 4) => check_answer(&[(7, landed)]),
                    _ => save_answer(7, landed),
                }
            });
            queue_an_hour_ago(&db, &[r#"{"mediaId":7,"progress":4}"#, r#"{"mediaId":7,"scoreRaw":80}"#]);
            assert!(drain(&db, &api).is_err());
            let left = db.queue_len(1);
            let again = drain(&db, &api).unwrap();
            assert_eq!((again.flushed, again.overtaken), (left, 0), "first answer lost: {first_answer_lost}");
            assert_eq!(db.queue_len(1), 0);
        }
    }

    /// A save that waited out a throttle lands after an edit queued behind it, and must not overtake that one either.
    #[test]
    fn an_edit_queued_during_a_drain_is_not_overtaken_by_it() {
        let _turn = ONE_DRAIN.guard();
        let landed = super::unix_now() + 300;
        let mut asked = 0;
        let (db, api) = rig(move |db, _| {
            asked += 1;
            if asked == 2 {
                db.queue_push(1, "save", r#"{"mediaId":7,"scoreRaw":80}"#).unwrap();
            }
            if asked == 1 { check_answer(&[]) } else if asked == 3 { check_answer(&[(7, landed)]) } else { save_answer(7, landed) }
        });
        queue_an_hour_ago(&db, &[r#"{"mediaId":7,"progress":4}"#]);
        assert_eq!(drain(&db, &api).unwrap().flushed, 1);
        let again = drain(&db, &api).unwrap();
        assert_eq!((again.flushed, again.overtaken), (1, 0));
    }

    /// A change made elsewhere after the interrupted drain is still newer than what waits.
    #[test]
    fn a_change_after_an_interrupted_drain_still_overtakes() {
        let _turn = ONE_DRAIN.guard();
        let landed = super::unix_now();
        let mut asked = 0;
        let (db, api) = rig(move |_, _| {
            asked += 1;
            match asked {
                1 => check_answer(&[(7, landed - 7200)]),
                2 => save_answer(7, landed),
                3 => CUT.into(),
                _ => check_answer(&[(7, landed + 600)]),
            }
        });
        queue_an_hour_ago(&db, &[r#"{"mediaId":7,"progress":4}"#, r#"{"mediaId":7,"scoreRaw":80}"#]);
        assert!(drain(&db, &api).is_err());
        let again = drain(&db, &api).unwrap();
        assert_eq!((again.flushed, again.overtaken), (0, 1));
        assert!(db.kv_prefixed("queue_sent:").is_empty(), "nothing waits, so nothing is remembered");
    }

    /// A row discarded while an earlier one is out is not sent, and the one that is out cannot be discarded any more.
    #[test]
    fn a_discard_during_a_drain_is_honoured_or_refused() {
        let _turn = ONE_DRAIN.guard();
        let (told, answers) = std::sync::mpsc::channel();
        let (db, api) = rig(move |db, body| {
            if body.contains("Page(") {
                return check_answer(&[]);
            }
            for row in db.queue_all(1) {
                told.send((row.id, super::discard_queued(db, 1, row.id))).unwrap();
            }
            save_answer(7, 0)
        });
        queue_an_hour_ago(&db, &[r#"{"mediaId":7,"progress":4}"#, r#"{"mediaId":8,"progress":1}"#]);
        let ids: Vec<i64> = db.queue_all(1).iter().map(|r| r.id).collect();
        assert_eq!(drain(&db, &api).unwrap().flushed, 1, "the discarded save was sent");
        let answers: Vec<_> = answers.try_iter().collect();
        assert_eq!(answers, [(ids[0], Err("queue.busy".into())), (ids[1], Ok(true))]);
        assert!(super::discard_queued(&db, 1, ids[0]).is_ok(), "nothing is out any more");
    }

    /// An edit thrown away is told about however the drain ends, a failure further on and a caller that stops waiting included.
    #[test]
    fn a_drain_cut_short_still_reports_what_it_dropped() {
        let _turn = ONE_DRAIN.guard();
        for stalls in [false, true] {
            let mut asked = 0;
            let (db, api) = rig(move |_, _| {
                asked += 1;
                match asked {
                    1 => check_answer(&[(7, super::unix_now())]),
                    2 => http("400 Bad Request", &serde_json::json!({ "errors": [{ "message": "no such title" }] })),
                    _ => {
                        std::thread::sleep(std::time::Duration::from_millis(if stalls { 1500 } else { 0 }));
                        CUT.into()
                    }
                }
            });
            queue_an_hour_ago(&db, &[7, 8, 9].map(|m| format!(r#"{{"mediaId":{m},"progress":4}}"#)).each_ref().map(|p| p.as_str()));
            let told = std::sync::Mutex::new(Vec::new());
            let report = |d: &super::Drained| told.guard().push((d.overtaken, d.dropped.clone()));
            tauri::async_runtime::block_on(async {
                let account = account();
                let run = super::process_queue(&db, &api, &account, &report);
                let ended = tokio::time::timeout(std::time::Duration::from_millis(700), run).await;
                assert_eq!(ended.is_err(), stalls);
                assert!(!matches!(ended, Ok(Ok(_))), "the last save must not land");
            });
            assert_eq!(*told.guard(), [(1, vec!["no such title".to_string()])], "stalls: {stalls}");
            assert_eq!(db.queue_len(1), 1);
        }
    }

    /// A drain with nothing to tell stays quiet.
    #[test]
    fn a_clean_drain_reports_nothing() {
        let _turn = ONE_DRAIN.guard();
        let (db, api) = rig(|_, body| if body.contains("Page(") { check_answer(&[]) } else { save_answer(7, 0) });
        queue_an_hour_ago(&db, &[r#"{"mediaId":7,"progress":4}"#]);
        let told = std::sync::atomic::AtomicBool::new(false);
        let report = |_: &super::Drained| told.store(true, std::sync::atomic::Ordering::Relaxed);
        tauri::async_runtime::block_on(super::process_queue(&db, &api, &account(), &report)).unwrap();
        assert!(!told.load(std::sync::atomic::Ordering::Relaxed));
    }

    /// A membership edit reaches the cached entry, so a list served inside its window shows the boxes as saved.
    #[test]
    fn a_saved_membership_reaches_the_cached_entry() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let list = serde_json::json!([{ "name": "Watching", "entries": [
            { "id": 10, "mediaId": 100, "status": "CURRENT", "hiddenFromStatusLists": false,
              "customLists": { "Rewatch": false, "Favs": false } }
        ] }]);
        db.cache_list(1, "ANIME", &list.to_string()).unwrap();
        let echo = serde_json::json!({ "mediaId": 100, "media": { "type": "ANIME" }, "status": "CURRENT",
            "hiddenFromStatusLists": true, "customLists": { "Rewatch": true, "Favs": false } });

        super::cache_entry_echo(&db, 1, &echo);

        let cached: serde_json::Value = serde_json::from_str(&db.cached_list(1, "ANIME").unwrap()).unwrap();
        let entry = &cached[0]["entries"][0];
        assert_eq!(entry["customLists"], serde_json::json!({ "Rewatch": true, "Favs": false }));
        assert_eq!(entry["hiddenFromStatusLists"], serde_json::json!(true));
    }

    /// A title added while it plays is matched only once the list is fetched, and a run of adds costs one fetch per list.
    #[test]
    fn a_first_add_owes_its_list_one_fetch_however_many_rows_it_has() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":990}"#).unwrap();
        let list = serde_json::json!([{ "name": "Watching", "entries": [{ "id": 10, "mediaId": 100, "status": "CURRENT" }] }]);
        db.cache_list(990, "ANIME", &list.to_string()).unwrap();
        let save = |id: i64, kind: &str| {
            super::cache_entry_echo(&db, 990, &serde_json::json!({ "mediaId": id, "media": { "type": kind }, "status": "CURRENT" }));
        };
        let noted = || {
            let all = super::FIRST_ADDS.lock().unwrap();
            all.0.iter().filter(|(user, ..)| *user == 990).map(|(_, kind, _)| *kind).collect::<Vec<_>>()
        };
        save(100, "ANIME");
        assert!(noted().is_empty(), "an edit of a cached entry owes nothing");
        for id in 200..260 {
            save(id, "ANIME");
        }
        save(300, "MANGA");
        assert_eq!(noted(), ["ANIME", "MANGA"], "one row per list, not one per title");

        assert!(super::owes_a_fetch(db.cached_list_fetched_at(990, "ANIME")), "marked stale by the add");
        assert!(super::owes_a_fetch(db.cached_list_fetched_at(990, "MANGA")), "a list never fetched holds no title at all");
        db.cache_list(990, "ANIME", &list.to_string()).unwrap();
        assert!(!super::owes_a_fetch(db.cached_list_fetched_at(990, "ANIME")), "a screen fetched it meanwhile");
    }

    /// An import writes a row every few seconds, so each one moves the moment instead of starting a fetch.
    #[test]
    fn a_run_of_adds_settles_once_after_its_last_row() {
        let start = std::time::Instant::now();
        let mut adds = super::FirstAdds(Vec::new());
        for row in 0..20 {
            let now = start + super::ADD_SETTLE / 2 * row;
            assert!(adds.settled(now).is_empty(), "row {row}");
            adds.note(1, "ANIME", now);
        }
        let last = start + super::ADD_SETTLE / 2 * 19;
        assert!(adds.settled(last + super::ADD_SETTLE / 2).is_empty());
        assert_eq!(adds.settled(last + super::ADD_SETTLE), [(1, "ANIME")]);
        assert!(adds.settled(last + super::ADD_SETTLE * 9).is_empty(), "taken once");
    }

    /// The editor sends every category at once, so one left old in the cache is written back over the one just saved.
    #[test]
    fn saved_category_scores_reach_the_cached_entry_when_the_list_carries_them() {
        let db = crate::db::tests::mem_db();
        let list = serde_json::json!([{ "entries": [{ "id": 10, "mediaId": 100, "advancedScores": { "Story": 4.0 } }] }]);
        let echo = serde_json::json!({ "mediaId": 100, "media": { "type": "ANIME" }, "advancedScores": { "Story": 9.0 } });
        for (on, story) in [(true, 9.0), (false, 4.0)] {
            let viewer = serde_json::json!({ "id": 1, "mediaListOptions": { "animeList": { "advancedScoringEnabled": on } } });
            db.kv_set("anilist_viewer", &viewer.to_string()).unwrap();
            db.cache_list(1, "ANIME", &list.to_string()).unwrap();
            super::cache_entry_echo(&db, 1, &echo);
            assert_eq!(cached(&db).0[0]["entries"][0]["advancedScores"]["Story"], story, "enabled: {on}");
        }
    }

    /// A delete that waited offline lands later, and the entry left behind stays a scrobble candidate the next save recreates.
    #[test]
    fn a_drained_delete_leaves_the_cache_as_a_live_one_does() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let list = serde_json::json!([{ "name": "Watching", "entries": [
            { "id": 10, "mediaId": 100, "status": "CURRENT", "progress": 3 },
            { "id": 11, "mediaId": 101, "status": "CURRENT", "progress": 5 }
        ] }]);
        db.cache_list(1, "ANIME", &list.to_string()).unwrap();
        db.query_cache_put("b", 1, "browse", None, "{}");
        let landed = serde_json::json!({ "DeleteMediaListEntry": { "deleted": true } });
        mirror_drained(&db, 1, "delete", r#"{"id":10}"#, &landed);
        let cached: serde_json::Value = serde_json::from_str(&db.cached_list(1, "ANIME").unwrap()).unwrap();
        let ids: Vec<i64> = cached[0]["entries"].as_array().unwrap().iter().filter_map(|e| e["id"].as_i64()).collect();
        assert_eq!(ids, [11], "the deleted entry is gone and only that one");
        assert!(db.query_cache_get("b").is_none(), "with the discovery answers that carried it");
    }

    /// A drained save still mirrors its echo, and its media id is never taken for an entry id to forget.
    #[test]
    fn a_drained_save_still_patches_the_cache_from_its_echo() {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let list = serde_json::json!([{ "name": "Watching", "entries": [{ "id": 10, "mediaId": 100, "status": "CURRENT", "progress": 3 }] }]);
        db.cache_list(1, "ANIME", &list.to_string()).unwrap();
        let echo = serde_json::json!({ "SaveMediaListEntry": { "id": 10, "mediaId": 100, "status": "CURRENT", "progress": 4, "media": { "type": "ANIME" } } });
        mirror_drained(&db, 1, "save", r#"{"mediaId":100,"progress":4}"#, &echo);
        mirror_drained(&db, 1, "save", r#"{"mediaId":10,"progress":4}"#, &serde_json::json!({}));
        let cached: serde_json::Value = serde_json::from_str(&db.cached_list(1, "ANIME").unwrap()).unwrap();
        assert_eq!(cached[0]["entries"][0]["progress"], 4);
        assert_eq!(cached[0]["entries"].as_array().unwrap().len(), 1, "a save without an echo forgets nothing");
    }

    /// A manga echo patches the manga list; without `media { type }` the patch fell back to the anime list and missed.
    #[test]
    fn every_mutation_the_cache_mirrors_names_its_media_type() {
        for (name, mutation) in [("save", super::SAVE_MUTATION), ("bulk", super::UPDATE_ENTRIES_MUTATION)] {
            assert!(mutation.contains("media { type }"), "{name} echo carries no media type");
        }
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let entries = |status: &str| serde_json::json!([{ "name": "Reading", "entries": [{ "id": 10, "mediaId": 100, "status": status }] }]);
        db.cache_list(1, "ANIME", &entries("CURRENT").to_string()).unwrap();
        db.cache_list(1, "MANGA", &entries("CURRENT").to_string()).unwrap();
        let fetched_at = |t: &str| db.cached_list_with_age(1, t).map(|(_, at)| at);
        let before = fetched_at("ANIME");

        super::cache_entry_echo(&db, 1, &serde_json::json!({ "mediaId": 100, "media": { "type": "MANGA" }, "status": "PAUSED" }));

        let manga: serde_json::Value = serde_json::from_str(&db.cached_list(1, "MANGA").unwrap()).unwrap();
        let anime: serde_json::Value = serde_json::from_str(&db.cached_list(1, "ANIME").unwrap()).unwrap();
        assert_eq!(manga[0]["entries"][0]["status"], "PAUSED");
        assert_eq!(anime[0]["entries"][0]["status"], "CURRENT");
        assert_eq!(fetched_at("ANIME"), before, "the anime list was not marked stale");
    }

    /// The window in one place: fresh serves for nothing, stale serves and refreshes behind, forced or empty fetches.
    #[test]
    fn a_fresh_cache_answers_without_a_request_and_a_forced_read_ignores_the_window() {
        assert_eq!(list_plan(1, Some(0), false), ListPlan::Serve);
        assert_eq!(list_plan(1, Some(LIST_FRESH_SECS - 1), false), ListPlan::Serve);
        assert_eq!(list_plan(1, Some(LIST_FRESH_SECS), false), ListPlan::ServeAndRefresh);
        assert_eq!(list_plan(1, Some(-5), false), ListPlan::Serve, "a clock that went back still serves");
        assert_eq!(list_plan(1, None, false), ListPlan::Fetch);
        assert_eq!(list_plan(1, Some(10), true), ListPlan::Fetch);
    }

    /// Browsing without an account has no list to fetch, so AniList is never asked for user 0's.
    #[test]
    fn a_list_without_an_account_asks_anilist_nothing() {
        assert_eq!(list_plan(0, None, false), ListPlan::NoAccount);
        assert_eq!(list_plan(0, None, true), ListPlan::NoAccount);
        assert_eq!(list_plan(6421433, None, false), ListPlan::Fetch);
    }

    /// The parts and the key describe the same edit, so the panel and the dedupe cannot disagree.
    #[test]
    fn the_parts_and_the_key_describe_the_same_edit() {
        for (kind, payload) in [
            ("save", r#"{"mediaId":7,"progress":3,"status":"CURRENT"}"#),
            ("delete", r#"{"id":42}"#),
        ] {
            let parts = queue_parts(kind, payload).unwrap();
            let key = queue_key(kind, payload).unwrap();
            assert!(key.starts_with(&format!("{kind}:{}:", parts.subject)));
            assert!(parts.fields.iter().all(|f| key.contains(f.as_str())));
        }
        // And they agree about a payload with no subject at all.
        assert!(queue_parts("save", r#"{"progress":3}"#).is_none());
        assert!(queue_key("save", r#"{"progress":3}"#).is_none());
    }

    /// The subject names the entry rather than describing a change, so it stays out of the row's summary.
    #[test]
    fn the_subject_is_not_one_of_the_changed_fields() {
        let parts = queue_parts("save", r#"{"mediaId":7,"progress":3}"#).unwrap();
        assert_eq!(parts.fields, ["progress"]);
        assert!(queue_parts("delete", r#"{"id":42}"#).unwrap().fields.is_empty());
    }

    /// `scoreFormat` is never a changed field, since it describes the app rather than the edit.
    #[test]
    fn the_score_format_is_never_a_changed_field() {
        let parts =
            queue_parts("save", r#"{"mediaId":1,"scoreRaw":80,"scoreFormat":"POINT_5"}"#)
                .unwrap();
        assert_eq!(parts.fields, ["scoreRaw"]);
    }

    /// Repeated offline edits to one field collapse into the last one.
    #[test]
    fn repeated_edits_to_one_field_collapse() {
        let first = queue_key("save", r#"{"mediaId":1,"progress":3}"#);
        let then = queue_key("save", r#"{"mediaId":1,"progress":7}"#);
        assert_eq!(first, then);
        assert!(first.is_some());
    }

    /// Edits to different fields of one entry are kept apart, or a progress edit would be lost silently.
    #[test]
    fn edits_to_different_fields_are_kept_apart() {
        assert_ne!(
            queue_key("save", r#"{"mediaId":1,"progress":3}"#),
            queue_key("save", r#"{"mediaId":1,"status":"COMPLETED"}"#),
        );
    }

    /// Untouched fields, sent as explicit nulls, do not join the key.
    #[test]
    fn untouched_fields_do_not_join_the_key() {
        assert_eq!(
            queue_key("save", r#"{"mediaId":1,"progress":3}"#),
            queue_key("save", r#"{"mediaId":1,"progress":9,"status":null,"notes":null}"#),
        );
    }

    /// `scoreFormat` never splits two edits, since it is re-stamped at drain time anyway.
    #[test]
    fn the_score_format_never_splits_two_edits() {
        assert_eq!(
            queue_key("save", r#"{"mediaId":1,"scoreRaw":80}"#),
            queue_key("save", r#"{"mediaId":1,"scoreRaw":90,"scoreFormat":"POINT_5"}"#),
        );
    }

    #[test]
    fn entries_and_kinds_never_collide() {
        assert_ne!(
            queue_key("save", r#"{"mediaId":1,"progress":3}"#),
            queue_key("save", r#"{"mediaId":2,"progress":3}"#),
        );
        // A delete is keyed on the list-entry id, a save on the media id, and the two number spaces overlap freely.
        assert_ne!(
            queue_key("delete", r#"{"id":1}"#),
            queue_key("save", r#"{"mediaId":1}"#),
        );
    }

    /// A payload with no identifiable subject deduplicates against nothing rather than being guessed at.
    #[test]
    fn an_unrecognizable_payload_deduplicates_against_nothing() {
        assert_eq!(queue_key("save", r#"{"progress":3}"#), None);
        assert_eq!(queue_key("delete", "not json"), None);
        assert_eq!(queue_key("something-else", r#"{"mediaId":1}"#), None);
    }

    /// A whole-list selection becomes a handful of requests, not one per entry.
    #[test]
    fn a_large_selection_becomes_few_requests() {
        let ids: Vec<i64> = (1..=500).collect();
        let chunks = bulk_chunks(&ids);
        assert_eq!(chunks.len(), 10);
        assert!(chunks.iter().all(|c| c.len() <= BULK_CHUNK));
        // Every id is carried exactly once, in order.
        assert_eq!(chunks.concat(), ids);
    }

    #[test]
    fn a_partial_chunk_is_still_sent() {
        assert_eq!(bulk_chunks(&[1, 2, 3]).len(), 1);
        let ids: Vec<i64> = (1..=51).collect();
        let chunks = bulk_chunks(&ids);
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[1], vec![51]);
    }

    #[test]
    fn an_empty_selection_sends_nothing() {
        assert!(bulk_chunks(&[]).is_empty());
    }

    /// A live entry is read from the page shape AniList returns for a completed entry.
    #[test]
    fn a_live_entry_is_read_from_the_page_shape() {
        let data = serde_json::json!({
            "Page": { "mediaList": [ { "progress": 25, "status": "COMPLETED" } ] }
        });
        assert_eq!(super::parse_live_entry(&data), Some((25, "COMPLETED".to_string())));
        // A null progress on a planning entry is zero, not a refusal.
        let planning = serde_json::json!({
            "Page": { "mediaList": [ { "progress": null, "status": "PLANNING" } ] }
        });
        assert_eq!(super::parse_live_entry(&planning), Some((0, "PLANNING".to_string())));
    }

    #[test]
    fn an_empty_page_means_not_on_the_list() {
        let data = serde_json::json!({ "Page": { "mediaList": [] } });
        assert_eq!(super::parse_live_entry(&data), None);
        assert_eq!(super::parse_live_entry(&serde_json::json!({})), None);
    }
}
