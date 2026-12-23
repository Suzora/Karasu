//! One episode or chapter written from outside the app, by a widget's button or a notification's, and taken back again.
// Only Android calls the entry points; the decisions compile and are tested everywhere.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use std::time::Duration;

use serde_json::{json, Value};

use crate::anilist::client::AniList;
use crate::commands::{Account, Drained};
use crate::db::Db;
use crate::i18n::{self, Lang};

/// The last step written from outside, kept so it can be taken back and shown for a moment.
pub(crate) const DONE_KEY: &str = "step_done";
/// How long a widget offers Undo in the button's place; a later press still works, since only the drawing expires.
const SHOWN_MS: i64 = 15_000;
/// Android ends a broadcast after ten seconds, so the question and the save share less than that.
const ASK_FOR: Duration = Duration::from_secs(3);
const SAVE_FOR: Duration = Duration::from_secs(5);

/// The episode or chapter after an entry's progress, and from when it can be marked; zero is already.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(crate) struct Step {
    pub unit: i64,
    pub from_ms: i64,
}

/// The progress a new unit is judged against: a rewatch still standing at the title's end counts from the start again.
pub(crate) fn counted(progress: i64, total: Option<i64>, status: &str) -> i64 {
    let starts_over = status == "REPEATING" && total.is_some_and(|t| t > 0 && progress >= t);
    if starts_over { 0 } else { progress }
}

/// What an entry's button would write, or nothing when the list is at its end or the episode has no air date yet.
pub(crate) fn next_step(entry: &Value, total_key: &str) -> Option<Step> {
    let media = &entry["media"];
    let progress = entry["progress"].as_i64().unwrap_or(0);
    let unit = counted(progress, media[total_key].as_i64(), entry["status"].as_str().unwrap_or("")) + 1;
    if media[total_key].as_i64().is_some_and(|total| total > 0 && unit > total) {
        return None;
    }
    if media["status"].as_str() == Some("NOT_YET_RELEASED") {
        return None;
    }
    let next = &media["nextAiringEpisode"];
    match next["episode"].as_i64() {
        Some(ahead) if unit > ahead => None,
        Some(ahead) if unit == ahead => Some(Step { unit, from_ms: next["airingAt"].as_i64()? * 1000 }),
        _ => Some(Step { unit, from_ms: 0 }),
    }
}

/// The status a written unit leaves behind, the scrobbler's own rule too.
pub(crate) fn status_after(finished: bool, now: &str) -> &'static str {
    match (finished, now) {
        (true, _) => "COMPLETED",
        (false, "REPEATING") => "REPEATING",
        _ => "CURRENT",
    }
}

fn total_key(media_type: &str) -> &'static str {
    if media_type == "MANGA" { "chapters" } else { "episodes" }
}

/// One entry of the cached list, whatever its status.
pub(crate) fn cached_entry(db: &Db, user_id: i64, media_type: &str, media_id: i64) -> Option<Value> {
    let lists: Value = serde_json::from_str(&db.cached_list(user_id, media_type)?).ok()?;
    lists
        .as_array()?
        .iter()
        .flat_map(|g| g["entries"].as_array().into_iter().flatten())
        .find(|e| e["media"]["id"].as_i64() == Some(media_id))
        .cloned()
}

/// The progress each queued save still has to deliver, by media id.
pub(crate) fn queued_progress(db: &Db, user_id: i64) -> Vec<(i64, i64)> {
    db.queue_all(user_id)
        .iter()
        .filter(|r| r.kind == "save")
        .filter_map(|r| {
            let v: Value = serde_json::from_str(&r.payload).ok()?;
            Some((v["mediaId"].as_i64()?, v["progress"].as_i64()?))
        })
        .collect()
}

#[derive(Debug, PartialEq, Eq)]
enum Verdict {
    /// Write the unit over this progress and status.
    Write { progress: i64, status: String },
    /// The list already holds this much.
    Already(i64),
    /// Not on the list any more, and a button must not put it back.
    Gone,
}

