//! Language packs for the on-device translation of descriptions: fetched on request, checked, kept in the data folder.

use sha2::{Digest, Sha256};
use std::future::Future;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::Duration;
use tokio::sync::watch;

use crate::sync::{LockExt, RwLockExt};

/// One file of a pack; its sizes and its hash are compiled in, so a server can fail to send it but never choose it.
pub struct PackFile {
    pub kind: &'static str,
    pub name: &'static str,
    pub size: u64,
    /// How large it is on the way, as gzip.
    pub packed: u64,
    pub sha256: &'static str,
}

pub struct Pack {
    pub lang: &'static str,
    /// The folder a fetch fills, and the one a removed pack is deleted from.
    part: &'static str,
    old: &'static str,
    /// Where in Mozilla's store its files are; each model has a folder of its own, so another one is another address.
    folder: &'static str,
    pub files: [PackFile; 3],
}

/// Mozilla's Firefox Translations models, English to the language named (MPL-2.0).
const PACKS: &[Pack] = &[
    Pack {
        lang: "de",
        part: "de.part",
        old: "de.old",
        folder: "models/en-de/retrain_hr_fix_names_SCgGhxUPQ2WAECHLRtzrMg/exported",
        files: [
            PackFile { kind: "model", name: "model.ende.intgemm.alphas.bin", size: 31_561_787, packed: 22_992_073, sha256: "8df29d9494d19f47fd5d97c6a73474c6f657e9f81c1a607c431d02befdf3810f" },
            PackFile { kind: "lex", name: "lex.50.50.ende.s2t.bin", size: 4_347_672, packed: 2_314_750, sha256: "7ed39f1cffbd68a27ddf05bbfe068de2060f1d7e69f1a20e27ae923551dd7393" },
            PackFile { kind: "vocab", name: "vocab.ende.spm", size: 810_073, packed: 413_879, sha256: "69f730becafa48e3bb2c244eab66456877c08959a02f2bd5519b5a3088b62f9c" },
        ],
    },
    Pack {
        lang: "es",
        part: "es.part",
        old: "es.old",
        folder: "models/en-es/retrain_hr_fix_names_CUAEXUHoQum_cFqh-ZAryw/exported",
        files: [
            PackFile { kind: "model", name: "model.enes.intgemm.alphas.bin", size: 31_561_787, packed: 22_698_792, sha256: "3b1c399511c01c84c36fae5c0524df44096288efdc8236e182b5c97d7ad2244c" },
            PackFile { kind: "lex", name: "lex.50.50.enes.s2t.bin", size: 4_198_436, packed: 2_265_250, sha256: "7d51237c0a07027dcd61643cfbbb0f8c48597d19907ef53d2cae9d6bec2cf25c" },
            PackFile { kind: "vocab", name: "vocab.enes.spm", size: 816_054, packed: 409_312, sha256: "5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad" },
        ],
    },
];

/// How long a server may send nothing before the fetch gives up.
const STALL: Duration = Duration::from_secs(15);

/// Held while a pack's file is read, and by a removal, which waits for it: Windows moves no folder with an open file.
static READING: RwLock<()> = RwLock::new(());

/// How often a refused move is tried; Windows refuses one while any program, such as a scanner, has a file in it open.
const MOVE_TRIES: u32 = if cfg!(windows) { 20 } else { 1 };
const MOVE_PAUSE: Duration = Duration::from_millis(100);

type Outcome = Result<(), String>;

struct Running {
    lang: &'static str,
    received: u64,
    ended: watch::Receiver<Option<Outcome>>,
}

/// The one fetch that may run at a time, so a page opened meanwhile can show it and wait for it.
pub struct Fetches(Mutex<Option<Running>>);

/// Stands for the running fetch; dropping it makes room for the next one.
pub struct Fetching<'a> {
    fetches: &'a Fetches,
    ended: watch::Sender<Option<Outcome>>,
}

