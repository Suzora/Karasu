use crate::db::Db;
use crate::sync::LockExt;
use serde_json::Value;
use tauri::State;

// Siblings in the same module tree; `mod.rs` re-exports all of it, so every command keeps its old path.
#[allow(unused_imports)]
use super::*;

/// Monotonic commit counter, the fourth version segment, bumped by one on every commit.
pub const COMMIT_NUMBER: u32 = 1183;

/// The four-part version spelt out once, for a reader that can match a string but cannot add two numbers.
pub const FULL_VERSION: &str = "1.125.124.1183";

/// The full four-part display version, the crate's semver core and the commit counter.
pub fn app_version_string() -> String {
    FULL_VERSION.to_string()
}

/// The running four-part version, shown in the About window.
#[tauri::command]
pub fn app_version() -> String {
    app_version_string()
}

// --- What's new ----------------------------------------------------------------

/// The build that last recorded the What's new mark; seeded on a fresh install, absent on one that upgraded into it.
pub(crate) const WHATS_NEW_VERSION_KEY: &str = "whats_new_version";

/// The Unreleased line ids that build showed, space-joined; an empty value means recorded, none shown.
pub(crate) const WHATS_NEW_LINES_KEY: &str = "whats_new_lines";

/// The stored "seen" mark beside the running build, which is all the frontend needs to decide what is new.
#[derive(serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WhatsNewSeen {
    /// The running four-part version.
    pub current: String,
    /// The build that last recorded the mark; none on an install that upgraded into it and has seen nothing yet.
    pub version: Option<String>,
    /// The Unreleased line ids recorded with it; none when nothing was recorded, empty when none were shown.
    pub lines: Option<Vec<String>>,
    /// The update channel, `stable` or `prerelease`: a Stable build reads as a Nightly only to a Nightly user.
    pub channel: String,
}

/// More ids than any changelog holds, so a runaway caller cannot grow one kv row without bound.
const WHATS_NEW_MAX_LINES: usize = 1000;

/// The longest duplicate count an id may carry, which with the line cap bounds the row's size.
const WHATS_NEW_MAX_COUNT_DIGITS: usize = 4;

/// Whether `id` has the shape the frontend's line hash gives it: eight lowercase hex digits, then maybe `-` and a count.
fn is_line_id(id: &str) -> bool {
    let (hash, count) = match id.split_once('-') {
        Some((hash, count)) => (hash, Some(count)),
        None => (id, None),
    };
    hash.len() == 8
        && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        && count.is_none_or(|c| (1..=WHATS_NEW_MAX_COUNT_DIGITS).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_digit()))
}

/// Reads the mark as `get_whats_new` answers it.
pub(crate) fn whats_new_seen(db: &Db) -> WhatsNewSeen {
    WhatsNewSeen {
        current: app_version_string(),
        version: db.kv_get(WHATS_NEW_VERSION_KEY),
        lines: db
            .kv_get(WHATS_NEW_LINES_KEY)
            .map(|s| s.split_whitespace().map(str::to_string).collect()),
        channel: stored_channel(db),
    }
}

/// Records the running build as seen with the line ids it showed, refusing anything that is not a line id.
pub(crate) fn record_whats_new(db: &Db, lines: &[String]) -> Result<(), String> {
    if lines.len() > WHATS_NEW_MAX_LINES {
        return Err("Too many changelog lines".into());
    }
    if !lines.iter().all(|id| is_line_id(id)) {
        return Err("Not a changelog line id".into());
    }
    // The lines first, so a failure between the two keeps the old version and the next start judges this build again.
    db.kv_set(WHATS_NEW_LINES_KEY, &lines.join(" "))?;
    db.kv_set(WHATS_NEW_VERSION_KEY, FULL_VERSION)
}

/// The stored "seen" mark beside the running build and the update channel, read once at start.
#[tauri::command]
pub fn get_whats_new(db: State<'_, Db>) -> WhatsNewSeen {
    whats_new_seen(&db)
}

