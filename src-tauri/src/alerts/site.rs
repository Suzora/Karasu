//! The site-notification summary toast, never a bell row; its kv vocabulary is shared with background.rs's Android job.

use crate::anilist::client::{AniList, ApiError, RATE_LIMITED};
use crate::db::Db;
use crate::i18n::{ActivityEvent, CaptionVerb, Lang, MediaEvent, Msg, SubmissionKind, ThreadEvent};
use crate::titles::TitleLanguage;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const TICK: Duration = Duration::from_secs(60);
const STARTUP_DELAY: Duration = Duration::from_secs(45);

pub const INTERVAL_KEY: &str = "notif_bg_interval_min";
/// The cursor per account; `switch_identity` clears it, since `kv_advance_max` only ever moves it forward.
pub(crate) const SEEN_KEY: &str = "site_notif_seen_id";
pub(crate) const LAST_CHECK_KEY: &str = "site_notif_last_check_ms";

/// Android's JobScheduler floor, one vocabulary on both platforms so the desktop cannot promise a faster cadence.
pub const INTERVAL_MIN: i64 = 15;
pub const INTERVAL_MAX: i64 = 720;

/// `0` = off (the default); anything else clamped to the shared bounds.
pub fn interval_min(db: &Db) -> i64 {
    let raw = db
        .kv_get(INTERVAL_KEY)
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    if raw <= 0 {
        0
    } else {
        raw.clamp(INTERVAL_MIN, INTERVAL_MAX)
    }
}

/// One kv row per person the user blocked in Karasu, valued with their name; a device setting like the airing mutes.
pub(crate) const BLOCK_PREFIX: &str = "user_block:";

/// The people blocked on this device, as `(user id, stored name)` in kv key order.
pub(crate) fn blocks(db: &Db) -> Vec<(i64, String)> {
    db.kv_prefixed(BLOCK_PREFIX)
        .into_iter()
        .filter_map(|(key, name)| Some((key.strip_prefix(BLOCK_PREFIX)?.parse().ok()?, name)))
        .collect()
}

/// How many rows a check looks at to get past a blocked person's; one is enough while nobody is blocked.
const ROWS_PAST_BLOCKED: i64 = 10;

/// `SITE_QUERY`'s variables.
pub(crate) fn site_variables(db: &Db) -> Value {
    json!({ "perPage": if blocks(db).is_empty() { 1 } else { ROWS_PAST_BLOCKED } })
}

/// Takes blocked people's rows out of the answer and out of its unread count, so no notification comes of them.
pub(crate) fn drop_blocked(db: &Db, data: &mut Value) {
    let blocked: Vec<i64> = blocks(db).into_iter().map(|(id, _)| id).collect();
    if blocked.is_empty() {
        return;
    }
    let unread = data.pointer("/Viewer/unreadNotificationCount").and_then(Value::as_i64).unwrap_or(0);
    let Some(rows) = data.pointer_mut("/Page/notifications").and_then(Value::as_array_mut) else {
        return;
    };
    // The newest rows are the unread ones, so a row's place says whether the count holds it.
    let mut place = 0;
    let mut uncounted = 0;
    rows.retain(|row| {
        let theirs = row.pointer("/user/id").and_then(Value::as_i64).is_some_and(|id| blocked.contains(&id));
        uncounted += i64::from(theirs && place < unread);
        place += 1;
        !theirs
    });
    if let Some(count) = data.pointer_mut("/Viewer/unreadNotificationCount") {
        *count = json!(unread - uncounted);
    }
}

/// The check's request, with what the newest row needs to be named; never any text a person wrote, and no reset.
pub(crate) const SITE_QUERY: &str = "
query ($perPage: Int) {
  Viewer { unreadNotificationCount }
  Page(page: 1, perPage: $perPage) {
    notifications(type_in: [
      AIRING, FOLLOWING, ACTIVITY_MENTION, ACTIVITY_REPLY, ACTIVITY_REPLY_SUBSCRIBED,
      ACTIVITY_LIKE, ACTIVITY_REPLY_LIKE, THREAD_COMMENT_MENTION, THREAD_COMMENT_REPLY,
      THREAD_SUBSCRIBED, THREAD_COMMENT_LIKE, THREAD_LIKE, RELATED_MEDIA_ADDITION,
      MEDIA_DATA_CHANGE, MEDIA_MERGE, MEDIA_DELETION, MEDIA_SUBMISSION_UPDATE,
      STAFF_SUBMISSION_UPDATE, CHARACTER_SUBMISSION_UPDATE, FOLLOW_REQUEST, FOLLOW_REQUEST_ACCEPTED
    ]) {
      __typename
      ... on AiringNotification { id episode media { id title { romaji english native } isAdult genres } }
      ... on FollowingNotification { id user { id name } }
      ... on FollowRequestNotification { id user { id name } }
      ... on FollowRequestAcceptedNotification { id user { id name } }
      ... on ActivityMentionNotification { id user { id name } }
      ... on ActivityReplyNotification { id user { id name } activityId activity { __typename } }
      ... on ActivityReplySubscribedNotification { id user { id name } }
      ... on ActivityLikeNotification { id user { id name } activityId activity { __typename } }
      ... on ActivityReplyLikeNotification { id user { id name } }
      ... on ThreadCommentMentionNotification { id user { id name } thread { title } }
      ... on ThreadCommentReplyNotification { id user { id name } thread { title } }
      ... on ThreadCommentSubscribedNotification { id user { id name } thread { title } }
      ... on ThreadCommentLikeNotification { id user { id name } thread { title } }
      ... on ThreadLikeNotification { id user { id name } thread { title } }
      ... on RelatedMediaAdditionNotification { id media { title { romaji english native } isAdult genres } }
      ... on MediaDataChangeNotification { id media { title { romaji english native } isAdult genres } }
      ... on MediaMergeNotification { id media { title { romaji english native } isAdult genres } }
      ... on MediaDeletionNotification { id deletedMediaTitle }
      ... on MediaSubmissionUpdateNotification { id submittedTitle media { title { romaji english native } isAdult genres } }
      ... on StaffSubmissionUpdateNotification { id staff { name { full } } }
      ... on CharacterSubmissionUpdateNotification { id character { name { full } } }
    }
  }
}";

