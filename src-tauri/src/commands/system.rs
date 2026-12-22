use crate::db::Db;
use crate::sync::LockExt;
use std::ffi::OsStr;
use tauri::{AppHandle, Manager, State};

// Siblings in the same module tree; `mod.rs` re-exports all of it, so every command keeps its old path.
#[allow(unused_imports)]
use super::*;

/// Where the last Wrapped poster was saved, so the next one opens there.
const EXPORT_DIR_KEY: &str = "export_dir";

/// Writes what a save dialog answered with, a path or Android's `content://` URI, through the fs plugin.
fn write_picked(
    app: &tauri::AppHandle,
    picked: tauri_plugin_fs::FilePath,
    bytes: &[u8],
) -> Result<Option<std::path::PathBuf>, String> {
    use std::io::Write;
    use tauri_plugin_fs::{FsExt, OpenOptions};

    let dir = parent_of(&picked);
    let mut opts = OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    let mut file = app.fs().open(picked, opts).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// `write_picked`'s opposite, bounded so a mistaken pick of something huge fails rather than OOMs.
fn read_picked(
    app: &tauri::AppHandle,
    picked: tauri_plugin_fs::FilePath,
    max_bytes: u64,
) -> Result<(String, Option<std::path::PathBuf>), String> {
    use std::io::Read;
    use tauri_plugin_fs::{FsExt, OpenOptions};

    const TOO_LARGE: &str = "That file is too large to be a list export";
    let dir = parent_of(&picked);
    let mut opts = OpenOptions::new();
    opts.read(true);
    let file = app
        .fs()
        .open(picked, opts)
        .map_err(|e| format!("Could not read the file: {e}"))?;
    if file.metadata().map(|m| m.len()).unwrap_or(0) > max_bytes {
        return Err(TOO_LARGE.into());
    }
    // A content URI's metadata can be silent about the size, so the read is capped too, as bytes before UTF-8.
    let mut bytes = Vec::new();
    file.take(max_bytes + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Could not read the file: {e}"))?;
    if bytes.len() as u64 > max_bytes {
        return Err(TOO_LARGE.into());
    }
    let contents =
        String::from_utf8(bytes).map_err(|e| format!("Could not read the file: {e}"))?;
    Ok((contents, dir))
}

fn parent_of(picked: &tauri_plugin_fs::FilePath) -> Option<std::path::PathBuf> {
    match picked {
        tauri_plugin_fs::FilePath::Path(p) => p.parent().map(|d| d.to_path_buf()),
        tauri_plugin_fs::FilePath::Url(_) => None,
    }
}

/// The folder the next dialog opens in — only a real folder qualifies.
fn remember_dir(db: &Db, dir: Option<std::path::PathBuf>) {
    if let Some(dir) = dir {
        let _ = db.kv_set(EXPORT_DIR_KEY, &dir.to_string_lossy());
    }
}

/// Awaits a dialog's answer without holding a thread: on Linux a main thread waiting on its dialog never draws it.
pub(crate) async fn dialog_answer<T: Send + 'static>(open: impl FnOnce(Box<dyn FnOnce(T) + Send>)) -> Option<T> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    open(Box::new(move |answer| {
        let _ = tx.send(answer);
    }));
    rx.await.ok()
}

/// Verbose logging, off by default; the errors that matter are recorded either way.
pub(crate) const LOG_DEBUG_KEY: &str = "log_debug";

/// Reports the page the user is on, so the idle Discord presence can show "Looking at <page>".
#[tauri::command]
pub fn set_ui_page(app: tauri::AppHandle, page: String) {
    *app.state::<crate::discord::UiPage>().0.guard() = page;
    crate::discord::sync_current(&app);
}

// --- Display scaling ---------------------------------------------------------

/// Windows' Accessibility text-size multiplier; WebView2 ignores it, so the frontend sets the root font size.
#[tauri::command]
pub fn get_text_scale() -> crate::commands::Real {
    // Clamped so a bogus value cannot render the app unusable.
    crate::commands::Real(read_text_scale().map_or(1.0, |scale| scale.clamp(1.0, 2.25)))
}

#[cfg(windows)]
fn read_text_scale() -> Option<f64> {
    use windows::UI::ViewManagement::UISettings;
    UISettings::new().ok()?.TextScaleFactor().ok()
}

#[cfg(not(windows))]
fn read_text_scale() -> Option<f64> {
    None
}

// --- System accent -----------------------------------------------------------

/// The desktop's or the phone's accent colour as `#rrggbb`, or nothing where the platform does not publish one.
#[tauri::command]
pub async fn system_accent() -> Option<String> {
    // Off the main thread, which draws nothing while a desktop is slow to answer.
    tokio::task::spawn_blocking(read_system_accent).await.ok().flatten()
}

#[cfg(windows)]
fn read_system_accent() -> Option<String> {
    use windows::UI::ViewManagement::{UIColorType, UISettings};
    let c = UISettings::new().ok()?.GetColorValue(UIColorType::Accent).ok()?;
    Some(hex_from_rgb(c.R, c.G, c.B))
}

/// How long the settings portal may take to answer, its own start at a login included.
#[cfg(target_os = "linux")]
const PORTAL_PATIENCE: std::time::Duration = std::time::Duration::from_secs(5);

#[cfg(target_os = "linux")]
fn read_system_accent() -> Option<String> {
    portal_accent(zbus::blocking::connection::Builder::session().ok()?, PORTAL_PATIENCE)
}

/// The settings portal's `accent-color`, which GNOME 47+ and KDE publish; an older portal answers with an error.
#[cfg(target_os = "linux")]
fn portal_accent(bus: zbus::blocking::connection::Builder<'_>, patience: std::time::Duration) -> Option<String> {
    use zbus::zvariant::{OwnedValue, Value};
    let answer = bus
        .method_timeout(patience)
        .build()
        .ok()?
        .call_method(
            Some("org.freedesktop.portal.Desktop"),
            "/org/freedesktop/portal/desktop",
            Some("org.freedesktop.portal.Settings"),
            "ReadOne",
            &("org.freedesktop.appearance", "accent-color"),
        )
        .ok()?;
    let value: OwnedValue = answer.body().deserialize().ok()?;
    let Value::Structure(rgb) = &*value else {
        return None;
    };
    let channel = |i: usize| rgb.fields().get(i).and_then(|v| f64::try_from(v.clone()).ok());
    hex_from_unit(channel(0)?, channel(1)?, channel(2)?)
}

#[cfg(target_os = "android")]
fn read_system_accent() -> Option<String> {
    crate::background::system_accent().ok().filter(|s| !s.is_empty())
}

#[cfg(not(any(windows, target_os = "linux", target_os = "android")))]
fn read_system_accent() -> Option<String> {
    None
}