/// Marks the running build as seen with the Unreleased line ids it showed; the version is always the running one.
#[tauri::command]
pub fn set_whats_new_seen(db: State<'_, Db>, lines: Vec<String>) -> Result<(), String> {
    record_whats_new(&db, &lines)
}

// --- Update check ------------------------------------------------------------

#[derive(serde::Serialize, specta::Type)]
pub struct UpdateInfo {
    /// The running app version.
    pub current: String,
    /// Latest published release tag (without a leading "v"), if any.
    pub latest: Option<String>,
    /// Release page URL.
    pub url: Option<String>,
    #[serde(rename = "isNewer")]
    pub is_newer: bool,
    /// The selected channel has no release to compare against, which is not the same as "up to date".
    #[serde(rename = "channelEmpty")]
    pub channel_empty: bool,
}

/// Update channel, `stable` or `prerelease`; the default reaches new installs only, older ones were seeded by migration.
pub(crate) fn stored_channel(db: &Db) -> String {
    db.kv_get("update_channel")
        .unwrap_or_else(|| "stable".to_string())
}

#[tauri::command]
pub fn get_update_channel(db: State<'_, Db>) -> String {
    stored_channel(&db)
}

#[tauri::command]
pub fn set_update_channel(
    db: State<'_, Db>,
    pending: State<'_, PendingUpdate>,
    channel: String,
) -> Result<(), String> {
    if channel != "prerelease" && channel != "stable" {
        return Err("Unknown update channel".into());
    }
    *pending.0.guard() = None;
    forget_found_update(&db);
    db.kv_set("update_channel", &channel)
}

/// Drops what the last check left: the throttle, the announcement and the APK all belong to the channel they came from.
pub(crate) fn forget_found_update(db: &Db) {
    db.kv_delete("last_update_check_ms");
    db.kv_delete("last_notified_update_version");
    let _ = db.notif_clear_kind("update");
    crate::apk_update::discard(db);
}

/// Whether Karasu checks for updates automatically on startup; manual checks from About always work.
#[tauri::command]
pub fn get_update_check_auto(db: State<'_, Db>) -> bool {
    db.kv_get("update_check_auto").as_deref() != Some("0")
}

#[tauri::command]
pub fn set_update_check_auto(db: State<'_, Db>, enabled: bool) -> Result<(), String> {
    db.kv_set("update_check_auto", if enabled { "1" } else { "0" })
}

/// Human-facing release page for `channel`, linked from the About card.
fn update_channel_release_url(channel: &str) -> &'static str {
    match channel {
        "stable" => "https://github.com/Suzora/Karasu/releases/latest",
        _ => "https://github.com/Suzora/Karasu/releases/tag/latest",
    }
}

/// The `latest.json` manifest the in-app updater downloads from, matching `channel`.
fn update_channel_manifest_url(channel: &str) -> &'static str {
    match channel {
        "stable" => "https://github.com/Suzora/Karasu/releases/latest/download/latest.json",
        _ => "https://github.com/Suzora/Karasu/releases/download/latest/latest.json",
    }
}

const UPDATE_CHECK_THROTTLE_MS: i64 = 24 * 60 * 60 * 1000;

/// Whether a background check may run; a stamp in the future counts as no stamp, or a clock jump disables checks.
fn check_due(last: Option<i64>, now: i64, throttle: i64) -> bool {
    match last {
        None => true,
        Some(last) => !(0..throttle).contains(&(now - last)),
    }
}

/// Whether the manifest holds a newer build for this device; the APK leg the updater would fetch is kept in kv.
#[cfg(target_os = "android")]
fn newer_for_platform(db: &Db, body: &Value, latest: &str, current: &str) -> bool {
    let abi = crate::apk_update::device_abi().unwrap_or_default();
    let asset = crate::apk_update::asset_for_abi(body, &abi).filter(|_| version_gt(latest, current));
    match &asset {
        Some(a) => {
            let _ = db.kv_set(crate::apk_update::PENDING_KEY, &serde_json::to_string(a).unwrap_or_default());
        }
        None => db.kv_delete(crate::apk_update::PENDING_KEY),
    }
    asset.is_some()
}

