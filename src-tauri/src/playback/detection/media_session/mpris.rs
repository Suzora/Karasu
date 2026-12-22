//! Reads the desktop's media sessions on Linux via MPRIS over D-Bus, the only generic local source there.

use super::MediaSession;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use zbus::blocking::{connection::Builder, Connection, Proxy};
use zbus::zvariant::{OwnedValue, Value};

const MPRIS_PREFIX: &str = "org.mpris.MediaPlayer2.";
const MPRIS_PATH: &str = "/org/mpris/MediaPlayer2";
const PLAYER_IFACE: &str = "org.mpris.MediaPlayer2.Player";

/// How long one call may wait for its answer; a frozen player keeps its bus name and would otherwise hold the poll forever.
const REPLY_TIMEOUT: Duration = Duration::from_secs(2);

/// The session bus connection, reused across polls and dropped on any error so a dead bus cannot wedge detection.
static BUS: Mutex<Option<Connection>> = Mutex::new(None);

fn connection() -> zbus::Result<Connection> {
    // A poisoned lock is recovered from, so a panic elsewhere does not permanently disable detection.
    let mut guard = BUS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(conn) = guard.as_ref() {
        return Ok(conn.clone());
    }
    let conn = open(Builder::session()?)?;
    *guard = Some(conn.clone());
    Ok(conn)
}

/// Builds a connection whose every call gives up after `REPLY_TIMEOUT`.
fn open(builder: Builder) -> zbus::Result<Connection> {
    builder.method_timeout(REPLY_TIMEOUT).build()
}

fn drop_connection() {
    *BUS.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

/// Whether a bus name is a player of its own; playerctld repeats the active one under a name that hides which it is.
fn is_player(name: &str) -> bool {
    name.strip_prefix(MPRIS_PREFIX).is_some_and(|player| player != "playerctld")
}

/// Unwraps nested variants, since D-Bus `v` values can arrive boxed one or more levels deep.
fn flatten<'a>(v: &'a Value<'a>) -> &'a Value<'a> {
    match v {
        Value::Value(inner) => flatten(inner),
        other => other,
    }
}

fn as_str<'a>(v: &'a Value<'a>) -> Option<&'a str> {
    match flatten(v) {
        Value::Str(s) => Some(s.as_str()),
        _ => None,
    }
}

/// The strings behind a metadata entry; `xesam:artist` is spec'd as an array, but several players publish a bare string.
pub fn metadata_strings(v: &Value) -> Vec<String> {
    match flatten(v) {
        Value::Str(s) => vec![s.as_str().to_string()],
        Value::Array(a) => a
            .iter()
            .filter_map(|e| as_str(e).map(str::to_string))
            .collect(),
        _ => Vec::new(),
    }
}

/// Reads an `a{sv}` out of a property value, directly or through one layer of variant, since senders differ.
fn as_dict(v: &OwnedValue) -> HashMap<String, OwnedValue> {
    if let Ok(map) = HashMap::<String, OwnedValue>::try_from(v.clone()) {
        return map;
    }
    if let Value::Value(inner) = &**v {
        if let Ok(owned) = OwnedValue::try_from(&**inner) {
            if let Ok(map) = HashMap::<String, OwnedValue>::try_from(owned) {
                return map;
            }
        }
    }
    HashMap::new()
}

fn text(meta: &HashMap<String, OwnedValue>, key: &str) -> String {
    meta.get(key)
        .and_then(|v| as_str(v))
        .unwrap_or_default()
        .to_string()
}

/// Everything a player publishes, in one round trip rather than a Get for each property.
fn player_properties(conn: &Connection, name: &str) -> zbus::Result<HashMap<String, OwnedValue>> {
    Proxy::new(conn, name, MPRIS_PATH, "org.freedesktop.DBus.Properties")?.call("GetAll", &(PLAYER_IFACE,))
}

pub fn read_sessions() -> zbus::Result<Vec<MediaSession>> {
    let conn = match connection() {
        Ok(c) => c,
        Err(e) => {
            drop_connection();
            return Err(e);
        }
    };

    let bus = Proxy::new(
        &conn,
        "org.freedesktop.DBus",
        "/org/freedesktop/DBus",
        "org.freedesktop.DBus",
    )?;
    let names: Vec<String> = match bus.call("ListNames", &()) {
        Ok(n) => n,
        Err(e) => {
            // The bus itself failed, not one player — the handle is suspect.
            drop_connection();
            return Err(e);
        }
    };

    let mut out = Vec::new();
    let mut skipped: Vec<String> = Vec::new();
    for name in names.into_iter().filter(|n| is_player(n)) {
        // A player that vanished or does not answer is a skip, not an error for the sweep.
        let all = match player_properties(&conn, &name) {
            Ok(all) => all,
            Err(e) => {
                skipped.push(format!("{name}: {e}"));
                continue;
            }
        };

        let status = all
            .get("PlaybackStatus")
            .and_then(|v| as_str(v))
            .unwrap_or("unknown")
            .to_lowercase();

        let meta = all.get("Metadata").map(as_dict).unwrap_or_default();
        let url = text(&meta, "xesam:url");
        let artist = {
            let a = meta
                .get("xesam:artist")
                .map(|v| metadata_strings(v))
                .unwrap_or_default();
            let a = if a.is_empty() {
                meta.get("xesam:albumArtist")
                    .map(|v| metadata_strings(v))
                    .unwrap_or_default()
            } else {
                a
            };
            a.join(", ")
        };

        let playback_type = super::infer_playback_type(&url, &name).to_string();

        out.push(MediaSession {
            app_id: name,
            title: text(&meta, "xesam:title"),
            artist,
            album: text(&meta, "xesam:album"),
            playback_type,
            // Lowercased, MPRIS's Playing/Paused/Stopped lands on SMTC's vocabulary, so the shared decisions stay backend-blind.
            status,
            url,
        });
    }
    // One line for all of them, so two silent players cannot alternate under one key on every poll.
    crate::logging::debug_changed(
        "session",
        "silent",
        if skipped.is_empty() { "every player answered".into() } else { format!("no answer from {}", skipped.join("; ")) },
    );
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixStream;
    use std::sync::mpsc;

    #[test]
    fn a_mirror_of_another_player_is_not_a_player() {
        assert!(is_player("org.mpris.MediaPlayer2.spotify"));
        assert!(is_player("org.mpris.MediaPlayer2.firefox.instance_1_42"));
        assert!(!is_player("org.mpris.MediaPlayer2.playerctld"));
        assert!(!is_player("org.freedesktop.Notifications"));
    }

    /// A peer that takes the call and never replies stands in for a frozen player, so the test needs no bus.
    #[test]
    fn a_player_that_never_answers_is_given_up_on() {
        let (ours, theirs) = UnixStream::pair().unwrap();
        let player = std::thread::spawn(move || {
            Builder::async_io_unix_stream(theirs).server(zbus::Guid::generate()).unwrap().p2p().build().unwrap()
        });
        let conn = open(Builder::async_io_unix_stream(ours).p2p()).unwrap();
        let _player = player.join().unwrap();

        let (done, answer) = mpsc::channel();
        std::thread::spawn(move || done.send(player_properties(&conn, "org.mpris.MediaPlayer2.vlc").is_err()));
        assert_eq!(answer.recv_timeout(REPLY_TIMEOUT + Duration::from_secs(5)), Ok(true));
    }
}