impl Fetches {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }

    pub fn begin(&self, lang: &'static str) -> Result<Fetching<'_>, String> {
        let mut running = self.0.guard();
        if running.is_some() {
            return Err("busy: a pack is already being fetched".into());
        }
        let (sender, ended) = watch::channel(None);
        *running = Some(Running { lang, received: 0, ended });
        Ok(Fetching { fetches: self, ended: sender })
    }

    /// Runs `act` with the language being fetched; no fetch starts meanwhile, so `act` may clear folders.
    pub fn hold<T>(&self, act: impl FnOnce(Option<&str>) -> T) -> T {
        act(self.0.guard().as_ref().map(|r| r.lang))
    }

    /// How many bytes of this language have arrived, or none where it is not being fetched.
    pub fn received(&self, lang: &str) -> Option<u64> {
        self.0.guard().as_ref().filter(|r| r.lang == lang).map(|r| r.received)
    }

    /// Waits for the running fetch of this language and answers its result, or none where there is no such fetch.
    pub async fn follow(&self, lang: &str) -> Option<Outcome> {
        let mut ended = self.0.guard().as_ref().filter(|r| r.lang == lang)?.ended.clone();
        let outcome = ended.wait_for(Option::is_some).await.ok().and_then(|o| o.clone());
        Some(outcome.unwrap_or_else(|| Err("other: the fetch ended without a result".into())))
    }
}

impl Fetching<'_> {
    pub fn received(&self, bytes: u64) {
        if let Some(running) = self.fetches.0.guard().as_mut() {
            running.received = bytes;
        }
    }

    /// Tells whoever follows this fetch what it came to.
    pub fn end(self, outcome: &Outcome) {
        self.ended.send_replace(Some(outcome.clone()));
    }
}

impl Drop for Fetching<'_> {
    fn drop(&mut self) {
        *self.fetches.0.guard() = None;
    }
}

pub fn pack(lang: &str) -> Option<&'static Pack> {
    PACKS.iter().find(|p| p.lang == lang)
}

impl Pack {
    /// What it takes on the device.
    pub fn size(&self) -> u64 {
        self.files.iter().map(|f| f.size).sum()
    }

    /// What comes over the line.
    pub fn download(&self) -> u64 {
        self.files.iter().map(|f| f.packed).sum()
    }
}

/// The store that mozilla/firefox-translations-models names for its models, not the service Firefox itself updates from.
const STORE: &str = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data";

/// Where the packs come from; only a test build names another server, and only while it is compiled.
pub const fn base_url() -> &'static str {
    match option_env!("KARASU_PACK_BASE") {
        Some(url) => url,
        None => STORE,
    }
}

/// Android leaves this folder out of its backup, which is refused whole once an app brings more than 25 MB.
pub const FOLDER: &str = "translation";

fn address(base: &str, pack: &Pack, file: &PackFile) -> String {
    format!("{base}/{}/{}.gz", pack.folder, file.name)
}

fn root(data: &Path) -> PathBuf {
    data.join(FOLDER)
}

pub fn dir(data: &Path, pack: &Pack) -> PathBuf {
    root(data).join(pack.lang)
}

fn part_dir(data: &Path, pack: &Pack) -> PathBuf {
    root(data).join(pack.part)
}

/// Where a pack waits to be deleted, so a removal that halts never leaves a broken one in its place.
fn old_dir(data: &Path, pack: &Pack) -> PathBuf {
    root(data).join(pack.old)
}

/// Whether every file is there at its full size; the folder only gets its name after the hashes matched.
pub fn installed(data: &Path, pack: &Pack) -> bool {
    let dir = dir(data, pack);
    pack.files.iter().all(|f| std::fs::metadata(dir.join(f.name)).is_ok_and(|m| m.len() == f.size))
}

/// Every pack this device holds whole, for the settings that remove one.
pub fn on_disk(data: &Path) -> Vec<&'static Pack> {
    PACKS.iter().filter(|p| installed(data, p)).collect()
}

/// Clears what a closed fetch or a halted removal left; `fetching` names the pack whose folder a fetch still fills.
pub fn sweep(data: &Path, fetching: Option<&str>) {
    PACKS.iter().for_each(|pack| sweep_pack(data, pack, fetching));
}

fn sweep_pack(data: &Path, pack: &Pack, fetching: Option<&str>) {
    clear_leftover(data, pack, pack.old);
    if fetching != Some(pack.lang) {
        clear_leftover(data, pack, pack.part);
    }
}

/// Deletes a folder nobody needs any more; one the disk keeps is a warning, said once until it goes or changes.
fn clear_leftover(data: &Path, pack: &Pack, name: &'static str) {
    match clear(&root(data).join(name)) {
        Ok(()) => crate::logging::settled(name),
        Err(e) => {
            let message = format!("language pack {}: could not delete the leftover {name}: {e}", pack.lang);
            crate::logging::warn_changed("translation", name, message);
        }
    }
}

