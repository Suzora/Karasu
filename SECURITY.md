# Security Policy

## Scope

Karasu is a local app (desktop and Android) with **no hosted backend** - it
talks directly to the AniList GraphQL API from your device. There's no server
of ours to compromise; the realistic attack surface is the app itself and the
secrets it holds:

- your **AniList OAuth token**, and
- your **Jellyfin access token**, if you connected a Jellyfin server.

On desktop both live in your OS credential store (Windows Credential Manager,
or the Secret Service on Linux). On Android they are files in the app-private
data directory, sealed with AES-256-GCM under a key held by the **Android
Keystore** (`TokenCipher.kt`; the file is `KRSA1 || iv || ciphertext`). The
key never leaves the Keystore - it is hardware-backed where the device offers
that and not extractable, so the ciphertext is useless copied off the device.
What the Keystore does *not* give is worth stating just as plainly: an
attacker with code execution inside the app's sandbox can call the same
sealing API the app does. It protects the bytes at rest, not against a
compromised app. A token a pre-Keystore build wrote in plain text migrates
into the sealed format on first read; a file that does not decrypt reads as
signed out rather than as somebody's token. Android's own backup and its
transfer to a new device are told to leave those two files and the log where
they are (`backup_rules.xml`, `data_extraction_rules.xml`); the database
goes along, so a restore brings the lists back and asks for the sign-in
again. (iOS, which is neither compiled
nor shipped, would still use a plain file.)

Neither token is ever handed to the WebView - the UI only ever learns
*whether* one is stored.

In the default desktop layout the credential store is the only place either
token is persisted. Two layouts keep tokens in files instead, each encrypted at
rest in its own way. **Portable mode** keeps the AniList token in a file beside
the executable so the folder travels - DPAPI on Windows, XChaCha20-Poly1305
under a Secret Service-held key on Linux (the `KRSU1` format). Both bind the
file to that machine and user account, so a portable folder copied elsewhere
does not carry a usable sign-in. Each data folder keeps the sign-in of its own
account: switching portable mode moves the token only when both folders belong
to the same account, and otherwise leaves it where it was. **Android** is the Keystore-sealed file
described above, bound to the device the same way. Signing out clears the
file, the credential store entry and the encryption key - whichever of those
exist on the platform.

The Jellyfin token is additionally held in memory by the Rust process while the
app runs, so that the detection poll does not reach for the credential store
every five seconds; it is dropped on exit and cleared on sign-out.

Signing in to Jellyfin sends your username and password to your own server
once, in exchange for that access token (`/Users/AuthenticateByName` - Jellyfin
has no OAuth, so this is how every third-party client authenticates). **The
password is never written to disk and never kept in memory beyond the request.**
An ordinary account is enough; Karasu deliberately does not use an admin API
key, because an API key makes Jellyfin report every session on the server
rather than only your own.

Karasu contacts AniList, GitHub (update checks and downloads - on Android the
APK for the device is downloaded into the app's cache, verified, and handed to
the system installer only when you tap) and a localhost callback during login.
A store build (F-Droid, Google Play, the Flatpak) has the updater compiled out
and never asks GitHub for a newer version; whoever ships it delivers the updates. AniList
hands the token to that callback in the address's fragment, the only way its
implicit grant has; the callback page takes the fragment out of the address
at once and passes the token on in a request of its own, so the browser's
history keeps no address with the token in it from Karasu's side. On
Android the callback server still runs on localhost; its success page hands
control back to the app through the `karasu://` custom scheme. A Jellyfin
server you configure yourself is contacted too; that is your machine, not
ours, and the "no hosted backend" guarantee is unaffected.

The Jellyfin settings take an optional **external address** for when the
first one is out of reach. Before the access token ever travels to it, Karasu
asks that address (anonymously, `/System/Info/Public`) for the server's id
and uses it only if the id is the one learned at sign-in - an address that
answers as some other server is refused outright. The first address is held
to the same id once you are signed in: changing it to one that answers as a
different server is refused, since the token goes wherever it points. Plain `http` is accepted
there by the maintainer's choice; the settings pane says in so many words
that the token would then cross the internet unencrypted, and the answer is
`https`. Signing in also runs that probe first, so the password only ever goes
to something that answered like a Jellyfin server. Two Karasus signed in as
the same Jellyfin user announce themselves to the server (an empty
`POST /Sessions/Capabilities` every fifteen seconds while tracking) so that
they can see each other in `/Sessions` and only one of them writes an
episode; that request carries nothing but the same token and device id every
other request does.

