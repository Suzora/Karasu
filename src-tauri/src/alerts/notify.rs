//! The single entry point for notifications: the bell row, the desktop toast and the frontend refresh, together.

use crate::db::Db;
use crate::i18n::Msg;
#[cfg(desktop)]
use serde_json::Value;
#[cfg(desktop)]
use std::collections::HashMap;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_notification::{NotificationBuilder, NotificationExt};

/// The keys of what a toast carries for the press on it.
const ROUTE: &str = "route";
const MEDIA: &str = "mediaId";
const EPISODE: &str = "episode";
/// The button's id, and the id of the action type that holds it.
#[cfg(desktop)]
const CONFIRM: &str = "confirm";

pub(crate) fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Who a bell row belongs to: only the app-update notice is unowned, so it stays readable while signed out.
fn owner_for(kind: &str, db: &Db) -> Option<i64> {
    if kind == "update" {
        None
    } else {
        crate::commands::list::viewer_id(db)
    }
}

/// Record, toast and refresh the bell; every step reports its own failure and none of them is fatal.
pub fn notify(app: &AppHandle, kind: &str, title: Msg<'_>, body: Msg<'_>, media_id: Option<i64>) {
    let db = app.state::<Db>();
    let (title, body) = render(app, title, body);

    if let Err(e) = db.notif_insert(kind, &title, &body, now_ms(), media_id, owner_for(kind, &db)) {
        crate::logging::error("notify", format!("cannot record the {kind} notification: {e}"));
    }
    toast(app, kind, &title, &body, &route(kind, media_id), true);
    refresh_bell(app);
}

/// News of one new episode: where it is the next on the user's list, Android's notification can mark it there.
pub fn notify_episode(app: &AppHandle, title: Msg<'_>, body: Msg<'_>, media_id: i64, episode: i64, in_bell: bool) {
    let db = app.state::<Db>();
    let (title, body) = render(app, title, body);
    if in_bell {
        // `media_id` falls back to 0, and a row carrying that would mint a `/media/0` route the bell would open.
        let media = (media_id > 0).then_some(media_id);
        if let Err(e) = db.notif_insert("airing", &title, &body, now_ms(), media, owner_for("airing", &db)) {
            crate::logging::error("notify", format!("cannot record the airing notification: {e}"));
        }
    }
    if !post_with_buttons(&db, &title, &body, media_id, episode) {
        toast(app, "airing", &title, &body, &route("airing", Some(media_id)), in_bell);
    }
    if in_bell {
        refresh_bell(app);
    }
}

/// Whether Kotlin posted the notification itself, buttons included; false sends the plain one instead.
#[cfg(target_os = "android")]
fn post_with_buttons(db: &Db, title: &str, body: &str, media_id: i64, episode: i64) -> bool {
    let Some(step) = crate::step::notice(db, media_id, episode) else {
        return false;
    };
    let notice = serde_json::json!({ "title": title, "body": body, "step": step });
    crate::background::post_episode(&notice.to_string())
        .map_err(|e| crate::logging::warn("notify", format!("cannot post the episode's buttons: {e}")))
        .is_ok()
}

#[cfg(not(target_os = "android"))]
fn post_with_buttons(_db: &Db, _title: &str, _body: &str, _media_id: i64, _episode: i64) -> bool {
    false
}

/// Tell every bell and badge to re-read the table; every write to it ends here, or a badge keeps yesterday's count.
pub fn refresh_bell(app: &AppHandle) {
    if let Err(e) = app.emit("notifications-changed", ()) {
        crate::logging::warn("notify", format!("cannot refresh the bell: {e}"));
    }
}

/// The toast for text composed elsewhere, as the site pass shares its wording with Android's job.
pub fn notify_toast_text(app: &AppHandle, kind: &str, title: &str, body: &str, media_id: Option<i64>) {
    toast(app, kind, title, body, &route(kind, media_id), false);
}

/// Where a click on a notification leads: the title it names, About for an update, the bell's page for the rest.
fn route(kind: &str, media_id: Option<i64>) -> String {
    match media_id {
        Some(id) if id > 0 => format!("/media/{id}"),
        _ if kind == "update" => "/about".into(),
        _ => "/notifications".into(),
    }
}

/// Compose once in the user's language, so the toast, the bell row and the log cannot disagree.
fn render(app: &AppHandle, title: Msg<'_>, body: Msg<'_>) -> (String, String) {
    let lang = crate::i18n::lang(&app.state::<Db>());
    (
        crate::i18n::text(lang, title),
        crate::i18n::text(lang, body),
    )
}

/// The desktop half; not fatal, but a refused toast leaves a line saying whether the news survived in the bell.
fn toast(app: &AppHandle, kind: &str, title: &str, body: &str, route: &str, in_bell: bool) {
    // The large body is Android's expanded form, so a long title or a count is never cut off; the desktop ignores it.
    if let Err(e) = app.notification().builder().title(title).body(body).large_body(body).extra(ROUTE, route).show() {
        let fallback = if in_bell {
            "It is still in the bell."
        } else {
            "AniList's own notification carries it instead."
        };
        crate::logging::warn(
            "notify",
            format!("the desktop refused a {kind} notification: {e}. {fallback}"),
        );
    }
}