/// Deletes a folder; one that is not there is already gone.
fn clear(folder: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(folder) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("disk: {e}")),
        _ => Ok(()),
    }
}

/// Runs `attempt` until it is not refused any more, at most `tries` times.
fn patiently(tries: u32, mut attempt: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    for _ in 1..tries {
        match attempt() {
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => std::thread::sleep(MOVE_PAUSE),
            done => return done,
        }
    }
    attempt()
}

fn move_folder(from: &Path, to: &Path) -> Result<(), String> {
    patiently(MOVE_TRIES, || std::fs::rename(from, to)).map_err(|e| format!("disk: {e}"))
}

/// Moves the pack out of its place in one step before deleting it, so an error always means it is still whole.
fn remove(data: &Path, pack: &Pack) -> Result<(), String> {
    let (dir, old) = (dir(data, pack), old_dir(data, pack));
    let _reads_done = READING.write_guard();
    if matches!(dir.try_exists(), Ok(false)) {
        return Ok(());
    }
    clear(&old)?;
    move_folder(&dir, &old)?;
    // The pack is gone either way; what the disk keeps now goes with the next sweep.
    clear_leftover(data, pack, pack.old);
    Ok(())
}

/// Deletes a pack on the user's press; the one being fetched is refused, since its fetch still writes there.
pub fn remove_on_request(data: &Path, pack: &Pack, fetching: Option<&str>) -> Result<(), String> {
    if fetching == Some(pack.lang) {
        return Err("busy: this pack is being fetched".into());
    }
    remove(data, pack)
}

/// Fetches the pack beside its final place and moves it there once every file matches; `stop` ends it early.
pub async fn fetch(
    data: &Path,
    pack: &Pack,
    base: &str,
    mut progress: impl FnMut(u64),
    stop: impl Future<Output = ()>,
) -> Result<(), String> {
    let part = part_dir(data, pack);
    remove(data, pack)?;
    clear(&part)?;
    let result = tokio::select! {
        result = fetch_into(&part, pack, base, &mut progress) => result,
        () = stop => Err("cancelled: stopped by the user".into()),
    };
    let result = result.and_then(|()| move_folder(&part, &dir(data, pack)));
    if result.is_err() {
        clear_leftover(data, pack, pack.part);
    }
    result
}

/// The file being unpacked into; it takes no more bytes than it should hold, whatever the packed ones claim.
struct Unpacked {
    file: std::fs::File,
    left: u64,
    hasher: Sha256,
    /// What the disk said, so its refusal is not taken for a damaged file.
    disk: Option<String>,
}

impl Unpacked {
    fn new(file: std::fs::File, size: u64) -> Self {
        Self { file, left: size, hasher: Sha256::new(), disk: None }
    }
}

impl Write for Unpacked {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if bytes.len() as u64 > self.left {
            return Err(std::io::Error::other("longer than it should be"));
        }
        self.file.write_all(bytes).inspect_err(|e| self.disk = Some(e.to_string()))?;
        self.hasher.update(bytes);
        self.left -= bytes.len() as u64;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}

/// Why a server refused a file: gone for good is told apart, since trying again would not help.
fn refusal(status: reqwest::StatusCode) -> String {
    match status.as_u16() {
        403 | 404 | 410 => format!("gone: the store answered {status}"),
        _ => format!("network: the store answered {status}"),
    }
}

