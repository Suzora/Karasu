//! The Android in-app updater: fetch, verify and hand over the manifest's APK; only `android` below touches the device.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use crate::db::Db;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// kv: the JSON of the `ApkAsset` the last check found newer than the running build.
pub const PENDING_KEY: &str = "apk_pending";
/// kv: the version the start-time installer prompt was already shown for, so "cancel" is honoured until the next one.
pub const PROMPTED_KEY: &str = "apk_prompted_version";
/// kv: "1" lets the automatic download use a metered network; off by default, a nightly is 23 MB a time.
pub const METERED_KEY: &str = "apk_download_metered";
/// Gradle adds this to `COMMIT_NUMBER` for `versionCode`; the sweep compares file codes against it.
pub const VERSION_CODE_BASE: u32 = 1_000_000;

/// One APK leg of `latest.json`, plus the manifest version it belongs to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ApkAsset {
    pub version: String,
    pub url: String,
    pub sha256: String,
    #[specta(type = crate::commands::Num)]
    pub size: u64,
}

/// The manifest keys for a device ABI in the order to try them: its own APK, then the universal one every release carries.
pub fn abi_keys(abi: &str) -> [&'static str; 2] {
    let own = match abi {
        "arm64-v8a" => "android-arm64",
        "armeabi-v7a" => "android-arm",
        "x86" => "android-x86",
        "x86_64" => "android-x86_64",
        _ => "android-universal",
    };
    [own, "android-universal"]
}

/// The first leg of `abi_keys` the manifest carries, so a release without per-ABI APKs still updates every device.
pub fn asset_for_abi(manifest: &Value, abi: &str) -> Option<ApkAsset> {
    abi_keys(abi).into_iter().find_map(|key| parse_asset(manifest, key))
}

/// Whether `channel` has no build for this device, so its next one is the Stable release: a nightly is arm64 alone.
pub fn waits_for_stable(channel: &str, manifest: &Value, abi: &str) -> bool {
    channel != "stable" && asset_for_abi(manifest, abi).is_none()
}

/// The asset under `platforms[key]`, with the manifest's own `version`; `None` when the leg is absent or malformed.
pub fn parse_asset(manifest: &Value, key: &str) -> Option<ApkAsset> {
    let version = manifest.get("version")?.as_str()?.trim_start_matches('v').to_string();
    let leg = manifest.pointer(&format!("/platforms/{key}"))?;
    let url = leg.get("url")?.as_str()?.to_string();
    let sha256 = leg.get("sha256")?.as_str()?.to_ascii_lowercase();
    let size = leg.get("size")?.as_u64()?;
    if sha256.len() != 64 || size == 0 || !version_is_plain(&version) {
        return None;
    }
    Some(ApkAsset { version, url, sha256, size })
}

/// Whether a manifest version is digits, dots and one `+` only; it becomes a file name, so nothing else may ride in it.
fn version_is_plain(version: &str) -> bool {
    !version.is_empty()
        && version.len() <= 40
        && version.bytes().all(|b| b.is_ascii_digit() || b == b'.' || b == b'+')
        && !version.contains("..")
}

/// What to do with a `.part` file left by an earlier run.
#[derive(Debug, PartialEq)]
pub enum Resume {
    /// Ask the server for the rest, starting at this offset.
    From(u64),
    /// The part is as long as the whole or longer, so it was never verified; start over.
    Restart,
}

pub fn resume_plan(part_len: u64, size: u64) -> Resume {
    if part_len > 0 && part_len < size {
        Resume::From(part_len)
    } else {
        Resume::Restart
    }
}

/// How long the download may hear nothing before the connection counts as dead; its whole length has no limit.
const STALL: std::time::Duration = std::time::Duration::from_secs(60);

/// The download's client, which gives up on a silent connection and never on a slow one.
fn download_client(stall: std::time::Duration) -> reqwest::ClientBuilder {
    crate::net::client_builder().connect_timeout(stall).read_timeout(stall)
}