/// The same request with ids alone, for when AniList refuses the detailed one; the toast then counts instead of naming.
pub(crate) const SITE_QUERY_PLAIN: &str = "
query {
  Viewer { unreadNotificationCount }
  Page(page: 1, perPage: 1) {
    notifications(type_in: [
      AIRING, FOLLOWING, ACTIVITY_MENTION, ACTIVITY_REPLY, ACTIVITY_REPLY_SUBSCRIBED,
      ACTIVITY_LIKE, ACTIVITY_REPLY_LIKE, THREAD_COMMENT_MENTION, THREAD_COMMENT_REPLY,
      THREAD_SUBSCRIBED, THREAD_COMMENT_LIKE, THREAD_LIKE, RELATED_MEDIA_ADDITION,
      MEDIA_DATA_CHANGE, MEDIA_MERGE, MEDIA_DELETION, MEDIA_SUBMISSION_UPDATE,
      STAFF_SUBMISSION_UPDATE, CHARACTER_SUBMISSION_UPDATE, FOLLOW_REQUEST, FOLLOW_REQUEST_ACCEPTED
    ]) {
      __typename
      ... on AiringNotification { id }
      ... on FollowingNotification { id }
      ... on FollowRequestNotification { id }
      ... on FollowRequestAcceptedNotification { id }
      ... on ActivityMentionNotification { id }
      ... on ActivityReplyNotification { id }
      ... on ActivityReplySubscribedNotification { id }
      ... on ActivityLikeNotification { id }
      ... on ActivityReplyLikeNotification { id }
      ... on ThreadCommentMentionNotification { id }
      ... on ThreadCommentReplyNotification { id }
      ... on ThreadCommentSubscribedNotification { id }
      ... on ThreadCommentLikeNotification { id }
      ... on ThreadLikeNotification { id }
      ... on RelatedMediaAdditionNotification { id }
      ... on MediaDataChangeNotification { id }
      ... on MediaMergeNotification { id }
      ... on MediaDeletionNotification { id }
      ... on MediaSubmissionUpdateNotification { id }
      ... on StaffSubmissionUpdateNotification { id }
      ... on CharacterSubmissionUpdateNotification { id }
    }
  }
}";

/// The caption's list activity by id, since a nested one's media resolves null; its id, status, progress and title.
pub(crate) const SITE_SUBJECT_QUERY: &str = "
query ($ids: [Int]) {
  Page(page: 1, perPage: 1) {
    activities(id_in: $ids, type_in: [ANIME_LIST, MANGA_LIST]) {
      __typename
      ... on ListActivity { id status progress media { title { romaji english native } isAdult genres } }
    }
  }
}";

/// How long a failed check waits: neither the tick rate nor the whole configured interval.
const RETRY_AFTER_FAILURE_MS: i64 = 5 * 60_000;

pub fn spawn(app: AppHandle) {
    crate::logging::supervise("site", move || {
        let app = app.clone();
        async move {
            crate::schedule::plan("site", STARTUP_DELAY);
            tokio::time::sleep(STARTUP_DELAY).await;
            loop {
                let due = {
                    let db = app.state::<Db>();
                    due_in_ms(interval_min(&db), last_check_ms(&db), crate::alerts::notify::now_ms())
                };
                if due == Some(0) {
                    let _running = crate::schedule::running("site");
                    check(&app).await;
                } else {
                    check(&app).await;
                }
                let db = app.state::<Db>();
                match due_in_ms(interval_min(&db), last_check_ms(&db), crate::alerts::notify::now_ms()) {
                    // The tick decides when it actually asks, so the plan never promises a run sooner than the next tick.
                    Some(ms) => crate::schedule::plan("site", Duration::from_millis(ms as u64).max(TICK)),
                    None => crate::schedule::off("site"),
                }
                tokio::time::sleep(TICK).await;
            }
        }
    });
}

fn last_check_ms(db: &Db) -> i64 {
    db.kv_get(LAST_CHECK_KEY).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0)
}

/// How long until `check` would ask AniList, or none while the setting is off; zero means the next tick asks.
fn due_in_ms(interval_min: i64, last_ms: i64, now_ms: i64) -> Option<i64> {
    (interval_min > 0).then(|| (last_ms + interval_min * 60_000 - now_ms).max(0))
}

async fn check(app: &AppHandle) {
    let db = app.state::<Db>();
    let interval = interval_min(&db);
    if interval == 0 {
        return;
    }
    if due_in_ms(interval, last_check_ms(&db), crate::alerts::notify::now_ms()) != Some(0) {
        return;
    }
    let (Ok(Some(token)), viewer) = crate::commands::credentials(&db) else {
        return;
    };

    let api = app.state::<AniList>();
    let answer = match api.query_from("site", Some(&token), SITE_QUERY, site_variables(&db)).await {
        // Its own source, so "Requests by source" says how often the detailed answer was refused.
        Err(e) if wants_plain(&e) => {
            crate::logging::debug_changed("site", "detail", format!("detailed check refused: {e:?}"));
            api.query_from("sitePlain", Some(&token), SITE_QUERY_PLAIN, json!({})).await
        }
        other => other,
    };
    // The stamp and the cursor below are per account, and one taken from another's answer would silence the new account.
    if crate::commands::viewer_id(&db) != viewer {
        return;
    }
    let mut data = match answer {
        Ok(d) => d,
        Err(e) => {
            // Once per transition, not per tick — the debug_changed lesson.
            crate::logging::debug_changed("site", "check", format!("check failed: {e:?}"));
            // Not a success stamp, yet not left unstamped: an unreachable server must not be polled at the tick rate.
            let interval_ms = interval * 60_000;
            let retry_in = interval_ms.min(RETRY_AFTER_FAILURE_MS);
            let _ = db.kv_set(
                LAST_CHECK_KEY,
                &(crate::alerts::notify::now_ms() - interval_ms + retry_in).to_string(),
            );
            return;
        }
    };
    // Stamped only on success: a failed fetch must not silence the next interval, nor Android's job.
    let _ = db.kv_set(
        LAST_CHECK_KEY,
        &crate::alerts::notify::now_ms().to_string(),
    );

    drop_blocked(&db, &mut data);
    // Only for a row about to be toasted, and a failure costs the caption alone, never the toast or a plain retry.
    if let Some(id) = subject_wanted(&db, &data) {
        match api.query_from("siteSubject", Some(&token), SITE_SUBJECT_QUERY, json!({ "ids": [id] })).await {
            Ok(answer) => attach_subject(&mut data, &answer),
            Err(e) => crate::logging::debug_changed("site", "subject", format!("caption request failed: {e:?}")),
        }
    }

    if crate::commands::viewer_id(&db) != viewer {
        return;
    }
    if let Some((title, body)) = announcement(&db, &data) {
        crate::alerts::notify::notify_toast_text(app, "site", &title, &body, sole_title(&db, &data));
    }
}