/// Bytes to the `#rrggbb` the theme store and `lib/contrast.ts` read.
#[cfg_attr(not(any(windows, target_os = "android", test)), allow(dead_code))]
pub fn hex_from_rgb(r: u8, g: u8, b: u8) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// The portal's unit floats, where a negative channel is its way of saying "no accent set".
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
pub fn hex_from_unit(r: f64, g: f64, b: f64) -> Option<String> {
    if [r, g, b].iter().any(|c| !c.is_finite() || *c < 0.0 || *c > 1.0) {
        return None;
    }
    let byte = |c: f64| (c * 255.0).round() as u8;
    Some(hex_from_rgb(byte(r), byte(g), byte(b)))
}

// --- System bars -------------------------------------------------------------

/// Paints Android's status and navigation strips in the theme's colours; the desktop's frame is its own, so nothing there.
#[tauri::command]
pub fn set_system_bars(status: String, navigation: String, light: bool) -> Result<(), String> {
    if !is_hex6(&status) || !is_hex6(&navigation) {
        return Err(format!("set_system_bars: not a #rrggbb colour: {status} / {navigation}"));
    }
    paint_system_bars(&status, &navigation, light)
}

/// Exactly `#rrggbb`, the spelling the theme store sends; anything else is refused before Kotlin's `parseColor` sees it.
fn is_hex6(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(target_os = "android")]
fn paint_system_bars(status: &str, navigation: &str, light: bool) -> Result<(), String> {
    crate::background::set_system_bars(status, navigation, light)
}

#[cfg(not(target_os = "android"))]
fn paint_system_bars(_status: &str, _navigation: &str, _light: bool) -> Result<(), String> {
    Ok(())
}

// --- Platform ----------------------------------------------------------------

/// What the screen needs to know about where it runs; tray presence stays with `get_close_to_tray`, one source.
#[derive(serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    /// "windows" | "linux" | "android", whatever `std::env::consts::OS` says.
    pub os: String,
    /// Running from an AppImage, the only Linux layout the updater can replace and portable mode can write beside.
    pub app_image: bool,
    /// Running inside a Flatpak, whose app folder is read-only and whose autostart entry lands in the sandbox.
    pub flatpak: bool,
    /// Built for a store that delivers its own updates, so there is no update check to offer.
    pub store_updates: bool,
    /// Whether the WebView can draw a View Transition; WebKitGTK without GPU compositing crashes on one.
    pub view_transitions: bool,
}

/// Whether WebKitGTK composites on the GPU: it reads either switch as off whenever it is set to anything but `0`.
pub(crate) fn webkit_composites(dmabuf_off: Option<&OsStr>, compositing_off: Option<&OsStr>) -> bool {
    let set = |v: Option<&OsStr>| v.is_some_and(|v| v.to_str() != Some("0"));
    !set(dmabuf_off) && !set(compositing_off)
}

/// The marker in the data folder whose presence asks WebKitGTK to composite on the GPU from the next start.
pub(crate) const GPU_MARKER: &str = "gpu-compositing";

/// The identifier Tauri names the data folder after, repeated here because the start reads it before the app exists.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) const APP_IDENTIFIER: &str = "dev.kyu.karasu";

/// Whether the user's own environment set the DMA-BUF switch at start, which the setting then cannot overrule.
static GPU_ENV_FORCED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();

/// Records at start whether the environment had already chosen the renderer.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn remember_gpu_env(forced: bool) {
    let _ = GPU_ENV_FORCED.set(forced);
}

/// What the start writes into WebKit's DMA-BUF switch: nothing when the user's environment or the setting decides.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn dmabuf_default(user_env: Option<&OsStr>, wants_gpu: bool) -> Option<&'static str> {
    (user_env.is_none() && !wants_gpu).then_some("1")
}

/// Where Tauri keeps the app's data on Linux, worked out by hand: the XDG data home, then the identifier.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn linux_data_dir(xdg: Option<&OsStr>, home: Option<&OsStr>) -> Option<std::path::PathBuf> {
    let base = match xdg.map(std::path::PathBuf::from).filter(|p| p.has_root()) {
        Some(dir) => dir,
        None => std::path::PathBuf::from(home?).join(".local/share"),
    };
    Some(base.join(APP_IDENTIFIER))
}

/// The marker's path as the start can know it, before Tauri has resolved anything.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn gpu_marker_at_start() -> Option<std::path::PathBuf> {
    let fallback = linux_data_dir(std::env::var_os("XDG_DATA_HOME").as_deref(), std::env::var_os("HOME").as_deref())?;
    Some(crate::portable::data_dir(fallback).join(GPU_MARKER))
}

/// The hardware acceleration setting as Settings draws it; `active` is what this run got, `wanted` what the next one will.
#[derive(serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GpuCompositing {
    /// Only WebKitGTK has the switch, so the row exists on Linux alone.
    pub supported: bool,
    pub wanted: bool,
    pub active: bool,
    /// The environment set the switch itself, so the setting has no say in this run.
    pub forced: bool,
}

fn gpu_marker(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(crate::portable::data_dir(dir).join(GPU_MARKER))
}

#[tauri::command]
pub fn get_gpu_compositing(app: AppHandle) -> GpuCompositing {
    GpuCompositing {
        supported: cfg!(target_os = "linux"),
        wanted: gpu_marker(&app).is_ok_and(|p| p.exists()),
        active: webkit_composites(
            std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").as_deref(),
            std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").as_deref(),
        ),
        forced: GPU_ENV_FORCED.get().copied().unwrap_or(false),
    }
}

/// Writes or removes the marker; the renderer is chosen once per process, so the change shows at the next start.
#[tauri::command]
pub fn set_gpu_compositing(app: AppHandle, enabled: bool) -> Result<(), String> {
    let marker = gpu_marker(&app)?;
    if enabled {
        return std::fs::write(&marker, b"").map_err(|e| format!("Could not save the setting: {e}"));
    }
    match std::fs::remove_file(&marker) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Could not save the setting: {e}")),
        _ => Ok(()),
    }
}

/// The loopback URL a trailer's frame loads, since the video hosts refuse a `tauri://` referrer.
#[tauri::command]
pub fn trailer_page(site: String, id: String) -> Result<String, String> {
    crate::trailer::page_url(&site, &id)
}

#[tauri::command]
pub fn platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        // The same gate portable mode applies, so the UI and the data folder never disagree about it.
        app_image: crate::portable::running_from_appimage(),
        flatpak: crate::portable::flatpak_id().is_some(),
        store_updates: crate::commands::self_update_disabled(),
        // Read after `avoid_blank_webkit_window` has set its default, so the answer matches the renderer WebKit chose.
        view_transitions: !cfg!(target_os = "linux")
            || webkit_composites(
                std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").as_deref(),
                std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").as_deref(),
            ),
    }
}

