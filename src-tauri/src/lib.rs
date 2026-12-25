mod alerts;
mod anilist;
pub mod apk_update;
mod backups;
pub mod commands;
mod db;
mod diagnostics;
mod hotkey;
mod discord;
mod identify;
mod background;
mod keystore;
mod widgets;
#[cfg(target_os = "linux")]
mod window_size;
pub mod library;
mod logging;
mod net;
mod playback;
mod i18n;
mod portable;
mod restore;
mod schedule;
mod step;
mod sync;
mod titles;
mod trailer;
mod translation;

use tauri::{AppHandle, Manager, Wry};
use std::sync::atomic::{AtomicBool, Ordering};
// Used only from the desktop half of this file, so they gate with it, or Android warns of an unused import.
#[cfg(desktop)]
use tauri::Emitter;
// `cfg(desktop)` / `cfg(mobile)` are tauri-build's own flags; a hand-rolled `not(android)` would silently miss iOS.
#[cfg(desktop)]
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    WindowEvent,
};

#[cfg(desktop)]
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Forward for a press outside the window, which gives a Wayland compositor no token to take focus with.
#[cfg(desktop)]
pub(crate) fn raise_main_window(app: &AppHandle) {
    #[cfg(target_os = "linux")]
    unmap_unfocused(app);
    show_main_window(app);
}

/// Without a token the compositor will not raise a mapped window, but it focuses a freshly mapped one.
#[cfg(target_os = "linux")]
pub(crate) fn unmap_unfocused(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) && !window.is_focused().unwrap_or(false) {
            let _ = window.hide();
        }
    }
}

/// The global hotkey's action; focus decides, not visibility, so a buried window comes forward rather than vanishing.
#[cfg(desktop)]
pub(crate) fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let focused = window.is_focused().unwrap_or(false);
        let visible = window.is_visible().unwrap_or(false);
        if focused && visible {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

/// (Re)binds the summon hotkey: a grab, or on a Wayland session the portal, which answers later through its status.
#[cfg(desktop)]
pub(crate) fn apply_global_hotkey(app: &AppHandle, accel: Option<&str>) -> Result<(), String> {
    use hotkey::{HotkeyBackend, HotkeyState, HotkeyStatus};
    match hotkey::session_backend() {
        HotkeyBackend::Grab => {
            let held = commands::global_hotkey_status(app.clone()).trigger;
            if let Err(e) = grab_global_hotkey(app, accel) {
                // A refused key has already let go of the old one, which Settings goes back to showing.
                if let Some(held) = held {
                    let _ = grab_global_hotkey(app, Some(&held));
                }
                return Err(e);
            }
            let state = if accel.is_some() { HotkeyState::Bound } else { HotkeyState::Off };
            let mut status = HotkeyStatus::new(HotkeyBackend::Grab, state);
            status.trigger = accel.map(str::to_string);
            hotkey::publish(app, status);
        }
        HotkeyBackend::Portal => {
            // Validated here, so a key the portal cannot be offered fails in Settings exactly as a refused grab does.
            if let Some(accel) = accel {
                hotkey::portal_trigger(accel)?;
            }
            grab_global_hotkey(app, None)?;
            hotkey::bind_portal(app, accel.map(str::to_string));
        }
    }
    Ok(())
}

/// The key grab itself, the only global shortcut Karasu registers, so `unregister_all` is exact.
#[cfg(desktop)]
pub(crate) fn grab_global_hotkey(app: &AppHandle, accel: Option<&str>) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    // Read before anything is let go, so a mistyped key leaves the one in use working.
    let next = accel.map(hotkey::parse_accelerator).transpose()?;
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    if let Some(next) = next {
        shortcuts
            .on_shortcut(next, |app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed {
                    toggle_main_window(app);
                }
            })
            .map_err(|e| {
                logging::warn("hotkey", format!("the system refused the key: {e}"));
                "hotkey.refused".to_string()
            })?;
    }
    Ok(())
}

/// No global shortcuts on mobile, as an error rather than a quiet Ok, or Settings would store a hotkey that never fires.
#[cfg(mobile)]
pub(crate) fn apply_global_hotkey(_app: &AppHandle, _accel: Option<&str>) -> Result<(), String> {
    Err("Global shortcuts are not available on this platform".into())
}

