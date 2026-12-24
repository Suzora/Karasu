//! Bringing back what a backup holds: the list to compare with, and Karasu's own data in one transaction.

use crate::commands::{profile_mode, viewer_id, viewer_score_format};
use crate::db::Db;
use crate::sync::LockExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

/// Stable codes the frontend puts into words.
pub(crate) const UNREADABLE: &str = "backup.unreadable";
pub(crate) const NEWER: &str = "backup.newer";
pub(crate) const OTHER_ACCOUNT: &str = "backup.otherAccount";

/// What the user built by hand; the caches, the queue, the notifications and the scan's results stay as they are.
const TABLES: [&str; 4] = ["local_list", "library_override", "library_redirect", "detection_override"];

/// The settings a restore sets or clears; not the Jellyfin server, whose stored token must never go to an older address.
const SETTINGS: [&str; 33] = [
    "airing_notify",
    "apk_download_metered",
    "backup_enabled",
    "backup_keep",
    "blur_adult",
    "close_to_tray",
    "content_filter",
    "custom_players",
    "discord_app_id",
    "discord_enabled",
    "discord_watching_only",
    "global_hotkey",
    "library_path",
    "log_debug",
    "mpv_ipc_enabled",
    "mpv_ipc_path",
    "mpv_launch_path",
    "notif_bg_interval_min",
    "scrobble_confirm",
    "scrobble_delay_min",
    "scrobble_enabled",
    "scrobble_gap_auto",
    "sequel_notify",
    "smtc_enabled",
    "stale_months",
    "stale_notify",
    "start_hidden",
    "title_language",
    "ui_language",
    "ui_zoom",
    "update_channel",
    "update_check_auto",
    "widget_accent",
];

/// A migrated copy of one backup, so the file itself is never written; the copy goes when this does.
struct Opened {
    dir: PathBuf,
    db: Option<Db>,
}

impl Opened {
    fn db(&self) -> &Db {
        self.db.as_ref().expect("open until dropped")
    }
}