// --- Close to tray -----------------------------------------------------------

/// A constant rather than a literal because `lib.rs`'s window handler reads the same key.
pub const CLOSE_TO_TRAY_KEY: &str = "close_to_tray";

/// Whether closing the window hides it: never without a tray, since a hidden window with no tray is unreachable.
pub(crate) fn close_hides_window(setting: Option<&str>, tray_present: bool) -> bool {
    tray_present && setting != Some("0")
}

#[derive(serde::Serialize, specta::Type)]
pub struct CloseToTray {
    /// What closing the window does right now.
    pub enabled: bool,
    /// Whether the desktop shows a tray icon, so the screen can say why the setting reads as it does.
    pub tray: bool,
}

#[tauri::command]
pub fn get_close_to_tray(app: tauri::AppHandle, db: State<'_, Db>) -> CloseToTray {
    let tray = app.state::<crate::TrayPresent>().reachable();
    CloseToTray {
        enabled: close_hides_window(db.kv_get(CLOSE_TO_TRAY_KEY).as_deref(), tray),
        tray,
    }
}

#[tauri::command]
pub fn set_close_to_tray(db: State<'_, Db>, enabled: bool) -> Result<(), String> {
    db.kv_set(CLOSE_TO_TRAY_KEY, if enabled { "1" } else { "0" })
}

// --- Start in the tray -------------------------------------------------------

/// The argument the sign-in entry launches Karasu with, so a start by the system can be told from one by hand.
pub const AUTOSTART_ARG: &str = "--autostart";

/// A constant rather than a literal because `lib.rs`'s setup reads the same key.
pub const START_HIDDEN_KEY: &str = "start_hidden";

/// Whether this start opens no window; never without a tray, since a hidden window with no tray is unreachable.
pub(crate) fn starts_hidden(setting: Option<&str>, launched_by_autostart: bool, relaunched: bool, tray_present: bool) -> bool {
    setting == Some("1") && launched_by_autostart && !relaunched && tray_present
}

/// Outside the data folder, because a switch to or from portable mode restarts onto the other one.
fn relaunch_mark_path() -> std::path::PathBuf {
    std::env::temp_dir().join("karasu-relaunch")
}

/// How long a relaunch mark counts, so one left by a restart that never happened cannot outlive the next sign-in.
const RELAUNCH_MARK_TTL: std::time::Duration = std::time::Duration::from_secs(600);

/// Marks the next start as Karasu's own relaunch, since a restart and the updater both pass the old arguments on.
pub(crate) fn mark_relaunch() {
    if let Err(e) = std::fs::write(relaunch_mark_path(), b"1") {
        crate::logging::warn("startup", format!("could not mark the relaunch: {e}"));
    }
}

/// Whether this start is Karasu's own relaunch; the mark is removed either way, so it counts once.
pub(crate) fn take_relaunch_mark() -> bool {
    let path = relaunch_mark_path();
    let fresh = std::fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|at| at.elapsed().ok())
        .is_some_and(|age| age < RELAUNCH_MARK_TTL);
    let _ = std::fs::remove_file(&path);
    fresh
}

#[tauri::command]
pub fn get_start_hidden(db: State<'_, Db>) -> bool {
    db.kv_get(START_HIDDEN_KEY).as_deref() == Some("1")
}

/// Turning it on rewrites an existing sign-in entry, since one written by an older build lacks the argument.
#[tauri::command]
pub fn set_start_hidden(app: tauri::AppHandle, db: State<'_, Db>, enabled: bool) -> Result<(), String> {
    db.kv_set(START_HIDDEN_KEY, if enabled { "1" } else { "0" })?;
    if enabled && autostart_enabled(&app) {
        autostart_apply(&app, true)?;
    }
    Ok(())
}

// --- Interface size ---------------------------------------------------------

/// The WebView's own zoom as a percentage; the built-in zoom hotkeys stay off so nothing drifts from the stored value.
pub const UI_ZOOM_KEY: &str = "ui_zoom";
pub const UI_ZOOM_DEFAULT: u32 = 100;
pub const UI_ZOOM_MIN: u32 = 50;
pub const UI_ZOOM_MAX: u32 = 200;

/// The stored value made safe to apply: the default when absent or unparsable, clamped otherwise.
pub fn normalize_ui_zoom(raw: Option<&str>) -> u32 {
    raw.and_then(|s| s.trim().parse::<u32>().ok())
        .map(|n| n.clamp(UI_ZOOM_MIN, UI_ZOOM_MAX))
        .unwrap_or(UI_ZOOM_DEFAULT)
}

pub fn read_ui_zoom(db: &Db) -> u32 {
    normalize_ui_zoom(db.kv_get(UI_ZOOM_KEY).as_deref())
}

/// Zooms the main window; a failure is logged and ignored, since the window still works at 100 %.
#[cfg(desktop)]
pub fn apply_ui_zoom(app: &tauri::AppHandle, percent: u32) {
    use tauri::Manager;
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Err(e) = window.set_zoom(f64::from(percent) / 100.0) {
        crate::logging::warn("ui", format!("could not zoom the window to {percent} %: {e}"));
    }
}

#[cfg(not(desktop))]
pub fn apply_ui_zoom(_app: &tauri::AppHandle, _percent: u32) {}

#[tauri::command]
pub fn get_ui_zoom(db: State<'_, Db>) -> u32 {
    read_ui_zoom(&db)
}

/// Stores and applies the zoom, answering with the clamped value so the pane shows what was applied.
#[tauri::command]
pub fn set_ui_zoom(app: tauri::AppHandle, db: State<'_, Db>, percent: u32) -> Result<u32, String> {
    let percent = percent.clamp(UI_ZOOM_MIN, UI_ZOOM_MAX);
    db.kv_set(UI_ZOOM_KEY, &percent.to_string())?;
    apply_ui_zoom(&app, percent);
    Ok(percent)
}

// --- Global hotkey -----------------------------------------------------------

/// The accelerator that summons or hides the window from anywhere; off by default, nobody chose it.
const GLOBAL_HOTKEY_KEY: &str = "global_hotkey";

pub(crate) fn read_global_hotkey(db: &Db) -> Option<String> {
    db.kv_get(GLOBAL_HOTKEY_KEY).filter(|s| !s.is_empty())
}

#[tauri::command]
pub fn get_global_hotkey(db: State<'_, Db>) -> Option<String> {
    read_global_hotkey(&db)
}