/// The tray menu items that change at runtime, never behind a lock: each call on one waits for the main thread.
#[cfg(desktop)]
pub struct TrayItems {
    pub now_playing: MenuItem<Wry>,
    pub detection: CheckMenuItem<Wry>,
    /// Held so their labels can be re-set when the language changes; rebuilding the menu would tear it down under a click.
    pub scrobble: MenuItem<Wry>,
    pub sync: MenuItem<Wry>,
    pub show: MenuItem<Wry>,
    pub quit: MenuItem<Wry>,
}

/// Reflects the current detection into the tray; the labels are re-read here too, so a language change lands within a tick.
#[cfg(desktop)]
pub fn tray_set_now_playing(app: &AppHandle, title: Option<&str>) {
    let lang = i18n::lang(&app.state::<db::Db>());
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.now_playing.set_text(match title {
            Some(t) => playing_row(t),
            None => i18n::text(lang, i18n::Msg::TrayNothingPlaying),
        });
        let _ = items.scrobble.set_text(i18n::text(lang, i18n::Msg::TrayScrobbleNow));
        let _ = items.sync.set_text(i18n::text(lang, i18n::Msg::TraySyncNow));
        let _ = items.detection.set_text(i18n::text(lang, i18n::Msg::TrayDetection));
        let _ = items.show.set_text(i18n::text(lang, i18n::Msg::TrayOpen));
        let _ = items.quit.set_text(i18n::text(lang, i18n::Msg::TrayQuit));
    }
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(tray_tooltip(title)));
    }
}

/// The tray's now-playing row; menus read `&` as an access key's mark, and a doubled one as the character.
#[cfg(desktop)]
fn playing_row(title: &str) -> String {
    format!("▶ {}", title.replace('&', "&&"))
}

/// No tray on a phone; the pair keeps the scrobbler's and the prefs command's call sites compiling everywhere.
#[cfg(mobile)]
pub fn tray_set_now_playing(_app: &AppHandle, _title: Option<&str>) {}

/// Linux draws the icon's own name above the tooltip, so there the tooltip holds only what plays.
#[cfg(target_os = "linux")]
fn tray_tooltip(playing: Option<&str>) -> String {
    playing.unwrap_or_default().to_string()
}

#[cfg(all(desktop, not(target_os = "linux")))]
fn tray_tooltip(playing: Option<&str>) -> String {
    playing.map_or_else(|| "Karasu".into(), |t| format!("Karasu — {t}"))
}

/// Whether a tray icon was built; whether the desktop shows it is `reachable`'s question, asked when it matters.
pub struct TrayPresent(pub bool);

impl TrayPresent {
    /// Whether the user can click the icon now; nothing may hide the window for good without asking.
    pub fn reachable(&self) -> bool {
        self.0 && tray_host()
    }
}

/// On Linux the icon is only an offer on the bus: it exists without a panel to draw it, so the panel is asked for.
#[cfg(target_os = "linux")]
fn tray_host() -> bool {
    let asked = || -> zbus::Result<bool> {
        let bus = zbus::blocking::connection::Builder::session()?
            .method_timeout(std::time::Duration::from_millis(500))
            .build()?;
        let watcher = "org.kde.StatusNotifierWatcher";
        bus.call_method(
            Some(watcher),
            "/StatusNotifierWatcher",
            Some("org.freedesktop.DBus.Properties"),
            "Get",
            &(watcher, "IsStatusNotifierHostRegistered"),
        )?
        .body()
        .deserialize::<zbus::zvariant::OwnedValue>()
        .and_then(|value| bool::try_from(value).map_err(Into::into))
    };
    asked().unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
fn tray_host() -> bool {
    true
}

/// Opens the window of a hidden start when no panel shows the icon; a login's panel is given time to appear first.
#[cfg(target_os = "linux")]
fn show_without_tray(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        for _ in 0..15 {
            std::thread::sleep(std::time::Duration::from_secs(2));
            if tray_host() {
                return;
            }
        }
        logging::warn("tray", "the desktop shows no tray icon; opening the window instead");
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || show_main_window(&handle));
    });
}

#[cfg(not(target_os = "linux"))]
fn show_without_tray(_app: &AppHandle) {}

