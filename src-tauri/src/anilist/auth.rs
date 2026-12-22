//! Token storage: the OS credential store, or an encrypted file in portable mode; the token never leaves Rust.

/// Why a stored sign-in could not be used; neither is the same as nothing being stored.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Unread {
    /// The store did not answer, so the sign-in may still be there and a later read can find it.
    Store(String),
    /// The stored copy is there but no longer opens; only a new sign-in helps.
    #[cfg_attr(all(mobile, not(target_os = "android")), allow(dead_code))]
    Broken(String),
}

impl std::fmt::Display for Unread {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Unread::Store(e) | Unread::Broken(e) => f.write_str(e),
        }
    }
}

/// The stored token, for callers to whom "could not read it" and "signed out" are the same.
pub fn load_token() -> Option<String> {
    read_token().ok().flatten()
}

/// The stored token, with an unreadable one told apart from none; each new reason is logged once.
pub fn read_token() -> Result<Option<String>, Unread> {
    let answer = read_stored();
    if let Err(e) = &answer {
        crate::logging::warn_changed("auth", "stored-sign-in", format!("could not read the stored sign-in: {e}"));
    }
    answer
}

#[cfg(any(windows, target_os = "linux"))]
const SERVICE: &str = "dev.kyu.karasu";
#[cfg(any(windows, target_os = "linux"))]
const USER: &str = "anilist";

#[cfg(any(windows, target_os = "linux"))]
fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, USER).map_err(|e| format!("Credential store: {e}"))
}

#[cfg(any(windows, target_os = "linux"))]
pub fn save_token(token: &str) -> Result<(), String> {
    if crate::portable::is_portable() {
        save_token_file(token)?;
    } else {
        entry()?
            .set_password(token)
            .map_err(|e| format!("Could not save token: {e}"))?;
    }
    *STORE_REFUSAL.guard() = None;
    Ok(())
}

/// The store's last refusal and when it came, held so that not every request raises another unlock prompt.
#[cfg(any(windows, target_os = "linux"))]
static STORE_REFUSAL: std::sync::Mutex<Option<(std::time::Instant, String)>> = std::sync::Mutex::new(None);

/// How long a refusal answers for the store before it is asked again.
#[cfg(any(windows, target_os = "linux"))]
const STORE_REFUSAL_HOLD: std::time::Duration = std::time::Duration::from_secs(60);

#[cfg(any(windows, target_os = "linux"))]
fn read_stored() -> Result<Option<String>, Unread> {
    read_unless_refused(&mut STORE_REFUSAL.guard(), || {
        if crate::portable::is_portable() {
            return read_token_file();
        }
        from_store(entry().map_err(Unread::Store)?.get_password())
    })
}

/// Asks the store unless it refused a moment ago; only a refusal is held, never an answer.
#[cfg(any(windows, target_os = "linux"))]
fn read_unless_refused(
    refusal: &mut Option<(std::time::Instant, String)>,
    read: impl FnOnce() -> Result<Option<String>, Unread>,
) -> Result<Option<String>, Unread> {
    if let Some((at, why)) = refusal.as_ref() {
        if at.elapsed() < STORE_REFUSAL_HOLD {
            return Err(Unread::Store(why.clone()));
        }
    }
    let answer = read();
    // Stamped after the read, since an unlock prompt can stay open for longer than the hold.
    *refusal = match &answer {
        Err(Unread::Store(why)) => Some((std::time::Instant::now(), why.clone())),
        _ => None,
    };
    answer
}

/// What a credential-store answer means: only `NoEntry` says that nothing is stored.
#[cfg(any(windows, target_os = "linux"))]
fn from_store(answer: keyring::Result<String>) -> Result<Option<String>, Unread> {
    match answer {
        // A zero-length credential would become an empty Bearer header, which AniList rejects even on public queries.
        Ok(token) => Ok(Some(token).filter(|t| !t.is_empty())),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e @ keyring::Error::BadEncoding(_)) => Err(Unread::Broken(e.to_string())),
        Err(e) => Err(Unread::Store(e.to_string())),
    }
}