Four contacts that are neither AniList nor yours, and are worth naming because
none is obvious from the screen you are on:

- **Image hosts, where text by AniList users is shown.** Bios, feed posts and
  replies, forum threads and comments, reviews, and character and staff
  descriptions embed images from wherever their author chose - imgur, tumblr,
  catbox and a long tail of others. Karasu fetches those in Rust rather than
  from the page, so the WebView never talks to them and the CSP is not widened:
  one request, with a size cap, the format decided by the bytes themselves
  (PNG, JPEG, GIF, WebP, AVIF or ICO - never SVG, whatever the host declares),
  a timeout, no cookies and no `Referer` on any hop, and local or private
  addresses refused on the URL and on every redirect hop, whether the host is
  spelled as one or only resolves to one. The last 256 images are kept for the
  session and not fetched again. What that cannot hide is your IP address from
  the host, which is unavoidable in any design that displays the image at all.
  Anything that fails falls back to a plain chip.
- **YouTube or Dailymotion, when a title has a trailer.** Its detail page
  shows the trailer's still before you click anything, fetched through the
  same image path as above (`i.ytimg.com` or `www.dailymotion.com`),
  so that host sees your IP address on every such page. The player itself
  loads only once you press play.
- **`raw.githubusercontent.com`, for episode-redirect rules.** The
  anime-relations dataset (CC0) is fetched at most once a week and cached
  beside the database. It is what lets a detected "season 2, episode 1" reach
  the right entry.
- **`storage.googleapis.com`, for a language pack.** A description can be
  translated on the device into most languages Karasu speaks. At first, Karasu asks
  and then downloads the pack for that language from the storage in which
  Mozilla publishes its translation models. Mozilla runs it at Google, so
  Google sees your IP address and which pack was asked for; Karasu sends no
  cookie, no `Referer` and nothing that names you or the app. The address, both
  sizes and the SHA-256 of every file are compiled in. So the server can fail to
  deliver a pack but not swap it: a packed file may not be longer than listed,
  what it unpacks to is cut off at the listed size, and a file that differs is
  thrown away. The engine that reads it is WebAssembly in a worker of its own,
  started for one text and ended after it. The text never leaves the device.

Things worth reporting: the app mishandling or leaking either secret, a way to
execute arbitrary code via a malicious media title/filename/response, or a
flaw in either update mechanism. On desktop Karasu verifies every downloaded
update against its own minisign key - a way to bypass that would be serious.
On Android the manifest carries no minisign signature; the downloaded APK is
checked against the manifest's sha256, and then its signing certificates must
equal the installed app's and its `versionCode` must be higher before the
installer is ever opened (`src-tauri/src/apk_update.rs`, `UpdateInstaller.kt`).
The trust anchor there is the Android signing key - CI signs release APKs from
repository secrets, and Android itself refuses to install over an APK whose
signature does not match. The download runs only in a release build, only
while the app is in front, and only on an unmetered network unless you switch
that off; the consent the app cannot give itself is the per-app "install
unknown apps" permission.

## The log file

Karasu keeps a log beside its database (`karasu.log`, in the same folder the
portable-mode section above describes). It records errors, panics and lifecycle
events; with **Verbose logging** on it also records what detection saw, which
means titles and file paths.

Credentials never reach it. Both tokens, the Jellyfin password and the sealed
portable key are replaced with a labelled `<CREDENTIAL_…>` placeholder at the
moment a line is written - not when it is read - so the file on disk is safe and
no command can read one back out through it. Anything else secret-shaped that
matches no specific rule is replaced too, so an unforeseen leak fails closed.

It is local and stays local: nothing is uploaded, and there is nowhere to upload
it to. **About → Copy diagnostics** and **Save report** redact your home
directory by default, but with verbose logging on the log itself can name what
you have been watching - worth a glance before attaching it to a public issue.