/// The one toast with a button, kept out of the bell because a stale "confirm?" row would bury real news.
pub fn notify_scrobble_confirm(
    app: &AppHandle,
    title: &str,
    body: &str,
    media_id: i64,
    episode: u32,
) {
    let notice = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .extra(ROUTE, route("scrobble", Some(media_id)))
        .extra(MEDIA, media_id)
        .extra(EPISODE, episode);
    if let Err(e) = with_confirm_button(app, notice).show() {
        crate::logging::warn("notify", format!("the desktop refused the scrobble toast: {e}"));
    }
}

/// Registered per toast, because the button's language can change between two scrobbles.
#[cfg(desktop)]
fn with_confirm_button(app: &AppHandle, notice: NotificationBuilder<Wry>) -> NotificationBuilder<Wry> {
    use tauri_plugin_notification::{Action, ActionType};
    let label = crate::i18n::text(crate::i18n::lang(&app.state::<Db>()), Msg::ConfirmAction);
    let kind = ActionType::builder(CONFIRM).actions(vec![Action::builder(CONFIRM, label).build()]).build();
    match app.notification().register_action_types(vec![kind]) {
        Ok(()) => notice.action_type_id(CONFIRM),
        Err(_) => notice,
    }
}

/// Mobile: the confirmation is asked for inside the app, so the toast stays plain.
#[cfg(mobile)]
fn with_confirm_button(_app: &AppHandle, notice: NotificationBuilder<Wry>) -> NotificationBuilder<Wry> {
    notice
}

/// What a press on a notification asks for, read from what the toast carried.
#[cfg(desktop)]
#[derive(Debug, PartialEq)]
enum Press {
    Open(String),
    Confirm { media_id: i64, episode: u32 },
}

#[cfg(desktop)]
fn press(action: &str, extra: &HashMap<String, Value>) -> Option<Press> {
    match action {
        "tap" => Some(Press::Open(extra.get(ROUTE)?.as_str()?.to_owned())),
        CONFIRM => Some(Press::Confirm {
            media_id: extra.get(MEDIA)?.as_i64()?,
            episode: extra.get(EPISODE)?.as_u64()?.try_into().ok()?,
        }),
        _ => None,
    }
}

/// Answers every press on a desktop notification; it must be registered before the first toast, or that one is mute.
#[cfg(desktop)]
pub fn listen_for_presses(app: &AppHandle) {
    let handle = app.clone();
    let registered = app.notification().on_action(move |performed| {
        let Some(asked) = performed.notification().and_then(|n| press(performed.action_id(), n.extra())) else {
            return;
        };
        let app = handle.clone();
        match asked {
            Press::Open(route) => {
                let _ = handle.run_on_main_thread(move || {
                    crate::raise_main_window(&app);
                    if let Err(e) = app.emit("open-route", route) {
                        crate::logging::warn("notify", format!("cannot open what the notification names: {e}"));
                    }
                });
            }
            Press::Confirm { media_id, episode } => {
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = crate::playback::scrobbler::confirm_pending_for(app, media_id, episode).await {
                        crate::logging::warn("notify", format!("toast confirm failed: {e}"));
                    }
                });
            }
        }
    });
    if let Err(e) = registered {
        crate::logging::warn("notify", format!("notifications will not answer a click: {e}"));
    }
}

/// Asks for notification permission once at startup, on its own thread, and never nags after a `Denied`.
pub fn ensure_permission(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        use tauri_plugin_notification::PermissionState;
        match app.notification().permission_state() {
            Ok(PermissionState::Granted) | Ok(PermissionState::Denied) => {}
            Ok(_) => {
                if let Err(e) = app.notification().request_permission() {
                    crate::logging::warn(
                        "notify",
                        format!("notification permission request failed: {e}"),
                    );
                }
            }
            Err(e) => crate::logging::warn(
                "notify",
                format!("notification permission state unreadable: {e}"),
            ),
        }
    });
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;
    use serde_json::json;

    fn carried(value: Value) -> HashMap<String, Value> {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn a_click_leads_to_the_title_and_never_to_media_zero() {
        assert_eq!(route("airing", Some(42)), "/media/42");
        assert_eq!(route("airing", Some(0)), "/notifications");
        assert_eq!(route("site", None), "/notifications");
        assert_eq!(route("update", None), "/about");
    }

    #[test]
    fn a_press_is_read_from_what_the_toast_carried() {
        let extra = carried(json!({ "route": "/media/42", "mediaId": 42, "episode": 7 }));
        assert_eq!(press("tap", &extra), Some(Press::Open("/media/42".into())));
        assert_eq!(press("confirm", &extra), Some(Press::Confirm { media_id: 42, episode: 7 }));
        assert_eq!(press("other", &extra), None);
    }

    #[test]
    fn a_press_without_its_payload_does_nothing() {
        assert_eq!(press("tap", &carried(json!({}))), None);
        assert_eq!(press("confirm", &carried(json!({ "mediaId": 42 }))), None);
        assert_eq!(press("confirm", &carried(json!({ "mediaId": 42, "episode": -1 }))), None);
    }
}