/// A debug build starts in the tray so a rebuild does not steal focus; gated on the tray, or there is no way back.
#[cfg(all(desktop, debug_assertions))]
fn hide_window_in_dev(app: &tauri::App, tray_present: bool) {
    use tauri::Manager as _;
    if !tray_present {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
        logging::info("startup", "debug build: started in the tray");
    }
}

#[cfg(not(all(desktop, debug_assertions)))]
fn hide_window_in_dev(_app: &tauri::App, _tray_present: bool) {}

/// Builds the main window from its config entry, which says `create: false` so Tauri does not open it before setup.
fn open_main_window(app: &tauri::App, hidden: bool) -> Result<(), Box<dyn std::error::Error>> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .ok_or("tauri.conf.json has no main window")?
        .clone();
    build_main_window(app, tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.visible(!hidden))?;
    Ok(())
}

/// On Linux the stored size is read before the build, since the window's first resizes overwrite the plugin's copy.
#[cfg(target_os = "linux")]
fn build_main_window(app: &tauri::App, builder: tauri::WebviewWindowBuilder<'_, Wry, AppHandle>) -> tauri::Result<()> {
    let size = window_size::stored(app.handle());
    let window = builder.build()?;
    if let Some(size) = size {
        window_size::restore_once_shown(&window, size);
    }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn build_main_window(_app: &tauri::App, builder: tauri::WebviewWindowBuilder<'_, Wry, AppHandle>) -> tauri::Result<()> {
    builder.build().map(|_| ())
}

/// Whether this start stays in the tray: launched by the sign-in entry, with the option on and a tray to return from.
fn start_in_tray(app: &tauri::App) -> bool {
    use tauri::Manager as _;
    let by_autostart = std::env::args().any(|a| a == commands::AUTOSTART_ARG);
    let relaunched = commands::take_relaunch_mark();
    let setting = app.state::<db::Db>().kv_get(commands::START_HIDDEN_KEY);
    let hidden = commands::starts_hidden(setting.as_deref(), by_autostart, relaunched, app.state::<TrayPresent>().0);
    if hidden {
        logging::info("startup", "started by the system: staying in the tray");
    }
    hidden
}

/// Wraps the command handler so a panicking command rejects its call instead of ending the process.
fn survive_panics(
    handler: impl Fn(tauri::ipc::Invoke<Wry>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<Wry>) -> bool + Send + Sync + 'static {
    move |invoke| {
        unwind_guard(
            invoke,
            |invoke| invoke.resolver.clone(),
            &handler,
            |resolver| resolver.reject("Karasu hit an internal error; the log has the details."),
        )
    }
}

/// Runs `handler`; on a panic `rescue` gets what `keep` took first, and the call counts as handled.
fn unwind_guard<I, K>(
    input: I,
    keep: impl FnOnce(&I) -> K,
    handler: impl FnOnce(I) -> bool,
    rescue: impl FnOnce(K),
) -> bool {
    let kept = keep(&input);
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| handler(input))) {
        Ok(handled) => handled,
        Err(_) => {
            rescue(kept);
            true
        }
    }
}

/// Set by `RunEvent::ExitRequested`, read by `RunEvent::Exit`: the one way to tell a requested exit from an imposed one.
static EXIT_REQUESTED: AtomicBool = AtomicBool::new(false);

/// An `Exit` with no `ExitRequested` before it is the OS destroying the loop; clean up and leave before another message.
#[cfg(desktop)]
fn exit_now_if_unrequested(app: &AppHandle) {
    if EXIT_REQUESTED.load(Ordering::SeqCst) {
        return;
    }
    logging::info(
        "shutdown",
        "the session is ending; exiting before the event loop takes another message",
    );
    app.cleanup_before_exit();
    std::process::exit(0);
}

/// Android emits the same event on the activity's destroy and the process must survive it; the notification job runs there.
#[cfg(mobile)]
fn exit_now_if_unrequested(_app: &AppHandle) {}