/// Whether to write, from AniList's answer, or from the cache when it could not be asked.
fn decide(unit: i64, total: Option<i64>, live: Option<Option<(i64, String)>>, cached: Option<(i64, String)>) -> Verdict {
    match live.unwrap_or(cached) {
        None => Verdict::Gone,
        Some((progress, status)) if counted(progress, total, &status) >= unit => Verdict::Already(progress),
        Some((progress, status)) => Verdict::Write { progress, status },
    }
}

#[derive(Debug, PartialEq, Eq)]
enum TakeBack {
    Write,
    /// Dropping the queued save was all there was to undo.
    Nothing,
    /// The entry has moved on elsewhere or in the app, and that change stands.
    Newer(i64),
    Gone,
}

/// What Undo has left to do; a save queued for running out of time may have landed all the same, so AniList decides.
fn take_back(unit: i64, unsent: bool, live: Option<Option<(i64, String)>>) -> TakeBack {
    match live {
        Some(Some((progress, _))) if progress == unit => TakeBack::Write,
        _ if unsent => TakeBack::Nothing,
        Some(Some((progress, _))) => TakeBack::Newer(progress),
        Some(None) => TakeBack::Gone,
        None => TakeBack::Write,
    }
}

/// The save that puts an entry back as `before` describes it; a date that was empty is cleared, AniList's own spelling.
fn undo_input(media_id: i64, before: &Value) -> Value {
    let mut input = json!({ "mediaId": media_id, "progress": before["progress"], "status": before["status"] });
    if let Some(repeat) = before["repeat"].as_i64() {
        input["repeat"] = json!(repeat);
    }
    for key in ["startedAt", "completedAt"] {
        if let Some(date) = before.get(key) {
            input[key] = if date.is_object() { date.clone() } else { json!({ "year": null, "month": null, "day": null }) };
        }
    }
    input
}

/// What Kotlin shows: a state it switches on and the words for it.
fn answer(state: &str, text: String) -> Value {
    json!({ "state": state, "text": text })
}

fn words(lang: Lang, key: &str, n: i64) -> String {
    i18n::template(lang, key).replace("{{n}}", &n.to_string())
}

/// Everything a press needs; the account comes from the caller, since a dead app reads its token another way.
pub(crate) struct Desk<'a> {
    pub db: &'a Db,
    pub api: &'a AniList,
    pub account: Option<Account>,
    pub report: &'a (dyn Fn(&Drained) + Sync),
}