/// Whether a refused detailed answer earns the plain one: never when the token, the budget or the connection failed.
pub(crate) fn wants_plain(e: &ApiError) -> bool {
    match e {
        ApiError::Network(_) | ApiError::Auth(_) => false,
        ApiError::Retryable(m) => m != RATE_LIMITED,
        ApiError::Api(_) => true,
    }
}

/// News this connection claimed; a zero unread count means it was read in the bell, so the toast stays quiet.
pub(crate) fn should_announce(seen: Option<i64>, newest: i64, unread: i64, advanced: bool) -> bool {
    // A first fetch ever only writes the baseline.
    matches!(seen, Some(s) if newest > s && unread > 0 && advanced)
}

/// The list activity a due like or reply is captioned with, for the subject request; reads the cursor, never moves it.
pub(crate) fn subject_wanted(db: &Db, data: &Value) -> Option<i64> {
    let newest = data.pointer("/Page/notifications/0")?;
    let kind = newest.get("__typename").and_then(Value::as_str)?;
    if kind != "ActivityLikeNotification" && kind != "ActivityReplyNotification" {
        return None;
    }
    // The nested typename does resolve, and a post or private mail has no caption to ask for.
    if newest.pointer("/activity/__typename").and_then(Value::as_str) != Some("ListActivity") {
        return None;
    }
    // A plain answer names nobody, so `describe` would count instead and the caption would go unread.
    newest.pointer("/user/name").and_then(Value::as_str).filter(|n| !n.trim().is_empty())?;
    let activity = newest.get("activityId").and_then(Value::as_i64)?;
    let id = newest.get("id").and_then(Value::as_i64)?;
    let unread = data.pointer("/Viewer/unreadNotificationCount").and_then(Value::as_i64).unwrap_or(0);
    let seen = db.kv_get(SEEN_KEY).and_then(|s| s.parse::<i64>().ok());
    should_announce(seen, id, unread, seen.is_some_and(|s| id > s)).then_some(activity)
}

/// Puts the subject request's list activity on the newest row, where `describe` reads it, when it is that row's own.
pub(crate) fn attach_subject(data: &mut Value, answer: &Value) {
    let Some(activity) = answer.pointer("/Page/activities/0") else {
        return;
    };
    let Some(newest) = data.pointer_mut("/Page/notifications/0").and_then(Value::as_object_mut) else {
        return;
    };
    let own = activity.get("id").and_then(Value::as_i64).is_some_and(|id| newest.get("activityId").and_then(Value::as_i64) == Some(id));
    if own {
        newest.insert("activity".into(), activity.clone());
    }
}

/// Whether the airing watcher already toasted this episode, so the summary counts it rather than naming it twice.
pub(crate) fn airing_toasted(db: &Db, newest: &Value) -> bool {
    if newest.get("__typename").and_then(Value::as_str) != Some("AiringNotification") {
        return false;
    }
    let (Some(media), Some(episode)) = (
        newest.pointer("/media/id").and_then(Value::as_i64),
        newest.get("episode").and_then(Value::as_i64),
    ) else {
        return false;
    };
    db.kv_get(&format!("aired:{media}:{episode}")).is_some()
}

/// Whether the newest row is an episode of a title the user muted, so the summary counts it rather than naming it.
pub(crate) fn airing_muted(db: &Db, newest: &Value) -> bool {
    newest.get("__typename").and_then(Value::as_str) == Some("AiringNotification")
        && newest
            .pointer("/media/id")
            .and_then(Value::as_i64)
            .is_some_and(|id| crate::alerts::airing::is_muted(db, id))
}

/// AniList's status words as a verb, the closed set `lib/activity`'s `VERBS` also maps; anything else names no caption.
fn caption_verb(status: &str) -> Option<CaptionVerb> {
    Some(match status.trim().to_ascii_lowercase().as_str() {
        "watched episode" => CaptionVerb::WatchedEpisode,
        "rewatched episode" => CaptionVerb::RewatchedEpisode,
        "read chapter" => CaptionVerb::ReadChapter,
        "reread chapter" | "re-read chapter" => CaptionVerb::RereadChapter,
        "completed" => CaptionVerb::Completed,
        "plans to watch" => CaptionVerb::PlansToWatch,
        "plans to read" => CaptionVerb::PlansToRead,
        "dropped" => CaptionVerb::Dropped,
        "paused" => CaptionVerb::Paused,
        _ => return None,
    })
}

/// The verbs whose sentence carries a number.
fn counts(verb: CaptionVerb) -> bool {
    matches!(
        verb,
        CaptionVerb::WatchedEpisode
            | CaptionVerb::RewatchedEpisode
            | CaptionVerb::ReadChapter
            | CaptionVerb::RereadChapter
    )
}

/// `"12"` or `"162 - 170"` as `lib/activity`'s `formatProgress` writes it; a reversed or equal range is one number.
fn progress_text(progress: &str) -> Option<String> {
    let mut parts = progress.split('-').map(str::trim);
    let from = parts.next()?.parse::<u32>().ok()?;
    let to = match parts.next() {
        Some(t) => Some(t.parse::<u32>().ok()?),
        None => None,
    };
    if parts.next().is_some() {
        return None;
    }
    Some(match to {
        Some(to) if to > from => format!("{from}\u{2013}{to}"),
        _ => from.to_string(),
    })
}

/// What one notification may name and how; a lock screen cannot blur, so the blur setting hides explicit titles too.
struct Wording<'a> {
    lang: Lang,
    titles: TitleLanguage,
    level: &'a str,
    hide_adult: bool,
}