/// Whether this device's next build is the Stable release, because the channel carries none for its processor.
#[cfg(target_os = "android")]
fn waits_for_stable(channel: &str, body: &Value) -> bool {
    crate::apk_update::waits_for_stable(channel, body, &crate::apk_update::device_abi().unwrap_or_default())
}

/// Every desktop build is part of every channel's release.
#[cfg(not(target_os = "android"))]
fn waits_for_stable(_channel: &str, _body: &Value) -> bool {
    false
}

/// Whether the manifest holds a newer build for this platform.
#[cfg(not(target_os = "android"))]
fn newer_for_platform(_db: &Db, body: &Value, latest: &str, current: &str) -> bool {
    let platform_key = if cfg!(target_os = "linux") {
        "linux-x86_64"
    } else {
        "windows-x86_64"
    };
    let has_platform = body
        .pointer("/platforms")
        .and_then(|p| p.get(platform_key))
        .is_some();
    has_platform && version_gt(latest, current)
}

/// Posts Android's bell row for an update the background check found, once per version; the frontend downloads it.
#[cfg(target_os = "android")]
fn announce_found(app: &tauri::AppHandle, db: &Db, latest: &str) {
    if db.kv_get("last_notified_update_version").as_deref() == Some(latest) {
        return;
    }
    let _ = db.kv_set("last_notified_update_version", latest);
    let shown = display_version(latest);
    crate::alerts::notify::notify(
        app,
        "update",
        crate::i18n::Msg::UpdateTitle,
        crate::i18n::Msg::UpdateBodyAndroid { version: &shown },
        None,
    );
}

/// Desktop announces an update once it is downloaded, so finding one says nothing here.
#[cfg(not(target_os = "android"))]
fn announce_found(_app: &tauri::AppHandle, _db: &Db, _latest: &str) {}

/// Compares the running version against the selected channel's manifest; `force: false` respects the daily throttle.
#[tauri::command]
pub async fn check_for_updates(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    force: bool,
) -> Result<UpdateInfo, String> {
    // The full four-part version, so a commit-only bump still registers as an update.
    let current = app_version_string();
    let channel = stored_channel(&db);

    // A store build (F-Droid, Flathub) neither installs nor announces, even when asked: the store's client updates it.
    let store_build = self_update_disabled();
    if store_build || !force {
        let last_check = db
            .kv_get("last_update_check_ms")
            .and_then(|s| s.parse::<i64>().ok());
        if store_build || !check_due(last_check, now_ms(), UPDATE_CHECK_THROTTLE_MS) {
            return Ok(UpdateInfo {
                current,
                latest: None,
                url: None,
                is_newer: false,
                channel_empty: false,
            });
        }
    }

    let Some(found) = look_for_update(&db).await? else {
        // 404 is not "up to date": it means the channel has nothing behind it, which About says and the background pass does not.
        return Ok(UpdateInfo {
            current,
            latest: None,
            url: Some(update_channel_release_url(&channel).to_string()),
            is_newer: false,
            channel_empty: true,
        });
    };
    if !force && found.is_newer {
        announce_found(&app, &db, &found.latest);
    }

    Ok(UpdateInfo {
        current,
        latest: Some(display_version(&found.latest)),
        url: Some(update_channel_release_url(&found.channel).to_string()),
        is_newer: found.is_newer,
        channel_empty: false,
    })
}

/// What a manifest offers this device, and the channel that manifest belongs to.
pub(crate) struct Found {
    latest: String,
    channel: String,
    is_newer: bool,
}

/// Reads the selected channel's manifest and keeps what it offers this device; none when the channel has no release.
pub(crate) async fn look_for_update(db: &Db) -> Result<Option<Found>, String> {
    let mut channel = stored_channel(db);
    let Some(mut body) = fetch_manifest(db, &channel).await? else { return Ok(None) };
    if waits_for_stable(&channel, &body) {
        // A failure here is a failed check, so its stamp goes and the next start asks again.
        let stable = fetch_manifest(db, "stable").await.inspect_err(|_| db.kv_delete("last_update_check_ms"))?;
        if let Some(stable) = stable {
            body = stable;
            channel = "stable".into();
        }
    }
    let latest = body
        .get("version")
        .and_then(|v| v.as_str())
        .ok_or("Update manifest has no version")?
        .trim_start_matches('v')
        .to_string();
    let is_newer = newer_for_platform(db, &body, &latest, &app_version_string());
    Ok(Some(Found { latest, channel, is_newer }))
}

