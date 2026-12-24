---
paths:
  - "src-tauri/gen/android/**"
  - "src-tauri/src/apk_update.rs"
  - "src-tauri/src/background.rs"
  - "src-tauri/src/keystore.rs"
  - "src-tauri/src/widgets.rs"
  - "src-tauri/src/step.rs"
  - "src-tauri/capabilities/**"
  - "scripts/android-check.ps1"
  - "scripts/phone-measure.ps1"
  - "fastlane/**"
---

# Android: the build, the updater, the tracking service and the device measurements

Moved out of CLAUDE.md word for word; CLAUDE.md still decides wherever the two could disagree.

## Notes that have cost real time

- **The back gesture previews the home screen, and only that.**
  `enableOnBackInvokedCallback` on `<application>` opts Android 13 to 15 in;
  Android 16 does it by itself at target 36, and `androidManifest.test.ts`
  holds the attribute. Since Tauri 2.13 its back callback is enabled only
  while the WebView can go back, so on the first page the system owns the
  gesture. Overlays still close first, because `backStack.ts` gives each a
  history entry and that enables the callback: on 2026-12-19 a back 250 ms
  after a sheet's opening tap closed the sheet, on an API 35 emulator. A
  preview of the previous page inside Karasu is not possible this way, since
  the system knows only activities. Leaving by back ends the process, as it
  did in the published 1.92.0 build.

- **Android gets two plugins of its own, and the battery plugin was
  rejected.** `attach_mobile` in `lib.rs` (a cfg pair on `target_os =
  "android"`, with the crates in the Android dependency table so no desktop
  build compiles them) registers `tauri-plugin-haptics` and
  `tauri-plugin-sharekit`, and `capabilities/mobile.json` - `platforms:
  ["android"]`, because a desktop build refuses a capability naming a
  permission it cannot resolve - grants exactly `haptics:allow-selection-
  feedback` and `sharekit:allow-share-text`. `lib/haptics.ts` `tick()` is the
  one vibration, fired when the long-press sheet opens and when a pull arms,
  and a no-op off Android. The `share` action (`lib/actions`, group `link`,
  `ActionContext.share`) hands `lib/anilistUrl`'s `mediaUrl` to the system
  share sheet from the context menu, the sheet and a button on the detail
  page; sharekit was chosen over `tauri-plugin-sharesheet` because the latter
  had not moved since August 2024. `tauri-plugin-android-battery-optimization`
  (0.1.4, two stars, JS-only API) was looked at on 2026-09-20 and not taken:
  `get_jellyfin_background` reads the exemption in Rust for its
  `battery_exempt` field, which a JS-only plugin cannot serve, and the JNI
  pair in `TrackingService.kt` was measured on the phone; do not re-propose
  it. Both plugins compiled into a debug APK on 2026-09-20 (`tauri.settings.
  gradle` lists both projects), and on 2026-10-31 the release APK 1.68.2.928
  on the maintainer's NX809J opened the system share sheet with the AniList
  link from the action sheet and the detail page, and ticked on the long
  press and the armed pull. The tick follows the system's touch-feedback
  switch, which was off on that phone, so "no vibration" is first a question
  about that switch (`settings get system haptic_feedback_enabled`).
- **Android-only code compiles nowhere on this machine except through
  `scripts/android-check.ps1`** (a cargo check for aarch64-linux-android with
  the NDK toolchain exported) and the real `tauri android build`. Treat it
  exactly like the Linux rule below: `npm run verify` proves nothing about it.
- **The Gradle daemon caches SDK-package resolution.** Installing an SDK
  package after a failed build does nothing until `gradlew --stop` - the
  daemon keeps answering "not installed" from memory. Four rebuilds were lost
  to a licence error that was already fixed.
- **`sdkmanager.bat --licenses` accepts only via cmd file redirection**
  (`< yes.txt`); both pipe forms feed it EOF and it exits silently having
  accepted nothing. Never run an installer with its output discarded.