impl Wording<'_> {
    fn text(&self, msg: Msg<'_>) -> String {
        crate::i18n::text(self.lang, msg)
    }

    /// A title the filter lets through, in the title language, or nothing.
    fn title(&self, media: Option<&Value>) -> Option<String> {
        let media = media.filter(|m| m.is_object())?;
        if crate::commands::media_blocked(media, self.level) {
            return None;
        }
        if self.hide_adult && media.get("isAdult").and_then(Value::as_bool) == Some(true) {
            return None;
        }
        crate::titles::pick_json(self.titles, media.get("title"))
    }

    /// A bare title with nothing to check it against, named only when neither the filter nor the blur is on.
    fn unchecked(&self, title: Option<&str>) -> Option<String> {
        let title = title.map(str::trim).filter(|t| !t.is_empty())?;
        (self.level == "off" && !self.hide_adult).then(|| title.to_string())
    }

    /// The viewer's own list activity as a caption, when the subject request found one Karasu can word and may name.
    fn caption(&self, activity: Option<&Value>) -> Option<String> {
        let activity = activity?;
        if activity.get("__typename").and_then(Value::as_str) != Some("ListActivity") {
            return None;
        }
        let title = self.title(activity.get("media"))?;
        let verb = caption_verb(activity.get("status").and_then(Value::as_str)?)?;
        let progress = activity.get("progress").and_then(Value::as_str).and_then(progress_text);
        if counts(verb) && progress.is_none() {
            return None;
        }
        Some(self.text(Msg::ActivityCaption {
            verb,
            progress: progress.as_deref().unwrap_or(""),
            title: &title,
        }))
    }
}

/// The newest notification as one sentence, or nothing where it would name a hidden title, nobody, or someone's words.
pub(crate) fn describe(
    lang: Lang,
    titles: TitleLanguage,
    level: &str,
    hide_adult: bool,
    newest: &Value,
) -> Option<String> {
    let w = Wording { lang, titles, level, hide_adult };
    let text_at = |path: &str| {
        newest
            .pointer(path)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };
    let actor = text_at("/user/name");
    let thread = text_at("/thread/title");
    let activity = |event: ActivityEvent| {
        let sentence = w.text(Msg::SiteActivity { event, actor: actor? });
        // Only a like or a reply is about the viewer's own activity, which is what a caption without an owner says.
        let caption = matches!(event, ActivityEvent::Like | ActivityEvent::Reply)
            .then(|| w.caption(newest.get("activity")))
            .flatten();
        Some(match caption {
            Some(subject) => w.text(Msg::SiteNotifSubject { sentence: &sentence, subject: &subject }),
            None => sentence,
        })
    };
    let in_thread = |event: ThreadEvent| Some(w.text(Msg::SiteThread { event, actor: actor?, thread: thread? }));
    let media = |event: MediaEvent| {
        let title = w.title(newest.get("media"))?;
        Some(w.text(Msg::SiteMedia { event, title: &title }))
    };
    let submission = |kind: SubmissionKind, name: Option<String>| {
        Some(w.text(Msg::SiteSubmission { kind, name: &name? }))
    };

    match newest.get("__typename").and_then(Value::as_str)? {
        "AiringNotification" => {
            let episode = newest.get("episode").and_then(Value::as_i64)?;
            let title = w.title(newest.get("media"))?;
            Some(w.text(Msg::SiteAiring { title: &title, episode }))
        }
        "FollowingNotification" => Some(w.text(Msg::SiteFollowing { actor: actor? })),
        "FollowRequestNotification" => Some(w.text(Msg::SiteFollowRequest { actor: actor? })),
        "FollowRequestAcceptedNotification" => Some(w.text(Msg::SiteFollowRequestAccepted { actor: actor? })),
        "ActivityMentionNotification" => activity(ActivityEvent::Mention),
        "ActivityReplyNotification" => activity(ActivityEvent::Reply),
        "ActivityReplySubscribedNotification" => activity(ActivityEvent::ReplySubscribed),
        "ActivityLikeNotification" => activity(ActivityEvent::Like),
        "ActivityReplyLikeNotification" => activity(ActivityEvent::ReplyLike),
        "ThreadCommentMentionNotification" => in_thread(ThreadEvent::Mention),
        "ThreadCommentReplyNotification" => in_thread(ThreadEvent::Reply),
        "ThreadCommentSubscribedNotification" => in_thread(ThreadEvent::Subscribed),
        "ThreadCommentLikeNotification" => in_thread(ThreadEvent::CommentLike),
        "ThreadLikeNotification" => in_thread(ThreadEvent::ThreadLike),
        "RelatedMediaAdditionNotification" => media(MediaEvent::RelatedAdded),
        "MediaDataChangeNotification" => media(MediaEvent::DataChange),
        "MediaMergeNotification" => media(MediaEvent::Merge),
        // A deleted title has no flags left to check, so it is named only where nothing would be hidden.
        "MediaDeletionNotification" => {
            let title = w.unchecked(text_at("/deletedMediaTitle"))?;
            Some(w.text(Msg::SiteMedia { event: MediaEvent::Deletion, title: &title }))
        }
        "MediaSubmissionUpdateNotification" => {
            let name = match newest.get("media").filter(|m| m.is_object()) {
                Some(m) => w.title(Some(m)),
                None => w.unchecked(text_at("/submittedTitle")),
            };
            submission(SubmissionKind::Media, name)
        }
        "StaffSubmissionUpdateNotification" => {
            submission(SubmissionKind::Staff, text_at("/staff/name/full").map(str::to_string))
        }
        "CharacterSubmissionUpdateNotification" => {
            submission(SubmissionKind::Character, text_at("/character/name/full").map(str::to_string))
        }
        _ => None,
    }
}

/// What a successful check announces, as a rendered title and body, or nothing; the cursor moves either way.
pub(crate) fn announcement(db: &Db, data: &Value) -> Option<(String, String)> {
    let unread = data
        .pointer("/Viewer/unreadNotificationCount")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let newest = data.pointer("/Page/notifications/0")?;
    let id = newest.get("id").and_then(Value::as_i64)?;
    let seen = db.kv_get(SEEN_KEY).and_then(|s| s.parse::<i64>().ok());
    let advanced = db.kv_advance_max(SEEN_KEY, id);
    if !should_announce(seen, id, unread, advanced) {
        return None;
    }

    let lang = crate::i18n::lang(db);
    let sentence = if airing_toasted(db, newest) || airing_muted(db, newest) {
        None
    } else {
        describe(
            lang,
            crate::titles::title_language(db),
            &crate::commands::read_content_filter(db),
            crate::commands::read_blur_adult(db),
            newest,
        )
    };
    let body = match sentence {
        Some(sentence) if unread > 1 => {
            crate::i18n::text(lang, Msg::SiteNotifNews { sentence: &sentence, more: unread - 1 })
        }
        Some(sentence) => sentence,
        None => crate::i18n::text(lang, Msg::SiteNotifBody { count: unread }),
    };
    Some((crate::i18n::text(lang, Msg::SiteNotifTitle), body))
}