/// One channel's `latest.json`, or none when the channel has no release behind it.
async fn fetch_manifest(db: &Db, channel: &str) -> Result<Option<Value>, String> {
    // The version comes from `latest.json`, never the tag: the rolling tag is literally "latest", which parses as 0.
    let resp = crate::net::client_builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Update check failed: {e}"))?
        .get(update_channel_manifest_url(channel))
        .header("User-Agent", concat!("Karasu/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?;

    // Stamped after the request, not before it, so a check that failed offline does not burn the whole day.
    let _ = db.kv_set("last_update_check_ms", &now_ms().to_string());

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("Update check failed: HTTP {}", resp.status()));
    }
    crate::net::read_json(resp, crate::net::SMALL_BODY).await.map(Some)
}

/// Splits a version into numeric segments, treating `+` like `.`, so the manifest spelling matches the running one.
fn version_parts(s: &str) -> Vec<u32> {
    s.split(['.', '+'])
        .map(|p| p.parse::<u32>().unwrap_or(0))
        .collect()
}

/// The four-part version in its dotted display form, whatever separator it arrived with.
fn display_version(s: &str) -> String {
    s.replace('+', ".")
}

/// The version a package is signed for: Tauri's CLI signs the semver core, and only our manifest adds the commit.
fn signed_version(manifest: &str) -> &str {
    manifest.split('+').next().unwrap_or(manifest)
}

/// The update under the version its signature names, since the plugin refuses a package signed for any other.
fn as_signed(update: &tauri_plugin_updater::Update) -> tauri_plugin_updater::Update {
    let mut update = update.clone();
    update.version = signed_version(&update.version).to_string();
    update
}

/// Whether the updater plugin exists in this build at all; `attach_desktop` registers it on desktop only.
#[cfg(desktop)]
fn updater_available() -> bool {
    true
}

#[cfg(mobile)]
fn updater_available() -> bool {
    false
}

/// Set at build time for a store that owns updates: the F-Droid recipe, the Google Play bundle and the Flatpak manifest.
pub(crate) fn self_update_disabled() -> bool {
    option_env!("KARASU_NO_SELF_UPDATE").is_some()
}

/// Whether an in-place update can be installed; the `is_linux` half is what keeps the updater on for every Windows user.
fn can_install(is_linux: bool, from_appimage: bool) -> bool {
    !is_linux || from_appimage
}

/// True if dotted-numeric version `a` is strictly greater than `b`.
pub(crate) fn version_gt(a: &str, b: &str) -> bool {
    let (va, vb) = (version_parts(a), version_parts(b));
    for i in 0..va.len().max(vb.len()) {
        let x = va.get(i).copied().unwrap_or(0);
        let y = vb.get(i).copied().unwrap_or(0);
        if x != y {
            return x > y;
        }
    }
    false
}

/// Drops the "new release" bell row and its marker once the running build has caught up with what they announce.
pub fn clear_stale_update_notice(db: &crate::db::Db) {
    let Some(notified) = db.kv_get("last_notified_update_version") else {
        return;
    };
    if version_gt(&notified, &app_version_string()) {
        return;
    }
    db.kv_delete("last_notified_update_version");
    let _ = db.notif_clear_kind("update");
}

#[cfg(test)]
mod tests {
    /// The literal F-Droid's update check reads must be the version the crate and the counter make.
    #[test]
    fn the_spelt_out_version_is_the_crate_version_and_the_counter() {
        assert_eq!(super::FULL_VERSION, format!("{}.{}", env!("CARGO_PKG_VERSION"), super::COMMIT_NUMBER));
    }

    use super::{can_install, check_due, display_version, signed_version, version_gt, version_parts};