impl Drop for Opened {
    fn drop(&mut self) {
        // Closed first, since Windows refuses to delete a file that is still open.
        self.db = None;
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// Opens a copy of the backup through the usual migrations, and refuses one this account cannot use.
fn open(data_dir: &Path, name: &str, now: &Db) -> Result<Opened, String> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let source = crate::backups::path_of(data_dir, name).ok_or(UNREADABLE)?;
    let version = crate::backups::readable_version(&source).ok_or(UNREADABLE)?;
    if version > i64::from(now.schema_version()) {
        return Err(NEWER.into());
    }
    let dir = data_dir.join(format!("restore-{}", NEXT.fetch_add(1, Ordering::Relaxed)));
    let _ = std::fs::remove_dir_all(&dir);
    let mut opened = Opened { dir, db: None };
    std::fs::create_dir_all(&opened.dir).map_err(|e| format!("Could not create a folder for the copy: {e}"))?;
    std::fs::copy(&source, opened.dir.join("karasu.db")).map_err(|e| format!("Could not copy the backup: {e}"))?;
    opened.db = Some(Db::open(opened.dir.clone()).map_err(|_| UNREADABLE)?);
    let mode = profile_mode(now);
    let same = profile_mode(opened.db()) == mode && (mode == "local" || viewer_id(opened.db()) == viewer_id(now));
    if same { Ok(opened) } else { Err(OTHER_ACCOUNT.into()) }
}

/// Both lists as the backup holds them, as JSON groups, and the format its scores are written in.
pub(crate) struct OldLists {
    pub anime: String,
    pub manga: String,
    pub score_format: &'static str,
}

pub(crate) fn lists(data_dir: &Path, name: &str, now: &Db) -> Result<OldLists, String> {
    let opened = open(data_dir, name, now)?;
    let db = opened.db();
    let list = |kind: &str| match profile_mode(db).as_str() {
        "local" => db.local_list_json(kind),
        _ => viewer_id(db).and_then(|id| db.cached_list(id, kind)).unwrap_or_else(|| "[]".into()),
    };
    Ok(OldLists { anime: list("ANIME"), manga: list("MANGA"), score_format: viewer_score_format(db) })
}

/// The two languages the page keeps in its own storage and mirrors into kv at every start, so it has to be told them.
#[derive(serde::Serialize, specta::Type, Debug, PartialEq)]
pub struct RestoredLanguages {
    /// The language the interface was shown in, or nothing for a backup from before it was stored.
    pub interface: Option<String>,
    pub titles: Option<String>,
}

/// Puts the backup's own data in place of the present one, after keeping a copy of the present; all of it or nothing.
pub(crate) fn data(data_dir: &Path, name: &str, now: &Db) -> Result<RestoredLanguages, String> {
    let mut opened = open(data_dir, name, now)?;
    crate::backups::keep_present(data_dir, now)?;
    // The copy is closed before it is attached, so everything its migrations wrote is in the file.
    opened.db = None;
    let file = opened.dir.join("karasu.db");
    let channel = crate::commands::stored_channel(now);
    let mut conn = now.0.guard();
    conn.execute("ATTACH DATABASE ?1 AS old", [file.to_string_lossy()])
        .map_err(|e| format!("Could not open the backup: {e}"))?;
    let done = replace(&mut conn).map_err(|e| format!("Could not restore the backup: {e}"));
    let _ = conn.execute_batch("DETACH DATABASE old");
    drop(conn);
    done?;
    if crate::commands::stored_channel(now) != channel {
        crate::commands::forget_found_update(now);
    }
    Ok(RestoredLanguages { interface: now.kv_get(crate::i18n::LANGUAGE_KEY), titles: now.kv_get(crate::titles::TITLE_LANGUAGE_KEY) })
}

fn replace(conn: &mut rusqlite::Connection) -> rusqlite::Result<()> {
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    for table in TABLES {
        // Named, because an added column sits elsewhere in a database that grew up than in a fresh one.
        let columns = tx
            .prepare(&format!("SELECT group_concat(name, ', ') FROM pragma_table_info('{table}')"))?
            .query_row([], |r| r.get::<_, String>(0))?;
        tx.execute_batch(&format!(
            "DELETE FROM main.{table}; INSERT INTO main.{table} ({columns}) SELECT {columns} FROM old.{table};"
        ))?;
    }
    for key in SETTINGS {
        tx.execute("DELETE FROM main.kv WHERE key = ?1", [key])?;
        tx.execute("INSERT INTO main.kv (key, value) SELECT key, value FROM old.kv WHERE key = ?1", [key])?;
    }
    // The titles muted for airing alerts, one key each.
    tx.execute_batch(
        "DELETE FROM main.kv WHERE key GLOB 'airing_mute:*';
         INSERT INTO main.kv (key, value) SELECT key, value FROM old.kv WHERE key GLOB 'airing_mute:*';",
    )?;
    // Added to rather than replaced, so an older backup never quietly unblocks someone.
    tx.execute_batch(
        "INSERT OR IGNORE INTO main.kv (key, value) SELECT key, value FROM old.kv WHERE key GLOB 'user_block:*';",
    )?;
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::LocalWrite;

    /// A data folder with a present database of one account and a backup written from `old`.
    struct Rig {
        dir: PathBuf,
        now: Db,
    }

    fn blank() -> LocalWrite<'static> {
        LocalWrite {
            media_id: 0,
            media_type: "ANIME",
            status: None,
            progress: None,
            progress_volumes: None,
            score: None,
            repeat: None,
            notes: None,
            private: None,
            started_at: None,
            completed_at: None,
            media_json: None,
            updated_ms: 0,
        }
    }

    const NAME: &str = "karasu-20260101.db";

