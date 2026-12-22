//! Daily local snapshots of `karasu.db`, one per civil UTC day, keeping the newest N and touching only names it wrote.

use crate::db::Db;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const BACKUP_ENABLED_KEY: &str = "backup_enabled";
const BACKUP_KEEP_KEY: &str = "backup_keep";
const DEFAULT_KEEP: usize = 7;
/// A sanity rail, not a policy: sixty daily files of a small database.
const MAX_KEEP: usize = 60;

pub(crate) fn read_enabled(db: &Db) -> bool {
    db.kv_get(BACKUP_ENABLED_KEY).as_deref() != Some("0")
}

pub(crate) fn read_keep(db: &Db) -> usize {
    db.kv_get(BACKUP_KEEP_KEY)
        .and_then(|v| v.parse().ok())
        .filter(|&n| (1..=MAX_KEEP).contains(&n))
        .unwrap_or(DEFAULT_KEEP)
}

/// `karasu-YYYYMMDD.db` for the instant, in civil UTC so a travel day cannot write two files for one day.
fn backup_name(epoch_secs: i64) -> String {
    let (y, m, d) = crate::logging::civil_date(epoch_secs);
    format!("karasu-{y:04}{m:02}{d:02}.db")
}

fn is_backup_name(name: &str) -> bool {
    const PREFIX: &str = "karasu-";
    name.len() == "karasu-00000000.db".len()
        && name.starts_with(PREFIX)
        && name.ends_with(".db")
        && name[PREFIX.len()..PREFIX.len() + 8]
            .bytes()
            .all(|b| b.is_ascii_digit())
}

/// How many copies are kept of the states a restore or a portable switch replaced.
const KEPT: usize = 3;

/// `karasu-YYYYMMDD-HHMMSS.db`, a replaced state; the daily prune and `restore_newest` leave it alone.
fn kept_name(epoch_secs: i64) -> String {
    let (day, secs) = (backup_name(epoch_secs), epoch_secs.rem_euclid(86_400));
    format!("{}-{:02}{:02}{:02}.db", day.trim_end_matches(".db"), secs / 3600, secs / 60 % 60, secs % 60)
}

fn is_kept_name(name: &str) -> bool {
    let Some((day, time)) = name.strip_suffix(".db").and_then(|n| n.rsplit_once('-')) else {
        return false;
    };
    is_backup_name(&format!("{day}.db")) && time.len() == 6 && time.bytes().all(|b| b.is_ascii_digit())
}

/// A backup as the restore assistant lists it.
#[derive(serde::Serialize, specta::Type, Debug, PartialEq)]
pub struct BackupFile {
    pub name: String,
    /// When it was written, unix seconds.
    pub at: crate::commands::Num,
    pub size: crate::commands::Num,
    /// A replaced state, rather than a day's own backup.
    pub kept: bool,
}

/// Every backup in the folder, the newest first.
pub(crate) fn list(data_dir: &Path) -> Vec<BackupFile> {
    let Ok(dir) = std::fs::read_dir(data_dir.join("backups")) else {
        return Vec::new();
    };
    let mut files: Vec<BackupFile> = dir
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let kept = is_kept_name(&name);
            let meta = entry.metadata().ok().filter(|m| m.is_file() && (kept || is_backup_name(&name)))?;
            let at = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
            Some(BackupFile { name, at: crate::commands::Num(at as i64), size: crate::commands::Num(meta.len() as i64), kept })
        })
        .collect();
    files.sort_by(|a, b| (b.at.0, &b.name).cmp(&(a.at.0, &a.name)));
    files
}

/// The file behind a listed name, or nothing for a name this module never writes, so no path can be smuggled in.
pub(crate) fn path_of(data_dir: &Path, name: &str) -> Option<PathBuf> {
    (is_backup_name(name) || is_kept_name(name)).then(|| data_dir.join("backups").join(name))
}

/// The schema version of a backup that would open and is one of Karasu's, since an empty file is a valid database too.
pub(crate) fn readable_version(path: &Path) -> Option<i64> {
    if !path.is_file() || !is_readable_database(path) {
        return None;
    }
    let conn = rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let ours: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'kv'", [], |r| r.get(0))
        .ok()?;
    let version = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).ok()?;
    (ours == 1).then_some(version)
}