- **`tauri android build` rewrites `app/build.gradle.kts` on every run**, so a
  hand edit there - an `applicationIdSuffix` for a side-by-side debug install,
  say - is gone before the APK exists. Put such a local-only change in
  `~/.gradle/init.d/*.gradle` instead (an init script sees the `android`
  block of every project it builds); a debug APK under `dev.kyu.karasu.debug`
  installs beside the release app, keeps its own data, and is what the
  device test of 2026-09-19 ran on. Its WebView is debuggable - `adb forward
  tcp:9223 localabstract:webview_devtools_remote_<pid>` plus Playwright's
  `connectOverCDP` reads the DOM, and `adb shell run-as dev.kyu.karasu.debug`
  reads its `karasu.log`. Neither works on the release package. Not seen
  with tauri-cli 2.12.6 on 2026-11-23: four builds in the cloud container,
  debug and release, left the committed `app/build.gradle.kts` and its hand
  edits as they were, so whether a build rewrites it depends on the CLI
  version or the platform; check `git status` after a build before relying
  on either.
- **The library is linked for 16 KB pages, in `build.rs`.** NDK r27 links for
  4 KB; Google Play refuses such updates from 2027-02-01, and a phone with 16 KB
  pages runs them in a compatibility mode with a warning at the first launch.
  `build.rs` passes both linker flags Google names for r27, because it is the
  one place every build goes through: `RUSTFLAGS`, which the F-Droid recipe
  sets, would replace flags from a Cargo config. Measured on 2026-12-22, with
  the recipe's switches: every LOAD segment of the arm64 and the x86_64 library
  is at 0x4000 and RELRO ends on a 16 KB boundary, where the arm64 one of
  2026-12-14 was at 0x1000. `scripts/release/check-page-size.sh` checks the
  APKs in `release.yml` and the bundle in `play-bundle.sh`. Not yet run on a
  device or emulator with 16 KB pages.