/// Registers (or on Wayland validates) before it stores, so a rejected key never returns at every startup.
#[tauri::command]
pub fn set_global_hotkey(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    accelerator: Option<String>,
) -> Result<(), String> {
    let accel = accelerator
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty());
    // Setting a key is the user asking again, so a decline the desktop gave earlier no longer holds it back.
    db.kv_remove(crate::hotkey::DECLINED_KEY)?;
    crate::apply_global_hotkey(&app, accel.as_deref())?;
    db.kv_set(GLOBAL_HOTKEY_KEY, accel.as_deref().unwrap_or(""))
}

/// Where the summon hotkey stands: which backend holds it and, for the portal, what the desktop answered.
#[tauri::command]
pub fn global_hotkey_status(app: tauri::AppHandle) -> crate::hotkey::HotkeyStatus {
    use crate::hotkey::{HotkeyBackend, HotkeyState, HotkeyStatus, HotkeyStatusState};
    use crate::sync::LockExt;
    use tauri::Manager;
    app.try_state::<HotkeyStatusState>()
        .map(|state| state.0.guard().clone())
        .unwrap_or_else(|| HotkeyStatus::new(HotkeyBackend::Grab, HotkeyState::Off))
}

/// Opens the desktop's own dialog for the summon key, where the portal's second version offers one.
#[tauri::command]
pub async fn configure_global_hotkey() -> Result<(), String> {
    crate::hotkey::configure_portal().await
}

// --- Portable mode -----------------------------------------------------------

#[derive(serde::Serialize, specta::Type)]
pub struct PortableStatus {
    pub portable: bool,
    /// Absolute path where the database currently lives.
    pub dir: String,
    /// A database in the folder this switch would move away from; `None` when that folder holds nothing.
    pub other: Option<DatabaseInfo>,
}

/// Enough about a database file to say how old it is and whether it looks used.
#[derive(serde::Serialize, specta::Type)]
pub struct DatabaseInfo {
    pub path: String,
    #[specta(type = crate::commands::Num)]
    pub bytes: u64,
    /// Last modified in milliseconds since the epoch, or 0 when the filesystem will not say.
    #[serde(rename = "modifiedMs")]
    #[specta(type = crate::commands::Num)]
    pub modified_ms: i64,
}

/// Describes the database at `path`, or `None` if there is none; the whole basis of the portable warning.
pub(crate) fn describe_database(path: &std::path::Path) -> Option<DatabaseInfo> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    Some(DatabaseInfo {
        path: path.to_string_lossy().to_string(),
        bytes: meta.len(),
        modified_ms,
    })
}

#[tauri::command]
pub fn get_portable_status(app: tauri::AppHandle) -> PortableStatus {
    let portable = crate::portable::is_portable();
    let here = crate::portable::portable_data_dir();
    let there = app.path().app_data_dir().ok();
    let (active, inactive) = if portable {
        (here, there)
    } else {
        (there, here)
    };
    PortableStatus {
        portable,
        dir: active
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        other: inactive.and_then(|d| describe_database(&d.join("karasu.db"))),
    }
}

/// The account a closed database belongs to; `None` for a missing or unreadable one, and for one nobody is signed in to.
fn account_in(path: &std::path::Path) -> Option<i64> {
    let conn = rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE).ok()?;
    viewer_id(&Db(std::sync::Mutex::new(conn)))
}

/// Whether the present sign-in belongs with the database at `path`: only when both are the same account's.
fn sign_in_follows(db: &Db, path: &std::path::Path) -> bool {
    let ours = viewer_id(db);
    ours.is_some() && ours == account_in(path)
}

/// Puts the portable folder's database in place, and says whether the present sign-in belongs with it.
fn place_database(db: &Db, dest_dir: &std::path::Path, replace: Option<bool>) -> Result<bool, String> {
    std::fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;

    let dest = dest_dir.join("karasu.db");
    match (dest.exists(), replace) {
        // The sign-in of a database that goes is dropped first, so it can never stand beside the new one.
        (false, _) => {
            crate::portable::remove_token_in(dest_dir)?;
            db.snapshot_to(&dest)?
        }
        // The setting promises the copy not chosen stays, so it moves among the backups rather than going.
        (true, Some(true)) => {
            crate::portable::remove_token_in(dest_dir)?;
            crate::backups::replace_present(dest_dir, db)?
        }
        (true, Some(false)) => {
            crate::logging::info(
                "portable",
                "keeping the database already beside the executable",
            );
        }
        (true, None) => {
            return Err(format!(
                "A database already exists at {}. Say whether to keep it or replace it with the current one.",
                dest.to_string_lossy()
            ))
        }
    }
    Ok(sign_in_follows(db, &dest))
}

/// Enables portable mode: the database and token are copied first and the marker written last, because it is live.
#[tauri::command]
pub fn enable_portable(
    app: AppHandle,
    db: State<'_, Db>,
    replace: Option<bool>,
) -> Result<(), String> {
    let dest_dir = crate::portable::portable_data_dir().ok_or("No portable path")?;
    let follows = place_database(&db, &dest_dir, replace)?;
    // Copy before the marker, clear after it, so a failed marker write cannot leave the install signed out.
    if follows {
        crate::anilist::auth::copy_token_to_portable_file()?;
    } else {
        crate::logging::info("portable", "the sign-in stays with the data of its own account");
    }
    crate::portable::create_marker()?;
    if follows {
        crate::anilist::auth::clear_credential_store_token();
    }

    // `Db` is never reopened while `is_portable()` is live, so restarting now makes the snapshot the last word.
    crate::logging::info("portable", "portable mode on — restarting onto it");
    mark_relaunch();
    app.restart();
}

/// Disables portable mode by removing the marker, leaving the portable folder alone: a switch, not a delete.
#[tauri::command]
pub fn disable_portable(app: AppHandle, db: State<'_, Db>) -> Result<(), String> {
    let back = app.path().app_data_dir().map_err(|e| e.to_string())?.join("karasu.db");
    // The token goes back to the credential store before the marker leaves, because `load_token` follows the marker.
    if sign_in_follows(&db, &back) {
        crate::anilist::auth::copy_token_from_portable_file()?;
    } else {
        crate::logging::info("portable", "the sign-in stays with the data of its own account");
    }
    crate::portable::remove_marker()?;
    crate::logging::info("portable", "portable mode off — restarting onto AppData");
    mark_relaunch();
    app.restart();
}