/// Writes the present state beside the backups before something replaces it, and lets go of the oldest such copies.
pub(crate) fn keep_present(data_dir: &Path, db: &Db) -> Result<(), String> {
    let dir = data_dir.join("backups");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create the backup folder: {e}"))?;
    db.snapshot_over(&dir.join(kept_name(now_secs())))?;
    prune_kept(data_dir);
    Ok(())
}

fn prune_kept(data_dir: &Path) {
    for old in list(data_dir).into_iter().filter(|f| f.kept).skip(KEPT) {
        let _ = std::fs::remove_file(data_dir.join("backups").join(old.name));
    }
}

/// Puts a copy of `db` in place of the closed database in `data_dir`, which moves beside the backups as a kept state.
pub(crate) fn replace_present(data_dir: &Path, db: &Db) -> Result<(), String> {
    let dir = data_dir.join("backups");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create the backup folder: {e}"))?;
    let (present, fresh) = (data_dir.join("karasu.db"), data_dir.join("karasu.db.replacing"));
    let _ = std::fs::remove_file(&fresh);
    db.snapshot_to(&fresh)?;
    // A read makes SQLite undo an interrupted write, whose journal would otherwise be applied to the new file.
    let _ = rusqlite::Connection::open(&present).and_then(|c| c.query_row("PRAGMA quick_check", [], |_| Ok(())));
    let kept = dir.join(kept_name(now_secs()));
    let moved = std::fs::rename(&present, &kept).and_then(|()| {
        std::fs::rename(&fresh, &present).inspect_err(|_| {
            let _ = std::fs::rename(&kept, &present);
        })
    });
    if let Err(e) = moved {
        let _ = std::fs::remove_file(&fresh);
        return Err(format!("Could not replace the database: {e}"));
    }
    // Dated now, because the prune goes by age and this may be a database nobody has used for a year.
    if let Ok(file) = std::fs::File::options().write(true).open(&kept) {
        let _ = file.set_modified(std::time::SystemTime::now());
    }
    prune_kept(data_dir);
    Ok(())
}

/// Which files to delete given a listing and how many to keep; `YYYYMMDD` sorts chronologically as text.
fn prune_candidates(names: &[String], keep: usize) -> Vec<String> {
    let mut ours: Vec<&String> = names.iter().filter(|n| is_backup_name(n)).collect();
    ours.sort();
    let excess = ours.len().saturating_sub(keep);
    ours.into_iter().take(excess).cloned().collect()
}

pub(crate) fn write_settings(db: &Db, enabled: bool, keep: usize) -> Result<(), String> {
    db.kv_set(BACKUP_ENABLED_KEY, if enabled { "1" } else { "0" })?;
    db.kv_set(BACKUP_KEEP_KEY, &keep.clamp(1, MAX_KEEP).to_string())
}

fn now_secs() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Whether a file is a database that would open; `quick_check` catches a truncated snapshot without reading the whole file.
fn is_readable_database(path: &Path) -> bool {
    rusqlite::Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .and_then(|c| c.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0)))
    .map(|answer| answer == "ok")
    .unwrap_or(false)
}

/// The database's journal, which SQLite finds by name alone, so the two only ever move together.
fn journal_of(db: &Path) -> PathBuf {
    let mut name = db.as_os_str().to_owned();
    name.push("-journal");
    name.into()
}

/// The first `karasu.db.unreadable`, `.unreadable.2` and so on that is free, so an earlier file is never overwritten.
fn aside_path(data_dir: &Path) -> PathBuf {
    let plain = data_dir.join("karasu.db.unreadable");
    let taken = |p: &Path| p.exists() || journal_of(p).exists();
    std::iter::once(plain).chain((2..).map(|n| data_dir.join(format!("karasu.db.unreadable.{n}")))).find(|p| !taken(p)).expect("endless")
}

/// Swaps the finished database in, with the broken one and its journal set aside, or leaves everything where it was.
fn swap_in(data_dir: &Path, ready: &Path) -> std::io::Result<()> {
    let target = data_dir.join("karasu.db");
    let aside = aside_path(data_dir);
    let moves = [(journal_of(&target), journal_of(&aside)), (target.clone(), aside)];
    let mut moved = Vec::new();
    let done = moves
        .iter()
        .filter(|(from, _)| from.exists())
        .try_for_each(|(from, to)| std::fs::rename(from, to).map(|()| moved.push((from, to))))
        .and_then(|()| std::fs::rename(ready, &target));
    if done.is_err() {
        for (from, to) in moved {
            if let Err(e) = std::fs::rename(to, from) {
                crate::logging::error("backups", format!("cannot put the database back: {e}"));
            }
        }
    }
    done
}

