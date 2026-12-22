use crate::anilist::{auth, client::AniList};
use crate::commands::Json;
use crate::db::Db;
use crate::sync::RwLockExt;
use serde_json::{json, Value};
use tauri::State;

// Siblings in the same module tree; `mod.rs` re-exports all of it, so every command keeps its old path.
#[allow(unused_imports)]
use super::*;

/// The built-in AniList client id (public, never a secret); empty means every user needs their own.
pub const BUILTIN_ANILIST_CLIENT_ID: &str = "46231";

/// The viewer plus score format, advanced-scoring names and notification options, all cached at no extra request.
const VIEWER_QUERY: &str = "
query {
  Viewer {
    id
    name
    siteUrl
    avatar { large }
    donatorTier
    privacy
    mediaListOptions {
      scoreFormat
      animeList { advancedScoring advancedScoringEnabled }
      mangaList { advancedScoring advancedScoringEnabled }
    }
    options {
      airingNotifications
      staffNameLanguage
      notificationOptions { type enabled }
    }
  }
}";

#[derive(serde::Serialize, specta::Type)]
pub struct AuthInfo {
    /// true if a client ID is compiled in (login works without any setup)
    #[serde(rename = "hasBuiltinClientId")]
    pub has_builtin_client_id: bool,
    #[serde(rename = "customClientId")]
    pub custom_client_id: Option<String>,
    /// The redirect URL an API client must register, built from `login::AUTH_CALLBACK_PORT` so the port has one origin.
    #[serde(rename = "callbackUrl")]
    pub callback_url: String,
}

#[tauri::command]
pub fn anilist_auth_info(db: State<'_, Db>) -> AuthInfo {
    AuthInfo {
        has_builtin_client_id: !BUILTIN_ANILIST_CLIENT_ID.is_empty(),
        custom_client_id: db.kv_get("anilist_client_id"),
        callback_url: format!(
            "http://localhost:{}/callback",
            crate::anilist::login::AUTH_CALLBACK_PORT
        ),
    }
}

#[tauri::command]
pub fn set_client_id(db: State<'_, Db>, client_id: String) -> Result<(), String> {
    let trimmed = client_id.trim();
    if trimmed.is_empty() || !trimmed.chars().all(|c| c.is_ascii_digit()) {
        return Err(
            "The client ID is the number from your AniList developer settings".into(),
        );
    }
    db.kv_set("anilist_client_id", trimmed)
}

fn configured_client_id(db: &Db) -> Result<String, String> {
    let client_id = db
        .kv_get("anilist_client_id")
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| BUILTIN_ANILIST_CLIENT_ID.to_string());
    if client_id.is_empty() {
        return Err("No AniList client ID configured".into());
    }
    Ok(client_id)
}

/// The authorize URL for the manual-paste flow; no callback server runs, so no `state` is needed.
#[tauri::command]
pub fn anilist_login_url(db: State<'_, Db>) -> Result<String, String> {
    Ok(auth::authorize_url(&configured_client_id(&db)?, None))
}

/// Validates a token against the Viewer query, stores it and caches the viewer; shared by both sign-in flows.
pub async fn connect_with_token(db: &Db, api: &AniList, input: &str) -> Result<Value, String> {
    // Accepts a raw token as well as the full redirect URL
    let token = auth::extract_token(input);
    if token.is_empty() {
        return Err("Please paste the token from the AniList page".into());
    }
    // Timed per phase, so a slow sign-in can name the viewer fetch, the kv writes or the token save.
    let t0 = std::time::Instant::now();
    // One bounded retry here only: a token AniList just issued is more likely caught in a replication race than dead.
    let viewer = {
        let fetch = || async {
            let data = api.query_from("connect", Some(&token), VIEWER_QUERY, json!({})).await?;
            data.get("Viewer")
                .filter(|v| !v.is_null())
                .cloned()
                .ok_or_else(|| "Token invalid or expired".to_string())
        };
        match fetch().await {
            Ok(v) => v,
            Err(first) => {
                crate::logging::warn(
                    "auth",
                    format!("first viewer fetch after connect failed, retrying once: {first}"),
                );
                tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                fetch().await?
            }
        }
    };
    let t1 = std::time::Instant::now();
    let t2 = become_account(db, &viewer, &token)?;
    // `t2 - t1` is `switch_identity` and everything after `t2` is `save_token`; the labels must not swap again.
    crate::logging::debug(
        "auth",
        format!(
            "connect timings: viewer {}ms, kv {}ms, token save {}ms",
            (t1 - t0).as_millis(),
            (t2 - t1).as_millis(),
            t2.elapsed().as_millis()
        ),
    );
    Ok(viewer)
}