/// Saves an image through a native dialog; `data` is base64, since a typed array crosses the bridge as JSON numbers.
#[tauri::command]
pub async fn save_image(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    data: String,
    default_name: String,
    format: String,
) -> Result<bool, String> {
    use base64::Engine as _;
    use tauri_plugin_dialog::DialogExt;

    let data = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| format!("Could not decode the image: {e}"))?;

    // Only the two the encoder produces; an unchecked string would become the extension and write an unopenable file.
    let (label, ext) = match format.as_str() {
        "png" => ("PNG image", "png"),
        "jpeg" => ("JPEG image", "jpg"),
        _ => return Err(format!("Unsupported image format: {format}")),
    };

    let mut builder = app.dialog().file().set_file_name(&default_name);
    // Reopens in the folder the last poster went to, because a year-in-review is exported in bursts.
    if let Some(dir) = db.kv_get(EXPORT_DIR_KEY) {
        let dir = std::path::PathBuf::from(dir);
        if dir.is_dir() {
            builder = builder.set_directory(dir);
        }
    }

    let builder = builder.add_filter(label, &[ext]);
    match dialog_answer(|done| builder.save_file(done)).await.flatten() {
        Some(picked) => {
            let dir = write_picked(&app, picked, &data)
                .map_err(|e| format!("Could not save image: {e}"))?;
            remember_dir(&db, dir);
            Ok(true)
        }
        None => Ok(false),
    }
}

// --- Diagnostics -------------------------------------------------------------

/// The facts as a markdown block for an issue; redacted, because the data folder names a person.
#[tauri::command]
pub async fn diagnostics_report(
    app: tauri::AppHandle,
    redact: bool,
    client: Option<crate::diagnostics::ClientFacts>,
) -> Result<String, String> {
    Ok(crate::diagnostics::render(&crate::diagnostics::collect(&app).await, client.as_ref(), redact))
}

/// The newest log entries, newest first.
#[tauri::command]
pub fn get_logs(limit: Option<u32>) -> Vec<crate::logging::LogEntry> {
    crate::logging::entries(limit.map_or(200, |n| n as usize).min(crate::logging::RING_CAPACITY))
}

/// A crash or unhandled rejection from the WebView, logged beside the backend's so the two line up in order.
#[tauri::command]
pub fn log_frontend_error(message: String, stack: Option<String>) {
    let detail = stack
        .map(|s| format!("{message}\n{s}"))
        .unwrap_or_else(|| message.clone());
    crate::logging::error("ui", detail);
}

#[tauri::command]
pub fn get_log_debug(db: State<'_, Db>) -> bool {
    db.kv_get(LOG_DEBUG_KEY).as_deref() == Some("1")
}

#[tauri::command]
pub fn set_log_debug(db: State<'_, Db>, enabled: bool) -> Result<(), String> {
    crate::logging::set_debug(enabled);
    db.kv_set(LOG_DEBUG_KEY, if enabled { "1" } else { "0" })
}

/// Writes the report and the log to a file the user picks, through a Rust-driven dialog like `save_image`.
#[tauri::command]
pub async fn export_diagnostics(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    redact: bool,
    client: Option<crate::diagnostics::ClientFacts>,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    let d = crate::diagnostics::collect(&app).await;
    let mut out = crate::diagnostics::render(&d, client.as_ref(), redact);
    let line = |entry: &crate::logging::LogEntry| {
        let line = format!(
            "{} {:<5} {}: {}\n",
            crate::logging::format_utc(entry.ms),
            entry.level.label(),
            entry.target,
            entry.message
        );
        if redact { crate::diagnostics::redact_home(&line) } else { line }
    };
    // Kept apart from the log below, which a verbose session can flush of every one of them.
    let problems = crate::logging::problem_entries();
    if !problems.is_empty() {
        out.push_str("\n### Every warning and error kept this run\n\n```\n");
        problems.iter().for_each(|e| out.push_str(&line(e)));
        out.push_str("```\n");
    }
    out.push_str("\n### Log\n\n```\n");
    // Oldest first here: a log is read forwards when it is the story of what happened.
    for entry in crate::logging::entries(crate::logging::RING_CAPACITY).iter().rev() {
        out.push_str(&line(entry));
    }
    out.push_str("```\n");

    let mut builder = app
        .dialog()
        .file()
        .set_file_name(format!("karasu-diagnostics-{}.md", d.version));
    if let Some(dir) = db.kv_get(EXPORT_DIR_KEY) {
        let dir = std::path::PathBuf::from(dir);
        if dir.is_dir() {
            builder = builder.set_directory(dir);
        }
    }
    let builder = builder.add_filter("Markdown", &["md"]);
    match dialog_answer(|done| builder.save_file(done)).await.flatten() {
        Some(picked) => {
            let dir = write_picked(&app, picked, out.as_bytes())
                .map_err(|e| format!("Could not save the report: {e}"))?;
            remember_dir(&db, dir);
            Ok(true)
        }
        None => Ok(false),
    }
}

/// Saves caller-supplied text through the same dialog as `export_diagnostics`; the WebView gets no filesystem door.
#[tauri::command]
pub async fn save_text(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    contents: String,
    default_name: String,
    filter_label: String,
    extension: String,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    let mut builder = app.dialog().file().set_file_name(default_name);
    if let Some(dir) = db.kv_get(EXPORT_DIR_KEY) {
        let dir = std::path::PathBuf::from(dir);
        if dir.is_dir() {
            builder = builder.set_directory(dir);
        }
    }
    let builder = builder.add_filter(filter_label, &[extension.as_str()]);
    match dialog_answer(|done| builder.save_file(done)).await.flatten() {
        Some(picked) => {
            let dir = write_picked(&app, picked, contents.as_bytes())
                .map_err(|e| format!("Could not save the file: {e}"))?;
            remember_dir(&db, dir);
            Ok(true)
        }
        None => Ok(false),
    }
}

/// `save_text`'s opposite: the WebView asks for a kind of file and receives bounded text, never a path.
#[tauri::command]
pub async fn open_text(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    filter_label: String,
    extension: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let mut builder = app.dialog().file();
    if let Some(dir) = db.kv_get(EXPORT_DIR_KEY) {
        let dir = std::path::PathBuf::from(dir);
        if dir.is_dir() {
            builder = builder.set_directory(dir);
        }
    }
    let builder = builder.add_filter(filter_label, &[extension.as_str()]);
    match dialog_answer(|done| builder.pick_file(done)).await.flatten() {
        Some(picked) => {
            const MAX_BYTES: u64 = 16 * 1024 * 1024;
            let (contents, dir) = read_picked(&app, picked, MAX_BYTES)?;
            remember_dir(&db, dir);
            Ok(Some(contents))
        }
        None => Ok(None),
    }
}

// --- Backups -----------------------------------------------------------------

#[derive(serde::Serialize, specta::Type)]
pub struct BackupSettings {
    pub enabled: bool,
    #[specta(type = crate::commands::Num)]
    pub keep: usize,
    /// Where the files land, shown in the settings hint so nobody has to ask.
    pub dir: String,
}