    fn account(db: &Db, id: i64) {
        db.kv_set("profile_mode", "anilist").unwrap();
        db.kv_set("anilist_viewer", &format!(r#"{{"id":{id}}}"#)).unwrap();
    }

    fn rig(tag: &str, old: impl FnOnce(&Db)) -> Rig {
        let dir = std::env::temp_dir().join(format!("karasu-restore-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("backups")).unwrap();
        let source = Db::open(dir.join("old")).unwrap();
        account(&source, 7);
        old(&source);
        source.snapshot_to(&dir.join("backups").join(NAME)).unwrap();
        let now = Db::open(dir.clone()).unwrap();
        account(&now, 7);
        Rig { dir, now }
    }

    impl Drop for Rig {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    impl Rig {
        fn leftovers(&self) -> usize {
            std::fs::read_dir(&self.dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("restore-")).count()
        }
        fn kept(&self) -> Vec<PathBuf> {
            let all = std::fs::read_dir(self.dir.join("backups")).unwrap().flatten().map(|e| e.path());
            all.filter(|p| p.file_name().unwrap() != NAME).collect()
        }
    }

    #[test]
    fn a_restore_brings_back_settings_and_hand_made_data_and_keeps_the_present_beside_it() {
        let r = rig("data", |old| {
            old.kv_set("scrobble_delay_min", "9").unwrap();
            old.kv_set("jellyfin_url", "http://old").unwrap();
            old.library_override_set("Show", 1, 42).unwrap();
            old.local_upsert(LocalWrite { media_id: 5, media_type: "ANIME", status: Some("CURRENT"), ..blank() }).unwrap();
        });
        r.now.kv_set("scrobble_delay_min", "2").unwrap();
        r.now.kv_set("ui_zoom", "1.5").unwrap();
        r.now.kv_set("jellyfin_url", "http://now").unwrap();
        r.now.library_override_set("Other", 1, 43).unwrap();
        data(&r.dir, NAME, &r.now).unwrap();
        assert_eq!(r.now.kv_get("scrobble_delay_min").as_deref(), Some("9"));
        assert_eq!(r.now.kv_get("ui_zoom"), None, "a setting at its default then is at its default again");
        assert_eq!(r.now.kv_get("jellyfin_url").as_deref(), Some("http://now"), "the token belongs to this server");
        assert_eq!(r.now.library_overrides(), vec![("Show".into(), 1, 42)]);
        assert_eq!(r.now.local_all().len(), 1);
        assert_eq!(r.leftovers(), 0);
        let kept = r.kept();
        assert_eq!(kept.len(), 1);
        let name = kept[0].file_name().unwrap().to_string_lossy().to_string();
        data(&r.dir, &name, &r.now).expect("and the copy restores the same way");
        assert_eq!(r.now.kv_get("scrobble_delay_min").as_deref(), Some("2"));
    }

    /// Someone blocked since the backup stays blocked, and someone blocked then is blocked again.
    #[test]
    fn a_restore_adds_the_backups_blocked_people_and_unblocks_nobody() {
        let r = rig("blocks", |old| old.kv_set("user_block:7", "Mikan").unwrap());
        r.now.kv_set("user_block:8", "Hoshi").unwrap();
        data(&r.dir, NAME, &r.now).unwrap();
        assert_eq!(crate::alerts::site::blocks(&r.now), vec![(7, "Mikan".into()), (8, "Hoshi".into())]);
    }

    /// The backup may name another update channel, and an update found on the present one is not its.
    #[test]
    fn a_found_update_survives_a_restore_only_on_the_same_channel() {
        for (channel, kept) in [("stable", false), ("prerelease", true)] {
            let r = rig(&format!("channel-{channel}"), |old| old.kv_set("update_channel", channel).unwrap());
            r.now.kv_set("update_channel", "prerelease").unwrap();
            r.now.kv_set(crate::apk_update::PENDING_KEY, "{}").unwrap();
            data(&r.dir, NAME, &r.now).unwrap();
            assert_eq!(r.now.kv_get(crate::apk_update::PENDING_KEY).is_some(), kept, "{channel}");
        }
    }

    #[test]
    fn a_restore_answers_the_backups_languages_and_nothing_for_one_without_them() {
        let r = rig("language", |old| {
            old.kv_set("ui_language", "de").unwrap();
            old.kv_set("title_language", "native").unwrap();
        });
        r.now.kv_set("ui_language", "en").unwrap();
        let back = data(&r.dir, NAME, &r.now).unwrap();
        assert_eq!(back, RestoredLanguages { interface: Some("de".into()), titles: Some("native".into()) });
        let older = rig("no-language", |_| {});
        older.now.kv_set("ui_language", "en").unwrap();
        assert_eq!(data(&older.dir, NAME, &older.now).unwrap(), RestoredLanguages { interface: None, titles: None });
    }

    #[test]
    fn an_old_queue_never_comes_back_and_the_present_one_stays() {
        let r = rig("queue", |old| old.queue_push(7, "save", r#"{"mediaId":1}"#).unwrap());
        r.now.queue_push(7, "save", r#"{"mediaId":2}"#).unwrap();
        data(&r.dir, NAME, &r.now).unwrap();
        let left: Vec<String> = r.now.queue_all(7).into_iter().map(|q| q.payload).collect();
        assert_eq!(left, vec![r#"{"mediaId":2}"#.to_string()]);
    }

    #[test]
    fn another_accounts_backup_is_refused_both_ways_and_changes_nothing() {
        let r = rig("account", |old| account(old, 8));
        r.now.kv_set("scrobble_delay_min", "2").unwrap();
        assert_eq!(data(&r.dir, NAME, &r.now).unwrap_err(), OTHER_ACCOUNT);
        assert_eq!(lists(&r.dir, NAME, &r.now).err().unwrap(), OTHER_ACCOUNT);
        r.now.kv_set("profile_mode", "local").unwrap();
        assert_eq!(data(&r.dir, NAME, &r.now).unwrap_err(), OTHER_ACCOUNT);
        assert_eq!(r.now.kv_get("scrobble_delay_min").as_deref(), Some("2"));
        assert!(r.kept().is_empty() && r.leftovers() == 0);
    }

    #[test]
    fn a_damaged_or_a_newer_file_is_refused_and_a_name_cannot_leave_the_folder() {
        let r = rig("damaged", |_| {});
        let file = r.dir.join("backups").join(NAME);
        rusqlite::Connection::open(&file).unwrap().execute_batch("PRAGMA user_version = 9999;").unwrap();
        assert_eq!(data(&r.dir, NAME, &r.now).unwrap_err(), NEWER);
        std::fs::write(&file, b"not a database at all").unwrap();
        assert_eq!(data(&r.dir, NAME, &r.now).unwrap_err(), UNREADABLE);
        assert_eq!(lists(&r.dir, NAME, &r.now).err().unwrap(), UNREADABLE);
        // An empty file is a valid empty database to SQLite, and no backup of Karasu's.
        std::fs::write(&file, b"").unwrap();
        assert_eq!(data(&r.dir, NAME, &r.now).unwrap_err(), UNREADABLE);
        assert_eq!(data(&r.dir, "../karasu.db", &r.now).unwrap_err(), UNREADABLE);
    }

    #[test]
    fn the_lists_are_the_accounts_own_or_the_local_one() {
        let r = rig("lists", |old| {
            old.cache_list(7, "ANIME", r#"[{"name":"Watching"}]"#).unwrap();
            old.cache_list(8, "MANGA", r#"[{"name":"Somebody else"}]"#).unwrap();
        });
        let old = lists(&r.dir, NAME, &r.now).unwrap();
        assert_eq!((old.anime.as_str(), old.manga.as_str()), (r#"[{"name":"Watching"}]"#, "[]"));
        assert_eq!(old.score_format, "POINT_10");
        let local = rig("local", |old| {
            old.kv_set("profile_mode", "local").unwrap();
            old.local_upsert(LocalWrite { media_id: 5, media_type: "ANIME", status: Some("CURRENT"), ..blank() }).unwrap();
        });
        local.now.kv_set("profile_mode", "local").unwrap();
        assert!(lists(&local.dir, NAME, &local.now).unwrap().anime.contains(r#""mediaId":5"#));
    }
}
