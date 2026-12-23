//! Puts the stored window size back once the window stands: on GNOME the plugin's own restore comes out smaller.

use std::cell::Cell;
use std::time::Duration;

use gtk::glib;
use gtk::prelude::WidgetExt;
use tauri::{AppHandle, Manager, PhysicalSize, WebviewWindow};
use tauri_plugin_window_state::AppHandleExt;

/// By the first GTK has dropped the shadow it counts into an undecorated window; the second is for a slow start.
const SETTLED: [Duration; 2] = [Duration::from_millis(150), Duration::from_millis(600)];

/// The size the plugin wrote at the last exit, read before this start's own resizes can replace it.
pub fn stored(app: &AppHandle) -> Option<PhysicalSize<u32>> {
    let file = app.path().app_config_dir().ok()?.join(app.filename());
    size_in(&std::fs::read_to_string(file).ok()?)
}

/// The main window's size out of the plugin's file; a maximised or full-screen window keeps what the desktop gave it.
fn size_in(state: &str) -> Option<PhysicalSize<u32>> {
    let state: serde_json::Value = serde_json::from_str(state).ok()?;
    let main = state.get("main")?;
    let is = |key: &str| main.get(key).and_then(|v| v.as_bool()).unwrap_or(false);
    if is("maximized") || is("fullscreen") {
        return None;
    }
    let side = |key: &str| u32::try_from(main.get(key)?.as_u64()?).ok().filter(|n| *n > 0);
    Some(PhysicalSize::new(side("width")?, side("height")?))
}

/// Asks for `size` again after the window's first appearance, whether that has been or comes later out of the tray.
pub fn restore_once_shown(window: &WebviewWindow, size: PhysicalSize<u32>) {
    let Ok(gtk_window) = window.gtk_window() else {
        return;
    };
    if gtk_window.is_mapped() {
        return ask_again(window, size);
    }
    let window = window.clone();
    let first = Cell::new(true);
    gtk_window.connect_map(move |_| {
        if first.replace(false) {
            ask_again(&window, size);
        }
    });
}

fn ask_again(window: &WebviewWindow, size: PhysicalSize<u32>) {
    for delay in SETTLED {
        let window = window.clone();
        glib::timeout_add_local_once(delay, move || {
            let _ = window.set_size(size);
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_main_windows_size() {
        let state = r#"{"main":{"width":1280,"height":837,"x":0,"y":0,"maximized":false,"fullscreen":false}}"#;
        assert_eq!(size_in(state), Some(PhysicalSize::new(1280, 837)));
    }

    #[test]
    fn leaves_a_maximised_or_full_screen_window_alone() {
        for key in ["maximized", "fullscreen"] {
            let state = format!(r#"{{"main":{{"width":1280,"height":837,"{key}":true}}}}"#);
            assert_eq!(size_in(&state), None, "{key}");
        }
    }

    #[test]
    fn answers_nothing_for_a_file_without_a_usable_size() {
        for state in ["", "{}", "[]", r#"{"main":{}}"#, r#"{"main":{"width":0,"height":0}}"#, r#"{"main":{"width":-1,"height":9}}"#] {
            assert_eq!(size_in(state), None, "{state}");
        }
    }
}