/// The title the newest row is about, when it is the only news and the sentence names it.
fn sole_media<'a>(db: &Db, data: &'a Value) -> Option<&'a Value> {
    let newest = data.pointer("/Page/notifications/0")?;
    let alone = data.pointer("/Viewer/unreadNotificationCount").and_then(Value::as_i64) == Some(1);
    if !alone || airing_toasted(db, newest) || airing_muted(db, newest) {
        return None;
    }
    // A hidden title is counted instead of named, and a button or a click would give it away.
    let media = newest.get("media")?;
    if crate::commands::media_blocked(media, &crate::commands::read_content_filter(db))
        || (crate::commands::read_blur_adult(db) && media["isAdult"].as_bool() == Some(true))
    {
        return None;
    }
    Some(media)
}

/// What a click on the notification opens; none leads to the list of them.
fn sole_title(db: &Db, data: &Value) -> Option<i64> {
    sole_media(db, data)?["id"].as_i64()
}

/// The newest row's episode when it is the only news and the next one on the list, so the notification can mark it.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn sole_episode(db: &Db, data: &Value) -> Option<Value> {
    let newest = data.pointer("/Page/notifications/0")?;
    if newest["__typename"] != "AiringNotification" {
        return None;
    }
    let media = sole_media(db, data)?;
    crate::step::notice(db, media["id"].as_i64()?, newest["episode"].as_i64()?)
}

/// What Android's job does with one raw answer, which reaches it without the client's classification.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum JobVerdict {
    Answer,
    /// Ask once more with `SITE_QUERY_PLAIN`.
    Plain,
    /// The token or the budget failed; a second request would fail the same way.
    Stop,
}

