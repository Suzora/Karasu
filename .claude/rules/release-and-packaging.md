---
paths:
  - "scripts/release/**"
  - "packaging/**"
  - "fastlane/**"
  - ".github/workflows/**"
  - "src-tauri/tauri.conf.json"
  - "src-tauri/windows/**"
---

# The AppImage, Flatpak, F-Droid and the release workflows

Moved out of CLAUDE.md word for word; CLAUDE.md still decides wherever the two could disagree.

## The AppImage

**The AppImage leaves the display stack to the host, on purpose.** linuxdeploy
bundles the libraries of the system it runs on (Ubuntu 24.04 since 2026-12-23, below), the AppRun puts them first
on `LD_LIBRARY_PATH`, and the host's Mesa, which comes from the host because
libEGL/libGL/libgbm/libdrm are on the AppImage excludelist, then loads the
bundled copies of whatever it links. With Mesa 26 that broke twice. 1.19.1.664
bundled wayland 1.20's `libwayland-client`, which lacks symbols `libEGL_mesa`
needs: `Could not create default EGL display: EGL_BAD_PARAMETER. Aborting...`
and a black window (Fedora 44, 2026-09-23). 1.19.2.665 removed only that
library and was checked on WSLg alone, which has no DRM render node, and a
Fedora 44 user reported a segfault shortly after the window opened
(2026-09-24). `scripts/release/slim-appimage.ps1` now removes thirteen
libraries after the build, repacks with a digest-pinned `appimagetool` over
the runtime cut from Tauri's own file, and re-signs with the updater key,
because the `.sig` covers the file's bytes. The rule behind the list, measured
on 2026-09-25: a bundled soname goes when Fedora 44's Mesa 26.2 (`libEGL_mesa`,
`libGLX_mesa`, `libgallium`, `libgbm`, `gbm/`, `dri/`) links it - `libXau`,
`libXext`, `libelf`, `libffi`, `liblzma`, `libxcb-randr`, `libxcb-shm`,
`libzstd` - or it is one of the X11/Wayland siblings tauri-apps/tauri#15976
found on real Fedora 44 hardware - `libwayland-{client,cursor,egl}`,
`libxkbcommon`, `libxcb-render`, `libXdmcp` - **and** every one of Fedora 44,
Arch, Ubuntu 22.04/24.04/26.04 and Debian 12 with gtk3 and Mesa installed
carries it. Two fail that test and stay bundled: `libwayland-server` (the
bundled WebKit links it, Mesa ≥ 25.2 no longer does, and Ubuntu 24.04/26.04
lack it - removing it gave `libwayland-server.so.0: cannot open shared object
file` on WSL) and `libxml2.so.2` (Mesa links it, but Arch and Ubuntu 26.04
ship only `.so.16`). Every pattern must match or the script throws, so a
linuxdeploy that stops bundling one fails the build instead of leaving a stale
list; widen it only by re-running that measurement. That guard is what caught
Tauri CLI 2.12 (linuxdeploy `07333c6`, taken on 2026-09-30): it no longer
bundles `libwayland-client` at all, so the list lost it and was thirteen. It
is twelve since 24.04, which brings no `libxcb-randr`.

**The AppImage is packed on Ubuntu 24.04 since 2026-12-23, and compiled on
22.04 as before.** 22.04's WebKitGTK stopped at 2.50.4 in January 2026; 24.04
had 2.52.6 that day, updated in January, May and August, with 2.54.5 upstream.
Debian 13 had 2.54.5, but its glibc 2.41 would have shut out Ubuntu 24.04. So
`release.yml` compiles once on 22.04 (`tauri build --bundles deb,rpm`) and
packs the same binary with `tauri bundle --bundles appimage` inside
`scripts/ubuntu-2404.sh`; the `.deb`, the `.rpm` and the pacman package keep
their 2.35 floor. The bundled libraries ask for glibc 2.38. An installed
AppImage reads one `linux-x86_64` manifest entry from a compiled-in URL, so
one on Ubuntu 22.04 or Debian 12 takes this file too and must still start:
`slim-appimage.ps1` measures that floor and puts a guard into the GTK hook,
which on an older glibc runs the binary on the system's own WebKitGTK 4.1, or
says what to install. The guard comes after the line that keeps GTK's Wayland
IM module out of X11, since without that line the binary segfaulted on 22.04's
X11 too. Measured that day in containers, X11 and Wayland each: Fedora 44,
Ubuntu 26.04, 24.04 and 22.04, Debian 13 and 12 all start. Debian 13 needs
`libgpg-error0`, which a bare container lacks, as with the 22.04 build. Mesa on
Fedora 44, Arch, Ubuntu 26.04 and Debian 13 links nothing newly bundled that
the list above leaves in.