async fn fetch_into(part: &Path, pack: &Pack, base: &str, progress: &mut impl FnMut(u64)) -> Result<(), String> {
    std::fs::create_dir_all(part).map_err(|e| format!("disk: {e}"))?;
    // Unpacked here and not by the client, which would hide how much of the file has come.
    let client = crate::net::client_builder()
        .no_gzip()
        .referer(false)
        .connect_timeout(STALL)
        .read_timeout(STALL)
        .build()
        .map_err(|e| format!("network: {e}"))?;
    let mut received = 0;
    for file in &pack.files {
        let mut answer = client.get(address(base, pack, file)).send().await.map_err(|e| format!("network: {e}"))?;
        if !answer.status().is_success() {
            return Err(refusal(answer.status()));
        }
        let out = std::fs::File::create(part.join(file.name)).map_err(|e| format!("disk: {e}"))?;
        let mut out = flate2::write::GzDecoder::new(Unpacked::new(out, file.size));
        let not_it = |out: &mut Unpacked, e: std::io::Error| match out.disk.take() {
            Some(disk) => format!("disk: {disk}"),
            None => format!("checksum: {} does not unpack to the file Karasu expects: {e}", file.name),
        };
        let mut packed = 0;
        while let Some(chunk) = answer.chunk().await.map_err(|e| format!("network: {e}"))? {
            packed += chunk.len() as u64;
            if packed > file.packed {
                return Err(format!("checksum: {} is longer than it should be", file.name));
            }
            if let Err(e) = out.write_all(&chunk) {
                return Err(not_it(out.get_mut(), e));
            }
            received += chunk.len() as u64;
            progress(received);
        }
        if packed < file.packed {
            return Err(format!("network: {} ended early", file.name));
        }
        if let Err(e) = out.try_finish() {
            return Err(not_it(out.get_mut(), e));
        }
        let out = out.get_mut();
        let hash: String = std::mem::take(&mut out.hasher).finalize().iter().map(|b| format!("{b:02x}")).collect();
        if out.left > 0 || hash != file.sha256 {
            return Err(format!("checksum: {} is not the file Karasu expects", file.name));
        }
    }
    Ok(())
}