#[tauri::command]
pub fn get_backup_settings(app: tauri::AppHandle, db: State<'_, Db>) -> BackupSettings {
    let dir = app
        .path()
        .app_data_dir()
        .map(crate::portable::data_dir)
        .map(|p| p.join("backups").to_string_lossy().to_string())
        .unwrap_or_default();
    BackupSettings {
        enabled: crate::backups::read_enabled(&db),
        keep: crate::backups::read_keep(&db),
        dir,
    }
}

/// Opens the backup folder in the file manager, creating it first so the button is never a dead end.
#[tauri::command]
pub fn open_backup_dir(app: tauri::AppHandle, db: State<'_, Db>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;

    let dir = get_backup_settings(app.clone(), db).dir;
    if dir.is_empty() {
        return Err("No backup folder".into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create {dir}: {e}"))?;
    app.opener()
        .open_path(&dir, None::<&str>)
        .map_err(|e| format!("Could not open {dir}: {e}"))
}

/// The folder the database and its backups live in, portable mode included.
fn own_data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map(crate::portable::data_dir).map_err(|e| format!("No data folder: {e}"))
}

#[tauri::command]
pub fn list_backups(app: AppHandle) -> Result<Vec<crate::backups::BackupFile>, String> {
    Ok(crate::backups::list(&own_data_dir(&app)?))
}

/// Both lists as a backup holds them, in the shape `fetch_media_list` answers its groups in.
#[derive(serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BackupLists {
    #[specta(type = crate::commands::Json)]
    anime: serde_json::Value,
    #[specta(type = crate::commands::Json)]
    manga: serde_json::Value,
    /// The account's score format then, since a score only compares within one.
    score_format: String,
}

#[tauri::command]
pub async fn read_backup_lists(app: AppHandle, name: String) -> Result<BackupLists, String> {
    let dir = own_data_dir(&app)?;
    // A copy, its migrations and two parses, so off the runtime's own threads.
    tokio::task::spawn_blocking(move || {
        let old = crate::restore::lists(&dir, &name, &app.state::<Db>())?;
        let parse = |list: &str| serde_json::from_str(list).map_err(|_| crate::restore::UNREADABLE.to_string());
        Ok(BackupLists { anime: parse(&old.anime)?, manga: parse(&old.manga)?, score_format: old.score_format.into() })
    })
    .await
    .map_err(|e| format!("Could not read the backup: {e}"))?
}

/// Keeps the present state beside the backups, before the assistant writes old entries over it.
#[tauri::command]
pub async fn keep_backup(app: AppHandle) -> Result<(), String> {
    let dir = own_data_dir(&app)?;
    tokio::task::spawn_blocking(move || crate::backups::keep_present(&dir, &app.state::<Db>()))
        .await
        .map_err(|e| format!("Could not write the backup: {e}"))?
}

/// Restores Karasu's own data and answers the languages the page has to store before `restart_after_restore`.
#[tauri::command]
pub async fn restore_backup(app: AppHandle, name: String) -> Result<crate::restore::RestoredLanguages, String> {
    let dir = own_data_dir(&app)?;
    let languages = tokio::task::spawn_blocking(move || {
        let db = app.state::<Db>();
        let index = app.state::<crate::library::LibraryIndex>();
        crate::library::replacing_corrections(&index, &db, || crate::restore::data(&dir, &name, &db))
    })
        .await
        .map_err(|e| format!("Could not restore the backup: {e}"))??;
    crate::logging::info("backup", "restored Karasu's own data from a backup");
    Ok(languages)
}

/// Restarts onto the restored data; Android cannot restart itself, so there nothing happens.
#[tauri::command]
pub fn restart_after_restore(app: AppHandle) {
    restart_if_possible(&app);
}

#[cfg(desktop)]
fn restart_if_possible(app: &AppHandle) {
    mark_relaunch();
    app.request_restart();
}

#[cfg(mobile)]
fn restart_if_possible(_app: &AppHandle) {}