**The display backend is GDK's own choice since CLI 2.12, decided on
2026-09-30.** Tauri's GTK hook no longer exports `GDK_BACKEND=x11`, and the
AppImage follows it: a Wayland session runs it natively, an X11 session on X11,
exactly as the `.deb`, the `.rpm` and the Flatpak (`--socket=wayland`,
`--socket=fallback-x11`) always did, and `GDK_BACKEND=x11` is the way back
through XWayland. X11 had been forced only to dodge the bundled
`libwayland-client` meeting the host's Mesa (tauri-apps/tauri#8541), and that
library is gone at the root now. Native Wayland buys sharp fractional scaling
and native input methods; it costs the window's position, which Wayland does
not let a client set, so there `tauri-plugin-window-state` brings back size and
maximised state only. The summon hotkey is the one part that needs more than
GDK: `global-hotkey` 0.8 grabs keys over its own `x11rb` connection, and on a
Wayland session XWayland only sees keys meant for X11 windows, so a grab there
was never global. Since 2026-10-06 a Wayland session (`XDG_SESSION_TYPE`, else
`WAYLAND_DISPLAY`; `hotkey::choose_backend`) hands the key to the desktop's
GlobalShortcuts portal through `ashpd` on a connection of its own
(`hotkey/portal.rs`): the stored accelerator is offered as the XDG shortcut
`preferred_trigger` (`portal_trigger`, our own keysym table), the desktop may
show a dialog and answers later, so the portal path stores first and reports
through the `hotkey-status` event and `global_hotkey_status`, which Settings
shows as one line. A host app needs an app id: since xdg-desktop-portal 1.21
`CreateSession` refuses a caller without one, and `Registry.Register`
accepts an id only when its `.desktop` file is installed, so the `.deb` and
the `.rpm` carry a hidden `dev.kyu.karasu.desktop` (`packaging/linux/`),
registered before any other portal call on that connection (it carries no
`StartupWMClass`, so `Karasu.desktop` alone claims the window); a bare AppImage
has none and reports `noAppId`, a Flatpak takes its id from the sandbox. Short
of a refusal, every failure - a missing portal (wlroots, COSMIC, an older
GNOME, or no portal service at all, which only the first call reveals), no
app id, a failed bind - falls back to the X11 grab with a hint. A refusal
(any non-success answer, since GNOME reports a cancel as "other", or a reply
without the shortcut) is remembered in kv `global_hotkey_declined`, so a
launch does not put the dialog up again; setting a key clears it, and Enter
on the same key asks again. Once bound the desktop keeps the key, so a
change goes through its own dialog (`configure_global_hotkey`, portal v2). The `Activated` signal's activation token is handed to GTK
(`set_startup_id`) before the window is toggled, or GNOME refuses the focus.
Measured on KDE Plasma 6.8 Wayland (CachyOS, xdg-desktop-portal 1.22) on
2026-10-31: the registry, the dialog, the binding and the `Activated` signal
all work, but KDE sends no activation token, and without one KWin will not
raise an already mapped window while it does focus a freshly mapped one, so
`raise` in `hotkey/portal.rs` hides an unfocused visible window first. The
registry also refuses an id whose `.desktop` file's `Exec=` is not on `PATH`
(GLib drops such an entry), which the packages satisfy with `/usr/bin/karasu`
and a hand-run binary does not. GNOME 50.6 on Wayland with the `.rpm` on
2026-12-24: one dialog that names the key and takes "Add", none at the next
start, and the key brought Karasu over a focused window and hid it at the
second press. On the KDE machine
(RTX 5090 beside an AMD iGPU) native Wayland ran with sharp text, the tray and
every page, so a Wayland graphics report still starts with `GDK_BACKEND=x11`
as the comparison, but no longer for want of a real GPU. The script throws if the hook forces a
backend again, because that would be a decision to take again, not a line to
patch.