impl Desk<'_> {
    /// Saves within the broadcast's time; a save that runs out of it is queued, and sending it twice changes nothing.
    async fn save(&self, account: &Account, input: Value) -> Result<bool, String> {
        match tokio::time::timeout(SAVE_FOR, crate::commands::save_entry(self.db, self.api, account, input.clone(), self.report)).await {
            Ok(result) => result.map(|r| r.queued),
            Err(_) => crate::commands::queue_save(self.db, account.user_id, &input).map(|()| true),
        }
    }

    async fn live(&self, account: &Account, media_id: i64) -> Option<Option<(i64, String)>> {
        let asked = crate::commands::live_entry(self.api, &account.token, account.user_id, media_id);
        let found = tokio::time::timeout(ASK_FOR, asked).await.ok().flatten()?;
        Some(found.map(|(progress, status)| (i64::from(progress), status)))
    }

    /// Writes exactly `unit`, never one more than whatever is there, so a second press changes nothing.
    pub async fn mark(&self, drawn_for: i64, media_type: &str, media_id: i64, unit: i64) -> Value {
        let db = self.db;
        let lang = i18n::lang(db);
        let Some(account) = self.account.as_ref() else {
            return answer("failed", i18n::template(lang, "stepSignIn"));
        };
        let user_id = account.user_id;
        if drawn_for_another(drawn_for, user_id) {
            return answer("gone", i18n::template(lang, "stepOtherAccount"));
        }
        if just_done(last_done(db, user_id).as_ref(), media_id, unit, crate::alerts::notify::now_ms()) {
            return answer("repeat", String::new());
        }
        let entry = cached_entry(db, user_id, media_type, media_id);
        let cached = entry.as_ref().map(|e| {
            (e["progress"].as_i64().unwrap_or(0), e["status"].as_str().unwrap_or("").to_string())
        });
        let total = entry.as_ref().and_then(|e| e["media"][total_key(media_type)].as_i64());
        let (progress, status) = match decide(unit, total, self.live(account, media_id).await, cached) {
            Verdict::Gone => return answer("gone", i18n::template(lang, "stepGone")),
            Verdict::Already(progress) => {
                db.cache_patch_entry(user_id, media_type, media_id, &json!({ "progress": progress }));
                return answer("already", words(lang, "stepNewer", progress));
            }
            Verdict::Write { progress, status } => (progress, status),
        };
        let input = json!({
            "mediaId": media_id,
            "progress": unit,
            "status": status_after(total == Some(unit), &status),
        });
        let queued = match self.save(account, input).await {
            Ok(queued) => queued,
            Err(reason) => return answer("failed", i18n::template(lang, "stepFailed").replace("{{reason}}", &reason)),
        };
        let mut before = json!({ "progress": progress, "status": status });
        for key in ["repeat", "startedAt", "completedAt"] {
            if let Some(value) = entry.as_ref().and_then(|e| e.get(key)) {
                before[key] = value.clone();
            }
        }
        let done = json!({
            "userId": user_id,
            "id": media_id,
            "type": media_type,
            "unit": unit,
            "queued": queued,
            "untilMs": crate::alerts::notify::now_ms() + SHOWN_MS,
            "before": before,
        });
        if let Err(e) = db.kv_set(DONE_KEY, &done.to_string()) {
            crate::logging::warn("step", format!("cannot remember what Undo would restore: {e}"));
        }
        crate::logging::info("step", if queued { "a step from outside the app waits for AniList" } else { "wrote a step from outside the app" });
        let key = if media_type == "MANGA" { "stepChapterDone" } else { "stepEpisodeDone" };
        let mut out = answer(if queued { "queued" } else { "landed" }, words(lang, key, unit));
        out["note"] = json!(match (queued, total) {
            (true, _) => i18n::template(lang, "stepWaiting"),
            (false, Some(total)) if total > 0 => format!("{unit} / {total}"),
            _ => String::new(),
        });
        out
    }

    /// Takes the last step back, unless AniList has moved on since; one still queued is simply not sent.
    pub async fn undo(&self, drawn_for: i64, media_id: i64, unit: i64) -> Value {
        let db = self.db;
        let lang = i18n::lang(db);
        let Some(account) = self.account.as_ref() else {
            return answer("failed", i18n::template(lang, "stepSignIn"));
        };
        let user_id = account.user_id;
        if drawn_for_another(drawn_for, user_id) {
            return answer("gone", i18n::template(lang, "stepOtherAccount"));
        }
        let Some(done) = last_done(db, user_id).filter(|d| d["id"].as_i64() == Some(media_id) && d["unit"].as_i64() == Some(unit)) else {
            return answer("already", i18n::template(lang, "stepUndone"));
        };
        let undone = || {
            db.kv_delete(DONE_KEY);
            answer("undone", i18n::template(lang, "stepUndone"))
        };
        let unsent = take_back_queued(db, user_id, media_id, unit);
        match take_back(unit, unsent, self.live(account, media_id).await) {
            TakeBack::Nothing => return undone(),
            TakeBack::Gone => return answer("gone", i18n::template(lang, "stepGone")),
            TakeBack::Newer(progress) => {
                db.kv_delete(DONE_KEY);
                return answer("already", words(lang, "stepNewer", progress));
            }
            TakeBack::Write => {}
        }
        match self.save(account, undo_input(media_id, &done["before"])).await {
            Ok(_) => undone(),
            Err(reason) => answer("failed", i18n::template(lang, "stepFailed").replace("{{reason}}", &reason)),
        }
    }
}

/// Whether a button was drawn for another account than the one signed in; zero is a button older than this check.
fn drawn_for_another(drawn_for: i64, user_id: i64) -> bool {
    drawn_for > 0 && drawn_for != user_id
}

/// The last step this account took from outside the app.
pub(crate) fn last_done(db: &Db, user_id: i64) -> Option<Value> {
    let done: Value = serde_json::from_str(&db.kv_get(DONE_KEY)?).ok()?;
    (done["userId"].as_i64() == Some(user_id)).then_some(done)
}

