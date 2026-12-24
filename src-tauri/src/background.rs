//! The dead-app notification check, Android's half; its kv vocabulary is shared with `alerts/site.rs`, keep them in step.

#![cfg(target_os = "android")]

use jni::objects::{JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jstring};
use jni::JNIEnv;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

use crate::alerts::site::{
    announcement, attach_subject, drop_blocked, job_verdict, site_variables, sole_episode, subject_wanted, JobVerdict, INTERVAL_KEY, INTERVAL_MAX,
    INTERVAL_MIN, LAST_CHECK_KEY, SITE_QUERY, SITE_QUERY_PLAIN, SITE_SUBJECT_QUERY,
};
use crate::anilist::client::{AniList, RateStore};
use crate::db::Db;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// `getDataDir` by hand, matching tauri's own `app_data_dir`; `getFilesDir` is one level below and finds nothing.
fn data_dir(env: &mut JNIEnv, context: &JObject) -> Result<PathBuf, String> {
    let file = env
        .call_method(context, "getDataDir", "()Ljava/io/File;", &[])
        .and_then(|v| v.l())
        .map_err(|e| format!("getDataDir: {e}"))?;
    let path = env
        .call_method(&file, "getAbsolutePath", "()Ljava/lang/String;", &[])
        .and_then(|v| v.l())
        .map_err(|e| format!("getAbsolutePath: {e}"))?;
    let s: String = env
        .get_string(&JString::from(path))
        .map_err(|e| format!("path string: {e}"))?
        .into();
    Ok(PathBuf::from(s))
}

/// The token, read and unsealed without the app's machinery; `Legacy` is read-only, since migration is the app's job.
fn read_token(env: &mut JNIEnv, context: &JObject, dir: &PathBuf) -> Option<String> {
    let raw = std::fs::read(dir.join("anilist_token.dat")).ok()?;
    let plain = match crate::keystore::classify(&raw) {
        crate::keystore::Stored::Sealed(sealed) => {
            crate::keystore::jni_impl::call_with_env(env, context, "open", sealed).ok()?
        }
        crate::keystore::Stored::Legacy(plain) => plain.to_vec(),
    };
    String::from_utf8(plain).ok().filter(|t| !t.is_empty())
}

/// The whole check; the JSON handed back is a rendered title and body, and the token never crosses into Kotlin.
fn check(env: &mut JNIEnv, context: &JObject) -> Result<String, String> {
    let dir = data_dir(env, context)?;
    let db = Db::open(dir.clone())?;

    let interval = {
        let raw = db
            .kv_get(INTERVAL_KEY)
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(0);
        if raw <= 0 { 0 } else { raw.clamp(INTERVAL_MIN, INTERVAL_MAX) }
    };
    if interval == 0 {
        return Ok(String::new());
    }
    // Freshness, not app-running: a live app makes this job a no-op, while a Dozed one must not starve it.
    let last = db
        .kv_get(LAST_CHECK_KEY)
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    if now_ms() - last < interval * 60_000 {
        return Ok(String::new());
    }

    let Some(token) = read_token(env, context, &dir) else {
        return Ok(String::new());
    };

    // A throwaway current-thread runtime; the Android TLS arm needs no JNI, so a bare JVM thread will do.
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("runtime: {e}"))?;
    let (status, body) = ask(&rt, &db, &token, SITE_QUERY, site_variables(&db))?;
    let body = match job_verdict(status, &body) {
        JobVerdict::Answer => body,
        JobVerdict::Stop => return Err(format!("HTTP {status}")),
        // The same one fallback the live app makes, so a detailed answer AniList refuses still leaves a count.
        JobVerdict::Plain => {
            let (status, body) = ask(&rt, &db, &token, SITE_QUERY_PLAIN, serde_json::json!({}))?;
            if job_verdict(status, &body) != JobVerdict::Answer {
                return Err(format!("HTTP {status}"));
            }
            body
        }
    };

    let _ = db.kv_set(LAST_CHECK_KEY, &now_ms().to_string());

    let mut data = body.get("data").cloned().unwrap_or(serde_json::Value::Null);
    drop_blocked(&db, &mut data);
    // The caption's title, asked apart as the live app asks for it; anything short of an answer drops the caption alone.
    if let Some(id) = subject_wanted(&db, &data) {
        if let Ok((status, answer)) = ask(&rt, &db, &token, SITE_SUBJECT_QUERY, serde_json::json!({ "ids": [id] })) {
            if job_verdict(status, &answer) == JobVerdict::Answer {
                attach_subject(&mut data, answer.get("data").unwrap_or(&serde_json::Value::Null));
            }
        }
    }

    let Some((title, body)) = announcement(&db, &data) else {
        return Ok(String::new());
    };
    let step = sole_episode(&db, &data);
    // With its buttons this is the running app's own news of an episode, so it carries the same title.
    let title = match step {
        Some(_) => crate::i18n::text(crate::i18n::lang(&db), crate::i18n::Msg::AiringTitle),
        None => title,
    };
    Ok(serde_json::json!({ "title": title, "body": body, "step": step }).to_string())
}