What the script still adds to the hook is one guard: it unsets a
`GTK_IM_MODULE=wayland*` unless GDK is headed for Wayland (`GDK_BACKEND`, else
`WAYLAND_DISPLAY`), because the bundled `im-wayland.so` dereferences a null
display under X11 (`gdk_wayland_display_get_wl_display: assertion … failed`,
then SIGSEGV in `wl_proxy_get_version`). Reproduced with 1.19.2.665 in a Fedora
44 container, and again on 2026-09-30 with an unslimmed CLI 2.12 build: `rc=139`
in the X11 pass on both smoke images, while the same build ran natively on
Wayland. It also opens every mode before the repack (`chmod -R
u+rwX,go+rX,go-w`) and throws if the repacked tree holds a file others cannot
read or run: Tauri writes `AppRun.wrapped` as `0770`, which the FUSE runtime
never shows because it mounts for the calling user, but `firejail --appimage`
and AppImageHub's test mount the image as root, and the catalog's bot
(AppImage/appimage.github.io#6557, 2026-09-29) failed v1.0.0 with
`AppRun.wrapped: Permission denied`. The mode comes from Tauri's tool cache,
where `~/.cache/tauri/AppRun-x86_64` sits as `0770`; CLI 2.12's linuxdeploy
already stores it as `755`, and the `chmod` stays as the guard. After the repack only
*files* are graded, because the check reads an `--appimage-extract` and the
runtime's extractor stopped keeping directory modes: type2-runtime `75849dc`
(v1.0.0, the Nightly of 2026-09-26) extracts the stored `755`, while `8f39b89`,
which appimagetool fetched for a build on 2026-09-30, creates every directory
`0700` whatever the image stores (`unsquashfs -lln` shows `755` in both).

`scripts/release/smoke-appimage.ps1` runs right after it in `release.yml` and
blocks (pull requests stopped bundling on 2026-12-22): it unpacks the AppImage's squashfs as root with `unsquashfs`, which
keeps the stored modes that the runtime's own extractor drops for directories,
and starts it as an unprivileged user (the firejail shape; real firejail inside
Docker sees a sandbox and skips its root mount, so it proves nothing there) in
Fedora 44 and Ubuntu 26.04 containers, twice: on X11 under Xvfb, then natively
on Wayland under headless Weston, both with `GTK_IM_MODULE=wayland`. It fails
unless every bundled ELF resolves, the main process and `WebKitWebProcess` are
alive after 25 s in both passes and every log is free of
`EGL_BAD_PARAMETER`, `cannot open shared object`, `undefined symbol`,
`Permission denied` and panics. Replayed on 2026-09-25 it failed 1.19.2.665 (the
segfault), and the same checks failed a tree with 664's `libwayland-client`
put back (the EGL abort). Replayed on 2026-09-30 it failed v1.0.0 and an
unslimmed 1.30.6 on both images with the bot's own `AppRun.wrapped: Permission
denied`, and passed the slimmed 1.30.6. The Wayland pass sets no `DISPLAY`,
and without a compositor it fails with `Failed to initialize GTK` (measured the
same day), which is the proof it cannot fall back to X11. It runs llvmpipe, so it cannot see a crash on a real GPU's
DRI3/GBM path; a Linux graphics report still needs the reporter's
`coredumpctl info`. A red smoke test in `release.yml` publishes Windows alone
(the Linux download is `continue-on-error`), and the Nightly's prune step then
drops the old Linux files until the next green build. An image that cannot be
pulled or installed into is a warning, not a failure, and installing has one
budget per image across every attempt (`-InstallSeconds`, three minutes), so a
crawling mirror ends in that warning instead of the step's twelve-minute
timeout; each `docker pull` attempt is bounded the same way (`-PullSeconds`,
two and a half minutes, two attempts), the one stage that had no deadline. Measured on 2026-10-07: a plain `ubuntu:26.04` took 189 s for
`apt-get update` and 358 s for the install, two PR runs timed out before the
AppImage ever started while Fedora passed in under two minutes, and a normal
install takes well under one. The script ends in an explicit `exit 0`:
GitHub's `pwsh` step wrapper exits with the last native `$LASTEXITCODE`, so
the first run that ever reached the warning (the same evening) went red on
docker's leftover 100. Tauri stopped forcing X11
with CLI 2.12; drop the library list once it ships
`bundle.linux.appimage.excludeLibraries` (tauri-apps/tauri#15662). The `.deb`, the
`.rpm` and the Flatpak link against the host's libraries and never had the
problem.

`scripts/release/smoke-packages.sh` runs after it since 2026-12-22 and installs
the two packages, which nothing had ever done: the `.deb` on Ubuntu 22.04 (the
glibc floor) and 26.04, the `.rpm` on Fedora 44, each resolved from its own
`depends` before anything else is installed, then started for 25 seconds as a
user under Xvfb. A mirror that fails is a warning. The step is
`continue-on-error` until it has run green on a few releases.

**The AppImage was seen updating itself on 2026-12-24**, from 1.125.124.1183 to
1.125.130.1189 in a KDE Plasma 6.8.4 session without a screen: the file was
replaced, its SHA-256 was the release's, and the new version started.

## Packaging beyond the release page

`packaging/` holds what other channels need and the repository can prepare;
the submissions themselves are the maintainer's. **Flatpak**, since
2026-10-06 built from source under the Flathub id `io.github.Suzora.Karasu`
(a Flathub id names a domain the developer controls; Karasu's own identifier
stays `dev.kyu.karasu`): `packaging/flatpak/io.github.Suzora.Karasu.yml` is
the manifest (GNOME 51 with the rust-stable and node22 SDK extensions, the
AppIndicator library from flathub/shared-modules, which the ksni tray no
longer loads and the next build may drop, then `npm ci --offline`,
`npm run build` and `cargo --offline build --release --locked --features
tauri/custom-protocol`, which is what `tauri build` passes and no CLI is
needed for), with its metainfo, desktop file and `flathub.json` beside it.
`scripts/release/flatpak-manifest.ps1 -Tag vX.Y.Z` fills a release into
`packaging/flatpak/out/`: the git source at the tag and its commit, the cargo
and npm sources from that commit's lockfiles through flatpak-builder-tools and
the shared modules, each at a pinned commit, and the metainfo's release.
`-Local` (with `-Commit`, for a `git stash create` of the working tree on a
throwaway branch) does the same for this clone with a `file://` source WSL can
fetch. The npm generator joins its paths with the host's separator, so on
Windows the script runs it inside WSL; every one of its 1,304 entries came out
with backslashes when it ran natively, and the build then failed on
`flatpak-node\setup_sdk_node_headers.sh`. The `Flatpak` workflow (dispatch,
input `tag`, and `release.yml` starts it for every Stable tag; without a tag,
and every Tuesday since 2026-12-22, it builds `main` as it is, so a dependency
that breaks the source build shows before the tag) validates the
metainfo with `appstreamcli --pedantic`, lints the manifest and the built
repository with `flatpak-builder-lint`, and builds the bundle in the GNOME 51
builder image, pinned since 2026-11-10 to the digest its `gnome-51` tag named
that day because the job runs privileged; nothing moves the pin, so a newer
image is a deliberate edit of `flatpak.yml`. The `finish-args` are each a feature - StatusNotifier for the
tray, `org.mpris.MediaPlayer2.*` for the media-session pass,
`org.freedesktop.secrets` for the token, `org.freedesktop.Notifications` for
the toasts, Discord's IPC socket (native and Flatpak) for rich presence, the
videos folder read-only for the library, network for AniList and the OAuth
callback - and the settings portal is left out because a portal needs no
name. The sandbox changes four things in the code, each keyed on
`portable::flatpak_id`: the single-instance bus name takes the Flatpak id (a
sandbox may own names under its own id only, and the plugin starts a second
instance when it cannot own one), the tray writes its icon into the cache
folder the tray host can read (the default, `$XDG_RUNTIME_DIR/tray-icon`, is
the sandbox's own), mpv's default socket moves to
`$XDG_RUNTIME_DIR/app/<id>/` (a folder the host has only once Karasu ran in
that login, so the Settings hint says to start Karasu before mpv), and
Settings hides autostart, portable mode and the mpv library launch, which
cannot start a host program (`PlatformInfo.flatpak`); the diagnostics report
reads the host's `/run/host/os-release` and has a Flatpak row.
`KARASU_NO_SELF_UPDATE` in the manifest's build environment turns the updater
off as for F-Droid, and since 2026-10-06 that means every path: the check
returns before any request even from About's button, About says the store
delivers the updates, and the Updates card is hidden
(`PlatformInfo.storeUpdates`).
Built and linted in WSL on 2026-10-06 (Ubuntu 26.04, flatpak 1.16.6,
flatpak-builder 1.4.8, and once more with Flathub's own `org.flatpak.Builder`):
the manifest lint reports only the `file://` source a local build uses (and,
on GNOME 50, that 51 was out); the repository lint passes once the build ran with
`--mirror-screenshots-url=https://dl.flathub.org/media/ --compose-url-policy=full`
and the screenshots were committed to the repository, while without the policy
the compose left the media paths relative and two appstream rules failed (the
workflow's builder action passes both, so CI needs no exception);
`appstreamcli --pedantic`
passes with one pedantic note on the upper-case id, and that build is the first
place the Linux-only Rust ever compiled outside CI. The move to GNOME 51 (on
freedesktop 26.08) came the same evening at the maintainer's word, "if
compatible and functional": its runtime still carries `webkit2gtk-4.1`,
`javascriptcoregtk-4.1`, GTK 3 and libsoup 3 (seen in the installed runtime,
and in gnome-build-meta's gnome-51 `sdk-platform.bst`), the shared
AppIndicator module built on 26.08, both lints came back clean with no runtime
note left, and the WSLg checks below all held on 51 too. Started under WSLg the same
day, the window and its WebKit process were alive after 25 s, the bus name was
`io.github.Suzora.Karasu.SingleInstance`, a second start handed over and
exited within a second, the tray icon file lay in
`~/.var/app/io.github.Suzora.Karasu/cache/dev.kyu.karasu/`, and the data
folder sat under `~/.var/app/io.github.Suzora.Karasu/data/dev.kyu.karasu/`.
WSLg has no tray host, no Secret Service and no real GPU, so the tray menu,
the token and the GPU path were not exercised there. They were on 2026-10-31,
built from source on KDE Plasma Wayland (CachyOS, Flathub's `org.flatpak.Builder`,
GNOME 51, the user installation): the tray menu, the token kept across a
restart through the secret portal, a second start handing over, the hidden
Settings rows and mpv's sandbox socket path all held. `flatpak-manifest.ps1`
needs PowerShell, which that machine lacks, so its `-Local` steps were run
by hand there (the pinned generators through `uv`). `SUBMISSION.md` there has
the request's steps and what the sandbox changes. **F-Droid**: `packaging/fdroid/dev.kyu.karasu.yml`
is the fdroiddata recipe, `scripts/release/fdroid-recipe.ps1 -Tag` fills its
version, code and commit, `fastlane/metadata/android/{en-US,de-DE}` is the
listing F-Droid reads at the tag. Every Stable tag carries
`changelogs/<versionCode>.txt` in both locales (`1000000 + COMMIT_NUMBER`
of the tagged build), at most 500 characters, German in the du form,
written in the curate commit because F-Droid reads the metadata at the tag
(decided on 2026-10-13; the `karasu-changelog` skill has the procedure). The recipe sets two build-time switches:
`KARASU_NO_SELF_UPDATE` (`self_update_disabled` in `commands/update.rs`;
F-Droid forbids self-updating apps, so the check and the install both stand
down) and `KARASU_UNSIGNED` (`build.gradle.kts` emits an unsigned release
instead of falling back to debug signing). Its update check reads the tags
(`UpdateCheckData`: the code from `COMMIT_NUMBER` plus the 1,000,000 base
through `VercodeOperation`, the name from `FULL_VERSION`), since F-Droid's
build refuses an APK whose version name or code differs from the recipe's by
a character. Node, npm and rustup come from the build server's Debian
(trixie), as F-Droid's reviewer asked on 2026-10-12: trixie's Node 20.19 sits
below the 22.12 `engines.node` names, `npm ci` only warns, and the frontend
built byte-identical under it. Run over the tree after
`npm ci` as `fdroid build` does before its scan, fdroidserver 2.4.5's scanner
flagged four files on 2026-10-06, all tooling the build never runs (a
Playwright codec, TypeScript 7's native `tsc`, react-scan's Astro compiler and
the visualizer's source-map), and a fifth on 2026-10-12 over `v1.44.0`
(`oxc-parser`'s WebAssembly fallback, which the style audit's parser began to
ship), and the frontend built without them, so the recipe's `scandelete:
node_modules` lets the scanner delete and log them; F-Droid's reviewer asked
for that over the `rm -f` in `init` the recipe first had, and narrowed our five
package entries to the one folder himself. That entry fails the build only if
nothing under `node_modules` is flagged at all. With it the scan counted 0. The recipe is written in the form
`fdroid rewritemeta` produces (no comments, its key order, its line wrapping),
as fdroiddata's CI runs it (fdroidserver `master`, Debian's `ruamel.yaml`
0.18.10, which wraps differently from the PyPI 2.4.5 the recipe was first
checked with), because that CI fails a file it would rewrite; the reasons live in
`packaging/fdroid/SUBMISSION.md`. A review of 2026-10-06 found the recipe had
never been able to build: `subdir` is four levels deep and `init` climbed three,
so `npm ci` ran in `src-tauri`; the switches were exported in `prebuild`, and
every phase is its own shell, so they never reached the build (while the lines
of one phase share a shell, so a second `cd ../../../..` in `init` climbed out of
the tree and the deletions missed, which the first merge request's build
showed on 2026-10-12); and `gradle: yes`
beside `output:` made fdroidserver run a second `assembleRelease` for every
Rust target. **F-Droid signs its own build,
decided by the maintainer on 2026-10-03**, so the recipe carries no
`AllowedAPKSigningKeys` and the F-Droid and GitHub installs do not update over
each other. The reason is the first switch: it is read with `option_env!`, so
it compiles the updater out, and an F-Droid build can never be bit-identical
to the GitHub APK that keeps it. Measured the same day against v1.32.0 with
the switch on: 965 of 966 entries identical, zip order and metadata included,
and only `libkarasu_lib.so`'s `.text` differed, by 1,040 bytes. So the
`Reproducible` workflow (dispatch, input `tag`) checks the GitHub release
rather than F-Droid's build: it rebuilds the arm64 APK from the tag as the
release job does, with only the signing left out, and runs `apksigcopier
compare --unsigned` with the signed release first (its `do_compare` copies
that signature onto the second APK), keeping the rebuild as an artifact for a
diff. Its first run in that shape, on v1.32.0 the same day, verified: the
GitHub APK is the tag's source, byte for byte. Reproducibility rests on what the tree fixes: `rust-toolchain.toml`
pins the exact version (and `src/lib/toolchain.test.ts` fails the gate when a
workflow's `dtolnay/rust-toolchain` step or the recipe names another - CI
passes the pin as `toolchain:` because the action does not read the file, and
rustup's auto-install would otherwise leave the Android targets on the wrong
toolchain), and the Android job remaps `RUSTFLAGS --remap-path-prefix` for
the workspace and `~/.cargo`. The release job has never set
`SOURCE_DATE_EPOCH`; the rebuild and the recipe do, and the measurement above
shows no build time reaching the output. Bumping the Rust pin means the
toolchain file, every `dtolnay/rust-toolchain` step and the recipe in one
commit; the test says so. Of what lies under `packaging/`, the release uses only
the `karasu-bin` PKGBUILD, to repack its own `.deb`; everything else reads the
release.

**Arch Linux has three packages under `packaging/aur/`, since 2026-12-22.**
`karasu` builds the newest Stable from its tag, `karasu-git` builds `main`, and
`karasu-bin` repacks the release's `.deb`; the maintainer wanted all three
valid. `pkgver` is the four-part version, because the `.deb` is named after it
and the tag is that without its last part. The two source builds set
`KARASU_NO_SELF_UPDATE`; the `-bin` one carries the release's own program, so
it still announces a new version and never installs one.
`scripts/release/arch-packages.sh` does everything in an Arch container:
`check` is what a pull request runs, `fill <tag>` retargets the two Stable
packages, `build` also installs and starts the result, and `repack` is the
release job's step that puts `Karasu_<version>_x86_64.pkg.tar.zst` on every
release. That step does not block: a package that fails its start is left out.
Starting it is the point. Built without `libayatana-appindicator`, 1.85.0
linked, installed and stayed up, and only its output said that the tray had
panicked; the dependency goes with the first Stable whose tray is ksni.

**The two packaging workflows had never run against a real tag before
v1.32.0**, and the first runs failed on four things no other check could
see: `SHA256SUMS.txt` arrived as octet-stream bytes with CRLF lines in pwsh 7,
`bsdtar` in the flatpak-builder sandbox ran as root and could not chown to the
packager's uid, the `.deb` kept the notices under the product name, and
`apksigner` is not on the runner's `PATH`. The first three went with the
`.deb` when the Flatpak moved to a source build on 2026-10-06. So
`release.yml`'s publish job dispatches both, from `main` with the tag as input,
for every Stable tag, beside the website: the Flatpak check always, since it
builds from the tag's source and needs nothing the release carries, the
reproducibility check only when it carries an arm64 APK, with a `::warning::`
in the publish log when it skipped. A
red run reaches the maintainer as that workflow's own notification; the
release itself is already out by then and is not held back by either. The
website, the closing of fixed issues and these two each run once the release is
published, whatever the step before them did.

**A plugin that asks for a newer SDK platform than 36 broke the F-Droid
build; the cure is an AGP that knows `android-37.0`.** Dependabot took
`tauri-plugin-sharekit` and its npm half from 0.4.0-rc.7 to rc.8 on
2026-11-12 (#117, #118), and rc.8 sets `compileSdk = 37` where rc.7 set 35.
F-Droid's build of 1.82.0 (fdroiddata merge request 57656, reported in
#128) stopped at `Failed to find target with hash string 'android-37'`, so
no version after 1.68.0 reached F-Droid, while the GitHub release built,
its runner image carrying platform 37 (the release log of 2026-11-21
compiles against "compile SDK version 37.0" with no download). The first
reading, that F-Droid's server lacks platform 37, was wrong: linsui, who
commits to fdroiddata, answered on #128 that 37 is installed there and a
bug makes only "37.0" recognisable, curable by a newer AGP or by naming
the minor version. Google's sdkmanager now offers the platform only as
`platforms;android-37.0`, and with that installed in the cloud container on
2026-11-22, AGP 8.11.0 (ours) and 8.13.2 both built rc.8, so the failure
depends on how F-Droid's own SDK tooling lays the platform out, which could
not be reproduced here. linsui answered on 2026-11-23 that AGP 9.1.x
fixes it, as far as they remember, and Google's compatibility table agrees:
9.1.1 is the first AGP that supports API 37.0, 8.13 stops at 36.1.

From 2026-11-22 to 2026-11-23 both halves were pinned exactly to rc.7 and
Dependabot ignored every later version of them. The pin went once the AGP
fix was in (the project is on AGP 9.3.1 since 2026-11-23, below): both are
on rc.8 again, the app compiles against SDK 37 (`compileSdk = 37`; the
target SDK stays 36, since that one opts into Android 17's behaviour
changes), and Dependabot moves them as before. F-Droid's build of 1.85.0 (fdroiddata merge request 61958, 2026-12-13)
answered `Failed to find target with hash string 'android-37.0'`: its CI
installs no SDK platform at all, and Gradle had fetched the missing one by
itself until `android.builder.sdkDownload=false` (below) stopped it. The
recipe's `prebuild` therefore installs what the release job installs,
`platforms;android-36`, `platforms;android-37.0`, `build-tools;35.0.0` and
`build-tools;36.0.0`, through F-Droid's own `sdkmanager`, which checks each
against its transparency log (it lists `platform-37.0`), as other recipes in
fdroiddata do; the build then passed. A future compile SDK or build-tools
version is a line in that `prebuild` too. Two guards keep the next such bump from passing unseen:
the release and reproducibility jobs install `platforms;android-37.0`
beside 36 and delete every installed platform past 37 right after
`sdkmanager` (the loop reads `37.0` as 37), and
`src-tauri/gen/android/gradle.properties` sets
`android.builder.sdkDownload=false` (hand-added), so Gradle cannot fetch
one back. They hold the build to the newest platform the project means to
build against. Measured on 2026-11-22 with platforms 35 and 36 only and the
F-Droid switches set, still on AGP 8.11.0: rc.7 built the arm64 APK, rc.8
failed with the same `android-37` error. Measured on 2026-11-23 with AGP
9.3.1 and platforms 35, 36 and 37.0 in the cloud container, the F-Droid
switches set: rc.8 built the unsigned arm64 release APK, which reads
`compileSdkVersion='37'` and `targetSdkVersion:'36'`. The deletion has not
run on a runner yet; the first Nightly after it is its test.

**The updater checks the version a package was signed for, since its 2.14.**
Tauri's CLI writes `version:1.92.0` into the installer's signature, and
`latest.json` says `1.92.0+1010`; the plugin compares the two as semver,
build metadata included, so without `as_signed` in `commands/update.rs` every
Windows update would have ended in `SignedVersionMismatch`. Measured on
2026-12-19 against the published Nightly installer: refused as it stands,
accepted with the commit number cut off, and a shortened file still refused.
The AppImage is signed again by `tauri signer sign` after slimming and carries
no version, which the plugin accepts. No suite and no compile would have
shown it, so a bump of `tauri-plugin-updater` means reading its `verify`.

**`@tauri-apps/cli` is 2.13.1 since 2026-12-19, and the Android project did
not follow its template.** That template is AGP 9.5.2 and Gradle 9.9.2; ours
stays on AGP 9.3.1 below, and an x86_64 debug APK built with it. Gradle
alone moved on, on 2026-12-22 (next paragraph). The
`.deb` and `.rpm` now carry `/usr/lib/Karasu/gstreamer-1.0/libgsttauriasset.so`
(190 KB), which Tauri adds to every package and which nothing loads while the
asset protocol is off. Until 2026-12-23 they also required
libayatana-appindicator, which nothing loads: the CLI adds it for any
`tray-icon` feature it finds in `Cargo.toml`, `linux-ksni` or not, in a target
table or behind a default feature of our own alike. It reads the app's own
manifest only, so the two features sit in `src-tauri/tray`, a crate without
code: Cargo unifies them into the same build, and both packages and the
AppImage lost the library. Never move them back.
`tauri signer sign` writes the same trusted comment as before, with no version.

**The Gradle wrapper is on 9.9.4 since 2026-12-22, with AGP 9.3.1 and the
Kotlin plugin unchanged.** Only `distributionUrl` moved. Measured that day on
Linux with NDK 27.1 and JDK 17: the arm64 release APK built with 9.6.1 and
with 9.9.4 from one tree, each with the debug key, holds the same 626 files,
and all but `kotlin-tooling-metadata.json`, which names the Gradle version,
have the same checksum. F-Droid's list of Gradle checksums
(`fdroid/gradle-transparency-log`) has 9.9.4; its build server has not built
with it yet.

**The Android project moved to AGP 9.3.1, Gradle 9.6.1 and Kotlin plugin
2.2.10 on 2026-11-23, the versions the template of CLI 2.12.6 generated.** Tauri moved its template there in tauri-cli 2.12.0
(tauri#15828); `src-tauri/gen/android` had stayed on AGP 8.11.0, Gradle
8.14.3 and Kotlin 1.9.25 only because `tauri android init` had not run since.
The move was carried over by hand, keeping every hand edit, and took four
things beyond the version numbers. First, `gradle.properties` sets the three
switches Tauri's template sets, `android.builtInKotlin=false`,
`android.newDsl=false` and `android.proguard.failOnMissingFiles=false`:
the tauri-android library and every plugin apply `org.jetbrains.kotlin.android`,
which AGP 9's built-in Kotlin refuses, and the notification plugin ships no
`consumer-rules.pro`. AGP warns that all three, and our
`android.nonFinalResIds=false`, go away in AGP 10, so the step after this
one is Tauri's to make first (its template marks them "Remove this in v3").
Second, `app/build.gradle.kts` sets Java 1.8 in `compileOptions` and the
Kotlin target in a top-level `kotlin { compilerOptions }`, since Kotlin 2.2
refuses `kotlinOptions` and AGP 9 would otherwise compile Java for 11
against Kotlin's 1.8. Third, AGP 9 checks that a library compiles against
at least the SDK of each library it uses, and sharekit rc.7 compiles
against 35 while tauri-android needs 36, so the root `build.gradle.kts`
raises any plugin below 36 to 36 (hand-added; a compile SDK changes what a
library may call, not what it does). Fourth, release lint crashed inside
its Kotlin analysis on `apply(from = "tauri.build.gradle.kts")` and passes
on `apply(from = file("tauri.build.gradle.kts"))`, the template's spelling;
found by bisecting the file against the template, one block at a time.
Measured the same day in the cloud container (platforms 35 and 36 only,
the F-Droid switches set, NDK 27.1, JDK 21): the debug and the unsigned
arm64 release APK built, the native library was byte-identical to the
AGP 8 build of the same commit, the merged manifest identical, and every
class and method reached over JNI or by name (the `-keep`s in
`proguard-rules.pro`, the named `app.tauri` classes) present in both. What
changed is R8's: 65 fewer classes, all obfuscated helpers or lambda
classes, since Kotlin 2 compiles lambdas through `invokedynamic`, and the
service-loader files under `META-INF/services` renamed with the
interfaces R8 now repackages into the default package, each still
pointing at a class the dex holds. The same day the rc.7 pin went and the
compile SDK moved to 37 (above); the raise in the root build stays for the
next plugin that compiles below 36.

## Google Play

`scripts/release/play-bundle.sh` builds the bundle Google Play takes: an
`.aab` for all four ABIs, signed by `app/key.properties`, with the updater
compiled out (`KARASU_NO_SELF_UPDATE`, as for F-Droid) and
`REQUEST_INSTALL_PACKAGES` dropped from the manifest for that build only, the
way the F-Droid recipe drops it; Play allows a store app neither. The script
refuses a missing `key.properties` or a manifest with uncommitted changes,
puts the manifest back on exit, and fails when the built bundle still names
the permission. Run once unsigned on 2026-12-03 (`KARASU_UNSIGNED=1`, the
same steps): the bundle carried all four `libkarasu_lib.so` and no
`REQUEST_INSTALL_PACKAGES`. The maintainer's Play Console app uses Play App
Signing with the existing release key (`B3:54:EB…:36:27`, exported through
Google's PEPK tool), so a Play install and a GitHub install share one
signature; the upload key is the same key. A personal developer account needs
a closed test with at least twelve testers over fourteen days before
production. Two permissions the bundle keeps need a declaration in the
Console rather than a code change, `FOREGROUND_SERVICE_SPECIAL_USE` (the
Jellyfin tracking service) and `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, and
the second is one Play restricts to apps whose core function needs it. The
maintainer decided on 2026-12-04 to keep it in the Play build and argue for it
in the declaration; dropping it from that build is the fallback only if Google
refuses.

## The Windows installer carries the old publisher name over

The author was written "Kyu" until 2026-11-10 and is "Kyusetzu" since, the
bundle's `publisher` included. Tauri's NSIS installer keeps the install folder
under `Software\<publisher>\Karasu` and reads it back at the next run, so the
rename alone made an update forget where the app is. Measured that day under
Wine 9.0 with installers cross-built from Linux (`tauri build --target
x86_64-pc-windows-gnu --bundles nsis`, the WebView step skipped): an install
of the old publisher in `C:\Apps\Karasu`, updated the way the app's updater
does it (`/UPDATE /P`) by an installer of the new publisher with no hook, got
a second copy in the default folder, the old one untouched and both keys
left behind.

`src-tauri/windows/hooks.nsh` is the migration, and it stays in the installer
for good, so an update from any older build is carried over. It hangs a
function on `MUI_CUSTOMFUNCTION_GUIINIT`, which the template leaves free and
which runs before the first page, in the updater's passive mode too: when the
new key holds no folder and the old one does, it copies the folder and the
installer language to the new key and installs where the app already is,
unless a folder was named on the command line. A silent install shows no
window and never runs that function, so `NSIS_HOOK_PREINSTALL` does the same
and removes the empty default folder the template had just made.
`NSIS_HOOK_POSTINSTALL` deletes the old key. The same four runs with the hook:
the update landed in `C:\Apps\Karasu`, passive and silent alike, the new key
named that folder, `Software\Kyu` was gone, the uninstall entry's publisher
read Kyusetzu, a fresh install wrote the new key alone, and an install in the
default folder was updated in place. An uninstall leaves the new key behind
unless "delete app data" is ticked, which is the template's own behaviour.
What Wine could not show is the folder page of an installer run by hand, and
the installer's language choice reads its remembered value before the
function runs, so the first update does not know it.

Real Windows showed the rest on 2026-12-24 (Server 2022 in a virtual machine,
signed release files, no account). 1.68.0, still by "Kyu", in
`C:\Apps\My Karasu`: the 1183 installer run by hand showed that folder on
its page, with "Uninstall before installing" left as preselected. From a
fresh copy of the same install the app updated itself to 1.85.0 and then to
1183. Each time the new version lay in that folder, there was one Karasu,
`Software\Kyu` was gone, the shortcuts pointed at the folder, and the
accent, the default status, the update channel and the local mode were kept.
"Do not uninstall" on the installer's page was not tried. An update from 1183
to 1.125.130.1189 kept the AniList sign-in too. The update from 1.85.0 ran
without an account; the credential store, its service and its user name are the
same in both versions, so the sign-in should survive it, but that was not run.

The hook leans on how the template is built (where the hook file is
included, that the GUI-init slot is free, the two hook macros, the key's
shape), so `@tauri-apps/cli` is pinned to the exact version it was read
against and `installerHook.test.ts` fails when the pin moves. Moving it means
reading the new `installer.nsi` and running the four cases again. The move
from 2.12.4 to 2.12.5 (Dependabot, #125) was read on 2026-11-19 against
Tauri's `tauri-cli-v2.12.4...tauri-cli-v2.12.5` compare: `installer.nsi` is
unchanged, `utils.nsh` only asks the user to close an app it has no right to
end, and the language files (Persian renamed Farsi, Hebrew added) do not
reach Karasu, which sets no installer languages. The four Wine cases were not
run again, since an identical template cannot change their result. The move
from 2.12.5 to 2.12.6 (Dependabot, #136) was read on 2026-11-23 the same way,
by diffing the two tags' `crates/tauri-bundler/src/bundle/windows`: the only
change is the wording of the warning for an untranslated language, so the
four cases were not run again either. The move to 2.13.1 on 2026-12-19 was run,
because that template is rewritten: it now finds the previous folder through
the uninstall entry, whatever the publisher was called, and includes the hook
file where it did before. Under Wine 11.23, with NSIS 3.09 from Ubuntu 24.04
and the old installers built by CLI 2.12.6, the four cases came out as above,
and so did four more: an install of the present publisher updated in a custom
folder (passive) and in the default one (silent), a folder named with `/D=`
winning over the old one, and an uninstall, which leaves the same key as 2.12.6
does. The hook stays, since it still carries the language over and clears the
old key. The package
name `dev.kyu.karasu` did not move and must not: on Android it is the app's
identity, a new name is a second app that inherits neither data nor sign-in,
and F-Droid keys its listing on it.

The same file words the privacy page since 2026-12-23. `bundle.licenseFile` is
PRIVACY.md, which only the NSIS bundler reads, and the `MUI_LICENSEPAGE_*` and
`MUI_PAGE_HEADER_*` defines turn the template's license page into a notice with
a Next button. It was added for an application to the SignPath Foundation,
which asks for that and declined the project the same day; the page stays. The updater's passive mode skips the page like every other. This
was compiled on Linux that day with CLI 2.13.1 and NSIS 3.09 from Ubuntu 24.04
(`tauri bundle --target x86_64-pc-windows-gnu --bundles nsis` around a
placeholder exe, the WebView step skipped): the installer carries the policy
and the page's own wording, and no "License Agreement". Nobody has looked at
the page on Windows yet.

## The Nightly's date

The Nightly is one release on the rolling tag `latest`, whose files are
replaced on every push, so GitHub kept showing the day it was first published
(2026-08-30, still there in December). `published_at` cannot be written; it is
stamped when a release leaves draft. The publish job therefore takes the
release back to a draft for a moment and publishes it again as its last edit.
While it is a draft, `latest.json` answers 404, so the step ignores a
cancellation, retries the publishing and fails loudly when it stays a draft.
Every Nightly counts as a newly published release for people who watch the
repository's releases.

## The language packs come straight from Mozilla

Decided by the maintainer on 2026-12-25, in place of a mirror on Karasu's own
releases, which was built and never published: load them from Mozilla, store
nothing ourselves. Karasu ships no pack and passes none on.

- **The source is Mozilla's public model storage**,
  `storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data`,
  which the README of `mozilla/firefox-translations-models` names as the place
  of the models, with a list under `db/models.json`. It is not the service
  Firefox itself updates from: there the same file had another address in each
  version of its record, while each model here has a folder named after its
  training run. The six files for German and Spanish unpack byte for byte to the
  ones Firefox gets, compared on 2026-12-25; each of the 30 models added on
  2026-12-26 has the hash `models.json` gives for it, which names none for the
  other two files of a pack.
- **The address, both sizes and the SHA-256 are compiled in** (`PACKS` in
  `translation.rs`), and a Rust test holds `packaging/bergamot/packs.json` to
  them. The files are `.gz` without a `Content-Encoding`, so Karasu unpacks them
  itself, and the HTTP client is told not to (`no_gzip`).
- **When Mozilla moves or replaces a pack, every installed Karasu fails to
  download it** until an update carries the new address. The app then says that
  Mozilla no longer offers the pack, and not to check the connection. Packs
  already on a device go on working.
- **`links.yml` asks for all 112 files every Monday**, by header and without
  downloading (`node scripts/translation-packs.mjs reach`), so that is noticed
  here before readers notice it. The way out is a new address in `PACKS` and
  `packs.json`; if the hash changed too, translate with the new pack first.
- **Every language Karasu speaks has a pack since 2026-12-26**, 36 of them.
  Mozilla spells Filipino `tl` and Chinese `zh` and `zh_hant` (`MOZILLA_CODE` in
  the script), and where it has a model for the desktop and one for Android, as for
  Russian and Korean, Karasu takes Android's, which has the architecture of the
  others. On that day 40 descriptions went through each pack: no crash and no lost
  markup in any. Hindi and Lithuanian translated the stand-in `link1.com`, so an
  address is `url1.com`, which 34 packs carry over; both Chinese ones have a word
  for "url" and get `K1.com`, the best of twelve tried. The Serbian pack answers in
  Cyrillic and Karasu's Serbian is Latin, so `inAppScript` rewrites it, as it gives
  Chinese its wide punctuation. The Thai one counts years by its own calendar and
  the East Asian ones count in ten thousands, which `numbersSurvive` knows. Nobody
  who speaks these languages has read a translation.
- **Japanese, Korean and Chinese have two vocabularies**, `srcvocab` and
  `trgvocab` at Mozilla, `vocab` and `target-vocab` here. The engine takes the
  English one first (`vocabularies` in `lib/translateDescription`). They are the
  largest packs, 36 to 38 MB to download and 50 on the device.
- **A tag means nothing inside a sentence of a language without spaces.** The
  engine's `isContinuation` (`html.cpp`) takes a clause without a space or an ASCII
  mark for one word and gives it the tag of one token. In Japanese and Chinese 10 of
  12 spoilers inside a sentence came back empty with the hidden words in the open.
  For Japanese, Chinese and Thai (`UNSPACED`) `fromEngineHtml` therefore refuses a
  description with a spoiler, of which 359 popular ones held none. A spoiler
  without a word in it is refused in every language. In Japanese and Chinese a
  labelled link travels as an address and keeps its English label: 12 of 12 made
  as descriptions use them came back. Thai still sends the tag, which lost the
  link in 14 of 30 texts and had them refused; its pack was not measured with an
  address inside a sentence.

## The translation engine is built from source, and a build is not a test

`packaging/bergamot/build.sh <empty folder>` builds the engine's two files byte
for byte from Mozilla's commit, Karasu's patch and the Debian packages of one
day. The app ships them from `public/bergamot/`, and the "Translation engine"
workflow compares the two. F-Droid's recipe runs the same scripts itself, since
its scanner refuses the finished `.wasm`. A newer Emscripten gives 64 KB
of stack by default, where Mozilla's gave 5 MB: that build succeeds and crashes
on a sentence of about 90 words. `scripts/engine-check.mjs` holds such
sentences, and it was seen to fail with a stack cut to 64 KB.