/// Whether a download stopped because the release no longer holds the file, which only a fresh manifest can cure.
fn link_is_gone(reason: &str) -> bool {
    reason.starts_with("gone")
}

/// Asks for the APK from `offset` on; an error starts with the reason the download stops for.
async fn request_apk(client: &reqwest::Client, url: &str, offset: u64) -> Result<reqwest::Response, String> {
    let mut req = client
        .get(url)
        .header("User-Agent", concat!("Karasu/", env!("CARGO_PKG_VERSION")));
    if offset > 0 {
        req = req.header("Range", format!("bytes={offset}-"));
    }
    let resp = req.send().await.map_err(|e| format!("network: {e}"))?;
    match resp.status() {
        s if s.is_success() => Ok(resp),
        s @ (reqwest::StatusCode::NOT_FOUND | reqwest::StatusCode::GONE) => Err(format!("gone: HTTP {s}")),
        s => Err(format!("network: HTTP {s}")),
    }
}

/// Room for the download plus the installer's own copy of it.
pub fn enough_space(free_bytes: u64, size: u64) -> bool {
    free_bytes >= size.saturating_mul(2)
}

/// Whether a file under `updates/` stays: only the pending version, and only if it would still be an upgrade.
pub fn sweep_keeps(file_version_code: u32, installed_code: u32, is_pending_version: bool) -> bool {
    is_pending_version && file_version_code > installed_code
}

/// The version code Gradle stamps on a build with this commit number.
pub fn version_code_for(commit_number: u32) -> u32 {
    commit_number + VERSION_CODE_BASE
}

/// What About and the bell show; `available` is false on every platform but an Android release build.
#[derive(Clone, Debug, Default, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApkUpdateState {
    pub available: bool,
    /// `none` · `downloading` · `ready` · `blocked`.
    pub status: String,
    pub version: Option<String>,
    /// For `blocked`: `metered` · `space` · `signature` · `stale` · `foreground` · `network`.
    pub reason: Option<String>,
    pub needs_install_permission: bool,
    #[specta(type = crate::commands::Num)]
    pub received: u64,
    #[specta(type = crate::commands::Num)]
    pub total: u64,
}

/// The "download over mobile data" switch; read on Android only, kept everywhere so the setting has one home.
#[tauri::command]
pub fn get_apk_download_metered(db: tauri::State<'_, Db>) -> bool {
    db.kv_get(METERED_KEY).as_deref() == Some("1")
}

#[tauri::command]
pub fn set_apk_download_metered(db: tauri::State<'_, Db>, enabled: bool) -> Result<(), String> {
    db.kv_set(METERED_KEY, if enabled { "1" } else { "0" })
}

/// The pending asset from kv, if the last check stored one.
pub fn pending(db: &Db) -> Option<ApkAsset> {
    db.kv_get(PENDING_KEY)
        .and_then(|s| serde_json::from_str(&s).ok())
}