/// Clears the sign-in from both stores whichever mode is active; sign-out means signed out everywhere.
#[cfg(any(windows, target_os = "linux"))]
pub fn delete_token() {
    if let Some(path) = crate::portable::token_file() {
        // `NotFound` is the ordinary case; anything else means a live token may still be on disk after sign-out.
        if let Err(e) = std::fs::remove_file(&path) {
            if e.kind() != std::io::ErrorKind::NotFound {
                crate::logging::error(
                    "auth",
                    format!("sign-out could not remove {}: {e}", path.display()),
                );
            }
        }
    }
    match entry() {
        Ok(e) => {
            if let Err(e) = e.delete_credential() {
                if !matches!(e, keyring::Error::NoEntry) {
                    crate::logging::error(
                        "auth",
                        format!("sign-out could not clear the credential store: {e}"),
                    );
                }
            }
        }
        Err(e) => crate::logging::error(
            "auth",
            format!("sign-out could not reach the credential store: {e}"),
        ),
    }
    delete_portable_key();
    *STORE_REFUSAL.guard() = None;
}

/// Drops the key the portable file was sealed with; a cfg'd pair so the call site compiles everywhere.
#[cfg(target_os = "linux")]
fn delete_portable_key() {
    if let Ok(e) = keyring::Entry::new(SERVICE, PORTABLE_KEY_USER) {
        if let Err(e) = e.delete_credential() {
            if !matches!(e, keyring::Error::NoEntry) {
                crate::logging::warn(
                    "auth",
                    format!("sign-out could not drop the portable key: {e}"),
                );
            }
        }
    }
}
// Windows, not not-Linux: the desktop `delete_token` is this stub's only caller, and mobile has no such caller.
#[cfg(windows)]
fn delete_portable_key() {}

/// Copies the credential-store token into the portable file; clearing is separate so a failed switch never loses it.
#[cfg(any(windows, target_os = "linux"))]
pub fn copy_token_to_portable_file() -> Result<(), String> {
    let entry = entry()?;
    let token = match entry.get_password() {
        Ok(token) => token,
        Err(keyring::Error::NoEntry) => return Ok(()),
        Err(e) => return Err(format!("Could not read the stored sign-in: {e}")),
    };
    save_token_file(&token)
}

/// Drops the credential-store copy once portable mode is in effect; a failure is logged, since the switch succeeded.
#[cfg(any(windows, target_os = "linux"))]
pub fn clear_credential_store_token() {
    let Ok(entry) = entry() else { return };
    if let Err(e) = entry.delete_credential() {
        if !matches!(e, keyring::Error::NoEntry) {
            crate::logging::warn(
                "auth",
                format!("switched to portable mode but could not clear the old credential: {e}"),
            );
        }
    }
}

/// The way back out, portable file to credential store; the portable file is left in place as the user's data.
#[cfg(any(windows, target_os = "linux"))]
pub fn copy_token_from_portable_file() -> Result<(), String> {
    let Some(token) = carried_back(read_token_file())? else {
        return Ok(());
    };
    entry()?
        .set_password(&token)
        .map_err(|e| format!("Could not restore the stored sign-in: {e}"))
}

/// The stable code for a portable sign-in that cannot move back; `lib/backendError.ts` puts it into words.
#[cfg(any(windows, target_os = "linux"))]
const PORTABLE_SIGN_IN_UNREADABLE: &str = "portable.signInUnreadable";

/// The token to take out of portable mode; one that is there but unreadable stops the switch, as it does on the way in.
#[cfg(any(windows, target_os = "linux"))]
fn carried_back(stored: Result<Option<String>, Unread>) -> Result<Option<String>, String> {
    stored.map_err(|e| {
        crate::logging::warn("auth", format!("portable mode stays on, its sign-in could not be read: {e}"));
        PORTABLE_SIGN_IN_UNREADABLE.to_string()
    })
}

// Mobile is `cfg(mobile)`, not not-desktop, so a macOS build fails to compile rather than getting an untested backend.
#[cfg(mobile)]
const MOBILE_TOKEN_FILE: &str = "anilist_token.dat";

#[cfg(any(windows, target_os = "linux", target_os = "android"))]
use crate::sync::LockExt;

/// One read per process, not one JNI round-trip per detection tick; `None` = not yet looked, `Some(None)` = signed out.
#[cfg(target_os = "android")]
static TOKEN_CACHE: std::sync::Mutex<Option<Option<String>>> = std::sync::Mutex::new(None);

#[cfg(target_os = "android")]
pub fn save_token(token: &str) -> Result<(), String> {
    let path = crate::portable::mobile_secret_file(MOBILE_TOKEN_FILE)
        .ok_or("The data directory is not known yet")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let sealed = crate::keystore::seal(token.as_bytes())?;
    std::fs::write(path, crate::keystore::frame(&sealed))
        .map_err(|e| format!("Could not save token: {e}"))?;
    *TOKEN_CACHE.guard() = Some(Some(token.to_string()));
    Ok(())
}

