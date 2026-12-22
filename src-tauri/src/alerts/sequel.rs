//! Background sequel watcher: notifies when a sequel or side story of a listed title is announced. Opt-in.

use crate::anilist::client::AniList;
use crate::db::Db;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const CHECK_INTERVAL: Duration = Duration::from_secs(12 * 3600);
const STARTUP_DELAY: Duration = Duration::from_secs(120);
/// Source media per run, a rotating window rather than a fixed prefix, so a long list's tail is reached.
const BATCH: usize = 50;
const MAX_BATCHES: usize = 6;
/// Between batches, so one twelve-hourly run trickles into the budget instead of spending twelve at once.
const BATCH_GAP: Duration = Duration::from_secs(3);

const RELATIONS_QUERY: &str = "
query ($ids: [Int], $type: MediaType) {
  Page(perPage: 50) {
    media(id_in: $ids, type: $type) {
      id
      relations {
        edges {
          relationType
          node { id title { romaji english native } status isAdult genres }
        }
      }
    }
  }
}";

pub fn spawn(app: AppHandle) {
    // Supervised — see `logging::supervise`.
    crate::logging::supervise("sequel", move || {
        let app = app.clone();
        async move {
            crate::schedule::plan("sequel", STARTUP_DELAY);
            tokio::time::sleep(STARTUP_DELAY).await;
            loop {
                {
                    let _running = crate::schedule::running("sequel");
                    check(&app).await;
                }
                if app.state::<Db>().kv_get("sequel_notify").as_deref() == Some("1") {
                    crate::schedule::plan("sequel", CHECK_INTERVAL);
                } else {
                    crate::schedule::off("sequel");
                }
                tokio::time::sleep(CHECK_INTERVAL).await;
            }
        }
    });
}

fn viewer_id(db: &Db) -> Option<i64> {
    db.kv_get("anilist_viewer")
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("id").and_then(|i| i.as_i64()))
}

/// Media ids on the cached list for a type, optionally filtered by status.
fn list_ids(db: &Db, user_id: i64, media_type: &str, statuses: Option<&[&str]>) -> Vec<i64> {
    let Some(lists) = db
        .cached_list(user_id, media_type)
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
    else {
        return Vec::new();
    };
    let mut ids = Vec::new();
    for group in lists.as_array().into_iter().flatten() {
        for entry in group
            .get("entries")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
        {
            if let Some(allowed) = statuses {
                let status = entry.get("status").and_then(|v| v.as_str()).unwrap_or("");
                if !allowed.contains(&status) {
                    continue;
                }
            }
            if let Some(id) = entry.pointer("/media/id").and_then(|v| v.as_i64()) {
                ids.push(id);
            }
        }
    }
    ids
}

/// Whether an edge is a sequel or side story that is upcoming or releasing and not on the list yet.
fn is_alertable(rel: &str, status: &str, node_id: i64, on_list: &HashSet<i64>) -> bool {
    matches!(rel, "SEQUEL" | "SIDE_STORY")
        && matches!(status, "NOT_YET_RELEASED" | "RELEASING")
        && !on_list.contains(&node_id)
}


/// The chunk indices one run covers; pure so the rotation is testable without a list or a network.
fn window(start: usize, len: usize, max: usize) -> Vec<usize> {
    if len == 0 {
        return Vec::new();
    }
    (0..max.min(len)).map(|i| (start + i) % len).collect()
}

/// Whether this list's known sequels are still being noted in silence: until the cursor has been all the way round it.
fn seeding(db: &Db, media_type: &str) -> bool {
    // `sequel_seeded` is what older versions stored for both lists at once.
    db.kv_get("sequel_seeded").is_none() && db.kv_get(&format!("sequel_covered:{media_type}")).is_none()
}