/// One request and its answer, with the limiter's measurement written back whatever the status.
fn ask(
    rt: &tokio::runtime::Runtime,
    db: &Db,
    token: &str,
    query: &str,
    variables: serde_json::Value,
) -> Result<(u16, serde_json::Value), String> {
    rt.block_on(async {
        let client = crate::net::client_builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .map_err(|e| format!("client: {e}"))?;
        let resp = client
            .post("https://graphql.anilist.co")
            .bearer_auth(token)
            .header("User-Agent", concat!("Karasu/", env!("CARGO_PKG_VERSION")))
            .json(&serde_json::json!({ "query": query, "variables": variables }))
            .send()
            .await
            .map_err(|e| format!("send: {e}"))?;
        let status = resp.status().as_u16();
        let header = |name: &str| resp.headers().get(name).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u32>().ok());
        let remaining = header("x-ratelimit-remaining");
        // A 429's own deadline too, so the live app's limiter waits it out at its next start instead of spending more.
        let retry_until_ms = (status == 429).then(|| {
            let wait = crate::anilist::client::retry_after_secs(resp.headers()).unwrap_or(60).min(120);
            now_ms() + wait as i64 * 1000
        });
        if remaining.is_some() || retry_until_ms.is_some() {
            let state = crate::anilist::client::PersistedRate {
                remaining: remaining.unwrap_or(0),
                limit: header("x-ratelimit-limit"),
                observed_ms: now_ms(),
                retry_until_ms,
            };
            if let Ok(json) = serde_json::to_string(&state) {
                let _ = db.kv_set(crate::anilist::RATE_STATE_KEY, &json);
            }
        }
        // An unreadable body is judged by its status alone.
        let body = crate::net::read_json(resp, crate::net::SMALL_BODY).await.unwrap_or(serde_json::Value::Null);
        Ok((status, body))
    })
}

/// The symbol `KarasuNative.backgroundNotifCheck` binds to; under `catch_unwind`, since a panic across JNI aborts.
#[no_mangle]
pub extern "system" fn Java_dev_kyu_karasu_KarasuNative_backgroundNotifCheck(
    mut env: JNIEnv,
    _class: JClass,
    context: JObject,
) -> jstring {
    let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        check(&mut env, &context).unwrap_or_else(|e| {
            crate::logging::warn("background", format!("notif check failed: {e}"));
            String::new()
        })
    }))
    .unwrap_or_default();

    env.new_string(out)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}

/// The running app, so a press while it lives goes through its database, its request budget and its token.
static LIVE: OnceLock<tauri::AppHandle> = OnceLock::new();

pub fn remember_app(app: tauri::AppHandle) {
    let _ = LIVE.set(app);
}