- **Debug-signed and release-signed APKs do not install over each other.**
  Android refuses the signature change; the other one must be uninstalled
  first, which wipes app-local data. This is why CI publishes only
  release-signed APKs (and only when the four `ANDROID_*` secrets exist), why
  the debug APK stays a workflow artifact, and why the phone should only ever
  see release builds once one is installed. A nightly builds the arm64 APK
  alone; a tag build makes one APK per ABI (`arm64`, `arm`, `x86`, `x86_64`,
  since 2026-12-14) and then the universal one over the same four libraries
  (four cargo targets plus R8 over all of them, nine minutes measured on
  2026-09-14, before the size profile below), since the 32-bit phones and
  emulators they serve can wait for a release. Every Android release build
  (`release.yml`, `reproducible.yml`, `play-bundle.sh`, the F-Droid recipe)
  sets `CARGO_PROFILE_RELEASE_LTO=fat`, `CODEGEN_UNITS=1` and `OPT_LEVEL=s`,
  decided by the maintainer on 2026-12-14: the APK stores the library
  uncompressed, so its size is the download. Measured that day on the arm64
  library of the tree at 1.86.2: 23.9 MB with the plain profile (as shipped in
  1.85.0), 20.5 MB with fat LTO alone and 18.6 MB with `opt-level=s` too, built
  in 88, 106 and 70 s on the maintainer's machine. Speed on a device was not
  measured; nothing the app does on Android is CPU-bound. The same day the
  release build type got `isShrinkResources` (the classic shrinker,
  `android.r8.optimizedResourceShrinking=false`, because R8's optimized one
  needs the non-final resource ids Tauri's template turns off) and
  `androidResources.localeFilters`, the app's languages, which drops the
  libraries' other translations. A bare language in that list drops its
  regional folders: with `"pt"` and `"zh"` alone the widgets lost their
  `pt-rBR` and `b+zh+Hant` texts, so each of our folders is named by its own
  qualifier and `androidLocales.test.ts` holds the list to the folders and
  to `lib/languages`. Measured on an unsigned arm64 release APK of that tree:
  26.7 MB for 1.85.0, 20.6 MB with all three changes, `resources.arsc` from
  1.18 to 0.54 MB and 128 resource configurations to 68; every layout, xml
  and drawable of ours stayed, and only the unreferenced `ic_launcher_round`
  went.
- **The Android updater is `apk_update.rs`, not the Tauri plugin.**
  `updater_available()` stays false on mobile: that is the desktop plugin,
  which cannot install an APK. Android's own path, built deliberately on
  2026-09-14: `latest.json` carries `platforms.android-arm64` and
  `android-universal`, and since 2026-12-14 `android-arm`, `android-x86` and
  `android-x86_64` on a tag build (`asset_for_abi` tries the device's own leg,
  then the universal one, so an older release still updates every device; a
  nightly carries arm64 alone, and `waits_for_stable` sends every other device
  on that channel to the Stable manifest) (`url`, `sha256`, `size` and an empty `signature` - the
  desktop plugin parses every platform entry as `{url, signature}` and
  rejects the whole manifest when the key is missing, which is what the
  `the_desktop_updater_still_reads_a_manifest_with_android_legs` test
  pins; written by
  `generate-update-manifest.ps1` from the same artifacts the checksum step
  hashes); `check_for_updates` keeps the leg for `Build.SUPPORTED_ABIS[0]`
  in kv `apk_pending`; `apk_download` streams it into
  `<cacheDir>/updates/<version>.apk.part` (Range-resumed, sha256 over the
  whole file, then `UpdateInstaller.inspect` must answer the installed
  app's signing certificates and a higher `versionCode`) and renames it
  into place; `apk_install` opens the system installer through the
  FileProvider Tauri already ships (`cache-path "."`). It runs only in a
  release build (`cfg!(debug_assertions)` - a debug build is signed
  differently and the install would fail after the download), only while the
  activity is in front, only on an unmetered network unless kv
  `apk_download_metered` says otherwise (a nightly is 23 MB, several a
  day), and only with room for two copies. Its connection may be slow but not
  silent for a minute, and a file its release no longer holds (a nightly's goes
  with the next one) sends it back to the manifest once. `sweep` at start deletes every
  file under `updates/` except the pending upgrade. The consent the app
  cannot give itself is the per-app "install unknown apps" switch;
  `apk_open_install_permission` leads to it, About explains it. The start
  prompt (`apk_prompt_if_ready`) opens the installer once per version, kv
  `apk_prompted_version`, so a cancel holds. Verification is two nightlies:
  install the first by hand, watch it fetch and install the second. Done on
  2026-10-31 on the NX809J: 1.68.2.928 offered, fetched and installed
  1.68.9.935 through the system installer.
- **Android keeps `usesCleartextTraffic` in release** deliberately - a LAN
  Jellyfin over plain HTTP is a supported setup, and (see `net.rs`) on Android
  a *self-signed* Jellyfin needs plain HTTP anyway.
- **Jellyfin sessions need a heartbeat, and the Android tracking service
  was measured, not assumed.** `GET /Sessions` does not refresh a session's
  `LastActivityDate`; an empty `POST /Sessions/Capabilities` does, on
  Jellyfin 10.11.11 (2026-09-11: the rig's own row read `activeAgoSec: 0`
  on every look while it tracked a playback, and the phone's read 6 s from
  the desktop). That row is how two Karasus on one account see each other
  (`jellyfin::yield_to`), so a "the phone never yields" report starts with
  Test connection: is the desktop's row there, and how old is it. On the
  maintainer's NX809J (nubia, REDMAGIC OS 11, Android 16) with the release
  APK, 2026-09-12: **the service record is not the process.** `dumpsys
  activity services` kept showing `TrackingService … isForeground=true
  types=0x40000000` (that is `specialUse`) while `dumpsys activity
  processes` said `isFrozen=true` and the events log had `am_freeze` 37 s
  after the screen lock - with the process at `prcp F/A/FGS`, adj 200,
  far under AOSP's `freezer_cutoff_adj=900`, so it is the ROM
  (`OomAdjusterZteHook`), not Android. The phone's own log showed the
  five-minute poll line simply missing until the unlock, and the Jellyfin
  row aged past `FRESH`. The battery-optimisation exemption (bucket 5,
  Doze whitelist) did **not** prevent it; the ROM's per-app rule did:
  system app settings → "Läuft im Hintergrund" → "Zugelassen" (and
  "Auto-Start" → "Zugelassen" for the notification job). With that set, a
  45-minute locked run logged `20 polls in the last 5 min` on every line
  (the 15 s hidden cadence), no `am_freeze`, the desktop wrote at its due
  point and the phone logged `due, yielding to Karasu on KYU-PC for
  180 s` ten seconds later. It wrote once the grace was spent - and that
  was right, not a duplicate: the maintainer had reset the entry to 2 by
  hand in between, the live check in `perform_update` read that 2, and a
  due episode 3 against a list at 2 is a scrobble. Read the live-check
  line before calling a second write a bug. So a "the phone stops
  tracking" report is answered by `scripts/phone-measure.ps1`'s frozen
  line and freeze events first, and by the vendor rule second; the
  notification job being absent from `dumpsys jobscheduler` while the
  interval setting is 0 is not a failure. And
  Windows sends a limited broadcast from a wildcard UDP socket out of one
  interface of its own choosing - with a Hyper-V switch present, that one -
  which is why `discovery::broadcast` also binds to the default route's
  address (measured on the maintainer's PC: the wildcard socket heard
  nothing, the Ethernet-bound one heard the server twice).
- **`am force-stop` cancels the package's JobScheduler jobs**, so a "force-stop,
  then `cmd jobscheduler run`" procedure answers "Could not find job 46231"
  whatever the code did. The dead-app state is Home, then `am kill` (leaves
  `stopped=false`). The job's registration itself was refused for the whole
  life of the feature until 0.193.9: a job with a connectivity constraint
  needs `ACCESS_NETWORK_STATE` in the manifest, or `schedule()` throws a
  `SecurityException` that the old code caught and logged to logcat only.
  The job's Rust log lines never reach `karasu.log` (no `logging::init` in
  that process); logcat tag `KarasuNotifJob` is the only channel. A forced run
  posts nothing unless the interval is on, the last check is older than it,
  and a seen-id baseline already exists - the first run only arms.
- **The Android sign-in is slow at the network, not at the Keystore.**
  Measured on the phone on 2026-09-05 with verbose logging:
  `connect timings: viewer 5237ms, kv 6ms, token save 27ms` - and the
  viewer figure included AniList answering the first fetch with HTTP 502
  and `connect_with_token`'s one bounded retry (1.5 s sleep) covering it.
  The hardware-key generation everyone suspected costs 27 ms. Do not move
  `save_token` off the sign-in path on the strength of the old guess.
- **The phone was read over adb on 2026-11-13, and everything the release build shows from outside held.**
  NX809J, Android 16, the release APK 1.79.7.978, nothing installed or wiped. A cold start after `am kill`
  took 110 ms to the first frame with no abort, in line with the 77 to 118 ms of 2026-10-31; `am kill` only
  ends a cached process, so a second cold start in a row needs a wait of minutes or a force-stop, and four
  further starts were hot (32 to 64 ms). The crash buffer and the dropbox held no entry for the package before
  or after. The process sat cached and not frozen after four and a half hours in the background, in standby
  bucket 5 and on the Doze whitelist. Job 46231 (`NotifJobService`) was registered, the four widget providers
  were registered, and POST_NOTIFICATIONS, the battery exemption and the install-packages app-op were all
  granted. A `SEND` intent carrying an anilist.co anime link opened that title's detail page. Not covered,
  because nothing was playing: the tracking service and its freeze behaviour, which still rest on the run of
  2026-09-12. Not covered at all: a first start that creates the database, the updater's download and the
  widgets' drawing, which need a wipe, a newer build or a look at the home screen. The touch-feedback switch
  still read 0.
- **The tracking service held through six locked minutes on 2026-11-13, on USB power.** Same phone and build,
  the service already in the foreground (`isForeground=true types=0x40000000`, started with the app). The
  screen was put to sleep with `input keyevent KEYCODE_SLEEP` and the process sampled every 30 s for six
  minutes: `isFrozen=false` and `curProcState=4` on all thirteen samples, the service still in the foreground,
  no `am_freeze` event for the package, and the process's CPU time rose from 14.51 to 14.67 s, so it kept
  running. The freeze of 2026-09-12 came 37 s after the lock. Two limits: the phone was charging over the adb
  cable, so Doze stayed `ACTIVE` and a vendor freezer may treat a charging phone more kindly, and a release
  build's Rust log does not reach logcat, so whether each poll reached Jellyfin is only in a diagnostics
  export (About, Save report), which reads polls per five minutes. A run on battery over wireless adb is the
  measurement this one does not replace.
- **A button outside the app writes a fixed episode, through one JNI function.** `KarasuNative.step` takes JSON
  (`mark`, `undo`, `still`, `flush`) and `step.rs` decides. It writes the episode the button stood for, never one
  more than whatever is there, after asking AniList for the entry. While the process holds the app it goes through
  the app's database, limiter and token; otherwise it opens its own. A broadcast has ten seconds, so the question
  gets three and the save five, and a save that runs out is queued. `kv step_done` holds what Undo restores; it
  belongs to the account and goes in `switch_identity`. Undo writes only while AniList still shows its episode.
- **Those buttons ran on an emulator on 2026-12-19 (Android 15, x86_64), against a local stand-in for AniList.**
  Covered: the app open, in the background and dead, a double tap (one save), airplane mode and the waiting save
  after it, Undo of a sent and of a waiting save, Later, and Watched on a locked screen. A cached process is frozen
  after about ten seconds, so the handler that ends a widget's Undo does not run; the alarm beside it did, 26 s
  after the press. Not covered then: AniList itself, the release build with R8, and the NX809J.
- **And against AniList itself on 2026-12-24, with the release APK, a real account and two private entries** (the
  same emulator; everything undone afterwards). The widget's button in the background and with the process dead, a
  double tap (one save), Undo, a press in airplane mode and its save seconds after the network was back, and an
  offline press taken back before it was sent. A real episode's notification came 93 s after the airtime
  (`WAKE_BUFFER` is 90); Later brought it back with the process dead (its job was forced, not waited for), Watched in
  airplane mode was sent once online, and Undo set the episode back. The manga side and the NX809J were not run.
- **Auto Backup takes the database and leaves the tokens and the log.** Run on 2026-12-24 on an Android 15 emulator
  with the release APK, `bmgr`'s local transport and all four excluded files in place: the archive held `karasu.db`,
  the copies in `backups/`, the anime relations and the WebView's data, and none of the four. Android refuses a
  force-stopped app ("Backup is not allowed"), so start it and send it to the background first. The rules for
  Android before 12 are a file of their own and were not run, and neither was a restore.
- **The WebView floor is Chrome 111, and an old one is named at start.** The built bundle was read on 2026-12-22
  against caniuse-lite and `@babel/compat-data`: the scripts carry `??=`, a syntax error before 85, so the page stays
  blank; every Tailwind rule sits in `@layer`, unknown before 99, so the page is unstyled; `@container` and `:has`
  need 106 and 105; without `color-mix` (111) the tint utilities fill with a dark surface. `WebViewFloor.kt` reads the
  engine from the user agent and shows a native dialog, because the page may not run there. minSdk stays 24, since the
  store updates the WebView apart from Android.
- **The page has to give way to the keyboard itself.** Edge-to-edge leaves the window at full size under it, and
  `MainActivity` consumes the insets before the WebView sees them, so its padding takes `Type.ime()` too, and the
  manifest says `adjustResize`, without which Android before 11 reports no such inset. Seen on 2026-12-24 on an
  Android 15 emulator (WebView 124): the notes field of an entry and its Save button lay under the keyboard, and
  now stand above it. The WebView scrolls the focused field into view by itself. No other version was run.