/// Puts the newest backup that opens in place of a database that will not, keeping the broken file aside.
pub fn restore_newest(data_dir: &Path) -> Option<PathBuf> {
    let dir = data_dir.join("backups");
    let mut names: Vec<String> = std::fs::read_dir(&dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| is_backup_name(n))
        .collect();
    // Newest first: the names carry a sortable date, which is why `backup_name` shapes them as it does.
    names.sort_unstable_by(|a, b| b.cmp(a));

    // Copied and opened here first, so the user's own file is not touched until its replacement is known to work.
    let staging = data_dir.join("restore-start");
    let ready = staging.join("karasu.db");
    let mut from = None;
    for name in names {
        let candidate = dir.join(&name);
        if !is_readable_database(&candidate) {
            crate::logging::warn("backups", format!("{name} is not readable either; trying older"));
            continue;
        }
        let _ = std::fs::remove_dir_all(&staging);
        let copied = std::fs::create_dir_all(&staging).and_then(|()| std::fs::copy(&candidate, &ready));
        if let Err(e) = copied {
            crate::logging::error("backups", format!("cannot copy {name}: {e}"));
            break;
        }
        if let Err(e) = Db::open(staging.clone()) {
            crate::logging::warn("backups", format!("{name} will not open either; trying older: {e}"));
            continue;
        }
        match swap_in(data_dir, &ready) {
            Ok(()) => {
                crate::logging::info("backups", format!("restored the database from {name}"));
                from = Some(candidate);
            }
            Err(e) => crate::logging::error("backups", format!("cannot put {name} in place: {e}")),
        }
        break;
    }
    let _ = std::fs::remove_dir_all(&staging);
    from
}

/// Opens the database, or gives the newest backup one attempt when it will not open; an error ends the launch.
pub fn open_or_restore(data_dir: &Path) -> Result<Db, String> {
    let first = match Db::open(data_dir.to_path_buf()) {
        Ok(db) => return Ok(db),
        Err(e) => e,
    };
    crate::logging::error("db", format!("cannot open the database: {first}"));
    if restore_newest(data_dir).is_none() {
        crate::logging::error("db", "no usable backup to restore from");
        return Err(first);
    }
    Db::open(data_dir.to_path_buf())
        .inspect_err(|e| crate::logging::error("db", format!("the restored database will not open either: {e}")))
}

/// One pass: today's snapshot if absent, then the prune; also called directly when the setting is switched on.
pub(crate) fn run_once(app: &AppHandle) {
    let db = app.state::<Db>();
    if !read_enabled(&db) {
        return;
    }
    let Ok(base) = app.path().app_data_dir() else {
        return;
    };
    let dir = crate::portable::data_dir(base).join("backups");
    if let Err(e) = std::fs::create_dir_all(&dir) {
        crate::logging::warn("backup", format!("cannot create the backup folder: {e}"));
        return;
    }

    let name = backup_name(now_secs());
    let today = dir.join(&name);
    // Keep the readability check; a truncated snapshot would otherwise hold a retained slot until restore time.
    if !today.exists() || !is_readable_database(&today) {
        if today.exists() {
            crate::logging::warn(
                "backup",
                format!("{name} is not a readable database; writing it again"),
            );
            if let Err(e) = std::fs::remove_file(&today) {
                // `VACUUM INTO` refuses an existing destination, so a file that cannot be removed cannot be replaced.
                crate::logging::warn("backup", format!("could not remove {name}: {e}"));
                return;
            }
        }
        match db.snapshot_to(&today) {
            Ok(()) => crate::logging::info("backup", format!("wrote {name}")),
            Err(e) => {
                crate::logging::warn("backup", format!("could not write {name}: {e}"));
                return;
            }
        }
    }

    let names: Vec<String> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.filter_map(|entry| entry.ok()?.file_name().into_string().ok())
                .collect()
        })
        .unwrap_or_default();
    for stale in prune_candidates(&names, read_keep(&db)) {
        if let Err(e) = std::fs::remove_file(dir.join(&stale)) {
            crate::logging::warn("backup", format!("could not prune {stale}: {e}"));
        }
    }
}