/// One press at a time, so two of them cannot both read the progress from before either wrote.
static PRESS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// One request from `StepWork`: what was pressed, for which title and which episode or chapter.
async fn press(desk: &crate::step::Desk<'_>, request: &serde_json::Value) -> serde_json::Value {
    let _one = PRESS.lock().await;
    let id = request["id"].as_i64().unwrap_or(0);
    let unit = request["unit"].as_i64().unwrap_or(0);
    // Absent from a button drawn before this was sent along.
    let drawn_for = request["user"].as_i64().unwrap_or(0);
    match request["op"].as_str() {
        Some("mark") => {
            let media_type = if request["type"] == "MANGA" { "MANGA" } else { "ANIME" };
            desk.mark(drawn_for, media_type, id, unit).await
        }
        Some("undo") => desk.undo(drawn_for, id, unit).await,
        // Asked by the evening's reminder: the same buttons again while the episode is still the next one.
        Some("still") => serde_json::json!({ "step": crate::step::notice_again(desk.db, drawn_for, id, unit) }),
        Some("flush") => {
            let waiting = match desk.account.as_ref() {
                Some(account) => crate::commands::flush_waiting(desk.db, desk.api, account, desk.report).await,
                None => 0,
            };
            serde_json::json!({ "waiting": waiting })
        }
        _ => serde_json::Value::Null,
    }
}

/// Answers a press through the live app, or with a database and a client of its own when there is none.
fn step(env: &mut JNIEnv, context: &JObject, request: &serde_json::Value) -> Result<serde_json::Value, String> {
    use tauri::{Emitter, Manager};
    if let Some(app) = LIVE.get() {
        let db = app.state::<Db>();
        let api = app.state::<AniList>();
        let report = |drained: &crate::commands::Drained| crate::commands::report_dropped(app, drained);
        let desk = crate::step::Desk { db: &db, api: &api, account: crate::commands::signed_in(&db).ok(), report: &report };
        let out = tauri::async_runtime::block_on(press(&desk, request));
        crate::widgets::write_projection(&db);
        // The open app re-reads its list from the patched cache, which costs no request.
        if let Some(user_id) = crate::commands::viewer_id(&db) {
            for media_type in ["ANIME", "MANGA"] {
                let _ = app.emit("list-refreshed", serde_json::json!({ "userId": user_id, "mediaType": media_type }));
            }
        }
        return Ok(out);
    }
    let dir = data_dir(env, context)?;
    crate::portable::remember_data_dir(&dir);
    let db = Arc::new(Db::open(dir.clone())?);
    let (load, save) = (db.clone(), db.clone());
    let api = AniList::new(Some(RateStore {
        load: Box::new(move || serde_json::from_str(&load.kv_get(crate::anilist::RATE_STATE_KEY)?).ok()),
        save: Box::new(move |p| {
            if let Ok(json) = serde_json::to_string(p) {
                let _ = save.kv_set(crate::anilist::RATE_STATE_KEY, &json);
            }
        }),
    }));
    let report = |drained: &crate::commands::Drained| crate::commands::record_dropped(&db, drained);
    let account = read_token(env, context, &dir).and_then(|token| crate::commands::Account::with_token(&db, token));
    let desk = crate::step::Desk { db: &db, api: &api, account, report: &report };
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("runtime: {e}"))?;
    let out = rt.block_on(press(&desk, request));
    crate::widgets::write_projection(&db);
    Ok(out)
}

/// `KarasuNative.step`: a JSON request in, a JSON answer out, empty when nothing could be done; the token stays here.
#[no_mangle]
pub extern "system" fn Java_dev_kyu_karasu_KarasuNative_step(
    mut env: JNIEnv,
    _class: JClass,
    context: JObject,
    request: JString,
) -> jstring {
    let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let text: String = env.get_string(&request).map(Into::into).unwrap_or_default();
        let request = serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
        step(&mut env, &context, &request).map(|v| v.to_string()).unwrap_or_else(|e| {
            crate::logging::warn("step", format!("a press from outside the app failed: {e}"));
            String::new()
        })
    }))
    .unwrap_or_default();
    env.new_string(out).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}