/// Builds the tray, or reports why it could not; split out so `setup_platform` can wrap the whole thing in `catch_unwind`.
#[cfg(desktop)]
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let db = app.state::<db::Db>();
    let detection_on = commands::read_media_detection(&db);
    let lang = i18n::lang(&db);
    let label = |m| i18n::text(lang, m);

    // The first row states what detection sees; disabled because it is a fact, not an action.
    let now_playing =
        MenuItem::with_id(app, "now", label(i18n::Msg::TrayNothingPlaying), false, None::<&str>)?;
    let scrobble =
        MenuItem::with_id(app, "scrobble", label(i18n::Msg::TrayScrobbleNow), true, None::<&str>)?;
    let sync = MenuItem::with_id(app, "sync", label(i18n::Msg::TraySyncNow), true, None::<&str>)?;
    let detection = CheckMenuItem::with_id(
        app,
        "detection",
        label(i18n::Msg::TrayDetection),
        true,
        detection_on,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let show = MenuItem::with_id(app, "show", label(i18n::Msg::TrayOpen), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", label(i18n::Msg::TrayQuit), true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&now_playing, &sep1, &scrobble, &sync, &detection, &sep2, &show, &quit],
    )?;

    app.manage(TrayItems {
        now_playing: now_playing.clone(),
        detection: detection.clone(),
        scrobble: scrobble.clone(),
        sync: sync.clone(),
        show: show.clone(),
        quit: quit.clone(),
    });

    // A window with no icon is a launch worth continuing, not one worth aborting; the tray simply goes without.
    let Some(icon) = app.default_window_icon().cloned() else {
        return Err(tauri::Error::UnknownPath);
    };

    let tray = TrayIconBuilder::with_id("main-tray");
    #[cfg(target_os = "linux")]
    let tray = tray.title("Karasu");
    tray.icon(icon)
        .tooltip(tray_tooltip(None))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => raise_main_window(app),
            "quit" => app.exit(0),
            // Same path as the in-app confirm button; errors land in the log rather than a toast nobody can see.
            "scrobble" => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = playback::scrobbler::confirm_pending(handle, true).await {
                        logging::info("tray", format!("scrobble now: {e}"));
                    }
                });
            }
            // The frontend owns the sync, since it drives the query cache, so the tray only rings the bell.
            "sync" => {
                let _ = app.emit("manual-sync", ());
            }
            // The check item toggles itself and the kv follows it; the poll reads the key per tick, so it lands within one.
            "detection" => {
                if let Some(items) = app.try_state::<TrayItems>() {
                    let enabled = items.detection.is_checked().unwrap_or(true);
                    let db = app.state::<db::Db>();
                    let _ = commands::write_media_detection(&db, enabled);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                raise_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/// WebKitGTK's DMA-BUF renderer paints a blank window on some drivers, so it is off unless the user or the setting chose.
#[cfg(target_os = "linux")]
fn avoid_blank_webkit_window() {
    let user = std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER");
    commands::remember_gpu_env(user.is_some());
    let wants_gpu = commands::gpu_marker_at_start().is_some_and(|marker| marker.exists());
    if let Some(value) = commands::dmabuf_default(user.as_deref(), wants_gpu) {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", value);
    }
}

/// Nothing to do: WebView2 and WebKit-on-macOS have no DMA-BUF renderer.
#[cfg(not(target_os = "linux"))]
fn avoid_blank_webkit_window() {}

/// glibc keeps freed buffers of up to 32 MB for the next one once it has seen a few, which a language pack's file is.
#[cfg(all(target_os = "linux", target_env = "gnu"))]
fn give_large_buffers_back() -> bool {
    extern "C" {
        fn mallopt(param: std::ffi::c_int, value: std::ffi::c_int) -> std::ffi::c_int;
    }
    const M_MMAP_THRESHOLD: std::ffi::c_int = -3;
    // 16 MB is under a pack's largest file and over a long list's blob, which would be slower to write.
    const LARGE: std::ffi::c_int = 16 << 20;
    // SAFETY: glibc's own function, which only sets a number; the start calls it before any other thread runs.
    unsafe { mallopt(M_MMAP_THRESHOLD, LARGE) == 1 }
}

/// Nothing to do: no other allocator Karasu runs on holds on to buffers of this size.
#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
fn give_large_buffers_back() -> bool {
    true
}

// The mobile entry point belongs on `run`; on any other item the attribute emits no entry symbol on Android.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // First, before anything can panic; a packaged build has no stderr for the default hook to print to.
    logging::install_panic_hook();

    avoid_blank_webkit_window();
    give_large_buffers_back();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        // Android's anilist.co intent-filter is generated from the tauri.conf `deep-link` block, safe across regeneration.
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        // Not exposed to the WebView: the fs plugin lets `commands::system` write into a save dialog's content:// URI.
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init());

    attach_mobile(attach_desktop(builder))
        .setup(|app| {
            let data_dir = portable::data_dir(app.path().app_data_dir()?);
            portable::remember_data_dir(&data_dir);
            // Before the database, so a failure to open that is the first thing the log records.
            logging::init(data_dir.clone());
            // A database that will not open gets one attempt at restoring the newest backup before the launch ends.
            let db = backups::open_or_restore(&data_dir).map_err(std::io::Error::other)?;
            commands::load_custom_players(&db);
            app.manage(db);
            app.manage(hotkey::HotkeyStatusState(std::sync::Mutex::new(hotkey::HotkeyStatus::new(
                hotkey::HotkeyBackend::Grab,
                hotkey::HotkeyState::Off,
            ))));
            // The verbose switch survives a restart, so "turn it on and reproduce it" need not be re-armed each launch.
            logging::set_debug(
                app.state::<db::Db>()
                    .kv_get(commands::LOG_DEBUG_KEY)
                    .as_deref()
                    == Some("1"),
            );
            logging::info(
                "startup",
                format!("Karasu {}", commands::app_version_string()),
            );
            // The "new release" bell row dies with the install it announced, before the frontend reads the bell.
            commands::clear_stale_update_notice(&app.state::<db::Db>());
            app.manage(anilist::client::AniList::new(Some(anilist::rate_store(app.handle().clone()))));
            anilist::spawn_traffic_reporter(app.handle().clone());
            // Drop passthrough answers older than a week, so an abandoned screen's row cannot linger.
            let prune_cutoff = commands::unix_now() - anilist::query_cache::PRUNE_AFTER_SECS;
            app.state::<db::Db>().query_cache_prune(prune_cutoff);
            app.manage(playback::scrobbler::PlaybackState(std::sync::Mutex::new(None)));
            app.manage(playback::scrobbler::ScrobbleSession(std::sync::Mutex::new(None)));
            app.manage(playback::relations::Relations(std::sync::RwLock::new(Vec::new())));
            app.manage(discord::Discord(std::sync::Mutex::new(None)));
            app.manage(discord::UiPage::default());
            app.manage(discord::LastPresence::default());
            app.manage(library::LibraryIndex::default());
            app.manage(commands::PendingUpdate::default());
            library::hydrate(app.handle());
            // Before the passes start, since a toast shown without a listener never reports its click.
            #[cfg(desktop)]
            alerts::notify::listen_for_presses(app.handle());
            playback::relations::spawn_loader(app.handle().clone());
            playback::scrobbler::spawn(app.handle().clone());
            alerts::airing::spawn(app.handle().clone());
            alerts::stale::spawn(app.handle().clone());
            alerts::sequel::spawn(app.handle().clone());
        alerts::site::spawn(app.handle().clone());
        assert_notif_schedule(app.handle());
        sweep_apk_updates(app.handle());
        {
            // Project the widgets from the cache once at startup, delayed a beat so the JNI poke finds tao's context ready.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                widgets::refresh(&handle);
            });
        }
            // Before the first toast can land: on Android this is the system permission dialog, elsewhere a no-op.
            alerts::notify::ensure_permission(app.handle());
            backups::spawn(app.handle().clone());
            // Show the idle presence right away (if Discord is enabled).
            discord::sync_current(app.handle());

            setup_platform(app);

            // Last, so the page cannot invoke a command before every piece of state above is managed.
            let in_tray = start_in_tray(app);
            open_main_window(app, in_tray)?;
            // The window exists and the page has not painted, so the stored zoom lands before anything is drawn.
            commands::apply_ui_zoom(
                app.handle(),
                commands::read_ui_zoom(&app.state::<db::Db>()),
            );
            hide_window_in_dev(app, app.state::<TrayPresent>().0);
            // Again after the build, since restoring a maximised window can show it on Windows.
            if in_tray {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
                show_without_tray(app.handle());
            }

            Ok(())
        })
        .invoke_handler(survive_panics(specta_builder().invoke_handler()))
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            tauri::RunEvent::ExitRequested { .. } => EXIT_REQUESTED.store(true, Ordering::SeqCst),
            tauri::RunEvent::Exit => exit_now_if_unrequested(app),
            _ => {}
        });
}