pub fn spawn(app: AppHandle) {
    crate::logging::supervise("backups", move || {
        let app = app.clone();
        async move {
            loop {
                // `spawn_blocking`, not a bare call: `VACUUM INTO` would park a runtime worker shared with the AniList client.
                let handle = app.clone();
                if let Err(e) = tokio::task::spawn_blocking(move || run_once(&handle)).await {
                    crate::logging::warn("backup", format!("the backup pass failed: {e}"));
                }
                tokio::time::sleep(std::time::Duration::from_secs(60 * 60)).await;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_kept_state_has_a_name_of_its_own_that_the_daily_prune_never_touches() {
        let name = kept_name(1_709_164_800 + 3 * 3600 + 25 * 60 + 9);
        assert_eq!(name, "karasu-20240229-032509.db");
        assert!(is_kept_name(&name) && !is_backup_name(&name));
        for odd in ["karasu-20240229.db", "karasu-20240229-03250.db", "../karasu-20240229-032509.db", "karasu-20240229-03250x.db"] {
            assert!(!is_kept_name(odd), "{odd}");
        }
        assert!(prune_candidates(&[name, "karasu-20240229.db".into()], 1).is_empty());
    }

    #[test]
    fn the_list_names_only_our_files_and_a_kept_state_lets_go_of_the_oldest() {
        let dir = std::env::temp_dir().join(format!("karasu-backup-list-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(list(&dir).is_empty(), "no folder is no backup");
        let backups = dir.join("backups");
        std::fs::create_dir_all(&backups).unwrap();
        for name in ["karasu-20240101.db", "karasu-20240101-000001.db", "karasu-20240101-000002.db", "karasu-20240101-000003.db", "notes.txt"] {
            std::fs::write(backups.join(name), b"x").unwrap();
        }
        assert_eq!(list(&dir).len(), 4);
        keep_present(&dir, &crate::db::tests::mem_db()).unwrap();
        let after = list(&dir);
        assert_eq!(after.iter().filter(|f| f.kept).count(), KEPT);
        assert!(after.iter().any(|f| f.name == "karasu-20240101.db"));
        assert!(after.iter().any(|f| f.kept && f.size.0 > 1), "and the one just written is among them");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_name_is_the_civil_utc_day() {
        assert_eq!(backup_name(0), "karasu-19700101.db");
        // A leap day, to lean on the era arithmetic rather than a happy path.
        assert_eq!(backup_name(1_709_164_800), "karasu-20240229.db");
        assert_eq!(backup_name(1_786_000_000), "karasu-20260806.db");
    }

    #[test]
    fn pruning_keeps_the_newest_and_ignores_what_it_did_not_write() {
        let names = vec![
            "karasu-20260801.db".to_string(),
            "karasu-20260803.db".to_string(),
            "karasu-20260802.db".to_string(),
            "karasu.db".to_string(),
            "karasu-notadate.db".to_string(),
            "unrelated.txt".to_string(),
        ];
        assert_eq!(prune_candidates(&names, 2), vec!["karasu-20260801.db"]);
        assert!(prune_candidates(&names, 3).is_empty());
        assert!(prune_candidates(&[], 7).is_empty());
    }

    #[test]
    fn only_this_modules_names_are_candidates() {
        assert!(is_backup_name("karasu-20260814.db"));
        assert!(!is_backup_name("karasu.db"));
        assert!(!is_backup_name("karasu-2026081.db"));
        assert!(!is_backup_name("karasu-2026081411.db"));
        assert!(!is_backup_name("karasu-abcdefgh.db"));
        assert!(!is_backup_name("karasu-20260814.db.bak"));
    }

    /// Proves a database that will not open is replaced by the newest readable snapshot, skipping a corrupt newer one.
    #[test]
    fn a_broken_database_is_replaced_by_the_newest_readable_backup() {
        let dir = std::env::temp_dir().join(format!("karasu-restore-{}", std::process::id()));
        let backups = dir.join("backups");
        std::fs::create_dir_all(&backups).unwrap();

        // Two real databases, and a newer one that is not.
        for (name, good) in [("karasu-20260829.db", true), ("karasu-20260830.db", true)] {
            let path = backups.join(name);
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch("CREATE TABLE marker (which TEXT);").unwrap();
            conn.execute("INSERT INTO marker (which) VALUES (?1)", [name]).unwrap();
            drop(conn);
            assert_eq!(is_readable_database(&path), good);
        }
        std::fs::write(backups.join("karasu-20260831.db"), b"not a database").unwrap();
        std::fs::write(dir.join("karasu.db"), b"also not a database").unwrap();

        let from = restore_newest(&dir).expect("a readable backup exists");
        assert!(
            from.ends_with("karasu-20260830.db"),
            "the newest *readable* one, skipping the corrupt newer file: {from:?}"
        );

        // The restored file is the one that was chosen, and the broken original is kept rather than thrown away.
        let conn = rusqlite::Connection::open(dir.join("karasu.db")).unwrap();
        let which: String = conn
            .query_row("SELECT which FROM marker", [], |r| r.get(0))
            .unwrap();
        assert_eq!(which, "karasu-20260830.db");
        drop(conn);
        assert!(dir.join("karasu.db.unreadable").exists(), "the user's own file is kept");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Proves nothing usable restores nothing, so the caller fails rather than starting empty and looking like data loss.
    #[test]
    fn no_usable_backup_restores_nothing() {
        let dir = std::env::temp_dir().join(format!("karasu-restore-none-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("backups")).unwrap();
        std::fs::write(dir.join("backups").join("karasu-20260830.db"), b"junk").unwrap();
        assert!(restore_newest(&dir).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Every file directly in the folder, by content, so a test can look for one wherever it was put.
    fn contents(dir: &Path) -> Vec<Vec<u8>> {
        std::fs::read_dir(dir).unwrap().flatten().filter_map(|e| std::fs::read(e.path()).ok()).collect()
    }

    /// Proves the user's own file outlives a backup that reads but will not open, however often the app is started.
    #[test]
    fn the_original_survives_every_start_after_a_restore_that_failed() {
        let dir = std::env::temp_dir().join(format!("karasu-restore-again-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("backups")).unwrap();
        // Readable to SQLite, and refused by the migrations, since the table the next one widens is missing.
        rusqlite::Connection::open(dir.join("backups/karasu-20260830.db"))
            .unwrap()
            .execute_batch("CREATE TABLE marker (which TEXT); PRAGMA user_version = 6;")
            .unwrap();
        let original = b"the user's own damaged file".to_vec();
        std::fs::write(dir.join("karasu.db"), &original).unwrap();
        for start in 1..=3 {
            assert!(open_or_restore(&dir).is_err());
            assert!(contents(&dir).contains(&original), "gone after start {start}");
            assert_eq!(std::fs::read(dir.join("karasu.db")).unwrap(), original, "and it never left its place");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Proves a second restore, long after the first, keeps the file the first one set aside.
    #[test]
    fn a_later_restore_keeps_what_an_earlier_one_set_aside() {
        let dir = std::env::temp_dir().join(format!("karasu-restore-later-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("backups")).unwrap();
        crate::db::tests::mem_db().snapshot_to(&dir.join("backups/karasu-20260830.db")).unwrap();
        for broken in [b"first damage", b"other damage"] {
            std::fs::write(dir.join("karasu.db"), broken).unwrap();
            drop(open_or_restore(&dir).expect("the backup opens"));
        }
        let all = contents(&dir);
        for broken in [b"first damage", b"other damage"] {
            assert_eq!(all.iter().filter(|c| c.as_slice() == broken).count(), 1);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Proves a failed swap leaves the database and its journal where they were, and a good one moves both aside.
    #[test]
    fn a_swap_moves_the_journal_with_its_database_or_moves_nothing() {
        let dir = std::env::temp_dir().join(format!("karasu-restore-swap-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("karasu.db"), b"db").unwrap();
        std::fs::write(dir.join("karasu.db-journal"), b"journal").unwrap();
        assert!(swap_in(&dir, &dir.join("not there")).is_err());
        assert_eq!(std::fs::read(dir.join("karasu.db")).unwrap(), b"db");
        assert_eq!(std::fs::read(dir.join("karasu.db-journal")).unwrap(), b"journal");
        assert_eq!(contents(&dir).len(), 2);
        std::fs::write(dir.join("ready"), b"new").unwrap();
        swap_in(&dir, &dir.join("ready")).unwrap();
        assert_eq!(std::fs::read(dir.join("karasu.db")).unwrap(), b"new");
        assert!(!dir.join("karasu.db-journal").exists(), "it would be played into the restored database");
        assert_eq!(std::fs::read(dir.join("karasu.db.unreadable-journal")).unwrap(), b"journal");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