/// Writes the new identity and its credential as one step for every reader; answers when the credential's half began.
fn become_account(db: &Db, viewer: &Value, token: &str) -> Result<std::time::Instant, String> {
    let _changing = IDENTITY.write_guard();
    // Identity before credential: a failed `save_token` then leaves no bearer that could drain another account's edits.
    change_identity(db, Identity::AniList(viewer.clone()))?;
    let halfway = std::time::Instant::now();
    auth::save_token(token).inspect_err(|_| {
        // Do not leave a viewer nobody can act as.
        let _ = change_identity(db, Identity::None);
    })?;
    Ok(halfway)
}

#[tauri::command]
pub async fn anilist_connect(
    db: State<'_, Db>,
    api: State<'_, AniList>,
    token: String,
) -> Result<Json, String> {
    connect_with_token(&db, &api, &token).await.map(Json)
}

/// The stable code for a stored sign-in the system would not hand over; `lib/backendError.ts` puts it into words.
pub const SIGN_IN_UNREADABLE: &str = "anilist.signInUnreadable";

/// The bearer a request goes out with; an account whose sign-in cannot be read is an error, not a signed-out app.
fn bearer_for(has_viewer: bool, stored: Result<Option<String>, auth::Unread>) -> Result<Option<String>, String> {
    match stored {
        Ok(token) => Ok(token),
        Err(auth::Unread::Store(_)) if has_viewer => Err(SIGN_IN_UNREADABLE.into()),
        // Without a cached account nothing was signed in, and a copy that no longer opens needs a new sign-in anyway.
        Err(_) => Ok(None),
    }
}

pub(crate) fn bearer(db: &Db) -> Result<Option<String>, String> {
    bearer_for(db.kv_get("anilist_viewer").is_some(), auth::read_token())
}

/// The bearer for something only an account can do.
pub(crate) fn required_bearer(db: &Db) -> Result<String, String> {
    bearer(db)?.ok_or_else(|| "Not connected to AniList".into())
}

/// The bearer for an edit; `None` is an account whose sign-in cannot be read yet, so the edit waits in the queue.
fn edit_bearer_for(bearer: Result<Option<String>, String>) -> Result<Option<String>, String> {
    match bearer {
        Ok(Some(token)) => Ok(Some(token)),
        Ok(None) => Err("Not connected to AniList".into()),
        Err(_) => Ok(None),
    }
}

/// Starts the one-click login: spins up the localhost callback server and returns the authorize URL.
#[tauri::command]
pub fn anilist_start_login(
    app: tauri::AppHandle,
    db: State<'_, Db>,
) -> Result<String, String> {
    let client_id = configured_client_id(&db)?;
    // The server first: it mints the nonce the URL carries, so nothing advertises a state nobody checks.
    let state = crate::anilist::login::start(app)?;
    Ok(auth::authorize_url(&client_id, Some(&state)))
}

/// Returns the cached viewer if a token is stored or cannot be read yet, without an API call, so startup works offline.
#[tauri::command]
pub fn anilist_session(db: State<'_, Db>) -> Option<Json> {
    session_viewer(db.kv_get("anilist_viewer"), auth::read_token()).map(Json)
}

fn session_viewer(cached: Option<String>, stored: Result<Option<String>, auth::Unread>) -> Option<Value> {
    if matches!(bearer_for(cached.is_some(), stored), Ok(None)) {
        return None;
    }
    serde_json::from_str(&cached?).ok()
}