#[cfg(target_os = "android")]
pub use android::*;

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use crate::background::with_app_class;
    use jni::objects::JValue;
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use tauri::{AppHandle, Emitter, State};

    const CLASS: &str = "dev.kyu.karasu.UpdateInstaller";

    /// One download at a time; a second caller sees `downloading` and leaves.
    static DOWNLOADING: AtomicBool = AtomicBool::new(false);
    static RECEIVED: AtomicU64 = AtomicU64::new(0);
    static TOTAL: AtomicU64 = AtomicU64::new(0);
    /// The reason the last attempt stopped, shown until the next one; empty when it succeeded or never ran.
    static BLOCKED: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

    fn kotlin_string_arg(method: &str, arg: &str) -> Result<String, String> {
        with_app_class(CLASS, |env, activity, class| {
            let jarg = env.new_string(arg)?;
            let answer = env
                .call_static_method(
                    class,
                    method,
                    "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(activity), JValue::Object(&jarg)],
                )?
                .l()?;
            let answer = jni::objects::JString::from(answer);
            let text: String = env.get_string(&answer)?.into();
            Ok(text)
        })
    }

    fn kotlin_plain(method: &str) -> Result<String, String> {
        with_app_class(CLASS, |env, activity, class| {
            let answer = env
                .call_static_method(class, method, "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(activity)])?
                .l()?;
            let answer = jni::objects::JString::from(answer);
            let text: String = env.get_string(&answer)?.into();
            Ok(text)
        })
    }

    pub fn device_abi() -> Result<String, String> {
        kotlin_plain("abi")
    }

    fn updates_dir() -> Result<PathBuf, String> {
        let cache = kotlin_plain("cacheDir")?;
        let dir = Path::new(&cache).join("updates");
        std::fs::create_dir_all(&dir).map_err(|e| format!("updates dir: {e}"))?;
        Ok(dir)
    }

    fn apk_path(dir: &Path, version: &str) -> PathBuf {
        dir.join(format!("{version}.apk"))
    }

    fn remove_files(dir: &Path, asset: &ApkAsset) {
        let _ = std::fs::remove_file(apk_path(dir, &asset.version));
        let _ = std::fs::remove_file(dir.join(format!("{}.apk.part", asset.version)));
    }

    fn set_blocked(reason: &str) {
        *BLOCKED.lock().unwrap_or_else(|p| p.into_inner()) = reason.to_string();
    }

    fn blocked() -> String {
        BLOCKED.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    /// Whether this build may update itself: a release build with the project signature, unless a store owns updates.
    pub fn apk_updater_available_impl() -> bool {
        // F-Droid forbids self-updating apps and sets this at build time (packaging/fdroid); its client updates instead.
        !cfg!(debug_assertions) && !crate::commands::self_update_disabled()
    }

    /// `"<versionCode>|same"`, `"<versionCode>|different"` or `"unreadable"` for a file on disk.
    fn inspect(path: &Path) -> Result<(u32, bool), String> {
        let answer = kotlin_string_arg("inspect", &path.to_string_lossy())?;
        let (code, sig) = answer.split_once('|').ok_or_else(|| format!("apk inspect: {answer}"))?;
        let code: u32 = code.parse().map_err(|_| format!("apk inspect: {answer}"))?;
        Ok((code, sig == "same"))
    }

    /// Deletes every file under `updates/` except an unverified `.part` and the verified APK of the pending version.
    pub fn sweep(db: &Db) {
        let Ok(dir) = updates_dir() else { return };
        let installed = version_code_for(crate::commands::COMMIT_NUMBER);
        let mut pending = pending(db);
        // A pending version the running build has caught up with is over; the kv row goes with its files.
        if let Some(p) = &pending {
            if !crate::commands::version_gt(&p.version, &crate::commands::app_version_string()) {
                db.kv_delete(PENDING_KEY);
                pending = None;
            }
        }
        let Ok(entries) = std::fs::read_dir(&dir) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_pending = pending
                .as_ref()
                .map(|p| name == format!("{}.apk", p.version) || name == format!("{}.apk.part", p.version))
                .unwrap_or(false);
            let keep = if name.ends_with(".part") {
                is_pending
            } else {
                match inspect(&path) {
                    Ok((code, _)) => sweep_keeps(code, installed, is_pending),
                    Err(_) => false,
                }
            };
            if !keep {
                let _ = std::fs::remove_file(&path);
                crate::logging::info("apk", format!("swept {name}"));
            }
        }
    }

    /// The state About renders; reads the disk so a verified file from an earlier run counts as ready.
    pub fn state(db: &Db) -> ApkUpdateState {
        let mut s = ApkUpdateState {
            available: apk_updater_available_impl(),
            status: "none".into(),
            needs_install_permission: kotlin_plain("canInstall").map(|r| r == "permission").unwrap_or(false),
            ..Default::default()
        };
        let Some(p) = pending(db) else { return s };
        s.version = Some(p.version.replace('+', "."));
        if DOWNLOADING.load(Ordering::SeqCst) {
            s.status = "downloading".into();
            s.received = RECEIVED.load(Ordering::SeqCst);
            s.total = TOTAL.load(Ordering::SeqCst);
            return s;
        }
        if let Ok(dir) = updates_dir() {
            if apk_path(&dir, &p.version).is_file() {
                s.status = "ready".into();
                return s;
            }
        }
        let reason = blocked();
        if !reason.is_empty() {
            s.status = "blocked".into();
            s.reason = Some(reason);
        }
        s
    }

    fn emit_progress(app: &AppHandle, received: u64, total: u64) {
        RECEIVED.store(received, Ordering::SeqCst);
        TOTAL.store(total, Ordering::SeqCst);
        let _ = app.emit("apk-download-progress", serde_json::json!({ "received": received, "total": total }));
    }

    /// Fetches the pending APK unless something forbids it; `force_metered` is the user's own "load anyway".
    pub async fn download(app: AppHandle, db: &Db, force_metered: bool) -> Result<ApkUpdateState, String> {
        if !apk_updater_available_impl() {
            return Ok(state(db));
        }
        if pending(db).is_none() {
            return Ok(state(db));
        }
        let dir = updates_dir()?;
        if DOWNLOADING.swap(true, Ordering::SeqCst) {
            return Ok(state(db));
        }
        let result = fetch_pending(&app, db, &dir, force_metered).await;
        DOWNLOADING.store(false, Ordering::SeqCst);
        match result {
            Ok(()) => set_blocked(""),
            Err(reason) => set_blocked(reason.split(':').next().unwrap_or("network")),
        }
        Ok(state(db))
    }

    /// Downloads whatever is pending, starting over when a check or a channel switch changes that on the way.
    async fn fetch_pending(app: &AppHandle, db: &Db, dir: &Path, force_metered: bool) -> Result<(), String> {
        let mut looked_again = false;
        while let Some(asset) = pending(db) {
            let target = apk_path(dir, &asset.version);
            if target.is_file() {
                return Ok(());
            }
            let mut result = download_inner(app, db, &asset, dir, &target, force_metered).await;
            if let Some(reason) = result.as_ref().err().filter(|r| link_is_gone(r)).cloned() {
                if !looked_again {
                    looked_again = true;
                    crate::logging::info("apk", format!("{} is gone from its release, checking again", asset.version));
                    if let Err(e) = crate::commands::look_for_update(db).await {
                        crate::logging::warn("apk", e);
                    }
                }
                // About knows no "gone": still pending means the check found nothing better, so it is worth another try.
                result = Err(format!("network: {reason}"));
            }
            let superseded = result.as_ref().is_err_and(|r| r == "superseded");
            if superseded || pending(db).as_ref() != Some(&asset) {
                crate::logging::info("apk", format!("{} is no longer pending, its download is dropped", asset.version));
                remove_files(dir, &asset);
                continue;
            }
            match &result {
                Ok(()) => crate::logging::info("apk", format!("{} downloaded and verified", asset.version)),
                Err(reason) => crate::logging::warn("apk", format!("download of {} stopped: {reason}", asset.version)),
            }
            return result;
        }
        Ok(())
    }

    async fn download_inner(
        app: &AppHandle,
        db: &Db,
        asset: &ApkAsset,
        dir: &Path,
        target: &Path,
        force_metered: bool,
    ) -> Result<(), String> {
        if !crate::background::is_foreground() {
            return Err("foreground".into());
        }
        let allow_metered = force_metered || db.kv_get(METERED_KEY).as_deref() == Some("1");
        if !allow_metered && kotlin_plain("isMetered")? == "true" {
            return Err("metered".into());
        }
        let free: u64 = kotlin_plain("freeBytes")?.parse().unwrap_or(u64::MAX);
        if !enough_space(free, asset.size) {
            return Err("space".into());
        }

        let part = dir.join(format!("{}.apk.part", asset.version));
        let existing = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
        let mut hasher = Sha256::new();
        let mut received = 0u64;
        let offset = match resume_plan(existing, asset.size) {
            Resume::From(n) => {
                // The hash covers the whole file, so what is already on disk goes through it first.
                let mut f = std::fs::File::open(&part).map_err(|e| format!("network: {e}"))?;
                let mut buf = vec![0u8; 256 * 1024];
                loop {
                    let n = f.read(&mut buf).map_err(|e| format!("network: {e}"))?;
                    if n == 0 {
                        break;
                    }
                    hasher.update(&buf[..n]);
                }
                received = n;
                n
            }
            Resume::Restart => {
                let _ = std::fs::remove_file(&part);
                0
            }
        };
        emit_progress(app, received, asset.size);

        let client = download_client(STALL)
            .build()
            .map_err(|e| format!("network: {e}"))?;
        let mut resp = request_apk(&client, &asset.url, offset).await?;
        let resumed = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
        let mut file = if resumed && offset > 0 {
            std::fs::OpenOptions::new().append(true).open(&part)
        } else {
            // The server ignored the range: start the file and the hash over.
            hasher = Sha256::new();
            received = 0;
            std::fs::File::create(&part)
        }
        .map_err(|e| format!("network: {e}"))?;

        let mut last_emit = received;
        while let Some(chunk) = resp.chunk().await.map_err(|e| format!("network: {e}"))? {
            if !crate::background::is_foreground() {
                return Err("foreground".into());
            }
            file.write_all(&chunk).map_err(|e| format!("network: {e}"))?;
            hasher.update(&chunk);
            received += chunk.len() as u64;
            if received > asset.size {
                return Err("network: longer than the manifest says".into());
            }
            if received - last_emit >= 256 * 1024 {
                last_emit = received;
                if pending(db).as_ref() != Some(asset) {
                    return Err("superseded".into());
                }
                emit_progress(app, received, asset.size);
            }
        }
        file.flush().map_err(|e| format!("network: {e}"))?;
        drop(file);
        emit_progress(app, received, asset.size);

        if received != asset.size {
            return Err("network: short download".into());
        }
        let digest = format!("{:x}", hasher.finalize());
        if digest != asset.sha256 {
            let _ = std::fs::remove_file(&part);
            return Err("network: checksum mismatch".into());
        }
        let (code, same) = inspect(&part)?;
        if !same {
            let _ = std::fs::remove_file(&part);
            return Err("signature".into());
        }
        if code <= version_code_for(crate::commands::COMMIT_NUMBER) {
            let _ = std::fs::remove_file(&part);
            return Err("stale".into());
        }
        std::fs::rename(&part, target).map_err(|e| format!("network: {e}"))?;
        Ok(())
    }

    /// Hands the verified file to the system installer; the "unknown apps" switch is the one thing it cannot bypass.
    pub fn install(db: &Db) -> Result<(), String> {
        let asset = pending(db).ok_or("nothing to install")?;
        let path = apk_path(&updates_dir()?, &asset.version);
        if !path.is_file() {
            return Err("not downloaded yet".into());
        }
        if kotlin_plain("canInstall")? == "permission" {
            return Err("permission".into());
        }
        let reason = kotlin_string_arg("install", &path.to_string_lossy())?;
        if reason.is_empty() {
            crate::logging::info("apk", format!("installer opened for {}", asset.version));
            Ok(())
        } else {
            Err(reason)
        }
    }

    pub fn open_install_permission() -> Result<(), String> {
        let reason = kotlin_plain("openInstallPermission")?;
        if reason.is_empty() {
            Ok(())
        } else {
            Err(reason)
        }
    }

    /// Forgets the pending version and removes its files; the next check may find it again.
    pub fn discard(db: &Db) {
        if let (Some(p), Ok(dir)) = (pending(db), updates_dir()) {
            remove_files(&dir, &p);
        }
        db.kv_delete(PENDING_KEY);
        set_blocked("");
    }

    #[tauri::command]
    pub fn apk_updater_available() -> bool {
        apk_updater_available_impl()
    }

    #[tauri::command]
    pub fn apk_update_state(db: State<'_, Db>) -> ApkUpdateState {
        state(&db)
    }

    #[tauri::command]
    pub async fn apk_download(
        app: AppHandle,
        db: State<'_, Db>,
        force_metered: Option<bool>,
    ) -> Result<ApkUpdateState, String> {
        download(app, &db, force_metered.unwrap_or(false)).await
    }

    #[tauri::command]
    pub fn apk_install(db: State<'_, Db>) -> Result<(), String> {
        install(&db)
    }

    #[tauri::command]
    pub fn apk_open_install_permission() -> Result<(), String> {
        open_install_permission()
    }

    #[tauri::command]
    pub fn apk_discard(db: State<'_, Db>) {
        discard(&db)
    }

    /// Opens the installer once per pending version at start, when the file is ready; a cancel is honoured after that.
    #[tauri::command]
    pub fn apk_prompt_if_ready(db: State<'_, Db>) -> bool {
        let s = state(&db);
        if s.status != "ready" || s.needs_install_permission {
            return false;
        }
        let Some(p) = pending(&db) else { return false };
        if db.kv_get(PROMPTED_KEY).as_deref() == Some(p.version.as_str()) {
            return false;
        }
        let _ = db.kv_set(PROMPTED_KEY, &p.version);
        install(&db).is_ok()
    }
}