    /// The installer's signature names the crate version alone, and the updater refuses any other spelling.
    #[test]
    fn a_package_is_verified_under_the_version_it_was_signed_for() {
        assert_eq!(signed_version("1.92.0+1010"), "1.92.0");
        assert_eq!(signed_version("1.92.0"), "1.92.0");
    }

    /// One day in milliseconds, the throttle the checks below exercise.
    const DAY: i64 = 24 * 60 * 60 * 1000;

    #[test]
    fn a_check_is_due_when_nothing_was_ever_stamped() {
        assert!(check_due(None, 1_700_000_000_000, DAY));
    }

    #[test]
    fn the_throttle_holds_within_the_window_and_lifts_after_it() {
        let now = 1_700_000_000_000;
        assert!(!check_due(Some(now), now, DAY), "stamped this instant");
        assert!(!check_due(Some(now - DAY + 1), now, DAY), "one ms short");
        assert!(check_due(Some(now - DAY), now, DAY), "exactly a day");
        assert!(check_due(Some(now - 2 * DAY), now, DAY), "long overdue");
    }

    /// A stamp in the future does not disable checking, which the naive `now - last < throttle` would.
    #[test]
    fn a_stamp_in_the_future_does_not_disable_checking() {
        let now = 1_700_000_000_000;
        assert!(check_due(Some(now + 1), now, DAY), "one ms ahead");
        assert!(check_due(Some(now + 365 * DAY), now, DAY), "a year ahead");
    }

    /// Windows first, because the obvious `if !running_from_appimage()` gate would disable the updater for every Windows user.
    #[test]
    fn only_a_linux_build_outside_an_appimage_refuses_to_install() {
        assert!(can_install(false, false), "Windows, where the users are");
        assert!(can_install(false, true));
        assert!(can_install(true, true), "a mounted AppImage updates itself");
        assert!(
            !can_install(true, false),
            "a self-built Linux binary has nothing to install into"
        );
    }

    /// The found APK belongs to the channel that offered it, so leaving the channel leaves nothing to install.
    #[test]
    fn leaving_a_channel_forgets_what_its_check_found() {
        use crate::apk_update::{pending, ApkAsset, PENDING_KEY};
        let db = crate::db::tests::mem_db();
        let found = ApkAsset { version: "9.0.0+1".into(), url: "https://x/a.apk".into(), sha256: "ab".repeat(32), size: 1 };
        db.kv_set(PENDING_KEY, &serde_json::to_string(&found).unwrap()).unwrap();
        db.kv_set("last_update_check_ms", "1").unwrap();
        db.kv_set("last_notified_update_version", "9.0.0+1").unwrap();
        super::forget_found_update(&db);
        assert_eq!(pending(&db), None);
        assert_eq!(db.kv_get("last_update_check_ms"), None);
        assert_eq!(db.kv_get("last_notified_update_version"), None);
    }

    /// The manifest's `+` spelling compares equal to the dotted one; the updater plugin rejects a fourth dotted segment.
    #[test]
    fn the_manifest_spelling_compares_equal_to_the_dotted_one() {
        let manifest = "0.136.4+361";
        let running = "0.136.4.361";
        assert_eq!(version_parts(manifest), version_parts(running));
        assert!(!version_gt(manifest, running));
        assert!(!version_gt(running, manifest));
        // And the commit number still decides, which is the whole reason the fourth segment exists.
        assert!(version_gt("0.136.4+362", running));

        // The shape the generator emits, pinned so a "tidy" back to a dot fails a test rather than a release.
        let re_core: Vec<&str> = manifest.split('+').collect();
        assert_eq!(re_core.len(), 2, "exactly one '+'");
        assert_eq!(re_core[0].split('.').count(), 3, "a three-part semver core");
        assert!(re_core[1].chars().all(|c| c.is_ascii_digit()));
    }

    #[test]
    fn version_comparison() {
        assert!(version_gt("0.2.0", "0.1.0"));
        assert!(version_gt("1.0.0", "0.9.9"));
        assert!(version_gt("0.1.1", "0.1.0"));
        assert!(!version_gt("0.1.0", "0.1.0"));
        assert!(!version_gt("0.1.0", "0.2.0"));
        // Shorter vs longer: 0.1 == 0.1.0
        assert!(!version_gt("0.1", "0.1.0"));
        assert!(version_gt("0.1.0.1", "0.1.0"));
    }