/// Every command once: tauri-specta hands this list to the invoke handler and to tests/bindings.rs, which exports it.
pub fn specta_builder() -> tauri_specta::Builder<Wry> {
    tauri_specta::Builder::<Wry>::new()
        // A refusal arrives as a value the frontend's `unwrap` turns into the thrown string; the crate's default throws.
        .error_handling(tauri_specta::ErrorHandlingMode::Result)
        .commands(tauri_specta::collect_commands![
            commands::anilist_auth_info,
            commands::set_client_id,
            commands::anilist_login_url,
            commands::anilist_start_login,
            commands::anilist_connect,
            commands::anilist_session,
            commands::anilist_logout,
            commands::refresh_viewer,
            commands::anilist_query,
            commands::fetch_media_list,
            commands::cached_media_list,
            commands::save_list_entry,
            commands::bulk_save_list_entries,
            commands::delete_list_entry,
            commands::flush_queue,
            commands::discard_queued_edit,
            commands::sync_status,
            commands::fetch_bio_image,
            commands::translation_pack,
            commands::translation_packs,
            commands::translation_pack_fetch,
            commands::translation_pack_follow,
            commands::translation_pack_cancel,
            commands::translation_pack_remove,
            commands::translation_pack_file,
            commands::get_blur_adult,
            commands::set_blur_adult,
            commands::get_profile_mode,
            commands::enable_local_mode,
            commands::local_fetch_list,
            commands::local_save_entry,
            commands::local_delete_entry,
            commands::local_all_entries,
            commands::get_now_playing,
            commands::get_scrobble_state,
            commands::get_scrobble_settings,
            commands::set_scrobble_settings,
            commands::scrobble_now,
            commands::scrobble_cancel,
            commands::get_discord_settings,
            commands::set_discord_settings,
            commands::set_ui_page,
            commands::get_autostart,
            commands::set_autostart,
            commands::set_ui_language,
            commands::set_title_language,
            commands::get_airing_notify,
            commands::set_airing_notify,
            commands::list_airing_mutes,
            commands::set_airing_mute,
            commands::list_blocked_users,
            commands::set_blocked_user,
            commands::get_notif_schedule,
            commands::set_notif_schedule,
            commands::get_stale_settings,
            commands::set_stale_settings,
            commands::get_sequel_notify,
            commands::set_sequel_notify,
            commands::get_notifications,
            commands::diagnostics_report,
            commands::get_logs,
            commands::get_ui_zoom,
            commands::set_ui_zoom,
            commands::log_frontend_error,
            commands::get_log_debug,
            commands::set_log_debug,
            commands::export_diagnostics,
            commands::mark_notification_read,
            commands::mark_all_notifications_read,
            commands::save_image,
            commands::save_text,
            commands::app_version,
            commands::get_whats_new,
            commands::set_whats_new_seen,
            commands::check_for_updates,
            commands::get_update_channel,
            commands::set_update_channel,
            commands::get_update_check_auto,
            commands::set_update_check_auto,
            commands::get_content_filter,
            commands::set_content_filter,
            commands::get_post_rules,
            commands::agree_post_rules,
            commands::download_pending_update,
            commands::pending_update,
            commands::install_pending_update,
            apk_update::apk_update_state,
            apk_update::apk_download,
            apk_update::apk_install,
            apk_update::apk_open_install_permission,
            apk_update::apk_prompt_if_ready,
            apk_update::get_apk_download_metered,
            apk_update::set_apk_download_metered,
            commands::get_text_scale,
            commands::get_media_detection,
            commands::set_media_detection,
            commands::media_sessions,
            commands::get_jellyfin_settings,
            commands::set_jellyfin_settings,
            commands::jellyfin_sign_in,
            commands::jellyfin_sign_out,
            commands::test_jellyfin,
            commands::get_jellyfin_background,
            commands::set_jellyfin_background,
            commands::request_battery_exemption,
            commands::discover_jellyfin_servers,
            commands::platform_info,
            commands::trailer_page,
            commands::system_accent,
            commands::placed_widgets,
            commands::widget_config,
            commands::set_widget_config,
            commands::set_widget_accent,
            commands::set_system_bars,
            commands::get_close_to_tray,
            commands::set_close_to_tray,
            commands::get_start_hidden,
            commands::set_start_hidden,
            commands::get_gpu_compositing,
            commands::set_gpu_compositing,
            commands::get_global_hotkey,
            commands::set_global_hotkey,
            commands::global_hotkey_status,
            commands::configure_global_hotkey,
            commands::open_text,
            commands::get_backup_settings,
            commands::set_backup_settings,
            commands::open_backup_dir,
            commands::list_backups,
            commands::read_backup_lists,
            commands::keep_backup,
            commands::restore_backup,
            commands::restart_after_restore,
            commands::get_mpv_ipc,
            commands::set_mpv_ipc,
            commands::list_custom_players,
            commands::list_player_windows,
            commands::add_custom_player,
            commands::remove_custom_player,
            commands::list_detection_overrides,
            commands::set_detection_override,
            commands::clear_detection_override,
            commands::get_portable_status,
            commands::enable_portable,
            commands::disable_portable,
            library::get_library_path,
            library::set_library_path,
            library::pick_library_folder,
            library::get_library_index,
            library::get_library_episodes,
            library::get_library_status,
            library::scan_library,
            library::get_library_unmatched,
            library::set_library_match,
            library::clear_library_match,
            library::set_library_redirect,
            library::clear_library_redirect,
            library::list_library_redirects,
            library::play_next,
            library::play_episode,
        ])
}