async fn check(app: &AppHandle) {
    let db = app.state::<Db>();
    if db.kv_get("sequel_notify").as_deref() != Some("1") {
        return;
    }
    let Some(user_id) = viewer_id(&db) else {
        return;
    };
    let api = app.state::<AniList>();

    let level = crate::commands::read_content_filter(&db);
    let lang = crate::titles::title_language(&db);

    for media_type in ["ANIME", "MANGA"] {
        // Per list, or a list that is never opened would hold back the other one's news.
        let seeding = seeding(&db, media_type);
        // Everything on the list (any status) counts as "already have it".
        let on_list: HashSet<i64> =
            list_ids(&db, user_id, media_type, None).into_iter().collect();
        let sources = list_ids(
            &db,
            user_id,
            media_type,
            Some(&["COMPLETED", "CURRENT", "REPEATING"]),
        );

        // Where this run picks up: the cursor is per media type and wraps, so the window moves on every run.
        let chunks: Vec<&[i64]> = sources.chunks(BATCH).collect();
        let covered_key = format!("sequel_covered:{media_type}");
        if chunks.is_empty() {
            // An empty list is covered; one never fetched is not, or its sequels would all read as new once it arrives.
            if db.cached_list(user_id, media_type).is_some() {
                let _ = db.kv_set(&covered_key, "1");
            }
            continue;
        }
        let cursor_key = format!("sequel_cursor:{media_type}");
        let start = db
            .kv_get(&cursor_key)
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(0)
            % chunks.len();
        let mut done = 0usize;
        // The token when there is one: an outage refusing only unauthenticated requests no longer stalls the pass.
        let token = crate::anilist::auth::load_token();

        for (nth, at) in window(start, chunks.len(), MAX_BATCHES).into_iter().enumerate() {
            if nth > 0 {
                tokio::time::sleep(BATCH_GAP).await;
            }
            let chunk = chunks[at];
            let vars = json!({ "ids": chunk, "type": media_type });
            let answer = api.query_from("sequel", token.as_deref(), RELATIONS_QUERY, vars).await;
            // Another account signed in meanwhile, and what is noted from here on would count as already told to it.
            if viewer_id(&db) != Some(user_id) {
                return;
            }
            let Ok(data) = answer else {
                // Keep the ground this run did cover before giving up, or a flaky connection leaves the window still.
                if done > 0 {
                    let _ = db.kv_set(&cursor_key, &((start + done) % chunks.len()).to_string());
                }
                return; // network error — try again next round
            };
            for media in data
                .pointer("/Page/media")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
            {
                for edge in media
                    .pointer("/relations/edges")
                    .and_then(|v| v.as_array())
                    .into_iter()
                    .flatten()
                {
                    let rel = edge.get("relationType").and_then(|v| v.as_str()).unwrap_or("");
                    let status =
                        edge.pointer("/node/status").and_then(|v| v.as_str()).unwrap_or("");
                    let Some(node_id) =
                        edge.pointer("/node/id").and_then(|v| v.as_i64())
                    else {
                        continue;
                    };
                    if !is_alertable(rel, status, node_id, &on_list) {
                        continue;
                    }
                    // An announced sequel can be adult even when the source on the user's list is not.
                    if let Some(node) = edge.get("node") {
                        if crate::commands::media_blocked(node, &level) {
                            continue;
                        }
                    }
                    let key = format!("sequel_seen:{node_id}");
                    if db.kv_get(&key).is_some() {
                        continue;
                    }
                    let _ = db.kv_set(&key, "1");
                    if seeding {
                        continue; // seed silently on the first run
                    }
                    let title = crate::titles::pick_json(lang, edge.pointer("/node/title"))
                        .unwrap_or_else(|| "A related title".to_string());
                    crate::alerts::notify::notify(
                        app,
                        "sequel",
                        crate::i18n::Msg::SequelTitle { side_story: rel != "SEQUEL" },
                        crate::i18n::Msg::SequelBody { title: &title },
                        // The sequel's id, not the source entry's: the row names the sequel, so that is what it opens.
                        Some(node_id),
                    );
                }
            }
            done += 1;
        }

        let _ = db.kv_set(&cursor_key, &((start + done) % chunks.len()).to_string());
        // Coverage is recorded per type and persisted; requiring both cursors to wrap in one run would swallow sequels.
        if start + done >= chunks.len() {
            let _ = db.kv_set(&covered_key, "1");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{is_alertable, seeding, window, MAX_BATCHES};
    use std::collections::HashSet;

    /// A sign-in forgets which sequels were told, so both lists are noted in silence again rather than announced at once.
    #[test]
    fn a_sign_in_starts_the_silent_first_round_again() {
        use crate::commands::auth::{switch_identity, Identity};
        let db = crate::db::tests::mem_db();
        for key in ["sequel_seeded", "sequel_covered:ANIME", "sequel_covered:MANGA"] {
            db.kv_set(key, "1").unwrap();
        }
        db.kv_set("sequel_cursor:ANIME", "3").unwrap();
        assert!(!seeding(&db, "ANIME"));
        switch_identity(&db, Identity::AniList(serde_json::json!({ "id": 2 }))).unwrap();
        assert!(seeding(&db, "ANIME"));
        assert!(seeding(&db, "MANGA"));
        assert_eq!(db.kv_get("sequel_cursor:ANIME"), None, "and it starts at the head of the list");
    }

    /// One list's finished round says nothing about the other's.
    #[test]
    fn each_list_is_noted_on_its_own() {
        let db = crate::db::tests::mem_db();
        db.kv_set("sequel_covered:ANIME", "1").unwrap();
        assert!(!seeding(&db, "ANIME"));
        assert!(seeding(&db, "MANGA"));
    }

    /// A list longer than one run's window is still covered, just over several runs.
    #[test]
    fn successive_runs_cover_a_list_longer_than_one_window() {
        let len = 17; // 17 chunks of 50 — a ~850-entry list
        let mut seen = HashSet::new();
        let mut start = 0;
        for _ in 0..3 {
            let w = window(start, len, MAX_BATCHES);
            assert_eq!(w.len(), MAX_BATCHES, "a full window every run");
            seen.extend(w.iter().copied());
            start = (start + w.len()) % len;
        }
        assert_eq!(seen.len(), len, "three runs of six cover all seventeen");
    }

    /// A window shorter than the batch cap must not repeat a chunk inside one run.
    #[test]
    fn a_short_list_is_covered_once_per_run() {
        assert_eq!(window(0, 3, MAX_BATCHES), vec![0, 1, 2]);
        assert_eq!(window(2, 3, MAX_BATCHES), vec![2, 0, 1]);
        assert!(window(0, 0, MAX_BATCHES).is_empty());
    }

    #[test]
    fn alerts_on_upcoming_sequel_not_on_list() {
        let on_list = HashSet::new();
        assert!(is_alertable("SEQUEL", "NOT_YET_RELEASED", 10, &on_list));
        assert!(is_alertable("SIDE_STORY", "RELEASING", 11, &on_list));
    }

    #[test]
    fn ignores_finished_or_other_relations() {
        let on_list = HashSet::new();
        assert!(!is_alertable("SEQUEL", "FINISHED", 10, &on_list));
        assert!(!is_alertable("PREQUEL", "RELEASING", 10, &on_list));
        assert!(!is_alertable("ADAPTATION", "NOT_YET_RELEASED", 10, &on_list));
    }

    #[test]
    fn ignores_nodes_already_on_the_list() {
        let on_list = HashSet::from([10]);
        assert!(!is_alertable("SEQUEL", "RELEASING", 10, &on_list));
    }
}