    /// A non-numeric tag such as the rolling "latest" never reports an update, which is why the manifest is read.
    #[test]
    fn non_numeric_tag_never_reports_an_update() {
        assert!(!version_gt("latest", "0.19.2.82"));
        assert!(version_gt("0.19.3.83", "0.19.2.82"));
    }

    /// Semver build metadata reads as the fourth segment, so the two spellings compare identically.
    #[test]
    fn build_metadata_reads_as_the_fourth_segment() {
        assert!(version_gt("0.23.2+90", "0.23.1.89"));
        assert!(version_gt("0.23.1+90", "0.23.1.89"));
        assert!(!version_gt("0.23.1+89", "0.23.1.89"));
        assert!(!version_gt("0.23.1+88", "0.23.1.89"));
        // A commit-only bump is still an update.
        assert!(version_gt("0.23.1+90", "0.23.1+89"));
    }

    /// The comparator uses the running commit number, so the manifest for the running build does not sort above it.
    #[test]
    fn remote_is_newer_uses_the_running_commit_number() {
        use super::{remote_is_newer, COMMIT_NUMBER};
        let running = (0u64, 23u64, 2u64);
        let n = COMMIT_NUMBER as u64;

        assert!(!remote_is_newer((0, 23, 2, n), running), "same build");
        assert!(!remote_is_newer((0, 23, 2, n - 1), running), "older commit");
        assert!(!remote_is_newer((0, 23, 2, 0), running), "no build metadata");
        assert!(remote_is_newer((0, 23, 2, n + 1), running), "newer commit");
        assert!(remote_is_newer((0, 24, 0, 0), running), "newer minor");
        assert!(!remote_is_newer((0, 22, 9, n + 5), running), "older minor");
    }

    /// Versions display with dots; the manifest separator must not leak into the UI.
    #[test]
    fn versions_display_with_dots() {
        assert_eq!(display_version("0.23.2+90"), "0.23.2.90");
        assert_eq!(display_version("0.23.2.90"), "0.23.2.90");
    }

    /// The content filter levels stay in lockstep with `isBlocked` in `src/lib/contentFilter.ts`.
    #[test]
    fn content_filter_levels() {
        use super::media_blocked;
        use serde_json::json;

        let adult = json!({ "isAdult": true, "genres": ["Hentai"] });
        let ecchi = json!({ "isAdult": false, "genres": ["Comedy", "Ecchi"] });
        let plain = json!({ "isAdult": false, "genres": ["Action"] });

        for m in [&adult, &ecchi, &plain] {
            assert!(!media_blocked(m, "off"));
        }

        assert!(media_blocked(&adult, "moderate"));
        assert!(!media_blocked(&ecchi, "moderate"));
        assert!(!media_blocked(&plain, "moderate"));

        assert!(media_blocked(&adult, "strict"));
        assert!(media_blocked(&ecchi, "strict"));
        assert!(!media_blocked(&plain, "strict"));

        // Case-insensitive, and missing fields must not block.
        assert!(media_blocked(&json!({ "genres": ["ECCHI"] }), "strict"));
        assert!(!media_blocked(&json!({}), "strict"));
    }

    /// Owned ids from literals, the shape the command receives.
    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    /// An install that upgraded into v21 has neither key, so it has seen nothing and recorded nothing.
    #[test]
    fn an_install_without_a_mark_has_seen_nothing() {
        use super::{whats_new_seen, FULL_VERSION, WHATS_NEW_VERSION_KEY};
        let db = crate::db::tests::mem_db();
        db.kv_delete(WHATS_NEW_VERSION_KEY);
        let seen = whats_new_seen(&db);
        assert_eq!(seen.current, FULL_VERSION);
        assert_eq!(seen.version, None);
        assert_eq!(seen.lines, None);
        assert_eq!(seen.channel, "stable");
    }

