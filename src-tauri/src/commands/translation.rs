use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Notify;

use crate::translation::{self, Fetches};

/// What the description's translate row needs to know about a language's pack.
#[derive(Clone, Debug, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TranslationPack {
    pub installed: bool,
    /// The bytes to download, which is less than the pack takes on the device.
    #[specta(type = crate::commands::Num)]
    pub download: u64,
    /// How many bytes have arrived while it is being fetched, whichever title asked for it.
    #[specta(type = Option<crate::commands::Num>)]
    pub fetching: Option<u64>,
}

static FETCHES: Fetches = Fetches::new();
/// Wakes the running fetch to end it; nobody waits on it between fetches, so a late press ends nothing.
static STOP: Notify = Notify::const_new();

fn data(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::portable::data_dir(app.path().app_data_dir().map_err(|e| format!("disk: {e}"))?))
}

fn pack(lang: &str) -> Result<&'static translation::Pack, String> {
    translation::pack(lang).ok_or_else(|| "language: no pack".into())
}

/// The pack for a language, or none where Karasu offers no translation into it; off the main thread, a disk may wait.
#[tauri::command(async)]
pub fn translation_pack(app: AppHandle, lang: String) -> Result<Option<TranslationPack>, String> {
    let Some(pack) = translation::pack(&lang) else { return Ok(None) };
    let data = data(&app)?;
    FETCHES.hold(|fetching| translation::sweep(&data, fetching));
    // Asked in this order, a fetch that ends in between reads as installed and never as neither.
    let fetching = FETCHES.received(pack.lang);
    Ok(Some(TranslationPack { installed: translation::installed(&data, pack), download: pack.download(), fetching }))
}

/// One pack on this device, as the settings list it.
#[derive(Clone, Debug, serde::Serialize, specta::Type)]
pub struct InstalledPack {
    pub lang: String,
    #[specta(type = crate::commands::Num)]
    pub size: u64,
}

/// The packs on this device, whatever language the app speaks now; `translation-packs-changed` says to ask again.
#[tauri::command(async)]
pub fn translation_packs(app: AppHandle) -> Result<Vec<InstalledPack>, String> {
    let data = data(&app)?;
    FETCHES.hold(|fetching| translation::sweep(&data, fetching));
    let packs = translation::on_disk(&data);
    Ok(packs.into_iter().map(|p| InstalledPack { lang: p.lang.into(), size: p.size() }).collect())
}

/// Fetches a pack on the user's click and reports the bytes received as `translation-pack-progress`.
#[tauri::command]
pub async fn translation_pack_fetch(app: AppHandle, lang: String) -> Result<(), String> {
    let pack = pack(&lang)?;
    let fetching = FETCHES.begin(pack.lang)?;
    let (total, mut told) = (pack.download(), 0);
    let progress = |received| {
        if received - told >= 256 * 1024 || received == total {
            told = received;
            fetching.received(received);
            let _ = app.emit("translation-pack-progress", serde_json::json!({ "received": received, "total": total }));
        }
    };
    let result = match data(&app) {
        Ok(data) => translation::fetch(&data, pack, translation::base_url(), progress, STOP.notified()).await,
        Err(e) => Err(e),
    };
    match &result {
        Ok(()) => {
            crate::logging::info("translation", format!("language pack {lang} installed"));
            let _ = app.emit("translation-packs-changed", ());
        }
        Err(e) if e.starts_with("cancelled") => crate::logging::info("translation", format!("language pack {lang} stopped")),
        Err(e) => crate::logging::warn("translation", format!("language pack {lang} not installed: {e}")),
    }
    fetching.end(&result);
    result
}

/// Waits for the fetch of this language another page started and answers its result; it never starts one.
#[tauri::command]
pub async fn translation_pack_follow(app: AppHandle, lang: String) -> Result<(), String> {
    let pack = pack(&lang)?;
    if let Some(result) = FETCHES.follow(pack.lang).await {
        return result;
    }
    if translation::installed(&data(&app)?, pack) { Ok(()) } else { Err("cancelled: no fetch runs".into()) }
}

/// Ends the running fetch, which then answers `cancelled` and clears what it had written.
#[tauri::command]
pub fn translation_pack_cancel() {
    STOP.notify_waiters();
}

/// Deletes a pack from this device; off the main thread, since it waits for whoever still reads the pack.
#[tauri::command(async)]
pub fn translation_pack_remove(app: AppHandle, lang: String) -> Result<(), String> {
    let (data, pack) = (data(&app)?, pack(&lang)?);
    match FETCHES.hold(|fetching| translation::remove_on_request(&data, pack, fetching)) {
        Ok(()) => crate::logging::info("translation", format!("language pack {lang} removed")),
        Err(e) => {
            crate::logging::warn("translation", format!("language pack {lang} not removed: {e}"));
            return Err(e);
        }
    }
    Ok(())
}

/// One file of an installed pack as raw bytes; JSON would turn 31 MB into a list of numbers.
#[tauri::command]
pub async fn translation_pack_file(app: AppHandle, lang: String, kind: String) -> Result<tauri::ipc::Response, String> {
    let (data, pack) = (data(&app)?, pack(&lang)?);
    tokio::task::spawn_blocking(move || translation::read(&data, pack, &kind))
        .await
        .map_err(|e| format!("disk: {e}"))?
        .map(tauri::ipc::Response::new)
}