#[tauri::command]
pub async fn set_backup_settings(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    enabled: bool,
    keep: u32,
) -> Result<(), String> {
    crate::backups::write_settings(&db, enabled, keep as usize)?;
    if enabled {
        // A backup now, on a blocking thread since it is a whole-database `VACUUM INTO`, awaited so the toast is honest.
        tokio::task::spawn_blocking(move || crate::backups::run_once(&app))
            .await
            .map_err(|e| format!("Could not write the backup: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_autostart(app: tauri::AppHandle) -> bool {
    autostart_enabled(&app)
}

#[tauri::command]
pub fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    autostart_apply(&app, enabled)
}

// The autostart plugin does not exist on mobile, so the shared handler list keeps the commands and this pair splits.
#[cfg(desktop)]
fn autostart_enabled(app: &tauri::AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[cfg(mobile)]
fn autostart_enabled(_app: &tauri::AppHandle) -> bool {
    false
}

/// Written for this user alone: the plugin's own entry goes to every user when Karasu runs as administrator.
#[cfg(windows)]
fn autostart_apply(app: &tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let entry = auto_launch::AutoLaunchBuilder::new()
        .set_app_name(&app.package_info().name)
        .set_app_path(&exe.display().to_string())
        .set_args(&[AUTOSTART_ARG])
        .set_windows_enable_mode(auto_launch::WindowsEnableMode::CurrentUser)
        .build()
        .map_err(|e| e.to_string())?;
    apply_for_this_user(&entry, enabled)
}

/// Removing comes first either way, since that is what clears an older entry for every user where Karasu may.
#[cfg(windows)]
fn apply_for_this_user(entry: &auto_launch::AutoLaunch, enabled: bool) -> Result<(), String> {
    let removed = entry.disable();
    if enabled {
        return entry.enable().map_err(|e| e.to_string());
    }
    removed.map_err(|e| e.to_string())?;
    if entry.is_enabled().unwrap_or(false) {
        return Err("autostart.everyUser".into());
    }
    Ok(())
}

#[cfg(all(desktop, not(windows)))]
fn autostart_apply(app: &tauri::AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let manager = app.autolaunch();
    if enabled {
        manager.enable()
    } else {
        manager.disable()
    }
    .map_err(|e| e.to_string())
}

#[cfg(mobile)]
fn autostart_apply(_app: &tauri::AppHandle, _enabled: bool) -> Result<(), String> {
    Err("Autostart is not available on this platform".into())
}

// --- Notification centre -----------------------------------------------------

/// Recent notifications, newest first (for the bell dropdown).
#[tauri::command]
pub fn get_notifications(db: State<'_, Db>) -> Vec<crate::db::NotificationRow> {
    db.notif_all(100, crate::commands::list::viewer_id(&db))
}

#[tauri::command]
pub fn mark_notification_read(app: AppHandle, db: State<'_, Db>, id: crate::commands::Num) -> Result<(), String> {
    let id = id.0;
    db.notif_mark_read(id)?;
    crate::alerts::notify::refresh_bell(&app);
    Ok(())
}

#[tauri::command]
pub fn mark_all_notifications_read(app: AppHandle, db: State<'_, Db>) -> Result<(), String> {
    db.notif_mark_all_read()?;
    crate::alerts::notify::refresh_bell(&app);
    Ok(())
}

// --- Version -----------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::{
        close_hides_window, describe_database, place_database, sign_in_follows, starts_hidden, hex_from_rgb, hex_from_unit, is_hex6, normalize_ui_zoom,
        dmabuf_default, linux_data_dir, set_system_bars, webkit_composites, APP_IDENTIFIER, UI_ZOOM_DEFAULT, UI_ZOOM_MAX,
        UI_ZOOM_MIN,
    };
    use std::ffi::OsStr;

    /// The command takes `#rrggbb` only, so anything else is refused before it reaches Kotlin.
    #[test]
    fn system_bars_take_only_a_six_digit_hex() {
        assert!(is_hex6("#0b0d12"));
        assert!(is_hex6("#FFFFFF"));
        assert!(!is_hex6("#fff"));
        assert!(!is_hex6("0b0d12"));
        assert!(!is_hex6("#0b0d1g"));
        assert!(!is_hex6("#0b0d12ff"));
        assert!(!is_hex6("#ü0d12"));
        assert!(set_system_bars("#0b0d12".into(), "#12141a".into(), false).is_ok());
        assert!(set_system_bars("red".into(), "#12141a".into(), false).is_err());
    }

    /// A dialog awaited on the main thread is never drawn on Linux, so no source file may wait on one blocking.
    #[test]
    fn no_command_blocks_on_a_dialog() {
        let needles = ["pick_", "save_", "show"].map(|w| format!(".blocking_{w}"));
        let mut dirs = vec![std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src")];
        let mut found = Vec::new();
        while let Some(dir) = dirs.pop() {
            for entry in std::fs::read_dir(&dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    dirs.push(path);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    for (n, line) in text.lines().enumerate() {
                        if needles.iter().any(|w| line.contains(w.as_str())) {
                            found.push(format!("{}:{}", path.display(), n + 1));
                        }
                    }
                }
            }
        }
        assert!(found.is_empty(), "a blocking dialog call: {found:?}");
    }

    /// WebKit turns compositing off for any value but `0`, the empty string included; the transition gate must agree.
    #[test]
    fn the_start_sets_the_switch_only_when_nobody_chose() {
        let v = |s: &'static str| Some(OsStr::new(s));
        assert_eq!(dmabuf_default(None, false), Some("1"));
        assert_eq!(dmabuf_default(None, true), None);
        assert_eq!(dmabuf_default(v("0"), false), None);
        assert_eq!(dmabuf_default(v("1"), true), None);
    }

    #[test]
    fn the_data_folder_is_found_as_tauri_finds_it() {
        let v = |s: &'static str| Some(OsStr::new(s));
        let home = std::path::Path::new("/home/u/.local/share").join(APP_IDENTIFIER);
        assert_eq!(linux_data_dir(None, v("/home/u")), Some(home.clone()));
        assert_eq!(linux_data_dir(v("relative"), v("/home/u")), Some(home));
        assert_eq!(linux_data_dir(v("/data"), None), Some(std::path::Path::new("/data").join(APP_IDENTIFIER)));
        assert_eq!(linux_data_dir(None, None), None);
    }

    #[test]
    fn the_identifier_is_the_one_tauri_is_configured_with() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], APP_IDENTIFIER);
    }

    #[test]
    fn webkit_composites_unless_a_switch_is_set_to_anything_but_zero() {
        let v = |s: &'static str| Some(OsStr::new(s));
        assert!(webkit_composites(None, None));
        assert!(webkit_composites(v("0"), v("0")));
        assert!(!webkit_composites(v("1"), None));
        assert!(!webkit_composites(v(""), None));
        assert!(!webkit_composites(v("false"), None));
        assert!(!webkit_composites(None, v("1")));
        assert!(!webkit_composites(v("0"), v("1")));
    }

    /// A stored zoom is clamped and a missing one is the default, since it is applied before the first paint.
    #[test]
    fn a_stored_zoom_is_clamped_and_a_missing_one_is_the_default() {
        assert_eq!(normalize_ui_zoom(None), UI_ZOOM_DEFAULT);
        assert_eq!(normalize_ui_zoom(Some("125")), 125);
        assert_eq!(normalize_ui_zoom(Some(" 150 ")), 150);
        assert_eq!(normalize_ui_zoom(Some("5")), UI_ZOOM_MIN);
        assert_eq!(normalize_ui_zoom(Some("999")), UI_ZOOM_MAX);
        assert_eq!(normalize_ui_zoom(Some("large")), UI_ZOOM_DEFAULT);
        assert_eq!(normalize_ui_zoom(Some("")), UI_ZOOM_DEFAULT);
    }

    /// Only a real file is described, so a folder that merely exists is never mistaken for a database.
    #[test]
    fn only_a_real_file_is_described() {
        let dir = std::env::temp_dir().join("karasu-portable-probe");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let db = dir.join("karasu.db");
        assert!(describe_database(&db).is_none(), "nothing there yet");

        std::fs::write(&db, b"SQLite format 3\0").unwrap();
        let info = describe_database(&db).expect("the file is there now");
        assert_eq!(info.bytes, 16);
        assert!(info.path.ends_with("karasu.db"));

        // A directory of that name is not a database; `is_file` is what keeps `metadata` from reporting one.
        let as_dir = dir.join("folder.db");
        std::fs::create_dir_all(&as_dir).unwrap();
        assert!(describe_database(&as_dir).is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// An empty portable folder to switch into, and what its database holds when `there` names an account.
    fn portable_folder(tag: &str, there: Option<&str>) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("karasu-portable-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        if let Some(viewer) = there {
            crate::db::Db::open(dir.clone()).unwrap().kv_set("anilist_viewer", viewer).unwrap();
        }
        dir
    }

    fn viewer_in(path: &std::path::Path) -> Option<String> {
        let conn = rusqlite::Connection::open(path).unwrap();
        conn.query_row("SELECT value FROM kv WHERE key = 'anilist_viewer'", [], |r| r.get(0)).ok()
    }

    /// The setting says the copy that is not used stays, so taking the present data along must not delete it.
    #[test]
    fn taking_the_data_along_keeps_the_database_it_replaces() {
        let dir = portable_folder("replace", Some(r#"{"id":2}"#));
        let now = crate::db::tests::mem_db();
        now.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        assert!(place_database(&now, &dir, None).is_err(), "never without being told which");
        place_database(&now, &dir, Some(true)).unwrap();
        assert_eq!(viewer_in(&dir.join("karasu.db")).as_deref(), Some(r#"{"id":1}"#));
        let kept = crate::backups::list(&dir);
        assert_eq!(kept.len(), 1, "the replaced database is among the backups");
        assert!(kept[0].kept);
        assert_eq!(viewer_in(&dir.join("backups").join(&kept[0].name)).as_deref(), Some(r#"{"id":2}"#));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// One account's token beside another's database would send that account's edits to the wrong list.
    #[test]
    fn the_sign_in_follows_only_into_a_database_of_the_same_account() {
        let now = crate::db::tests::mem_db();
        now.kv_set("anilist_viewer", r#"{"id":1}"#).unwrap();
        for (tag, there, replace, follows) in [
            ("fresh", None, None, true),
            ("over", Some(r#"{"id":2}"#), Some(true), true),
            ("same", Some(r#"{"id":1,"name":"x"}"#), Some(false), true),
            ("other", Some(r#"{"id":2}"#), Some(false), false),
            ("nobody", Some("null"), Some(false), false),
        ] {
            let dir = portable_folder(tag, there);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("token.dat"), b"sealed").unwrap();
            assert_eq!(place_database(&now, &dir, replace), Ok(follows), "{tag}");
            // A database that was replaced takes its sign-in with it; one that stays keeps its own.
            assert_eq!(dir.join("token.dat").exists(), replace == Some(false), "{tag}");
            let _ = std::fs::remove_dir_all(&dir);
        }
        let signed_out = crate::db::tests::mem_db();
        let dir = portable_folder("signed-out", None);
        assert_eq!(place_database(&signed_out, &dir, None), Ok(false));
        let _ = std::fs::remove_dir_all(&dir);

        // The way back asks the same question of the database it returns to, which may not exist yet.
        let dir = portable_folder("back", Some(r#"{"id":1}"#));
        assert!(sign_in_follows(&now, &dir.join("karasu.db")));
        now.kv_set("anilist_viewer", r#"{"id":3}"#).unwrap();
        assert!(!sign_in_follows(&now, &dir.join("karasu.db")));
        assert!(!sign_in_follows(&now, &dir.join("missing.db")));
        assert!(!dir.join("missing.db").exists(), "asking creates nothing");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The settings portal at the other end of a socket: it answers with `accent`, or never when there is none.
    #[cfg(target_os = "linux")]
    struct FakePortal {
        accent: Option<(f64, f64, f64)>,
    }

    #[cfg(target_os = "linux")]
    #[zbus::interface(name = "org.freedesktop.portal.Settings")]
    impl FakePortal {
        async fn read_one(&self, _namespace: String, _key: String) -> zbus::zvariant::OwnedValue {
            match self.accent {
                Some(rgb) => zbus::zvariant::Value::from(rgb).try_into().expect("a value without file descriptors"),
                None => std::future::pending().await,
            }
        }
    }

    /// Reads the accent from a portal of our own, on a thread so an endless wait fails the test instead of hanging it.
    #[cfg(target_os = "linux")]
    fn accent_from(accent: Option<(f64, f64, f64)>) -> Result<Option<String>, std::sync::mpsc::RecvTimeoutError> {
        use zbus::blocking::connection::Builder;
        let (ours, theirs) = std::os::unix::net::UnixStream::pair().expect("a socket pair");
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(super::portal_accent(Builder::async_io_unix_stream(ours).p2p(), std::time::Duration::from_millis(500)));
        });
        let _portal = Builder::async_io_unix_stream(theirs)
            .server(zbus::Guid::generate())
            .expect("a server")
            .p2p()
            .serve_at("/org/freedesktop/portal/desktop", FakePortal { accent })
            .expect("a served path")
            .build()
            .expect("the portal's end");
        rx.recv_timeout(std::time::Duration::from_secs(10))
    }

    /// A portal that never answers costs the accent, not the caller.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_silent_portal_gives_no_accent() {
        assert_eq!(accent_from(None), Ok(None));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_portals_accent_reads_as_hex() {
        assert_eq!(accent_from(Some((1.0, 0.0, 0.2))), Ok(Some("#ff0033".into())));
    }

    /// An unset preference follows the tray, because hiding with no tray loses the window.
    #[test]
    fn an_unset_preference_follows_whether_a_tray_exists() {
        assert!(close_hides_window(None, true));
        assert!(!close_hides_window(None, false));
    }

    /// A stored "on" waits for a tray, as Settings says it does; a stored "off" needs none.
    #[test]
    fn a_stored_preference_hides_only_into_a_tray() {
        assert!(close_hides_window(Some("1"), true));
        assert!(!close_hides_window(Some("1"), false));
        assert!(!close_hides_window(Some("0"), true));
        assert!(!close_hides_window(Some("0"), false));
    }

    /// Anything else is an unset preference, not a third state.
    #[test]
    fn an_unrecognised_value_reads_as_unset() {
        assert!(close_hides_window(Some(""), true));
        assert!(!close_hides_window(Some("yes"), false));
    }

    /// Only a launch by the sign-in entry stays in the tray, and only with the option on and a tray to come back from.
    #[test]
    fn only_an_autostart_launch_with_the_option_and_a_tray_starts_hidden() {
        assert!(starts_hidden(Some("1"), true, false, true));
        assert!(!starts_hidden(Some("1"), false, false, true));
        assert!(!starts_hidden(Some("1"), true, false, false));
        assert!(!starts_hidden(None, true, false, true));
        assert!(!starts_hidden(Some("0"), true, false, true));
    }

    /// A restart or an update passes the sign-in argument on, so Karasu's own relaunch shows the window.
    #[test]
    fn a_relaunch_by_karasu_itself_shows_the_window() {
        assert!(!starts_hidden(Some("1"), true, true, true));
    }

    #[test]
    fn an_accent_is_spelled_as_the_theme_store_reads_it() {
        assert_eq!(hex_from_rgb(75, 63, 199), "#4b3fc7");
        assert_eq!(hex_from_rgb(0, 0, 0), "#000000");
        assert_eq!(hex_from_unit(1.0, 1.0, 1.0).as_deref(), Some("#ffffff"));
        assert_eq!(hex_from_unit(0.2941, 0.2471, 0.7804).as_deref(), Some("#4b3fc7"));
        // The portal answers `(-1, -1, -1)` for "no accent", and a NaN is nobody's colour.
        assert_eq!(hex_from_unit(-1.0, -1.0, -1.0), None);
        assert_eq!(hex_from_unit(f64::NAN, 0.0, 0.0), None);
        assert_eq!(hex_from_unit(1.5, 0.0, 0.0), None);
    }
}