/// Which account the app is about to act as.
pub enum Identity {
    /// A signed-in AniList account, with its cached viewer blob.
    AniList(Value),
    /// The account-free local list.
    Local,
    /// Signed out entirely.
    None,
}

/// Held while the identity and its credential change, so no reader pairs one account's token with another's id.
static IDENTITY: std::sync::RwLock<()> = std::sync::RwLock::new(());

/// One account as a request needs it, taken whole before the first await and used for everything that follows.
pub(crate) struct Account {
    pub token: String,
    pub user_id: i64,
    pub score_format: &'static str,
}

impl Account {
    /// The stored account beside a token the caller read, or none when no account is stored.
    pub fn with_token(db: &Db, token: String) -> Option<Self> {
        Some(Account { token, user_id: viewer_id(db)?, score_format: viewer_score_format(db) })
    }
}

/// The token and the account it belongs to, read as one; either may be missing.
pub(crate) fn credentials(db: &Db) -> (Result<Option<String>, String>, Option<i64>) {
    let _steady = IDENTITY.read_guard();
    (bearer(db), viewer_id(db))
}

/// The account that is signed in now, which a write keeps to its end whoever signs in meanwhile.
pub(crate) fn signed_in(db: &Db) -> Result<Account, String> {
    let _steady = IDENTITY.read_guard();
    Account::with_token(db, required_bearer(db)?).ok_or_else(|| "Not connected to AniList".into())
}

/// Who an edit is made as; an account whose sign-in cannot be read yet only gets a queue row.
pub(crate) enum Editor {
    Now(Account),
    Later(i64),
}

impl Editor {
    pub fn user_id(&self) -> i64 {
        match self {
            Editor::Now(account) => account.user_id,
            Editor::Later(user_id) => *user_id,
        }
    }
}

/// The account an edit belongs to, read as one with the token that may or may not be readable.
pub(crate) fn editor(db: &Db) -> Result<Editor, String> {
    let _steady = IDENTITY.read_guard();
    match edit_bearer_for(bearer(db))? {
        Some(token) => Account::with_token(db, token).map(Editor::Now),
        None => viewer_id(db).map(Editor::Later),
    }
    .ok_or_else(|| "Not connected to AniList".into())
}

/// The only way the app changes account: the old state goes first, and the identity is written before the credential.
pub fn switch_identity(db: &Db, next: Identity) -> Result<(), String> {
    let _changing = IDENTITY.write_guard();
    change_identity(db, next)
}