#[cfg(not(target_os = "android"))]
pub use desktop::*;

/// The same commands on desktop, all answering "not here", so the frontend has one vocabulary.
#[cfg(not(target_os = "android"))]
mod desktop {
    use super::*;
    use tauri::State;

    /// Forgets the pending version; no file is ever downloaded here.
    pub fn discard(db: &Db) {
        db.kv_delete(PENDING_KEY);
    }

    #[tauri::command]
    pub fn apk_updater_available() -> bool {
        false
    }

    #[tauri::command]
    pub fn apk_update_state(_db: State<'_, Db>) -> ApkUpdateState {
        ApkUpdateState { status: "none".into(), ..Default::default() }
    }

    #[tauri::command]
    pub async fn apk_download(
        _db: State<'_, Db>,
        _force_metered: Option<bool>,
    ) -> Result<ApkUpdateState, String> {
        Ok(ApkUpdateState { status: "none".into(), ..Default::default() })
    }

    #[tauri::command]
    pub fn apk_install(_db: State<'_, Db>) -> Result<(), String> {
        Err("not on this platform".into())
    }

    #[tauri::command]
    pub fn apk_open_install_permission() -> Result<(), String> {
        Err("not on this platform".into())
    }

    #[tauri::command]
    pub fn apk_discard(_db: State<'_, Db>) {}

    #[tauri::command]
    pub fn apk_prompt_if_ready(_db: State<'_, Db>) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn manifest() -> Value {
        json!({
            "version": "1.11.0+630",
            "platforms": {
                "windows-x86_64": { "signature": "x", "url": "https://x/setup.exe" },
                "android-arm64": { "url": "https://x/Karasu_1.11.0.630_arm64.apk", "signature": "", "sha256": "AB".repeat(32), "size": 23141036 }
            }
        })
    }

    #[test]
    fn every_abi_asks_for_its_own_leg_before_the_universal_one() {
        assert_eq!(abi_keys("arm64-v8a"), ["android-arm64", "android-universal"]);
        assert_eq!(abi_keys("armeabi-v7a"), ["android-arm", "android-universal"]);
        assert_eq!(abi_keys("x86"), ["android-x86", "android-universal"]);
        assert_eq!(abi_keys("x86_64"), ["android-x86_64", "android-universal"]);
        assert_eq!(abi_keys("mips"), ["android-universal", "android-universal"]);
    }

    #[test]
    fn a_device_takes_its_own_apk_and_falls_back_to_the_universal_one() {
        let leg = |name: &str| json!({ "url": format!("https://x/Karasu_1.11.0.630_{name}.apk"), "signature": "", "sha256": "ab".repeat(32), "size": 1 });
        let mut m = manifest();
        m["platforms"]["android-universal"] = leg("universal");
        assert!(asset_for_abi(&m, "armeabi-v7a").unwrap().url.ends_with("_universal.apk"));
        m["platforms"]["android-arm"] = leg("arm");
        assert!(asset_for_abi(&m, "armeabi-v7a").unwrap().url.ends_with("_arm.apk"));
        assert!(asset_for_abi(&m, "arm64-v8a").unwrap().url.ends_with("_arm64.apk"));
        assert!(asset_for_abi(&manifest(), "x86_64").is_none());
    }

    /// A nightly without a leg for the device sends it to the Stable manifest; Stable itself has nowhere further to go.
    #[test]
    fn a_device_the_nightly_leaves_out_waits_for_the_stable_release() {
        let nightly = manifest();
        assert!(waits_for_stable("prerelease", &nightly, "armeabi-v7a"));
        assert!(waits_for_stable("prerelease", &nightly, "x86_64"));
        assert!(!waits_for_stable("prerelease", &nightly, "arm64-v8a"));
        assert!(!waits_for_stable("stable", &nightly, "armeabi-v7a"));
    }

    #[test]
    fn the_asset_comes_with_the_manifest_version_and_a_lowercase_hash() {
        let a = parse_asset(&manifest(), "android-arm64").unwrap();
        assert_eq!(a.version, "1.11.0+630");
        assert_eq!(a.size, 23141036);
        assert_eq!(a.sha256, "ab".repeat(32));
    }

    /// The version names the downloaded file, so one that could leave the updates folder is no asset at all.
    #[test]
    fn a_version_that_is_not_a_plain_number_is_refused() {
        for bad in ["../../evil", "1.0.0/x", "1..0", "", "1.0.0 beta", "1.0.0\\x"] {
            let mut m = manifest();
            m["version"] = json!(bad);
            assert!(parse_asset(&m, "android-arm64").is_none(), "{bad:?}");
        }
        for good in ["1.11.0+630", "v1.11.0", "1.78.2.964"] {
            let mut m = manifest();
            m["version"] = json!(good);
            assert!(parse_asset(&m, "android-arm64").is_some(), "{good:?}");
        }
    }

    /// A manifest from before the Android legs, or one for an ABI without a build, must read as "nothing for this device".
    #[test]
    fn a_missing_or_malformed_leg_is_none() {
        assert!(parse_asset(&manifest(), "android-universal").is_none());
        let mut m = manifest();
        m["platforms"]["android-arm64"]["sha256"] = json!("short");
        assert!(parse_asset(&m, "android-arm64").is_none());
        m["platforms"]["android-arm64"]["sha256"] = json!("ab".repeat(32));
        m["platforms"]["android-arm64"]["size"] = json!(0);
        assert!(parse_asset(&m, "android-arm64").is_none());
    }

    #[test]
    fn a_short_part_resumes_and_anything_else_restarts() {
        assert_eq!(resume_plan(1000, 5000), Resume::From(1000));
        assert_eq!(resume_plan(0, 5000), Resume::Restart);
        assert_eq!(resume_plan(5000, 5000), Resume::Restart);
        assert_eq!(resume_plan(6000, 5000), Resume::Restart);
    }

    /// Serves six bytes, one pause before the answer and one before each byte, and reads them with a stall limit of 400 ms.
    fn read_with_pauses(answer_ms: u64, pause_ms: u64) -> Result<String, reqwest::Error> {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.read(&mut [0u8; 4096]);
            // Longer than the limit before the answer even starts, for a server that accepts and then says nothing.
            std::thread::sleep(std::time::Duration::from_millis(answer_ms));
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n");
            for byte in b"karasu" {
                std::thread::sleep(std::time::Duration::from_millis(pause_ms));
                if stream.write_all(&[*byte]).is_err() {
                    return;
                }
            }
        });
        tauri::async_runtime::block_on(async {
            let client = download_client(std::time::Duration::from_millis(400)).no_proxy().build().unwrap();
            client.get(url).send().await?.text().await
        })
    }

    /// A slow line takes longer than any fixed deadline and still finishes; a silent one ends in an error.
    #[test]
    fn a_slow_download_finishes_and_a_silent_one_is_given_up() {
        assert_eq!(read_with_pauses(0, 100).expect("slow but alive"), "karasu");
        assert!(read_with_pauses(0, 1500).unwrap_err().is_timeout());
        assert!(read_with_pauses(1500, 0).unwrap_err().is_timeout());
    }

    fn refusal(status: &str) -> String {
        let url = crate::net::serve_once(format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").into_bytes());
        let client = download_client(STALL).no_proxy().build().unwrap();
        tauri::async_runtime::block_on(request_apk(&client, &url, 0)).unwrap_err()
    }

    /// A nightly's file goes with the next nightly, so its dead link asks for the manifest again; an outage only waits.
    #[test]
    fn a_removed_file_reads_as_gone_and_an_outage_as_the_network() {
        assert!(link_is_gone(&refusal("404 Not Found")));
        assert!(link_is_gone(&refusal("410 Gone")));
        assert!(!link_is_gone(&refusal("503 Service Unavailable")));
        assert!(!link_is_gone(&refusal("403 Forbidden")));
    }

    #[test]
    fn the_installer_needs_a_second_copy_worth_of_room() {
        assert!(enough_space(50_000_000, 23_000_000));
        assert!(!enough_space(40_000_000, 23_000_000));
        assert!(enough_space(u64::MAX, u64::MAX / 2), "no overflow at the top");
    }

    /// Only the pending version survives a sweep, and only while it is still an upgrade over the running build.
    #[test]
    fn the_sweep_keeps_one_file_at_most() {
        let installed = version_code_for(624);
        assert!(sweep_keeps(version_code_for(630), installed, true));
        assert!(!sweep_keeps(version_code_for(630), installed, false), "not the pending one");
        assert!(!sweep_keeps(version_code_for(624), installed, true), "same build");
        assert!(!sweep_keeps(version_code_for(600), installed, true), "older");
    }

    /// The desktop plugin parses every platform entry as {url, signature}; an Android leg must not break its manifest.
    #[test]
    fn the_desktop_updater_still_reads_a_manifest_with_android_legs() {
        let mut m = manifest();
        m["platforms"]["android-arm64"]["signature"] = json!("");
        m["pub_date"] = json!("2026-09-14T12:00:00Z");
        let release: tauri_plugin_updater::RemoteRelease = serde_json::from_value(m).expect("manifest parses");
        assert!(release.download_url("windows-x86_64").is_ok());
        assert_eq!(release.version.to_string(), "1.11.0+630");
        let mut bare = manifest();
        bare["platforms"]["android-arm64"].as_object_mut().unwrap().remove("signature");
        bare["pub_date"] = json!("2026-09-14T12:00:00Z");
        assert!(serde_json::from_value::<tauri_plugin_updater::RemoteRelease>(bare).is_err(), "without the key the whole manifest dies");
    }

    #[test]
    fn the_version_code_matches_gradle() {
        assert_eq!(version_code_for(621), 1_000_621);
    }
}