/// The second half of a double tap: this very step still shows its Undo, so there is nothing to write or to say.
fn just_done(done: Option<&Value>, media_id: i64, unit: i64, now_ms: i64) -> bool {
    done.is_some_and(|d| {
        d["id"].as_i64() == Some(media_id) && d["unit"].as_i64() == Some(unit) && d["untilMs"].as_i64().unwrap_or(0) > now_ms
    })
}

/// Removes the queued save of exactly this unit; true when there was one, so nothing has reached AniList yet.
fn take_back_queued(db: &Db, user_id: i64, media_id: i64, unit: i64) -> bool {
    let mut found = false;
    for row in db.queue_all(user_id).iter().filter(|r| r.kind == "save") {
        let Ok(v) = serde_json::from_str::<Value>(&row.payload) else { continue };
        if v["mediaId"].as_i64() == Some(media_id) && v["progress"].as_i64() == Some(unit) {
            db.queue_remove(row.id);
            found = true;
        }
    }
    found
}

/// The same buttons again for the evening's reminder, unless another account has signed in since.
pub(crate) fn notice_again(db: &Db, drawn_for: i64, media_id: i64, episode: i64) -> Option<Value> {
    if drawn_for_another(drawn_for, crate::commands::viewer_id(db)?) {
        return None;
    }
    notice(db, media_id, episode)
}