/// Reads the Keystore-sealed token; a plaintext token from an older build is re-wrapped in place on first read.
#[cfg(target_os = "android")]
fn read_stored() -> Result<Option<String>, Unread> {
    if let Some(cached) = TOKEN_CACHE.guard().clone() {
        return Ok(cached);
    }
    // The data dir not being known yet is "could not look", never cached.
    let path = crate::portable::mobile_secret_file(MOBILE_TOKEN_FILE)
        .ok_or_else(|| Unread::Store("the data directory is not known yet".into()))?;
    let token = match std::fs::read(&path) {
        Ok(raw) => match crate::keystore::classify(&raw) {
            crate::keystore::Stored::Sealed(sealed) => match crate::keystore::open(sealed) {
                Ok(plain) => String::from_utf8(plain).ok().filter(|t| !t.is_empty()),
                Err(e) => {
                    // Undecryptable reads as signed out, never a crash loop; cached, so only the first read reports it.
                    *TOKEN_CACHE.guard() = Some(None);
                    return Err(Unread::Broken(format!("it would not decrypt: {e}")));
                }
            },
            // A token written before sealing existed is re-wrapped in place; a failed re-wrap must never cost a sign-in.
            crate::keystore::Stored::Legacy(plain) => {
                let token = String::from_utf8(plain.to_vec())
                    .ok()
                    .filter(|t| !t.is_empty());
                if let Some(t) = &token {
                    match crate::keystore::seal(t.as_bytes()) {
                        Ok(sealed) => {
                            if let Err(e) =
                                std::fs::write(&path, crate::keystore::frame(&sealed))
                            {
                                crate::logging::warn(
                                    "auth",
                                    format!("could not rewrite the migrated token: {e}"),
                                );
                            } else {
                                crate::logging::info("auth", "token migrated to the Keystore");
                            }
                        }
                        Err(e) => crate::logging::warn(
                            "auth",
                            format!("token migration failed, keeping plaintext for now: {e}"),
                        ),
                    }
                }
                token
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        // "Could not look" is never cached as "signed out", or one failed read lasts until the app restarts.
        Err(e) => return Err(Unread::Store(e.to_string())),
    };
    *TOKEN_CACHE.guard() = Some(token.clone());
    Ok(token)
}

#[cfg(target_os = "android")]
pub fn delete_token() {
    *TOKEN_CACHE.guard() = Some(None);
    // The Keystore key alias stays: dropping it would orphan a sealed Jellyfin token sharing the same key.
    let Some(path) = crate::portable::mobile_secret_file(MOBILE_TOKEN_FILE) else {
        return;
    };
    if let Err(e) = std::fs::remove_file(&path) {
        if e.kind() != std::io::ErrorKind::NotFound {
            crate::logging::error(
                "auth",
                format!("sign-out could not remove {}: {e}", path.display()),
            );
        }
    }
}

#[cfg(all(mobile, not(target_os = "android")))]
pub fn save_token(token: &str) -> Result<(), String> {
    let path = crate::portable::mobile_secret_file(MOBILE_TOKEN_FILE)
        .ok_or("The data directory is not known yet")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, token.as_bytes()).map_err(|e| format!("Could not save token: {e}"))
}

#[cfg(all(mobile, not(target_os = "android")))]
fn read_stored() -> Result<Option<String>, Unread> {
    let path = crate::portable::mobile_secret_file(MOBILE_TOKEN_FILE)
        .ok_or_else(|| Unread::Store("the data directory is not known yet".into()))?;
    match std::fs::read(path) {
        Ok(raw) => Ok(String::from_utf8(raw).ok().filter(|t| !t.is_empty())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(Unread::Store(e.to_string())),
    }
}

#[cfg(all(mobile, not(target_os = "android")))]
pub fn delete_token() {
    let Some(path) = crate::portable::mobile_secret_file(MOBILE_TOKEN_FILE) else {
        return;
    };
    if let Err(e) = std::fs::remove_file(&path) {
        if e.kind() != std::io::ErrorKind::NotFound {
            crate::logging::error(
                "auth",
                format!("sign-out could not remove {}: {e}", path.display()),
            );
        }
    }
}

/// Phones have no exe dir, so there is nothing to migrate; a cfg'd trio rather than a cfg on the call site.
#[cfg(mobile)]
pub fn copy_token_to_portable_file() -> Result<(), String> {
    Ok(())
}

#[cfg(mobile)]
pub fn clear_credential_store_token() {}

#[cfg(mobile)]
pub fn copy_token_from_portable_file() -> Result<(), String> {
    Ok(())
}

#[cfg(any(windows, target_os = "linux"))]
fn save_token_file(token: &str) -> Result<(), String> {
    let path = crate::portable::token_file().ok_or("No portable path")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = protect(token.as_bytes())?;
    std::fs::write(path, bytes).map_err(|e| format!("Could not save token: {e}"))
}

#[cfg(any(windows, target_os = "linux"))]
fn read_token_file() -> Result<Option<String>, Unread> {
    let path = crate::portable::token_file().ok_or_else(|| Unread::Store("no portable path".into()))?;
    from_file(std::fs::read(path), unprotect)
}

/// What reading the portable token file means: only a missing file says that nothing is stored.
#[cfg(any(windows, target_os = "linux"))]
fn from_file(
    raw: std::io::Result<Vec<u8>>,
    unprotect: impl FnOnce(&[u8]) -> Result<Vec<u8>, Unread>,
) -> Result<Option<String>, Unread> {
    let raw = match raw {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(Unread::Store(format!("token.dat: {e}"))),
    };
    match String::from_utf8(unprotect(&raw)?) {
        Ok(token) => Ok(Some(token).filter(|t| !t.is_empty())),
        Err(_) => Err(Unread::Broken("token.dat does not hold a token".into())),
    }
}

/// Per-platform at-rest protection for the portable token file.
#[cfg(windows)]
fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
    dpapi_protect(data)
}
#[cfg(windows)]
fn unprotect(data: &[u8]) -> Result<Vec<u8>, Unread> {
    dpapi_unprotect(data).map_err(Unread::Broken)
}

#[cfg(target_os = "linux")]
fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
    seal(&portable_key().map_err(|e| e.to_string())?, data)
}
#[cfg(target_os = "linux")]
fn unprotect(data: &[u8]) -> Result<Vec<u8>, Unread> {
    open(&portable_key()?, data).map_err(Unread::Broken)
}