/// The bytes of one installed file, for the worker that runs the engine.
pub fn read(data: &Path, pack: &Pack, kind: &str) -> Result<Vec<u8>, String> {
    let file = pack.files.iter().find(|f| f.kind == kind).ok_or("disk: no such file")?;
    let _reading = READING.read_guard();
    std::fs::read(dir(data, pack).join(file.name)).map_err(|e| {
        crate::logging::warn("translation", format!("language pack {}: could not read {}: {e}", pack.lang, file.name));
        format!("disk: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::{pending, ready};

    const HELLO: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    /// What the store holds for a file of these bytes.
    fn gz(bytes: &[u8]) -> Vec<u8> {
        let mut packed = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        packed.write_all(bytes).unwrap();
        packed.finish().unwrap()
    }

    /// Three files that unpack to "hello" and come in as many bytes as named.
    fn small(packed: usize) -> Pack {
        let file = |kind, name| PackFile { kind, name, size: 5, sha256: HELLO, packed: packed as u64 };
        let files = [file("model", "m.bin"), file("lex", "l.bin"), file("vocab", "v.spm")];
        Pack { lang: "xx", part: "xx.part", old: "xx.old", folder: "models/xx/run/exported", files }
    }

    fn data(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("karasu-packs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// Sparse files of the real sizes, which is all that being listed asks about.
    fn lay(folder: PathBuf, files: &[PackFile]) {
        std::fs::create_dir_all(&folder).unwrap();
        files.iter().for_each(|f| std::fs::File::create(folder.join(f.name)).unwrap().set_len(f.size).unwrap());
    }

    fn listed(data: &Path) -> Vec<&'static str> {
        on_disk(data).iter().map(|p| p.lang).collect()
    }

    /// A store on this machine that answers every address with the same bytes and notes what it was sent.
    fn store(head: &str, body: Vec<u8>) -> (String, std::sync::Arc<Mutex<Vec<String>>>) {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let (base, asked) = (format!("http://{}", listener.local_addr().unwrap()), std::sync::Arc::new(Mutex::new(Vec::new())));
        let (head, notes) = (format!("HTTP/1.1 {head}\r\nConnection: close\r\n\r\n"), asked.clone());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok);
                notes.guard().push(lines.by_ref().take_while(|l| !l.is_empty()).collect::<Vec<_>>().join("\n").to_lowercase());
                let _ = stream.write_all(&[head.as_bytes(), &body].concat());
            }
        });
        (base, asked)
    }

    fn ok(length: usize) -> String {
        format!("200 OK\r\nContent-Length: {length}")
    }

    #[tokio::test]
    async fn a_pack_is_fetched_packed_from_mozillas_folder_and_installed_unpacked() {
        let (packed, data) = (gz(b"hello"), data("ok"));
        let (pack, (base, asked)) = (small(packed.len()), store(&ok(packed.len()), packed.clone()));
        let mut last = 0;
        fetch(&data, &pack, &base, |n| last = n, pending()).await.unwrap();
        assert_eq!((last, pack.download()), (3 * packed.len() as u64, 3 * packed.len() as u64), "progress counts what is downloaded");
        let folder = "/models/xx/run/exported/";
        let host = base.trim_start_matches("http://");
        // All that is said: SECURITY.md promises nothing that names the reader or the app.
        let request = |name| format!("get {folder}{name} http/1.1\naccept: */*\nhost: {host}");
        assert_eq!(*asked.guard(), ["m.bin.gz", "l.bin.gz", "v.spm.gz"].map(request));
        assert!(installed(&data, &pack));
        assert_eq!(read(&data, &pack, "lex").unwrap(), b"hello");
        remove(&data, &pack).unwrap();
        assert!(!installed(&data, &pack));
        remove(&data, &pack).expect("removing twice is fine");
        assert_eq!(std::fs::read_dir(root(&data)).unwrap().count(), 0, "nothing stays");
    }

    #[tokio::test]
    async fn a_damaged_short_or_long_file_leaves_nothing_behind() {
        let good = gz(b"hello");
        let with = |at: usize| good.iter().enumerate().map(|(i, b)| if i == at { b ^ 0x10 } else { *b }).collect::<Vec<u8>>();
        let (n, bomb) = (good.len(), gz(&vec![0; 1 << 20]));
        for (name, body, claimed, packed, error) in [
            ("other", gz(b"jello"), n, n, "checksum"),
            ("damaged", with(12), n, n, "checksum"),
            ("its own sum", with(n - 6), n, n, "checksum"),
            ("no gzip", b"hello hello hello hello h".to_vec(), n, n, "checksum"),
            ("cut in the line", good[..12].to_vec(), n, n, "network"),
            ("cut in the store", good[..12].to_vec(), 12, n, "network"),
            ("cut, and the list says so", good[..12].to_vec(), 12, 12, "checksum"),
            ("one byte more", [&good[..], b"!"].concat(), n + 1, n, "checksum"),
            ("more, and the list says so", [&good[..], b"!!"].concat(), n + 2, n + 2, "checksum"),
            ("shorter unpacked", gz(b"hel"), gz(b"hel").len(), gz(b"hel").len(), "checksum"),
            ("longer unpacked", bomb.clone(), bomb.len(), bomb.len(), "checksum"),
        ] {
            let (data, pack) = (data(&name.replace([' ', ','], "-")), small(packed));
            let refused = fetch(&data, &pack, &store(&ok(claimed), body).0, |_| {}, pending()).await.expect_err(name);
            assert!(refused.starts_with(error), "{name}: {refused}");
            assert!(!installed(&data, &pack), "{name}");
            assert!(!part_dir(&data, &pack).exists(), "{name}");
        }
    }

    #[test]
    fn unpacking_never_writes_more_than_the_file_may_hold() {
        let folder = data("limit");
        std::fs::create_dir_all(&folder).unwrap();
        let mut out = Unpacked::new(std::fs::File::create(folder.join("f")).unwrap(), 5);
        assert!(out.write_all(&[0; 4096]).is_err());
        assert!(std::fs::metadata(folder.join("f")).unwrap().len() <= 5);
        assert!(out.disk.is_none(), "the file's fault and not the disk's");
    }

    #[tokio::test]
    async fn a_file_mozilla_took_away_is_told_apart_from_a_bad_line() {
        for (status, error) in [("404 Not Found", "gone"), ("410 Gone", "gone"), ("403 Forbidden", "gone"), ("500 Oops", "network"), ("429 Slow Down", "network")] {
            let (data, pack) = (data(&status[..3]), small(25));
            let refused = fetch(&data, &pack, &store(&format!("{status}\r\nContent-Length: 0"), vec![]).0, |_| {}, pending()).await.unwrap_err();
            assert!(refused.starts_with(error) && refused.contains(&status[..3]), "{status}: {refused}");
            assert!(!part_dir(&data, &pack).exists(), "{status}");
        }
    }

    /// The HTTP client unpacks such an answer by itself unless told not to, and the hash would then meet an unpacked file.
    #[tokio::test]
    async fn a_server_that_calls_the_packing_an_encoding_changes_nothing() {
        let (packed, data) = (gz(b"hello"), data("encoding"));
        let pack = small(packed.len());
        let base = store(&format!("{}\r\nContent-Encoding: gzip", ok(packed.len())), packed).0;
        fetch(&data, &pack, &base, |_| {}, pending()).await.unwrap();
        assert!(installed(&data, &pack));
    }

    /// The weekly check asks for the addresses in this list, and the app takes only what is compiled in here.
    #[test]
    fn the_list_of_packs_names_the_files_and_addresses_the_app_uses() {
        let list = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../packaging/bergamot/packs.json")).unwrap();
        let list: serde_json::Value = serde_json::from_str(&list).unwrap();
        let compiled_in = |p: &'static Pack| {
            p.files.iter().map(|f| {
                serde_json::json!({
                    "lang": p.lang, "kind": f.kind, "name": f.name, "size": f.size, "sha256": f.sha256,
                    "packed": f.packed, "source": address(STORE, p, f),
                })
            })
        };
        assert_eq!(PACKS.iter().flat_map(compiled_in).collect::<Vec<_>>(), *list["files"].as_array().unwrap());
    }

    #[tokio::test]
    async fn a_server_that_is_not_there_is_a_network_error() {
        let refused = fetch(&data("nobody"), &small(25), "http://127.0.0.1:9", |_| {}, pending()).await.unwrap_err();
        assert!(refused.starts_with("network"), "{refused}");
    }

    #[tokio::test]
    async fn a_stopped_fetch_says_so_and_leaves_nothing_behind() {
        let (data, pack) = (data("stop"), small(25));
        let refused = fetch(&data, &pack, &store(&ok(25), gz(b"hello")).0, |_| {}, ready(())).await.unwrap_err();
        assert!(refused.starts_with("cancelled"), "{refused}");
        assert!(!installed(&data, &pack));
        assert!(!part_dir(&data, &pack).exists());
    }

    #[tokio::test]
    async fn a_page_opened_during_a_fetch_sees_how_far_it_is_and_gets_its_result() {
        let fetches = Fetches::new();
        assert!(fetches.follow("de").await.is_none() && fetches.received("de").is_none(), "nothing runs");
        let running = fetches.begin("de").unwrap();
        assert_eq!(fetches.received("de"), Some(0));
        running.received(7);
        assert_eq!((fetches.received("de"), fetches.received("es")), (Some(7), None));
        assert!(fetches.follow("es").await.is_none(), "another language has nothing to wait for");
        assert!(fetches.begin("es").err().unwrap().starts_with("busy"), "one at a time");
        let (first, second, ()) = tokio::join!(fetches.follow("de"), fetches.follow("de"), async {
            tokio::task::yield_now().await;
            running.end(&Err("network: gone".into()));
        });
        assert_eq!((first, second), (Some(Err("network: gone".into())), Some(Err("network: gone".into()))));
        assert!(fetches.received("de").is_none(), "and there is room again");
        let given_up = fetches.begin("es").unwrap();
        let (told, ()) = tokio::join!(fetches.follow("es"), async {
            tokio::task::yield_now().await;
            drop(given_up);
        });
        assert!(told.unwrap().is_err(), "one that ends without a word is no pack");
        fetches.begin("de").unwrap();
    }

    #[test]
    fn the_pack_being_fetched_is_refused_and_its_folder_stays() {
        let data = data("busy");
        let (de, es) = (pack("de").unwrap(), pack("es").unwrap());
        lay(part_dir(&data, de), &de.files[..1]);
        lay(dir(&data, es), &es.files);
        let refused = remove_on_request(&data, de, Some("de")).unwrap_err();
        assert!(refused.starts_with("busy"), "{refused}");
        remove_on_request(&data, es, Some("de")).unwrap();
        assert!(listed(&data).is_empty(), "another pack can go meanwhile");
        assert!(part_dir(&data, de).join(de.files[0].name).exists(), "the fetch still writes here");
    }

    #[test]
    fn a_pack_the_disk_does_not_give_up_stays_whole() {
        let (data, de) = (data("stuck"), pack("de").unwrap());
        lay(dir(&data, de), &de.files);
        // A file where the pack should be moved to cannot be cleared as a folder on any platform.
        std::fs::write(old_dir(&data, de), b"in the way").unwrap();
        let refused = remove_on_request(&data, de, None).unwrap_err();
        assert!(refused.starts_with("disk"), "{refused}");
        assert_eq!(listed(&data), ["de"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_removal_that_stops_half_way_leaves_no_broken_pack_and_its_rest_goes_later() {
        use std::os::unix::fs::PermissionsExt;
        let (data, de) = (data("half"), pack("de").unwrap());
        lay(dir(&data, de), &de.files);
        let stuck = |folder: PathBuf, mode| std::fs::set_permissions(folder.join("stuck"), std::fs::Permissions::from_mode(mode));
        std::fs::create_dir(dir(&data, de).join("stuck")).unwrap();
        std::fs::write(dir(&data, de).join("stuck/file"), b"x").unwrap();
        stuck(dir(&data, de), 0o555).unwrap();
        let removed = remove_on_request(&data, de, None);
        let _ = stuck(dir(&data, de), 0o755).or_else(|_| stuck(old_dir(&data, de), 0o755));
        assert_eq!((removed, listed(&data)), (Ok(()), vec![]), "gone, though the disk kept a part");
        sweep(&data, None);
        assert_eq!(std::fs::read_dir(root(&data)).unwrap().count(), 0, "and the rest goes by itself");
    }

    /// Windows moves no folder with an open file in it, so a removal that did not wait would fail on Karasu's own read.
    #[cfg(unix)]
    #[test]
    fn a_pack_being_read_is_removed_once_the_read_is_done() {
        let (data, pack) = (data("reading"), small(25));
        lay(dir(&data, &pack), &pack.files[1..]);
        let pipe = dir(&data, &pack).join("m.bin");
        assert!(std::process::Command::new("mkfifo").arg(&pipe).status().unwrap().success());
        std::thread::scope(|s| {
            let reading = s.spawn(|| read(&data, &pack, "model"));
            // Opening the pipe returns once the read has opened its other end, which then waits for the bytes.
            let mut bytes = std::fs::OpenOptions::new().write(true).open(&pipe).unwrap();
            let removing = s.spawn(|| remove(&data, &pack));
            std::thread::sleep(Duration::from_millis(150));
            let waited = pipe.exists();
            bytes.write_all(b"hello").unwrap();
            drop(bytes);
            assert_eq!(reading.join().unwrap().unwrap(), b"hello");
            removing.join().unwrap().unwrap();
            assert!(waited, "removed under the read");
        });
        assert_eq!(std::fs::read_dir(root(&data)).unwrap().count(), 0);
    }

    #[test]
    fn a_move_refused_for_a_moment_is_tried_again_and_one_refused_for_good_is_an_error() {
        use std::io::{Error, ErrorKind};
        let run = |tries, refused: u32, kind| {
            let mut asked = 0;
            let result = patiently(tries, || {
                asked += 1;
                if asked <= refused { Err(Error::from(kind)) } else { Ok(()) }
            });
            (result.is_ok(), asked)
        };
        assert_eq!(run(5, 3, ErrorKind::PermissionDenied), (true, 4), "a scanner let go");
        assert_eq!(run(3, 9, ErrorKind::PermissionDenied), (false, 3), "somebody keeps it");
        assert_eq!(run(1, 9, ErrorKind::PermissionDenied), (false, 1));
        assert_eq!(run(5, 9, ErrorKind::NotFound), (false, 1), "waiting does not bring a folder back");
    }

    #[test]
    fn leftovers_of_every_pack_go_but_a_running_fetch_keeps_its_folder() {
        let data = data("sweep");
        let (de, es) = (pack("de").unwrap(), pack("es").unwrap());
        lay(dir(&data, es), &es.files);
        for folder in [part_dir(&data, de), old_dir(&data, de), part_dir(&data, es), old_dir(&data, es)] {
            lay(folder, &de.files[1..]);
        }
        sweep(&data, Some("de"));
        assert!(part_dir(&data, de).join(de.files[1].name).exists(), "being fetched");
        assert!(![old_dir(&data, de), part_dir(&data, es), old_dir(&data, es)].iter().any(|f| f.exists()));
        sweep(&data, None);
        assert!(!part_dir(&data, de).exists(), "no fetch runs any more");
        assert_eq!(listed(&data), ["es"], "a whole pack is no leftover");
    }

    /// The warnings about one language, from the ring that holds warnings and errors alone.
    fn warned(lang: &str) -> Vec<String> {
        let about = format!("language pack {lang}:");
        crate::logging::problem_entries().into_iter().map(|e| e.message).filter(|m| m.starts_with(&about)).collect()
    }

    #[test]
    fn a_leftover_that_stays_is_named_once_until_it_goes() {
        let data = data("logged");
        let pack = Pack { lang: "logged", part: "logged.part", old: "logged.old", ..small(25) };
        std::fs::create_dir_all(root(&data)).unwrap();
        // A file under the folder's name cannot be deleted as a folder on any platform.
        let blocked = root(&data).join("logged.old");
        std::fs::write(&blocked, b"in the way").unwrap();
        for _ in 0..3 {
            sweep_pack(&data, &pack, None);
        }
        let said = warned("logged");
        assert_eq!(said.len(), 1, "a title opened three times says it once: {said:?}");
        assert!(said[0].contains("logged.old") && said[0].contains("disk: "), "{said:?}");
        std::fs::write(root(&data).join("logged.part"), b"in the way").unwrap();
        sweep_pack(&data, &pack, Some("logged"));
        assert_eq!(warned("logged").len(), 1, "a running fetch's folder is not touched");
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("logged").len(), 2, "the other folder is another fact");
        std::fs::remove_file(&blocked).unwrap();
        sweep_pack(&data, &pack, None);
        std::fs::write(&blocked, b"in the way again").unwrap();
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("logged").len(), 3, "gone and back is new");
    }

    #[cfg(unix)]
    #[test]
    fn a_removal_that_stops_half_way_says_what_stayed_and_a_new_reason_is_said_again() {
        use std::os::unix::fs::PermissionsExt;
        let data = data("halflog");
        let pack = Pack { lang: "halflog", part: "halflog.part", old: "halflog.old", ..small(25) };
        let stuck = dir(&data, &pack).join("stuck");
        std::fs::create_dir_all(&stuck).unwrap();
        std::fs::write(stuck.join("file"), b"x").unwrap();
        std::fs::set_permissions(&stuck, std::fs::Permissions::from_mode(0o555)).unwrap();
        remove_on_request(&data, &pack, None).unwrap();
        let old = old_dir(&data, &pack);
        if !old.exists() {
            return; // Root deletes what it likes, as in the release container.
        }
        assert_eq!(warned("halflog").len(), 1, "{:?}", warned("halflog"));
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("halflog").len(), 1, "the sweep right after adds nothing");
        std::fs::set_permissions(old.join("stuck"), std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::remove_dir_all(&old).unwrap();
        std::fs::write(&old, b"in the way").unwrap();
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("halflog").len(), 2, "another reason: {:?}", warned("halflog"));
    }

    /// Both files name the commit they were built from, and the recipe holds the hashes its build has to reach.
    #[test]
    fn the_notices_and_the_recipe_describe_the_engine_that_ships() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let read = |path: &str| std::fs::read(root.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"));
        let text = |path: &str| String::from_utf8(read(path)).unwrap();
        let (notices, sums) = (text("THIRD-PARTY-NOTICES.md"), text("packaging/bergamot/SHA256SUMS"));
        for file in ["bergamot-translator.wasm", "bergamot-translator.js"] {
            let engine = read(&format!("public/bergamot/{file}"));
            let hash: String = Sha256::digest(&engine).iter().map(|b| format!("{b:02x}")).collect();
            assert!(sums.lines().any(|l| l == format!("{hash}  {file}")), "the recipe builds another {file} than {hash}");
            assert!(notices.contains(&hash), "THIRD-PARTY-NOTICES.md names another {file} than {hash}");
        }
        let engine = read("public/bergamot/bergamot-translator.wasm");
        let texts = engine.split(|b| *b == 0).filter_map(|t| std::str::from_utf8(t).ok());
        let commit = |t: &&str| t.get(8..11) == Some(" 20") && t[..8].bytes().all(|b| b.is_ascii_hexdigit());
        let built_from = &texts.into_iter().find(commit).expect("a commit and its date")[..8];
        let source = format!("[{built_from}](https://github.com/mozilla/translations/tree/{built_from}");
        assert!(notices.contains(&source), "THIRD-PARTY-NOTICES.md names another source than {built_from}");
        assert!(text("public/bergamot/bergamot-translator.js").contains(&format!("+{built_from}\"")), "the two files differ in source");
        let recipe = text("packaging/bergamot/build.sh");
        assert!(recipe.contains(&format!("commit={built_from}")), "the recipe builds another source than {built_from}");
    }

    #[test]
    fn only_a_whole_pack_is_listed_and_a_leftover_is_not() {
        let data = data("listed");
        assert!(on_disk(&data).is_empty(), "no folder at all");
        let (de, es) = (pack("de").unwrap(), pack("es").unwrap());
        lay(dir(&data, de), &de.files);
        lay(dir(&data, es), &es.files[..2]);
        lay(part_dir(&data, es), &es.files);
        assert_eq!(listed(&data), ["de"]);
        remove(&data, de).unwrap();
        assert!(on_disk(&data).is_empty());
    }
}