    /// The channel comes along, so a Stable build can tell a Nightly user from a Stable one with a Nightly mark.
    #[test]
    fn the_mark_carries_the_update_channel() {
        use super::whats_new_seen;
        let db = crate::db::tests::mem_db();
        db.kv_set("update_channel", "prerelease").unwrap();
        assert_eq!(whats_new_seen(&db).channel, "prerelease");
    }

    /// A record reads back as the running build and its ids, a numbered duplicate included, and the next one replaces it.
    #[test]
    fn a_record_reads_back_and_the_next_one_replaces_it() {
        use super::{record_whats_new, whats_new_seen, FULL_VERSION, WHATS_NEW_VERSION_KEY};
        let db = crate::db::tests::mem_db();
        db.kv_delete(WHATS_NEW_VERSION_KEY);
        record_whats_new(&db, &ids(&["0123abcd", "deadbeef", "deadbeef-2"])).unwrap();
        let seen = whats_new_seen(&db);
        assert_eq!(seen.version.as_deref(), Some(FULL_VERSION));
        assert_eq!(seen.lines, Some(ids(&["0123abcd", "deadbeef", "deadbeef-2"])));

        record_whats_new(&db, &ids(&["ffffffff"])).unwrap();
        assert_eq!(whats_new_seen(&db).lines, Some(ids(&["ffffffff"])));
    }

    /// An empty record is still a record: the build showed no Unreleased lines.
    #[test]
    fn an_empty_record_reads_as_none_shown() {
        use super::{record_whats_new, whats_new_seen, FULL_VERSION, WHATS_NEW_LINES_KEY, WHATS_NEW_VERSION_KEY};
        let db = crate::db::tests::mem_db();
        db.kv_delete(WHATS_NEW_VERSION_KEY);
        record_whats_new(&db, &[]).unwrap();
        assert_eq!(db.kv_get(WHATS_NEW_LINES_KEY).as_deref(), Some(""));
        let seen = whats_new_seen(&db);
        assert_eq!(seen.version.as_deref(), Some(FULL_VERSION));
        assert_eq!(seen.lines, Some(vec![]));
    }

    /// A malformed id or more than a thousand are refused, and a refusal writes neither key.
    #[test]
    fn a_bad_record_is_refused_and_writes_nothing() {
        use super::{record_whats_new, WHATS_NEW_LINES_KEY, WHATS_NEW_VERSION_KEY};
        let db = crate::db::tests::mem_db();
        db.kv_delete(WHATS_NEW_VERSION_KEY);
        for bad in ["ABCDEF12", "abcdef1", "zzzzzzzz", "abcdef12-", "abcdef12-x", "abcdef123", "abcdef12-2-3", "abcdef12-12345", ""] {
            assert!(record_whats_new(&db, &ids(&["0123abcd", bad])).is_err(), "{bad:?} must be refused");
        }
        let many: Vec<String> = (0..1001).map(|i| format!("{i:08x}")).collect();
        assert!(record_whats_new(&db, &many).is_err(), "1001 ids must be refused");
        assert_eq!(db.kv_get(WHATS_NEW_VERSION_KEY), None);
        assert_eq!(db.kv_get(WHATS_NEW_LINES_KEY), None);

        assert!(record_whats_new(&db, &many[..1000]).is_ok(), "a thousand is the limit, not past it");
    }
}

// --- In-app updater ------------------------------------------------------------

/// Whether a manifest version is newer than the running build, whose commit number is `COMMIT_NUMBER`; pure, for the test.
fn remote_is_newer(remote: (u64, u64, u64, u64), current_core: (u64, u64, u64)) -> bool {
    let (major, minor, patch) = current_core;
    remote > (major, minor, patch, COMMIT_NUMBER as u64)
}

/// A downloaded update held until `install_pending_update`, so installing stays a separate, explicit user action.
#[derive(Default)]
pub struct PendingUpdate(pub std::sync::Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>);

#[derive(serde::Serialize, specta::Type)]
pub struct DownloadedUpdate {
    pub version: String,
    pub notes: Option<String>,
}

/// The whole of one update request, download included: long enough for a slow line, short enough to end a dead one.
const UPDATE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15 * 60);