/// What a notification about one episode carries for its buttons, every word composed here.
pub(crate) fn notice(db: &Db, media_id: i64, episode: i64) -> Option<Value> {
    let user_id = crate::commands::viewer_id(db)?;
    let entry = cached_entry(db, user_id, "ANIME", media_id)?;
    if next_step(&entry, "episodes")?.unit != episode {
        return None;
    }
    let lang = i18n::lang(db);
    let t = |key| i18n::template(lang, key);
    Some(json!({
        "user": user_id,
        "id": media_id,
        "unit": episode,
        "name": crate::titles::pick_json(crate::titles::title_language(db), entry.pointer("/media/title")).unwrap_or_default(),
        "watched": t("stepWatched"),
        "later": t("stepLater"),
        "laterAt": t("stepLaterAt"),
        "lang": lang.date_tag(),
        "undo": t("stepUndo"),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(progress: i64, episodes: Option<i64>, status: &str, next: Option<(i64, i64)>) -> Value {
        json!({
            "mediaId": 7,
            "progress": progress,
            "status": "CURRENT",
            "repeat": 0,
            "startedAt": { "year": 2026, "month": 1, "day": 2 },
            "completedAt": null,
            "media": {
                "id": 7,
                "status": status,
                "episodes": episodes,
                "nextAiringEpisode": next.map(|(episode, at)| json!({ "episode": episode, "airingAt": at })),
            },
        })
    }

    fn signed_in(e: Value) -> Db {
        let db = crate::db::tests::mem_db();
        db.kv_set("anilist_viewer", "{\"id\":1}").unwrap();
        db.cache_list(1, "ANIME", &json!([{ "isCustomList": false, "entries": [e] }]).to_string()).unwrap();
        db
    }

    #[test]
    fn the_step_is_the_next_unit_and_ends_with_the_list() {
        assert_eq!(next_step(&entry(3, Some(12), "FINISHED", None), "episodes"), Some(Step { unit: 4, from_ms: 0 }));
        assert_eq!(next_step(&entry(12, Some(12), "FINISHED", None), "episodes"), None);
        assert_eq!(next_step(&entry(40, None, "RELEASING", None), "episodes"), Some(Step { unit: 41, from_ms: 0 }));
    }

    #[test]
    fn a_rewatch_at_the_last_runs_end_offers_the_first_unit_again() {
        let rewatch = |progress| {
            let mut e = entry(progress, Some(12), "FINISHED", None);
            e["status"] = json!("REPEATING");
            next_step(&e, "episodes").map(|s| s.unit)
        };
        assert_eq!(rewatch(12), Some(1));
        assert_eq!(rewatch(1), Some(2), "and goes on from there");
        let live = |p| Some(Some((p, "REPEATING".to_string())));
        assert_eq!(decide(1, Some(12), live(12), None), Verdict::Write { progress: 12, status: "REPEATING".into() });
        assert_eq!(decide(1, Some(12), live(1), None), Verdict::Already(1), "a second press writes nothing");
        assert_eq!(decide(1, None, live(12), None), Verdict::Already(12), "no known end, no new start");
    }

    #[test]
    fn an_episode_still_ahead_opens_at_its_air_date_and_one_beyond_it_never() {
        let next = Some((5, 1000));
        assert_eq!(next_step(&entry(3, Some(12), "RELEASING", next), "episodes"), Some(Step { unit: 4, from_ms: 0 }));
        assert_eq!(next_step(&entry(4, Some(12), "RELEASING", next), "episodes"), Some(Step { unit: 5, from_ms: 1_000_000 }));
        assert_eq!(next_step(&entry(5, Some(12), "RELEASING", next), "episodes"), None);
        assert_eq!(next_step(&entry(0, Some(12), "NOT_YET_RELEASED", None), "episodes"), None);
    }

    #[test]
    fn a_second_press_and_a_newer_entry_write_nothing() {
        let at = |p| Some(Some((p, "CURRENT".to_string())));
        assert_eq!(decide(9, Some(12), at(8), None), Verdict::Write { progress: 8, status: "CURRENT".into() });
        assert_eq!(decide(9, Some(12), at(9), None), Verdict::Already(9));
        assert_eq!(decide(9, Some(12), at(11), Some((8, "CURRENT".into()))), Verdict::Already(11));
    }

    #[test]
    fn a_title_gone_from_anilist_is_not_put_back_while_offline_trusts_the_cache() {
        let cached = || Some((8, "CURRENT".to_string()));
        assert_eq!(decide(9, Some(12), Some(None), cached()), Verdict::Gone);
        assert_eq!(decide(9, Some(12), None, cached()), Verdict::Write { progress: 8, status: "CURRENT".into() });
        assert_eq!(decide(9, Some(12), None, None), Verdict::Gone);
    }

    #[test]
    fn the_last_unit_completes_and_a_rewatch_stays_one() {
        assert_eq!(status_after(true, "REPEATING"), "COMPLETED");
        assert_eq!(status_after(false, "REPEATING"), "REPEATING");
        assert_eq!(status_after(false, "PLANNING"), "CURRENT");
    }

    #[test]
    fn undo_restores_the_dates_and_clears_one_that_was_empty() {
        let before = json!({ "progress": 11, "status": "CURRENT", "repeat": 0, "startedAt": { "year": 2026, "month": 1, "day": 2 }, "completedAt": null });
        let input = undo_input(7, &before);
        assert_eq!(input["progress"], 11);
        assert_eq!(input["startedAt"]["year"], 2026);
        assert_eq!(input["completedAt"], json!({ "year": null, "month": null, "day": null }));
        // A field nobody recorded is not touched.
        assert!(undo_input(7, &json!({ "progress": 1, "status": "CURRENT" })).get("startedAt").is_none());
    }

    #[test]
    fn a_queued_step_is_taken_back_by_dropping_exactly_that_row() {
        let db = signed_in(entry(8, Some(12), "FINISHED", None));
        db.queue_push(1, "save", "{\"mediaId\":7,\"progress\":9}").unwrap();
        db.queue_push(1, "save", "{\"mediaId\":8,\"progress\":9}").unwrap();
        assert_eq!(queued_progress(&db, 1), [(7, 9), (8, 9)]);
        assert!(!take_back_queued(&db, 1, 7, 10));
        assert!(take_back_queued(&db, 1, 7, 9));
        assert_eq!(queued_progress(&db, 1), [(8, 9)]);
    }

    #[test]
    fn undo_writes_only_over_its_own_step() {
        let at = |p| Some(Some((p, "CURRENT".to_string())));
        assert_eq!(take_back(9, false, at(9)), TakeBack::Write);
        assert_eq!(take_back(9, false, None), TakeBack::Write);
        assert_eq!(take_back(9, false, at(10)), TakeBack::Newer(10));
        assert_eq!(take_back(9, false, Some(None)), TakeBack::Gone);
        assert_eq!(take_back(9, true, at(8)), TakeBack::Nothing);
        assert_eq!(take_back(9, true, None), TakeBack::Nothing);
        // Queued for running out of time, yet it had arrived.
        assert_eq!(take_back(9, true, at(9)), TakeBack::Write);
    }

    #[test]
    fn only_the_next_episode_gets_buttons() {
        let db = signed_in(entry(8, Some(12), "RELEASING", Some((9, 1000))));
        assert_eq!(notice(&db, 7, 9).unwrap()["unit"], 9);
        assert!(notice(&db, 7, 10).is_none());
        assert!(notice(&db, 99, 9).is_none());
    }

    #[test]
    fn a_notice_names_the_language_its_reminder_time_is_written_in() {
        let db = signed_in(entry(8, Some(12), "RELEASING", Some((9, 1000))));
        db.kv_set(crate::i18n::LANGUAGE_KEY, "de-AT").unwrap();
        assert_eq!(notice(&db, 7, 9).unwrap()["lang"], "de");
        // Written in Latin letters, so its weekday must be too.
        db.kv_set(crate::i18n::LANGUAGE_KEY, "sr").unwrap();
        assert_eq!(notice(&db, 7, 9).unwrap()["lang"], "sr-Latn");
    }

    #[test]
    fn the_second_half_of_a_double_tap_is_silent_and_a_later_press_is_not() {
        let done = json!({ "id": 7, "unit": 9, "untilMs": 1000 });
        assert!(just_done(Some(&done), 7, 9, 999));
        assert!(!just_done(Some(&done), 7, 9, 1000));
        assert!(!just_done(Some(&done), 7, 10, 999));
        assert!(!just_done(None, 7, 9, 0));
    }

    #[test]
    fn a_step_belongs_to_the_account_that_took_it() {
        let db = signed_in(entry(8, Some(12), "FINISHED", None));
        db.kv_set(DONE_KEY, "{\"userId\":1,\"id\":7,\"unit\":9}").unwrap();
        assert!(last_done(&db, 1).is_some());
        assert!(last_done(&db, 2).is_none());
    }

    fn run<T>(f: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
    }

    /// A button outlives a sign-out in the launcher and the notification shade, and must not write to the next account.
    #[test]
    fn a_button_drawn_for_another_account_writes_nothing() {
        let db = signed_in(entry(8, Some(12), "FINISHED", None));
        let api = AniList::answering(500, "{}", || {});
        let account = Account { token: "one".into(), user_id: 1, score_format: "POINT_10" };
        let desk = Desk { db: &db, api: &api, account: Some(account), report: &|_| {} };
        assert_eq!(run(desk.mark(2, "ANIME", 7, 9))["state"], "gone");
        assert_eq!(run(desk.undo(2, 7, 9))["state"], "gone");
        assert_eq!(db.queue_len(1), 0);
        assert!(db.kv_get(DONE_KEY).is_none());
        assert!(notice_again(&db, 2, 7, 9).is_none());
        assert_eq!(notice_again(&db, 1, 7, 9).unwrap()["user"], 1);
    }

    /// A button from before the check names no account and still works; one drawn for this account does too.
    #[test]
    fn a_button_of_this_account_or_of_no_named_one_still_writes() {
        for drawn_for in [0, 1] {
            let db = signed_in(entry(8, Some(12), "FINISHED", None));
            let api = AniList::answering(500, "{}", || {});
            let account = Account { token: "one".into(), user_id: 1, score_format: "POINT_10" };
            let desk = Desk { db: &db, api: &api, account: Some(account), report: &|_| {} };
            assert_eq!(run(desk.mark(drawn_for, "ANIME", 7, 9))["state"], "queued");
            assert_eq!(db.queue_len(1), 1);
        }
    }

    #[test]
    fn signed_out_a_press_says_so_and_writes_nothing() {
        let db = crate::db::tests::mem_db();
        let api = AniList::new(None);
        let desk = Desk { db: &db, api: &api, account: None, report: &|_| {} };
        assert_eq!(run(desk.mark(0, "ANIME", 7, 9))["state"], "failed");
        assert!(db.kv_get(DONE_KEY).is_none());
    }
}