/// Hands a new episode's notification to `EpisodeNotice.post`, which adds its buttons.
pub fn post_episode(notice: &str) -> Result<(), String> {
    with_app_class("dev.kyu.karasu.EpisodeNotice", |env, activity, class| {
        let notice = env.new_string(notice)?;
        env.call_static_method(
            class,
            "post",
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[JValue::Object(activity), JValue::Object(&notice)],
        )?;
        Ok(())
    })
}

/// Runs `f` with an attached env, the activity and an app class loaded through the activity's own class loader.
pub(crate) fn with_app_class<T>(
    name: &str,
    f: impl FnOnce(&mut JNIEnv<'_>, &JObject<'_>, &JClass<'_>) -> jni::errors::Result<T>,
) -> Result<T, String> {
    let ctx = tao::platform::android::prelude::main_android_context()
        .ok_or("background: the android context is not ready yet")?;
    let vm = unsafe { jni::JavaVM::from_raw(ctx.java_vm.cast()) }
        .map_err(|e| format!("background vm: {e}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|e| format!("background attach: {e}"))?;
    let activity = unsafe { JObject::from_raw(ctx.context_jobject.cast()) };

    let result = (|| -> jni::errors::Result<T> {
        let loader = env
            .call_method(&activity, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
            .l()?;
        let jname = env.new_string(name)?;
        let class = env
            .call_method(
                &loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&jname)],
            )?
            .l()?;
        let class = JClass::from(class);
        f(&mut env, &activity, &class)
    })();

    result.map_err(|e| {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
        format!("background {name}: {e}")
    })
}

/// A Kotlin static's `String` answer as Rust text; bound to a local first, since the `JavaStr` borrows it.
fn answer_text(env: &mut JNIEnv<'_>, answer: JObject<'_>) -> jni::errors::Result<String> {
    let answer = JString::from(answer);
    let text: String = env.get_string(&answer)?.into();
    Ok(text)
}

/// (Re-)asserts the JobScheduler registration to match the setting, on every settings change and once at startup.
pub fn assert_schedule(minutes: i64) -> Result<(), String> {
    // `schedule` answers with Android's own reason it could not register the job, or an empty string.
    let reason = with_app_class("dev.kyu.karasu.NotifScheduler", |env, activity, class| {
        if minutes > 0 {
            let answer = env
                .call_static_method(
                    class,
                    "schedule",
                    "(Landroid/content/Context;I)Ljava/lang/String;",
                    &[JValue::Object(activity), JValue::Int(minutes as i32)],
                )?
                .l()?;
            answer_text(env, answer)
        } else {
            env.call_static_method(
                class,
                "cancel",
                "(Landroid/content/Context;)V",
                &[JValue::Object(activity)],
            )?;
            Ok(String::new())
        }
    })?;
    // The JNI call succeeding only means Kotlin ran; whether JobScheduler accepted the job is the answer, kept verbatim.
    if reason.is_empty() {
        Ok(())
    } else {
        Err(reason)
    }
}

// --- The live app's Android-only machinery -----------------------------------

/// Whether the activity is on screen; the scrobbler reads it, since Android refuses a foreground start from behind.
static FOREGROUND: AtomicBool = AtomicBool::new(true);

/// `dev.kyu.karasu.KarasuNative.setForeground`.
#[no_mangle]
pub extern "system" fn Java_dev_kyu_karasu_KarasuNative_setForeground(
    _env: JNIEnv,
    _class: JClass,
    foreground: jboolean,
) {
    FOREGROUND.store(foreground != 0, Ordering::Relaxed);
}

pub fn is_foreground() -> bool {
    FOREGROUND.load(Ordering::Relaxed)
}

/// Starts or stops the tracking service; `Err` carries Android's own reason for a refused start.
pub fn tracking_service(on: bool, title: &str, body: &str) -> Result<(), String> {
    let reason = with_app_class("dev.kyu.karasu.TrackingControl", |env, activity, class| {
        if on {
            let title = env.new_string(title)?;
            let body = env.new_string(body)?;
            let answer = env
                .call_static_method(
                    class,
                    "start",
                    "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                    &[
                        JValue::Object(activity),
                        JValue::Object(&title),
                        JValue::Object(&body),
                    ],
                )?
                .l()?;
            answer_text(env, answer)
        } else {
            env.call_static_method(
                class,
                "stop",
                "(Landroid/content/Context;)V",
                &[JValue::Object(activity)],
            )?;
            Ok(String::new())
        }
    })?;
    if reason.is_empty() {
        Ok(())
    } else {
        Err(reason)
    }
}

/// Material You's primary accent as `#rrggbb` from `SystemAccent.get`, or an empty string below Android 12.
pub fn system_accent() -> Result<String, String> {
    with_app_class("dev.kyu.karasu.SystemAccent", |env, activity, class| {
        let answer = env
            .call_static_method(class, "get", "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(activity)])?
            .l()?;
        answer_text(env, answer)
    })
}

/// The placed widgets as the JSON list `WidgetRefresher.placed` writes: each one's id and kind.
pub fn placed_widgets() -> Result<String, String> {
    with_app_class("dev.kyu.karasu.WidgetRefresher", |env, activity, class| {
        let answer = env
            .call_static_method(class, "placed", "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(activity)])?
            .l()?;
        answer_text(env, answer)
    })
}

/// Hands the theme's strip colours to `SystemBars.apply`, which paints them and keeps them for a cold start.
pub fn set_system_bars(status: &str, navigation: &str, light: bool) -> Result<(), String> {
    with_app_class("dev.kyu.karasu.SystemBars", |env, activity, class| {
        let status = env.new_string(status)?;
        let navigation = env.new_string(navigation)?;
        env.call_static_method(
            class,
            "apply",
            "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Z)V",
            &[
                JValue::Object(activity),
                JValue::Object(&status),
                JValue::Object(&navigation),
                JValue::Bool(u8::from(light)),
            ],
        )?;
        Ok(())
    })
}

/// Whether Android has exempted Karasu from battery optimisation.
pub fn battery_exempt() -> Result<bool, String> {
    with_app_class("dev.kyu.karasu.TrackingControl", |env, activity, class| {
        env.call_static_method(
            class,
            "isBatteryExempt",
            "(Landroid/content/Context;)Z",
            &[JValue::Object(activity)],
        )?
        .z()
    })
}

/// Opens the system dialog asking for the exemption; it answers nothing, so the pane re-reads `battery_exempt` on focus.
pub fn request_battery_exemption() -> Result<(), String> {
    let reason = with_app_class("dev.kyu.karasu.TrackingControl", |env, activity, class| {
        let answer = env
            .call_static_method(
                class,
                "requestBatteryExemption",
                "(Landroid/content/Context;)Ljava/lang/String;",
                &[JValue::Object(activity)],
            )?
            .l()?;
        answer_text(env, answer)
    })?;
    if reason.is_empty() {
        Ok(())
    } else {
        Err(reason)
    }
}

/// Startup re-assertion, retried briefly, since `main_android_context` races the spawned setup.
pub fn spawn_schedule_assert(app: tauri::AppHandle) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        let minutes = crate::alerts::site::interval_min(&app.state::<Db>());
        let mut last = String::new();
        for _ in 0..20 {
            match assert_schedule(minutes) {
                Ok(()) => return,
                Err(e) => {
                    last = e;
                    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                }
            }
        }
        // The last reason, not just the fact: "not ready yet" every time is a different bug from a JobScheduler refusal.
        crate::logging::warn(
            "background",
            format!("could not re-assert the notification job schedule at startup: {last}"),
        );
    });
}