/// `JobVerdict` for one status and body, mirroring `wants_plain` for a job that never sees an `ApiError`.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn job_verdict(status: u16, body: &Value) -> JobVerdict {
    if status == 401 || status == 429 {
        return JobVerdict::Stop;
    }
    let messages = body
        .get("errors")
        .and_then(Value::as_array)
        .map(|errors| {
            errors
                .iter()
                .filter_map(|e| e.get("message").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("; ")
                .to_ascii_lowercase()
        })
        .unwrap_or_default();
    // The client's own reading of a dead token: "invalid token", or the bare word, which a job cannot probe.
    if messages.contains("invalid token") || crate::anilist::client::bare_refusal(&messages) {
        return JobVerdict::Stop;
    }
    let answered = (200..300).contains(&status)
        && body.get("errors").is_none()
        && body.get("data").is_some_and(|d| !d.is_null());
    if answered {
        JobVerdict::Answer
    } else {
        JobVerdict::Plain
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The due time the sync panel shows is the very rule `check` gates on.
    #[test]
    fn the_check_is_due_once_the_interval_has_passed_and_never_while_off() {
        assert_eq!(due_in_ms(0, 0, 10_000_000), None);
        assert_eq!(due_in_ms(15, 1_000_000, 1_000_000), Some(900_000));
        assert_eq!(due_in_ms(15, 1_000_000, 1_000_000 + 899_999), Some(1));
        assert_eq!(due_in_ms(15, 1_000_000, 1_000_000 + 900_000), Some(0));
        assert_eq!(due_in_ms(15, 0, 5_000_000), Some(0));
    }

    /// A background pass must never mark the user's site feed seen.
    #[test]
    fn the_query_never_resets_the_unread_count() {
        for query in [SITE_QUERY, SITE_QUERY_PLAIN, SITE_SUBJECT_QUERY] {
            assert!(!query.contains("resetNotificationCount"));
        }
    }

    /// Private mail stays excluded, the same way it is everywhere else.
    #[test]
    fn message_notifications_are_absent_twice_over() {
        for query in [SITE_QUERY, SITE_QUERY_PLAIN, SITE_SUBJECT_QUERY] {
            assert!(!query.contains("ACTIVITY_MESSAGE"));
            assert!(!query.contains("ActivityMessageNotification"));
            assert!(!query.contains("MessageActivity"));
            assert!(!query.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').any(|w| w == "MESSAGE"));
        }
    }

    /// Nested under a notification an activity's media resolves null, so the title comes by id and never from there.
    #[test]
    fn a_caption_comes_by_id_and_list_activities_alone() {
        assert!(SITE_QUERY.contains("ActivityLikeNotification { id user { id name } activityId activity { __typename } }"));
        assert!(SITE_QUERY.contains("ActivityReplyNotification { id user { id name } activityId activity { __typename } }"));
        // The nested activity is asked for its typename and nothing else, so no media can be read where it resolves null.
        assert_eq!(SITE_QUERY.matches("activity {").count(), SITE_QUERY.matches("activity { __typename }").count());
        assert!(!SITE_QUERY_PLAIN.contains("activityId"));
        assert!(SITE_SUBJECT_QUERY.contains("activities(id_in: $ids, type_in: [ANIME_LIST, MANGA_LIST])"));
        assert!(SITE_SUBJECT_QUERY.contains(
            "... on ListActivity { id status progress media { title { romaji english native } isAdult genres } }"
        ));
    }

    /// A lock screen shows the toast to anyone, so no post, comment or reason is asked for; a thread's title is its name.
    #[test]
    fn no_query_asks_for_a_post_a_comment_or_anilists_own_sentences() {
        for query in [SITE_QUERY, SITE_QUERY_PLAIN, SITE_SUBJECT_QUERY] {
            for field in ["text", "comment", "context", "reason", "TextActivity", "childComments"] {
                let word = query
                    .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                    .any(|w| w == field);
                assert!(!word, "{field} in a site query");
            }
        }
    }

    fn mem() -> Db {
        crate::db::tests::mem_db()
    }

    fn en(newest: Value) -> Option<String> {
        describe(Lang::En, TitleLanguage::English, "off", false, &newest)
    }

    fn frieren(adult: bool) -> Value {
        json!({
            "id": 42,
            "title": { "romaji": "Sousou no Frieren", "english": "Frieren", "native": "葬送のフリーレン" },
            "isAdult": adult,
            "genres": ["Adventure"],
        })
    }

    /// A like as `describe` sees it once `attach_subject` has put the fetched activity on it.
    fn liked(status: &str, progress: Option<&str>, media: Value) -> Value {
        json!({
            "__typename": "ActivityLikeNotification",
            "id": 9,
            "user": { "name": "Mikan" },
            "activityId": 300,
            "activity": { "__typename": "ListActivity", "id": 300, "status": status, "progress": progress, "media": media },
        })
    }

    /// The subject request's answer for activity `id`.
    fn subject(id: i64, status: &str, media: Value) -> Value {
        json!({ "Page": { "activities": [{ "__typename": "ListActivity", "id": id, "status": status, "progress": null, "media": media }] } })
    }

    #[test]
    fn a_like_on_an_own_list_activity_names_it() {
        assert_eq!(
            en(liked("watched episode", Some("1 - 3"), frieren(false))).as_deref(),
            Some("Mikan liked your activity: Watched episode 1\u{2013}3 of Frieren"),
        );
        let de = describe(Lang::De, TitleLanguage::Native, "off", false, &liked("completed", None, frieren(false))).unwrap();
        // The German wording is pinned by the i18n snapshot; this checks the language and the title language reach it.
        assert!(de.starts_with("Mikan ") && de.ends_with(": 葬送のフリーレン abgeschlossen"), "{de}");
    }

    /// An unknown status, or a counting verb without its number, leaves the sentence without a caption.
    #[test]
    fn a_status_it_cannot_word_drops_only_the_caption() {
        assert_eq!(en(liked("binged", None, frieren(false))).as_deref(), Some("Mikan liked your activity"));
        assert_eq!(en(liked("watched episode", None, frieren(false))).as_deref(), Some("Mikan liked your activity"));
        let text = json!({ "__typename": "ActivityLikeNotification", "id": 9, "user": { "name": "Mikan" }, "activity": { "__typename": "TextActivity" } });
        assert_eq!(en(text).as_deref(), Some("Mikan liked your activity"));
    }

    /// The shape AniList answers a nested activity with: its status, and neither its media nor its owner.
    #[test]
    fn an_activity_nested_as_anilist_sends_it_drops_only_the_caption() {
        let nested = json!({
            "__typename": "ActivityLikeNotification",
            "id": 9,
            "user": { "name": "Mikan" },
            "activity": { "__typename": "ListActivity", "id": 300, "status": "completed", "progress": null, "user": null, "media": null },
        });
        assert_eq!(en(nested).as_deref(), Some("Mikan liked your activity"));
    }

    /// The filter hides a title everywhere, and with the blur on an explicit one too, since a lock screen cannot blur.
    #[test]
    fn a_hidden_or_explicit_title_is_never_named() {
        let like = liked("completed", None, frieren(true));
        assert_eq!(describe(Lang::En, TitleLanguage::English, "moderate", false, &like).as_deref(), Some("Mikan liked your activity"));
        assert_eq!(describe(Lang::En, TitleLanguage::English, "off", true, &like).as_deref(), Some("Mikan liked your activity"));
        assert_eq!(
            describe(Lang::En, TitleLanguage::English, "off", false, &like).as_deref(),
            Some("Mikan liked your activity: Completed Frieren"),
        );
        let airing = json!({ "__typename": "AiringNotification", "id": 1, "episode": 5, "media": frieren(true) });
        assert_eq!(describe(Lang::En, TitleLanguage::English, "off", true, &airing), None);
        assert_eq!(describe(Lang::En, TitleLanguage::English, "strict", false, &airing), None);
        let deleted = json!({ "__typename": "MediaDeletionNotification", "id": 2, "deletedMediaTitle": "Gone" });
        assert_eq!(describe(Lang::En, TitleLanguage::English, "strict", true, &deleted), None);
        assert_eq!(en(deleted).as_deref(), Some("Gone was removed from AniList"));
    }

    /// Only a like or a reply is on the viewer's own activity; elsewhere a caption with nobody in front would mislead.
    #[test]
    fn someone_elses_activity_gets_no_caption() {
        for typename in ["ActivityReplySubscribedNotification", "ActivityReplyLikeNotification", "ActivityMentionNotification"] {
            let mut n = liked("completed", None, frieren(false));
            n["__typename"] = json!(typename);
            assert!(!en(n).unwrap().contains("Frieren"), "{typename}");
        }
    }

    #[test]
    fn a_follow_request_and_its_acceptance_name_the_person() {
        let asked = en(json!({ "__typename": "FollowRequestNotification", "id": 6, "user": { "name": "Hoshi" } }));
        assert_eq!(asked.as_deref(), Some("Hoshi asked to follow you"));
        let accepted = en(json!({ "__typename": "FollowRequestAcceptedNotification", "id": 7, "user": { "name": "Hoshi" } }));
        assert_eq!(accepted.as_deref(), Some("Hoshi accepted your follow request"));
        assert_eq!(en(json!({ "__typename": "FollowRequestNotification", "id": 8, "user": null })), None);
    }

    #[test]
    fn rows_without_their_person_or_their_thread_name_nothing() {
        assert_eq!(en(json!({ "__typename": "FollowingNotification", "id": 3, "user": null })), None);
        assert_eq!(en(json!({ "__typename": "ThreadLikeNotification", "id": 4, "user": { "name": "Hoshi" } })), None);
        assert_eq!(en(json!({ "__typename": "SomethingNew", "id": 5 })), None);
        assert_eq!(
            en(json!({ "__typename": "ThreadCommentReplyNotification", "id": 6, "user": { "name": "Hoshi" }, "thread": { "title": "Weekly talk" } })).as_deref(),
            Some("Hoshi replied to your comment in \u{201c}Weekly talk\u{201d}"),
        );
    }

    #[test]
    fn progress_reads_the_way_the_feed_writes_it() {
        assert_eq!(progress_text("12").as_deref(), Some("12"));
        assert_eq!(progress_text(" 162 - 170 ").as_deref(), Some("162\u{2013}170"));
        assert_eq!(progress_text("5 - 5").as_deref(), Some("5"));
        assert_eq!(progress_text("7 - 3").as_deref(), Some("7"));
        assert_eq!(progress_text("soon"), None);
        assert_eq!(progress_text("1 - 2 - 3"), None);
    }

    #[test]
    fn a_first_check_only_writes_the_baseline() {
        assert!(!should_announce(None, 10, 3, true));
        assert!(should_announce(Some(9), 10, 3, true));
        assert!(!should_announce(Some(10), 10, 3, false));
        assert!(!should_announce(Some(9), 10, 0, true));
        assert!(!should_announce(Some(9), 10, 3, false));
    }

    fn answer(newest: Value, unread: i64) -> Value {
        json!({ "Viewer": { "unreadNotificationCount": unread }, "Page": { "notifications": [newest] } })
    }

    #[test]
    fn the_toast_names_the_newest_and_counts_the_rest() {
        let db = mem();
        db.kv_set("content_filter", "off").unwrap();
        db.kv_set("blur_adult", "0").unwrap();
        assert_eq!(announcement(&db, &answer(liked("completed", None, frieren(false)), 3)), None);
        let mut like = liked("completed", None, frieren(false));
        like["id"] = json!(10);
        let (title, body) = announcement(&db, &answer(like, 3)).unwrap();
        assert_eq!(title, "AniList notifications");
        assert_eq!(body, "Mikan liked your activity: Completed Frieren (+2 more)");
        let mut alone = liked("completed", None, frieren(false));
        alone["id"] = json!(11);
        assert_eq!(announcement(&db, &answer(alone, 1)).unwrap().1, "Mikan liked your activity: Completed Frieren");
    }

    /// The airing watcher's own toast already named the episode, and a plain answer has nothing to name it with.
    #[test]
    fn an_episode_already_toasted_or_a_plain_answer_is_counted_instead() {
        let db = mem();
        db.kv_set(SEEN_KEY, "1").unwrap();
        db.kv_set("content_filter", "off").unwrap();
        let airing = json!({ "__typename": "AiringNotification", "id": 20, "episode": 5, "media": frieren(false) });
        db.kv_set("aired:42:5", "1").unwrap();
        assert_eq!(announcement(&db, &answer(airing, 2)).unwrap().1, "2 unread notifications are waiting.");
        let plain = json!({ "__typename": "AiringNotification", "id": 21 });
        assert_eq!(announcement(&db, &answer(plain, 1)).unwrap().1, "1 unread notification is waiting.");
    }

    /// A muted title is never named, not even as the only unread row; the count still says something arrived.
    #[test]
    fn only_a_single_next_episode_can_be_marked_from_the_notification() {
        let db = mem();
        db.kv_set("anilist_viewer", "{\"id\":1}").unwrap();
        let entry = json!({ "progress": 4, "status": "CURRENT", "media": { "id": 42, "episodes": 12 } });
        db.cache_list(1, "ANIME", &json!([{ "isCustomList": false, "entries": [entry] }]).to_string()).unwrap();
        let aired = |episode: i64, adult: bool| {
            json!({ "__typename": "AiringNotification", "id": 1, "episode": episode, "media": { "id": 42, "isAdult": adult, "genres": [] } })
        };
        assert_eq!(sole_episode(&db, &answer(aired(5, false), 1)).unwrap()["unit"], 5);
        assert!(sole_episode(&db, &answer(aired(5, false), 2)).is_none());
        assert!(sole_episode(&db, &answer(aired(6, false), 1)).is_none());
        assert!(sole_episode(&db, &answer(aired(5, true), 1)).is_none());
        db.kv_set("airing_mute:42", "Frieren").unwrap();
        assert!(sole_episode(&db, &answer(aired(5, false), 1)).is_none());
    }

    /// A click may open only what the sentence names: one row of news, about a title that is not hidden.
    #[test]
    fn a_click_opens_the_title_only_when_the_notification_names_it() {
        let db = mem();
        let related = |adult: bool| {
            json!({ "__typename": "RelatedMediaAdditionNotification", "id": 1, "media": { "id": 42, "isAdult": adult, "genres": [] } })
        };
        assert_eq!(sole_title(&db, &answer(related(false), 1)), Some(42));
        assert_eq!(sole_title(&db, &answer(related(false), 2)), None);
        assert_eq!(sole_title(&db, &answer(related(true), 1)), None);
        assert_eq!(sole_title(&db, &answer(json!({ "__typename": "FollowingNotification", "id": 1 }), 1)), None);
    }

    #[test]
    fn a_muted_episode_is_counted_instead() {
        let db = mem();
        db.kv_set(SEEN_KEY, "1").unwrap();
        db.kv_set("content_filter", "off").unwrap();
        db.kv_set("airing_mute:42", "Frieren").unwrap();
        let airing = json!({ "__typename": "AiringNotification", "id": 30, "episode": 5, "media": frieren(false) });
        assert_eq!(announcement(&db, &answer(airing, 1)).unwrap().1, "1 unread notification is waiting.");
        db.kv_set("airing_notify", "0").unwrap();
        let off = json!({ "__typename": "AiringNotification", "id": 31, "episode": 6, "media": frieren(false) });
        assert!(announcement(&db, &answer(off, 1)).unwrap().1.contains("Frieren"), "inert with the switch off");
        db.kv_delete("airing_notify");
        db.kv_delete("airing_mute:42");
        let next = json!({ "__typename": "AiringNotification", "id": 32, "episode": 7, "media": frieren(false) });
        assert!(announcement(&db, &answer(next, 1)).unwrap().1.contains("Frieren"));
    }

    /// A row by a person, as `SITE_QUERY` answers it.
    fn follow(id: i64, user: i64, name: &str) -> Value {
        json!({ "__typename": "FollowingNotification", "id": id, "user": { "id": user, "name": name } })
    }

    #[test]
    fn a_blocked_person_never_makes_a_notification() {
        let db = mem();
        db.kv_set(SEEN_KEY, "1").unwrap();
        db.kv_set("user_block:7", "Mikan").unwrap();
        let mut data = answer(follow(30, 7, "Mikan"), 1);
        drop_blocked(&db, &mut data);
        assert_eq!(announcement(&db, &data), None);
        db.kv_delete("user_block:7");
        let mut data = answer(follow(30, 7, "Mikan"), 1);
        drop_blocked(&db, &mut data);
        assert!(announcement(&db, &data).unwrap().1.contains("Mikan"));
    }

    /// Someone else's news under a blocked person's row is still announced, and the count leaves the blocked rows out.
    #[test]
    fn news_beneath_a_blocked_persons_row_is_still_announced() {
        let db = mem();
        db.kv_set(SEEN_KEY, "1").unwrap();
        db.kv_set("user_block:7", "Mikan").unwrap();
        let mut data = json!({
            "Viewer": { "unreadNotificationCount": 2 },
            "Page": { "notifications": [follow(30, 7, "Mikan"), follow(29, 8, "Hoshi"), follow(28, 7, "Mikan")] },
        });
        drop_blocked(&db, &mut data);
        assert_eq!(data["Viewer"]["unreadNotificationCount"], 1, "the read row was never counted");
        let body = announcement(&db, &data).unwrap().1;
        assert!(body.contains("Hoshi") && !body.contains("Mikan"), "{body}");
    }

    #[test]
    fn a_check_asks_for_more_than_one_row_only_while_someone_is_blocked() {
        let db = mem();
        assert_eq!(site_variables(&db), json!({ "perPage": 1 }));
        db.kv_set("user_block:oops", "Broken").unwrap();
        assert_eq!(site_variables(&db), json!({ "perPage": 1 }));
        db.kv_set("user_block:7", "Mikan").unwrap();
        assert_eq!(site_variables(&db), json!({ "perPage": 10 }));
    }

    /// A like as `SITE_QUERY` answers it: the id of its list activity and that activity's typename alone.
    fn bare_like(id: i64) -> Value {
        json!({
            "__typename": "ActivityLikeNotification",
            "id": id,
            "user": { "name": "Mikan" },
            "activityId": 300,
            "activity": { "__typename": "ListActivity" },
        })
    }

    /// The subject request is spent only on a row the toast will name, and asking never moves the cursor.
    #[test]
    fn only_a_due_like_or_reply_asks_for_its_activity() {
        let db = mem();
        assert_eq!(subject_wanted(&db, &answer(bare_like(10), 2)), None, "a first check only writes the baseline");
        db.kv_set(SEEN_KEY, "9").unwrap();
        assert_eq!(subject_wanted(&db, &answer(bare_like(10), 2)), Some(300));
        let mut reply = bare_like(10);
        reply["__typename"] = json!("ActivityReplyNotification");
        assert_eq!(subject_wanted(&db, &answer(reply, 2)), Some(300));
        assert_eq!(db.kv_get(SEEN_KEY).as_deref(), Some("9"), "the cursor is announcement's to move");
        assert_eq!(subject_wanted(&db, &answer(bare_like(9), 2)), None, "already seen");
        assert_eq!(subject_wanted(&db, &answer(bare_like(10), 0)), None, "read in the bell");
        for typename in ["ActivityReplySubscribedNotification", "ActivityReplyLikeNotification", "ActivityMentionNotification"] {
            let mut n = bare_like(10);
            n["__typename"] = json!(typename);
            assert_eq!(subject_wanted(&db, &answer(n, 2)), None, "{typename}");
        }
        let plain = json!({ "__typename": "ActivityLikeNotification", "id": 10 });
        assert_eq!(subject_wanted(&db, &answer(plain, 2)), None, "a plain answer names nobody");
        for typename in [json!("TextActivity"), json!("MessageActivity"), Value::Null] {
            let mut n = bare_like(10);
            n["activity"]["__typename"] = typename.clone();
            assert_eq!(subject_wanted(&db, &answer(n, 2)), None, "{typename}");
        }
        let mut gone = bare_like(10);
        gone["activity"] = Value::Null;
        assert_eq!(subject_wanted(&db, &answer(gone, 2)), None, "a deleted activity");
        let mut no_activity = bare_like(10);
        no_activity.as_object_mut().unwrap().remove("activityId");
        assert_eq!(subject_wanted(&db, &answer(no_activity, 2)), None);
    }

    #[test]
    fn the_fetched_activity_captions_its_own_row_and_no_other() {
        let db = mem();
        db.kv_set(SEEN_KEY, "9").unwrap();
        db.kv_set("content_filter", "off").unwrap();
        db.kv_set("blur_adult", "0").unwrap();
        let mut data = answer(bare_like(10), 1);
        attach_subject(&mut data, &subject(301, "completed", frieren(false)));
        attach_subject(&mut data, &json!({ "Page": { "activities": [] } }));
        let bare = json!({ "__typename": "ListActivity" });
        assert_eq!(data.pointer("/Page/notifications/0/activity"), Some(&bare), "another activity, or none, attaches nothing");
        attach_subject(&mut data, &subject(300, "completed", frieren(false)));
        assert_eq!(announcement(&db, &data).unwrap().1, "Mikan liked your activity: Completed Frieren");
    }

    #[test]
    fn only_a_refusal_that_another_request_could_outlive_earns_the_plain_one() {
        assert!(wants_plain(&ApiError::Api("Not Found.".into())));
        assert!(wants_plain(&ApiError::Retryable("AniList answered 500".into())));
        assert!(!wants_plain(&ApiError::Retryable(RATE_LIMITED.into())));
        assert!(!wants_plain(&ApiError::Auth("Invalid token".into())));
        assert!(!wants_plain(&ApiError::Network("refused".into())));
    }

    #[test]
    fn the_jobs_raw_answers_are_read_the_same_way() {
        let ok = json!({ "data": { "Viewer": {} } });
        assert_eq!(job_verdict(200, &ok), JobVerdict::Answer);
        assert_eq!(job_verdict(401, &Value::Null), JobVerdict::Stop);
        assert_eq!(job_verdict(429, &Value::Null), JobVerdict::Stop);
        assert_eq!(job_verdict(400, &json!({ "errors": [{ "message": "Invalid token" }] })), JobVerdict::Stop);
        assert_eq!(job_verdict(200, &json!({ "errors": [{ "message": "Unauthorized." }], "data": null })), JobVerdict::Stop);
        assert_eq!(job_verdict(400, &json!({ "errors": [{ "message": "Unauthorised" }], "data": null })), JobVerdict::Stop);
        assert_eq!(job_verdict(404, &json!({ "errors": [{ "message": "Not Found." }], "data": null })), JobVerdict::Plain);
        assert_eq!(job_verdict(500, &Value::Null), JobVerdict::Plain);
        assert_eq!(job_verdict(200, &json!({ "data": null })), JobVerdict::Plain);
        assert_eq!(job_verdict(200, &json!({ "data": { "Page": { "activities": [] } } })), JobVerdict::Answer);
    }
}