/// Encrypts bytes with the Windows Data Protection API (per-user).
#[cfg(windows)]
fn dpapi_protect(data: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CRYPT_INTEGER_BLOB};

    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptProtectData(
            &input,
            windows::core::PCWSTR::null(),
            None,
            None,
            None,
            0,
            &mut output,
        )
        .map_err(|e| format!("Encryption failed: {e}"))?;
        let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut core::ffi::c_void)));
        Ok(out)
    }
}

/// Decrypts bytes previously produced by `dpapi_protect`.
#[cfg(windows)]
fn dpapi_unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};

    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(
            &input,
            None,
            None,
            None,
            None,
            0,
            &mut output,
        )
        .map_err(|e| format!("Decryption failed: {e}"))?;
        let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut core::ffi::c_void)));
        Ok(out)
    }
}

#[cfg(all(test, windows))]
mod dpapi_tests {
    use super::{dpapi_protect, dpapi_unprotect};

    #[test]
    fn round_trip() {
        let secret = b"eyJ.access.token-value_123";
        let enc = dpapi_protect(secret).expect("protect");
        assert_ne!(enc, secret);
        let dec = dpapi_unprotect(&enc).expect("unprotect");
        assert_eq!(dec, secret);
    }
}

/// The AniList authorize URL; `state` is the per-attempt nonce the callback server requires before acting on a token.
pub fn authorize_url(client_id: &str, state: Option<&str>) -> String {
    let base =
        format!("https://anilist.co/api/v2/oauth/authorize?client_id={client_id}&response_type=token");
    // `None` is the manual-paste fallback: no callback server is listening, so there is nothing for a nonce to protect.
    match state {
        Some(s) => format!("{base}&state={s}"),
        None => base,
    }
}