## The update signing key

Every update Karasu downloads is verified against a minisign public key
compiled into the binary (`plugins.updater.pubkey` in `tauri.conf.json`). That
is what makes the update mechanism worth trusting, and it has a consequence
worth stating plainly rather than discovering later:

**If the private key is lost, every installed copy of Karasu becomes permanently
un-updatable.** Not "until we publish a new one" - an install only trusts the
key it was built with, so a new key can only reach users through a manual
reinstall. There is no recovery path that does not involve every user
downloading an installer by hand.

The private half lives in the `TAURI_SIGNING_PRIVATE_KEY` repository secret,
which GitHub cannot show you again once set. It must therefore also exist
somewhere the maintainer controls and can still read after a laptop dies. That
backup is deliberately not described here - naming its location in a public file
would be the other way to lose it - but it exists, it is offline, and it is
checked when the key is rotated.

If you are forking Karasu: generate your own key
(`npm run tauri signer generate`), because updates signed with this project's
key will not verify against yours and vice versa.

## Supported versions

Karasu publishes two channels: tagged `v*` releases (the **Stable** channel,
which the updater follows by default) and the rolling `latest` prerelease
(the **Nightly** channel), rebuilt on every push to `main` that touches the
app (a website-only push builds nothing). Only the newest
tagged release is supported; please report issues against it, or against the
current `latest` build if you are on Nightly. There is no LTS branch.

## Dependency advisories

As of 2026-12-22, no advisory about a vulnerability or an unsoundness is open
against what `main` ships. CI checks the Rust crates with `cargo deny` against
RustSec, and GitHub's own alerts watch the crates and the npm packages.

Three RustSec notices of another kind are open. `zvariant`, `zbus_names` and
`zvariant_derive` have been marked **unmaintained** since October 2026
(RUSTSEC-2026-0370, RUSTSEC-2026-0371 and RUSTSEC-2026-0372), because they were
merged into `zbus` 6. The notices report no flaw in them. Only the Linux build
contains these crates, through `zbus` 5, and the notices go away once Karasu
and the crates it depends on have moved to `zbus` 6. `cargo audit` lists them.
CI's `cargo deny` does not: `src-tauri/deny.toml` limits "unmaintained" notices
to direct dependencies, so one on an indirect dependency does not fail a run.

An earlier version of this section explained advisories against the **GTK
stack** (`glib`, `gtk`, `atk` and friends) that could not be fixed here. They
are settled:

- The unsoundness in `glib` (RUSTSEC-2024-0429) is fixed from `glib` 0.20 on.
  Karasu builds with 0.22 since 1.106.5, when Tauri moved to newer bindings.
  Linux builds before that, the Stable 1.85.0 included, carry `glib` 0.18.
- The notices that the GTK 3 bindings are unmaintained were withdrawn in
  August 2026, when their development was picked up again.

These crates are compiled into every Linux build, whichever package it comes
in. The Windows and Android builds never contain them: `cargo tree -i glib
--target x86_64-pc-windows-msvc` finds nothing.

The AppImage is a separate matter, because it also carries the libraries
themselves: WebKitGTK, GTK and GLib from Ubuntu 24.04, where it is packed. They
are as new as 24.04 was on the day of the build, so a fix reaches you only
with a newer AppImage, and only once 24.04 has it. For the web engine that
takes months: on 2026-12-23, 24.04 had WebKitGTK 2.52.6 from August, while
the newest was 2.54.5. Until that day the AppImage carried Ubuntu 22.04's
2.50.4 from January. On a system with a glibc older than 2.38 it uses that
system's own WebKitGTK instead. The `.deb` and
the `.rpm` (and the Flatpak, through its runtime) use the engine of the
system they are installed on, so they get its fixes on that system's
schedule. If that matters to you, prefer those, on a distribution that still
updates its WebKitGTK.

Advisories against anything that ships - the Rust crates compiled into
either binary, or the frontend dependencies bundled into both - are treated as
real and acted on.

## Reporting a vulnerability

Please **don't** open a public issue for anything security-sensitive. Email
**<contact@kyusetzu.de>** instead, with enough detail to reproduce. You should
get a response within a few days.