/// The change itself, for a caller that holds `IDENTITY`.
fn change_identity(db: &Db, next: Identity) -> Result<(), String> {
    // 1. Forget the outgoing account.
    db.notif_clear_owned()?;
    // The dedupe keys record what the *previous* account was already told.
    db.kv_delete_prefix("aired:");
    db.kv_delete_prefix("sequel_seen:");
    // With them goes the record that the silent first round is over, or every known sequel would be announced at once.
    db.kv_delete("sequel_seeded");
    db.kv_delete_prefix("sequel_covered:");
    db.kv_delete_prefix("sequel_cursor:");
    db.kv_delete_prefix("stale_done:");
    // The site-notification cursor only moves forward, so left behind it starves the next account or misfires.
    db.kv_delete(crate::alerts::site::SEEN_KEY);
    db.kv_delete(crate::alerts::site::LAST_CHECK_KEY);
    // The widget projection holds this account's titles and must not outlive it.
    crate::widgets::clear();
    db.kv_delete(crate::step::DONE_KEY);
    // The passthrough's cached answers are this account's; the key is viewer-scoped, but the disk still holds them.
    db.query_cache_clear();
    // A held Jellyfin session belongs to whoever was signed in to Jellyfin.
    crate::playback::detection::jellyfin::forget_last_good();

    // 2. Then become the next one, identity before credential.
    match next {
        Identity::AniList(viewer) => {
            db.kv_set("anilist_viewer", &viewer.to_string())?;
            db.kv_set("profile_mode", "anilist")?;
        }
        Identity::Local => {
            db.kv_delete("anilist_viewer");
            db.kv_set("profile_mode", "local")?;
            auth::delete_token();
        }
        Identity::None => {
            db.kv_delete("anilist_viewer");
            auth::delete_token();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn anilist_logout(db: State<'_, Db>) {
    if let Err(e) = switch_identity(&db, Identity::None) {
        crate::logging::error("auth", format!("sign-out could not clear everything: {e}"));
    }
}

/// Refetches the viewer and replaces the cached blob, on demand only, since `anilist_session` never goes online.
#[tauri::command]
pub async fn refresh_viewer(
    db: State<'_, Db>,
    api: State<'_, AniList>,
) -> Result<Json, String> {
    let token = required_bearer(&db)?;
    refetch_viewer(&db, &api, &token).await.map(Json)
}

/// The refresh itself, given the token.
async fn refetch_viewer(db: &Db, api: &AniList, token: &str) -> Result<Value, String> {
    let data = api.query_from("viewer", Some(token), VIEWER_QUERY, json!({})).await?;
    let viewer = data
        .get("Viewer")
        .filter(|v| !v.is_null())
        .cloned()
        .ok_or("Token invalid or expired")?;
    // Held across the check and the write, so an account that left while AniList answered is not brought back.
    let _steady = IDENTITY.read_guard();
    // Deliberately not `switch_identity`: the same account with fresher data must keep its bell rows and dedupe keys.
    remember_viewer(db, &viewer)?;
    Ok(viewer)
}

/// Stores the same account's fresher viewer; a new score format makes its cached lists stale, as they hold the old scale.
fn remember_viewer(db: &Db, viewer: &Value) -> Result<(), String> {
    // The read may have outlasted a sign-out or a switch, and must not bring the old account back.
    if viewer_id(db).is_none() || viewer_id(db) != viewer.get("id").and_then(Value::as_i64) {
        return Err("Not connected to AniList".into());
    }
    let before = viewer_score_format(db);
    db.kv_set("anilist_viewer", &viewer.to_string())?;
    if viewer_score_format(db) != before {
        if let Some(id) = viewer.get("id").and_then(Value::as_i64) {
            db.cache_mark_stale(id, "ANIME");
            db.cache_mark_stale(id, "MANGA");
        }
    }
    Ok(())
}

/// A passthrough source as the frontend named it, or `gql:<root field>` when it did not; never anything it could not spell.
fn passthrough_source(source: Option<&str>, query: &str) -> String {
    match source {
        Some(s)
            if (1..=32).contains(&s.len())
                && s.starts_with(|c: char| c.is_ascii_lowercase())
                && s.chars().all(|c| c.is_ascii_alphanumeric()) =>
        {
            s.to_string()
        }
        _ => format!("gql:{}", crate::anilist::client::operation_name(query)),
    }
}

/// What the frontend asks the passthrough to cache: a TTL, and the media a detail answer is about so an edit evicts it.
#[derive(serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CacheOpts {
    pub ttl_sec: u32,
    #[specta(type = Option<crate::commands::Num>)]
    pub media_id: Option<i64>,
}

/// Generic GraphQL proxy: Rust attaches the token, paces it, and serves an allowlisted source from cache within its TTL.
#[tauri::command]
pub async fn anilist_query(
    api: State<'_, AniList>,
    db: State<'_, Db>,
    query: String,
    variables: Option<Json>,
    source: Option<String>,
    cache: Option<CacheOpts>,
) -> Result<Json, String> {
    passthrough(&api, &db, query, variables.map(|j| j.0), source, cache).await.map(Json)
}

/// The passthrough's body, on plain `Value`s; the command above only wraps the answer for the bindings.
async fn passthrough(
    api: &AniList,
    db: &Db,
    query: String,
    variables: Option<Value>,
    source: Option<String>,
    cache: Option<CacheOpts>,
) -> Result<Value, String> {
    let source = passthrough_source(source.as_deref(), &query);
    // Local mode sends no bearer whatever the credential store holds, so a surviving token cannot poison public queries.
    let (token, viewer) = if crate::commands::profile_mode(db) == "local" { (Ok(None), None) } else { credentials(db) };
    let variables = variables.unwrap_or_else(|| json!({}));

    // A TTL only takes effect for an allowlisted source; anything else, and every mutation, fetches as before.
    let ttl = cache
        .as_ref()
        .filter(|_| !is_mutation(&query))
        .and_then(|c| crate::anilist::query_cache::allowed_ttl(&source, c.ttl_sec));
    if let Some(ttl) = ttl {
        let viewer = viewer.unwrap_or(0);
        let key = crate::anilist::query_cache::cache_key(&source, &query, &variables, viewer);
        if let Some((payload, fetched_at)) = db.query_cache_get(&key) {
            let age = crate::commands::unix_now() - fetched_at;
            if age >= 0 && (age as u64) < ttl as u64 {
                if let Ok(value) = serde_json::from_str::<Value>(&payload) {
                    return Ok(value);
                }
            }
        }
        let value = api.query_from(&source, token?.as_deref(), &query, variables).await?;
        db.query_cache_put(&key, viewer, &source, cache.as_ref().and_then(|c| c.media_id), &value.to_string());
        return Ok(value);
    }
    let value = api.query_from(&source, token?.as_deref(), &query, variables.clone()).await?;
    if is_mutation(&query) {
        forget_after_mutation(db, &query, &variables);
    }
    Ok(value)
}

/// Whether a document is a mutation, read from its first keyword as the operation's own type.
fn is_mutation(query: &str) -> bool {
    query.trim_start().strip_prefix("mutation").is_some_and(|rest| rest.starts_with(|c: char| !c.is_alphanumeric() && c != '_'))
}

/// A profile answer carries the lists, the favourites and who follows whom, and any mutation can change one of those.
fn forget_after_mutation(db: &Db, query: &str, variables: &Value) {
    db.query_cache_forget_source("profile");
    // A vote stands in the title's own answer and in the recommendation lists.
    if query.contains("SaveRecommendation") {
        db.query_cache_forget_source("recommendations");
        if let Some(media_id) = variables["mediaId"].as_i64() {
            db.query_cache_forget_media(media_id);
        }
    }
    // The heart stands in the page's own answer, and the toggle is blind: an old one makes the next press undo it.
    if query.contains("ToggleFavourite") {
        for media_id in ["animeId", "mangaId"].iter().filter_map(|arg| variables[*arg].as_i64()) {
            db.query_cache_forget_media(media_id);
        }
        if ["characterId", "staffId", "studioId"].iter().any(|arg| variables[*arg].is_i64()) {
            db.query_cache_forget_source("person");
        }
        if ["characterId", "staffId"].iter().any(|arg| variables[*arg].is_i64()) {
            db.query_cache_forget_source("birthdays");
        }
    }
}

// --- Media list: loading with cache, mutations with offline queue -----------

#[cfg(test)]
mod tests {
    use super::*;

    /// A keyring that is still locked at autostart must not look like a sign-out, from which the token gets deleted.
    #[test]
    fn a_sign_in_that_cannot_be_read_keeps_the_session() {
        let viewer = || Some(json!({ "id": 1 }).to_string());
        let locked = || Err(auth::Unread::Store("locked".into()));
        assert_eq!(session_viewer(viewer(), Ok(Some("t".into()))), Some(json!({ "id": 1 })));
        assert_eq!(session_viewer(viewer(), locked()), Some(json!({ "id": 1 })));
        assert_eq!(session_viewer(viewer(), Ok(None)), None);
        assert_eq!(session_viewer(viewer(), Err(auth::Unread::Broken("no".into()))), None);
        assert_eq!(session_viewer(None, locked()), None);
    }

    /// Sent without a bearer, an account's request would answer for nobody and be cached as the account's.
    #[test]
    fn an_unreadable_sign_in_fails_a_request_only_when_there_is_an_account() {
        let locked = || Err(auth::Unread::Store("locked".into()));
        assert_eq!(bearer_for(true, locked()), Err(SIGN_IN_UNREADABLE.into()));
        assert_eq!(bearer_for(false, locked()), Ok(None));
        assert_eq!(bearer_for(true, Err(auth::Unread::Broken("no".into()))), Ok(None));
    }

    /// Unlocking the store later still sends an edit made now; without an account there is nobody to send it as.
    #[test]
    fn an_edit_waits_for_an_unreadable_sign_in_but_not_for_a_missing_one() {
        assert_eq!(edit_bearer_for(Ok(Some("t".into()))), Ok(Some("t".into())));
        assert_eq!(edit_bearer_for(Err(SIGN_IN_UNREADABLE.into())), Ok(None));
        assert!(edit_bearer_for(Ok(None)).is_err());
    }

    /// The answer of a read that outlasted a sign-out or a switch is refused, and what is stored stays.
    #[test]
    fn an_account_read_late_does_not_replace_the_one_now_active() {
        let db = crate::db::tests::mem_db();
        assert!(remember_viewer(&db, &json!({ "id": 1 })).is_err(), "signed out meanwhile");
        assert_eq!(db.kv_get("anilist_viewer"), None);
        db.kv_set("anilist_viewer", r#"{"id":2}"#).unwrap();
        assert!(remember_viewer(&db, &json!({ "id": 1 })).is_err(), "another account meanwhile");
        assert_eq!(crate::commands::viewer_id(&db), Some(2));
    }

    /// A cached list holds scores in the format it was fetched with, so a new format makes that copy stale at once.
    #[test]
    fn a_new_score_format_makes_the_cached_lists_stale_and_the_same_one_does_not() {
        let db = crate::db::tests::mem_db();
        let viewer = |format: &str| json!({ "id": 1, "mediaListOptions": { "scoreFormat": format } });
        let stamps = || ["ANIME", "MANGA"].map(|t| db.cached_list_fetched_at(1, t).unwrap());
        db.kv_set("anilist_viewer", &viewer("POINT_10").to_string()).unwrap();
        db.cache_list(1, "ANIME", "[]").unwrap();
        db.cache_list(1, "MANGA", "[]").unwrap();
        remember_viewer(&db, &viewer("POINT_10")).unwrap();
        assert!(stamps().iter().all(|at| *at > 0));
        remember_viewer(&db, &viewer("POINT_100")).unwrap();
        assert_eq!(stamps(), [0, 0]);
    }

    /// A mutation is told by its keyword, not by a field that merely starts with the word.
    #[test]
    fn a_mutation_is_named_by_its_keyword() {
        assert!(is_mutation("mutation ($id: Int) { ToggleFollow(userId: $id) { id } }"));
        assert!(is_mutation("\n  mutation{ UpdateUser { id } }"));
        assert!(!is_mutation("query { User(id: 1) { id } }"));
        assert!(!is_mutation("mutationsCount { x }"));
    }

    /// After a write the cached profiles go, so a re-read shows what the account now holds rather than the old answer.
    #[test]
    fn a_mutation_forgets_the_cached_profiles_and_nothing_else() {
        let db = crate::db::tests::mem_db();
        db.query_cache_put("p", 1, "profile", None, "{}");
        db.query_cache_put("d", 1, "mediaDetail", Some(5), "{}");
        forget_after_mutation(&db, "mutation { UpdateUser { id } }", &json!({ "mediaId": 5 }));
        assert!(db.query_cache_get("p").is_none());
        assert!(db.query_cache_get("d").is_some());
    }

    /// A vote is part of two cached answers, the title's page and the recommendation lists, so both go.
    #[test]
    fn a_vote_on_a_recommendation_forgets_the_answers_that_carry_it() {
        let db = crate::db::tests::mem_db();
        db.query_cache_put("d", 1, "mediaDetail", Some(5), "{}");
        db.query_cache_put("e", 1, "mediaDetail", Some(6), "{}");
        db.query_cache_put("r", 1, "recommendations", None, "{}");
        forget_after_mutation(&db, "mutation { SaveRecommendation(mediaId: $mediaId) { id } }", &json!({ "mediaId": 5 }));
        assert!(db.query_cache_get("d").is_none());
        assert!(db.query_cache_get("r").is_none());
        assert!(db.query_cache_get("e").is_some(), "another title's page stays");
    }

    fn refreshed_while(meanwhile: impl FnOnce(&Db) + Send + 'static) -> (Result<Value, String>, Option<i64>) {
        let db = std::sync::Arc::new(crate::db::tests::mem_db());
        db.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        let other = db.clone();
        let answer = r#"{"data":{"Viewer":{"id":1,"name":"fresh"}}}"#;
        let api = AniList::answering(200, answer, move || meanwhile(&other));
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let out = rt.block_on(refetch_viewer(&db, &api, "one"));
        (out, viewer_id(&db))
    }

    /// A refresh that comes back after a sign-out or a switch must not bring the old account back.
    #[test]
    fn a_late_viewer_refresh_does_not_restore_the_account_that_left() {
        let (out, now) = refreshed_while(|db| db.kv_set("anilist_viewer", r#"{"id":2}"#).unwrap());
        assert!(out.is_err());
        assert_eq!(now, Some(2));
        let (out, now) = refreshed_while(|db| db.kv_delete("anilist_viewer"));
        assert!(out.is_err());
        assert_eq!(now, None);
        let (out, now) = refreshed_while(|_| {});
        assert_eq!(out.unwrap()["name"], "fresh");
        assert_eq!(now, Some(1));
    }

    /// The heart stands in the title's own answer, so a favoured title's page is asked for again and no other is.
    #[test]
    fn favouring_a_title_forgets_that_titles_page() {
        for arg in ["animeId", "mangaId"] {
            let db = crate::db::tests::mem_db();
            db.query_cache_put("d", 1, "mediaDetail", Some(5), "{}");
            db.query_cache_put("e", 1, "mediaDetail", Some(6), "{}");
            db.query_cache_put("p", 1, "person", None, "{}");
            forget_after_mutation(&db, "mutation { ToggleFavourite(animeId: $animeId) { x } }", &json!({ arg: 5 }));
            assert!(db.query_cache_get("d").is_none(), "{arg}");
            assert!(db.query_cache_get("e").is_some(), "another title's page stays");
            assert!(db.query_cache_get("p").is_some(), "a title is no person");
        }
    }

    /// People and studios are cached without an id, so their pages go together; birthdays name favourite people only.
    #[test]
    fn favouring_a_person_or_studio_forgets_their_pages() {
        for (arg, birthdays_stay) in [("characterId", false), ("staffId", false), ("studioId", true)] {
            let db = crate::db::tests::mem_db();
            db.query_cache_put("p", 1, "person", None, "{}");
            db.query_cache_put("b", 1, "birthdays", None, "{}");
            db.query_cache_put("d", 1, "mediaDetail", Some(5), "{}");
            forget_after_mutation(&db, "mutation { ToggleFavourite(staffId: $staffId) { x } }", &json!({ arg: 5 }));
            assert!(db.query_cache_get("p").is_none(), "{arg}");
            assert_eq!(db.query_cache_get("b").is_some(), birthdays_stay, "{arg}");
            assert!(db.query_cache_get("d").is_some(), "a person's id is no title's");
        }
    }

    /// Switching accounts drops the site-notification cursor; the `AniList` arm only, since the others delete a real token.
    #[test]
    fn switching_accounts_forgets_the_site_notification_cursor() {
        let db = crate::db::tests::mem_db();
        db.kv_set(crate::alerts::site::SEEN_KEY, "123456").unwrap();
        db.kv_set(crate::alerts::site::LAST_CHECK_KEY, "1788000000000").unwrap();
        db.kv_set("aired:1:1", "1").unwrap();

        switch_identity(&db, Identity::AniList(json!({ "id": 2, "name": "b" }))).unwrap();

        assert_eq!(db.kv_get(crate::alerts::site::SEEN_KEY), None);
        assert_eq!(db.kv_get(crate::alerts::site::LAST_CHECK_KEY), None);
        assert_eq!(db.kv_get("aired:1:1"), None, "the older dedupe keys still go too");
        assert_eq!(db.kv_get("profile_mode").as_deref(), Some("anilist"));
    }
}