/// Extracts the access token from a raw token, a complete redirect URL or a bare fragment.
pub fn extract_token(input: &str) -> String {
    let input = input.trim();
    match input.find("access_token=") {
        Some(idx) => input[idx + "access_token=".len()..]
            .split(['&', '#', ' '])
            .next()
            .unwrap_or("")
            .to_string(),
        None => input.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::extract_token;

    #[test]
    fn raw_token_passes_through() {
        assert_eq!(extract_token("  abc.def.ghi  "), "abc.def.ghi");
    }

    #[test]
    fn full_redirect_url() {
        let url = "https://anilist.co/api/v2/oauth/null#access_token=abc.def.ghi&token_type=Bearer&expires_in=31536000";
        assert_eq!(extract_token(url), "abc.def.ghi");
    }

    #[test]
    fn bare_fragment() {
        assert_eq!(
            extract_token("access_token=xyz&token_type=Bearer"),
            "xyz"
        );
    }
}

#[cfg(all(test, any(windows, target_os = "linux")))]
mod unread_tests {
    use super::*;
    use std::io::ErrorKind;
    use std::time::Instant;

    fn locked() -> keyring::Error {
        keyring::Error::NoStorageAccess("the collection is locked".into())
    }

    /// A locked keyring still holds the sign-in, so it must not read as nothing being stored.
    #[test]
    fn a_store_that_does_not_answer_is_not_an_empty_one() {
        assert_eq!(from_store(Err(keyring::Error::NoEntry)), Ok(None));
        assert_eq!(from_store(Ok(String::new())), Ok(None));
        assert_eq!(from_store(Ok("t".into())), Ok(Some("t".into())));
        assert!(matches!(from_store(Err(locked())), Err(Unread::Store(_))));
        assert!(matches!(from_store(Err(keyring::Error::PlatformFailure("no bus".into()))), Err(Unread::Store(_))));
    }

    /// The reason is logged, so it must not carry the stored bytes.
    #[test]
    fn a_credential_that_is_not_text_is_broken_and_not_quoted() {
        let answer = from_store(Err(keyring::Error::BadEncoding(b"secret".to_vec())));
        let Err(Unread::Broken(why)) = answer else { panic!("{answer:?}") };
        assert!(!why.contains("secret") && !why.contains("115"), "{why}");
    }

    #[test]
    fn only_a_missing_token_file_means_nothing_is_stored() {
        let same = |b: &[u8]| Ok(b.to_vec());
        assert_eq!(from_file(Err(ErrorKind::NotFound.into()), same), Ok(None));
        assert_eq!(from_file(Ok(b"t".to_vec()), same), Ok(Some("t".into())));
        assert!(matches!(from_file(Err(ErrorKind::PermissionDenied.into()), same), Err(Unread::Store(_))));
        let refused = from_file(Ok(b"t".to_vec()), |_| Err(Unread::Broken("no".into())));
        assert_eq!(refused, Err(Unread::Broken("no".into())));
    }

    /// Leaving portable mode with a sign-in it could not read would restart the app signed out without a word.
    #[test]
    fn an_unreadable_portable_sign_in_stops_the_switch_back() {
        assert_eq!(carried_back(Ok(None)), Ok(None));
        assert_eq!(carried_back(Ok(Some("t".into()))), Ok(Some("t".into())));
        for unread in [Unread::Store("locked".into()), Unread::Broken("wrong key".into())] {
            assert_eq!(carried_back(Err(unread)), Err(PORTABLE_SIGN_IN_UNREADABLE.into()));
        }
    }

    /// Every read of a locked keyring can raise its unlock prompt, so a dismissed one is not raised again at once.
    #[test]
    fn a_refusal_answers_for_the_store_until_the_hold_ends() {
        let mut refusal = None;
        let first = read_unless_refused(&mut refusal, || Err(Unread::Store("locked".into())));
        assert_eq!(first, Err(Unread::Store("locked".into())));
        let held = read_unless_refused(&mut refusal, || panic!("asked again inside the hold"));
        assert_eq!(held, first);

        refusal = refusal.map(|(_, why)| (Instant::now().checked_sub(STORE_REFUSAL_HOLD).unwrap(), why));
        assert_eq!(read_unless_refused(&mut refusal, || Ok(Some("t".into()))), Ok(Some("t".into())));
        assert_eq!(refusal, None, "an answer clears the refusal");
    }
}

// --- Linux portable-token encryption ----------------------------------------

/// The credential-store entry holding the portable file's key, so the token itself need not live there.
#[cfg(target_os = "linux")]
const PORTABLE_KEY_USER: &str = "portable-key";

/// Identifies the file format, so a wrong-format file fails with something to say rather than as AEAD garbage.
#[cfg(target_os = "linux")]
const MAGIC: &[u8; 5] = b"KRSU1";
#[cfg(target_os = "linux")]
const NONCE_LEN: usize = 24;

/// The portable file's key, generated on first use and kept in the Secret Service; failing closed is deliberate.
#[cfg(target_os = "linux")]
fn portable_key() -> Result<[u8; 32], Unread> {
    use base64::Engine as _;
    let engine = base64::engine::general_purpose::STANDARD;
    let store = keyring::Entry::new(SERVICE, PORTABLE_KEY_USER)
        .map_err(|e| Unread::Store(format!("Portable mode needs a login keyring: {e}")))?;

    match store.get_password() {
        Ok(existing) => {
            if let Ok(raw) = engine.decode(existing.trim()) {
                if let Ok(key) = <[u8; 32]>::try_from(raw.as_slice()) {
                    return Ok(key);
                }
            }
            // A key that cannot be read is worse than none: it would decrypt nothing and silently re-seal under a new one.
            return Err(Unread::Broken("The stored portable key is unreadable; sign in again".into()));
        }
        // First use — fall through and generate one.
        Err(keyring::Error::NoEntry) => {}
        // A locked collection or no D-Bus is not "no key yet"; a replacement key makes the existing token.dat undecryptable.
        Err(e) => return Err(Unread::Store(format!("Portable mode needs a login keyring: {e}"))),
    }

    let mut key = [0u8; 32];
    use chacha20poly1305::aead::rand_core::RngCore;
    chacha20poly1305::aead::OsRng.fill_bytes(&mut key);
    store
        .set_password(&engine.encode(key))
        .map_err(|e| Unread::Store(format!("Portable mode needs a login keyring to hold its key: {e}")))?;
    Ok(key)
}

#[cfg(target_os = "linux")]
fn seal(key: &[u8; 32], plain: &[u8]) -> Result<Vec<u8>, String> {
    use chacha20poly1305::aead::{Aead, KeyInit, OsRng};
    use chacha20poly1305::{XChaCha20Poly1305, XNonce};
    use chacha20poly1305::aead::rand_core::RngCore;

    let cipher = XChaCha20Poly1305::new(key.into());
    let mut nonce = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce);
    let ct = cipher
        .encrypt(XNonce::from_slice(&nonce), plain)
        .map_err(|_| "Could not encrypt the token".to_string())?;

    let mut out = Vec::with_capacity(MAGIC.len() + NONCE_LEN + ct.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

#[cfg(target_os = "linux")]
fn open(key: &[u8; 32], blob: &[u8]) -> Result<Vec<u8>, String> {
    use chacha20poly1305::aead::{Aead, KeyInit};
    use chacha20poly1305::{XChaCha20Poly1305, XNonce};

    // Length first, so a short file is an error rather than a panic on the slice below.
    let head = MAGIC.len() + NONCE_LEN;
    if blob.len() <= head || &blob[..MAGIC.len()] != MAGIC {
        return Err("That token file is not in a format Karasu wrote".into());
    }
    let cipher = XChaCha20Poly1305::new(key.into());
    cipher
        .decrypt(
            XNonce::from_slice(&blob[MAGIC.len()..head]),
            &blob[head..],
        )
        .map_err(|_| "Could not decrypt the token; sign in again".to_string())
}

#[cfg(all(test, target_os = "linux"))]
mod portable_crypto_tests {
    use super::*;

    const KEY: [u8; 32] = [7u8; 32];

    #[test]
    fn a_sealed_token_round_trips() {
        let sealed = seal(&KEY, b"a.token.value").unwrap();
        assert!(sealed.starts_with(MAGIC), "the format has to be identifiable");
        assert_eq!(open(&KEY, &sealed).unwrap(), b"a.token.value");
    }

    /// Two seals of the same token must differ, or the nonce is not random.
    #[test]
    fn sealing_twice_does_not_repeat_itself() {
        assert_ne!(seal(&KEY, b"same").unwrap(), seal(&KEY, b"same").unwrap());
    }

    #[test]
    fn a_tampered_or_foreign_file_is_rejected() {
        let mut sealed = seal(&KEY, b"a.token.value").unwrap();
        let last = sealed.len() - 1;
        sealed[last] ^= 0x01;
        assert!(open(&KEY, &sealed).is_err(), "AEAD must catch a flipped byte");

        let sealed = seal(&KEY, b"a.token.value").unwrap();
        assert!(open(&[9u8; 32], &sealed).is_err(), "a wrong key must not open it");
    }

    /// A truncated file must error, not panic.
    #[test]
    fn a_truncated_file_is_an_error_not_a_panic() {
        assert!(open(&KEY, b"").is_err());
        assert!(open(&KEY, MAGIC).is_err());
        assert!(open(&KEY, b"KRSU1short").is_err());
        assert!(open(&KEY, b"NOTMEnonce........................").is_err());
    }
}