/// Checks the selected channel's manifest, downloads a newer build into the stash and notifies once it is there.
#[tauri::command]
pub async fn download_pending_update(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<DownloadedUpdate>, String> {
    use tauri_plugin_updater::UpdaterExt;

    // `updater_builder()` panics where the plugin never ran, and the Linux guard below reads Android as Windows.
    if !updater_available() {
        crate::logging::debug_changed(
            "update",
            "install",
            "no updater on this platform; skipping the update download",
        );
        return Ok(None);
    }

    // A Linux build outside an AppImage has nothing to install into, so this refuses before downloading or notifying.
    if !can_install(cfg!(target_os = "linux"), crate::portable::running_from_appimage()) {
        crate::logging::debug_changed(
            "update",
            "install",
            "not an AppImage; skipping the update download",
        );
        return Ok(None);
    }

    let channel = stored_channel(&db);
    let endpoint = reqwest::Url::parse(update_channel_manifest_url(&channel))
        .map_err(|e| e.to_string())?;

    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        // Bounds the check and the download alike, so a stalled connection ends in an error the next check retries.
        .timeout(UPDATE_TIMEOUT)
        // Keep this comparator: the plugin's own current version has no commit number, so every install re-downloads itself.
        .version_comparator(|current, release| {
            remote_is_newer(
                (
                    release.version.major,
                    release.version.minor,
                    release.version.patch,
                    release.version.build.as_str().parse::<u64>().unwrap_or(0),
                ),
                (current.major, current.minor, current.patch),
            )
        })
        .build()
        .map_err(|e| e.to_string())?;

    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };

    // Already downloaded: compared on the manifest spelling both sides carry, so the same bytes are not fetched daily.
    if let Some((held, _)) = pending.0.guard().as_ref() {
        if held.version == update.version {
            crate::logging::debug_changed(
                "update",
                "download",
                "the stash already holds this version; not downloading it again",
            );
            return Ok(Some(DownloadedUpdate {
                version: display_version(&held.version),
                notes: held.body.clone(),
            }));
        }
    }

    let version = display_version(&update.version);
    // Manifest form, not display form: `clear_stale_update_notice` compares it against the running build at startup.
    let raw_version = update.version.clone();
    let notes = update.body.clone();
    let bytes = as_signed(&update)
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;

    *pending.0.guard() = Some((update, bytes));

    // One bell row per version, not per download: a restart empties the stash but the row it posted is still in SQLite.
    let already_announced =
        db.kv_get("last_notified_update_version").as_deref() == Some(raw_version.as_str());
    let _ = db.kv_set("last_notified_update_version", &raw_version);
    if !already_announced {
        crate::alerts::notify::notify(
            &app,
            "update",
            crate::i18n::Msg::UpdateTitle,
            // Never "restart to install it": the download lives in process memory, and a restart throws it away.
            crate::i18n::Msg::UpdateBody { version: &version },
            // An app update is not about a title, so there is nothing to open.
            None,
        );
    }

    Ok(Some(DownloadedUpdate { version, notes }))
}

/// What is sitting in the stash, so About can show a download the startup check made.
#[tauri::command]
pub fn pending_update(pending: State<'_, PendingUpdate>) -> Option<DownloadedUpdate> {
    let guard = pending.0.guard();
    let (update, _) = guard.as_ref()?;
    Some(DownloadedUpdate {
        version: display_version(&update.version),
        notes: update.body.clone(),
    })
}

/// Installs the stashed update and restarts the app; on success this call does not return.
#[tauri::command]
pub fn install_pending_update(
    app: tauri::AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    // Held, not taken: `install` borrows the bytes, and taking them first dropped the download on any failure.
    let guard = pending.0.guard();
    let Some((update, bytes)) = guard.as_ref() else {
        return Err("No update has been downloaded yet".into());
    };
    // Before the install, because on Windows the installer relaunches Karasu with the old arguments and this process ends.
    crate::commands::mark_relaunch();
    as_signed(update).install(bytes).map_err(|e| e.to_string())?;
    drop(guard);
    app.restart();
}