/// One running Karasu; inside a Flatpak the bus name takes the sandbox's id, the only prefix it may own.
#[cfg(desktop)]
fn single_instance() -> tauri::plugin::TauriPlugin<Wry> {
    let builder = tauri_plugin_single_instance::Builder::new().callback(|app, _args, _cwd| raise_main_window(app));
    match portable::flatpak_id() {
        Some(id) => builder.dbus_id(id).build(),
        None => builder.build(),
    }
}

/// The desktop-only plugins and the close-to-tray handler; a cfg'd pair, since those crates do not exist on mobile.
#[cfg(desktop)]
fn attach_desktop(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    builder
        .plugin(single_instance())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Size, position and maximised state come back; visibility does not, so `start_in_tray` alone decides it.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() & !tauri_plugin_window_state::StateFlags::VISIBLE)
                .build(),
        )
        .plugin(prevent_browser_keys())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![commands::AUTOSTART_ARG]),
        ))
        .on_window_event(|window, event| {
            // Closing hides to the tray instead of quitting, but only where there is a tray to hide into.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let tray = app.state::<TrayPresent>().reachable();
                let setting = app.state::<db::Db>().kv_get(commands::CLOSE_TO_TRAY_KEY);
                if commands::close_hides_window(setting.as_deref(), tray) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
}

#[cfg(mobile)]
fn attach_desktop(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    builder
}

/// The Android-only plugins: haptics for the sheet and the pull, the share sheet for a title's AniList page.
#[cfg(target_os = "android")]
fn attach_mobile(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    builder
        .plugin(tauri_plugin_haptics::init())
        .plugin(tauri_plugin_sharekit::init())
}

#[cfg(not(target_os = "android"))]
fn attach_mobile(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    builder
}

/// The browser's own keys the WebView still answers: find bar, print, reload, view source, open, downloads, caret mode.
#[cfg(desktop)]
fn prevent_browser_keys() -> tauri::plugin::TauriPlugin<Wry> {
    use tauri_plugin_prevent_default::Flags;
    let mut flags = Flags::FIND | Flags::PRINT | Flags::SOURCE | Flags::OPEN | Flags::DOWNLOADS | Flags::CARET_BROWSING;
    // A dev build keeps F5; the app's own Ctrl+R (sync) preventDefaults for itself either way.
    if !cfg!(debug_assertions) {
        flags |= Flags::RELOAD;
    }
    tauri_plugin_prevent_default::Builder::new().with_flags(flags).build()
}

/// The desktop half of setup: the tray, the dev-build hide, the hotkey.
#[cfg(desktop)]
fn setup_platform(app: &tauri::App) {
    // Not `?`: a tray that cannot be built costs the icon, never the launch.
    let built = match build_tray(app) {
        Ok(()) => {
            logging::info("tray", "tray icon built");
            true
        }
        Err(e) => {
            logging::warn("tray", format!("no tray icon ({e})"));
            false
        }
    };
    app.manage(TrayPresent(built));

    // The session's backend from the start, so Settings words its hint for Wayland even with no key set.
    hotkey::publish(
        app.handle(),
        hotkey::HotkeyStatus::new(hotkey::session_backend(), hotkey::HotkeyState::Off),
    );
    // A stored hotkey that no longer registers must not fail the launch; it goes to the log and the setting stays.
    let stored = commands::read_global_hotkey(&app.state::<db::Db>());
    let declined = app.state::<db::Db>().kv_get(hotkey::DECLINED_KEY);
    if stored.is_some() && stored == declined && hotkey::session_backend() == hotkey::HotkeyBackend::Portal {
        // The desktop said no to this key before; asking at every login would only put its dialog up again.
        hotkey::publish(app.handle(), hotkey::HotkeyStatus::new(hotkey::HotkeyBackend::Portal, hotkey::HotkeyState::Denied));
    } else if let Some(accel) = stored {
        if let Err(e) = apply_global_hotkey(app.handle(), Some(&accel)) {
            logging::warn(
                "hotkey",
                format!("global hotkey '{accel}' failed to register: {e}"),
            );
        }
    }

}

/// Mobile has no tray, so the one bit of platform state everything reads unconditionally is managed at its honest value.
#[cfg(mobile)]
fn setup_platform(app: &tauri::App) {
    app.manage(TrayPresent(false));
}

/// A cfg'd pair, so the setup call site compiles everywhere while only Android re-asserts its JobScheduler registration.
#[cfg(target_os = "android")]
fn assert_notif_schedule(app: &tauri::AppHandle) {
    background::remember_app(app.clone());
    background::spawn_schedule_assert(app.clone());
}

#[cfg(not(target_os = "android"))]
fn assert_notif_schedule(_app: &tauri::AppHandle) {}

/// The same pair for the APK sweep, retried like the schedule because it needs the android context too.
#[cfg(target_os = "android")]
fn sweep_apk_updates(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for _ in 0..20 {
            if tao::platform::android::prelude::main_android_context().is_some() {
                apk_update::sweep(&app.state::<db::Db>());
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
    });
}

#[cfg(not(target_os = "android"))]
fn sweep_apk_updates(_app: &tauri::AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    /// Untouched, glibc returns the first buffer of this size and keeps every later one.
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    #[test]
    fn a_large_buffer_goes_back_to_the_system_each_time() {
        let mapped = |address: usize| {
            std::fs::read_to_string("/proc/self/maps").unwrap().lines().any(|line| {
                let (start, end) = line.split(' ').next().and_then(|range| range.split_once('-')).unwrap();
                let at = |hex| usize::from_str_radix(hex, 16).unwrap();
                (at(start)..at(end)).contains(&address)
            })
        };
        let kept = || {
            let buffer = vec![1u8; 31 << 20];
            let middle = &buffer[16 << 20] as *const u8 as usize;
            drop(buffer);
            mapped(middle)
        };
        assert!(give_large_buffers_back());
        // Another test's thread may map the same address in between, so one round may be wrong.
        assert!((0..5).filter(|_| kept()).count() <= 1);
    }

    /// A window Tauri opens itself exists before setup, and on Android its page could then reach unmanaged state.
    #[test]
    fn no_window_opens_before_setup() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json parses");
        let windows = config["app"]["windows"].as_array().expect("a windows list");
        assert!(windows.iter().any(|w| w["label"] == "main"), "open_main_window looks for this label");
        for window in windows {
            assert_eq!(window["create"], false, "{window}");
        }
    }

    /// A lone `&` marks the next letter as the row's access key and is not drawn.
    #[cfg(desktop)]
    #[test]
    fn a_title_keeps_its_ampersand_in_the_tray() {
        assert_eq!(playing_row("Food & Drink"), "▶ Food && Drink");
        assert_eq!(playing_row("One_Two"), "▶ One_Two");
    }

    #[test]
    fn a_panicking_command_is_rescued_and_counted_as_handled() {
        let mut rescued = None;
        let handled = unwind_guard(7, |n| *n, |_| panic!("a command failed"), |n| rescued = Some(n));
        assert!(handled);
        assert_eq!(rescued, Some(7));
    }

    #[test]
    fn a_command_that_returns_keeps_its_answer() {
        let mut rescued = false;
        assert!(!unwind_guard((), |_| (), |_| false, |_| rescued = true));
        assert!(unwind_guard((), |_| (), |_| true, |_| rescued = true));
        assert!(!rescued);
    }
}
