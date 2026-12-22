# Roadmap

**The complete list of what stands between the tree and the next milestone -
and nothing else.** This file is maintained by deletion: an item that ships
is removed, not annotated, and history lives where history already lives
(commit subjects, and CHANGELOG.md's tag-time curation). Settled decisions
and their reasons are CLAUDE.md's job. If an item is neither open work nor a
decision the next milestone waits on, it does not belong here.

**This file is not `CHANGELOG.md`, on purpose.** `scripts/release/release-notes.ps1`
slices that file between `## <version>` and the next `## `, so a stray heading
there truncates a published release body. Open work goes here; shipped work
goes there, at tag time.

For what will *never* be built, see the "Explicitly rejected" section of
`CLAUDE.md` - activity and playback-history expansion, manga cost tracking,
settings cloud-sync, Plex and Emby, RSS/torrent release feeds, and anything
needing a hosted backend.

---

## Before the stores

F-Droid is submitted with 1.44.0, the Stable tagged on 2026-10-12, as
`packaging/fdroid/SUBMISSION.md` describes, and Google Play follows since
2026-12-03 (`scripts/release/play-bundle.sh`, PRIVACY.md). Flathub is not:
the maintainer dropped that submission on 2026-10-12 (CLAUDE.md,
"Explicitly rejected"). The GitHub APK stays, and keeps updating itself.

What stands between the tree and the F-Droid listing:

- **F-Droid's own build of the recipe.** The update check, the Node pin, the
  scanner's `scandelete: node_modules`, the `NonFreeNet` label and the rewritemeta form are
  settled and checked locally; the whole recipe, the Gradle wrapper's stand-in
  above all, runs only on F-Droid's build server after the submission.

What stands between the tree and the Google Play listing (the setup is in
"Google Play" in `.claude/rules/release-and-packaging.md`):

- **A signed bundle.** The script has run unsigned only; the first signed
  `.aab` from `key.properties` goes to the Console's closed test.
- **The closed test.** A personal developer account needs at least twelve
  testers over fourteen days before production can be requested.
- **The Console's declarations.** `FOREGROUND_SERVICE_SPECIAL_USE` (the
  Jellyfin tracking service) and `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`
  are declared there. The Play build keeps the second and the declaration
  argues for it; only if Google refuses does the Play build drop it.
- **The privacy policy's address.** PRIVACY.md is in the tree; the Console
  wants it at a public URL.
- **README and website.** They name the Play listing once it is public,
  not before.

## After v1.32.0

v1.0.0 was tagged on 2026-09-05 and v1.32.0, the next Stable, on
2026-10-03. The backlog, each item with its recorded reason:

### Carried over from the release audit

The audit's own reports are gone (they were a list of unfixed weaknesses in a
repository about to be public, which is a finding it raised against itself).
Everything it found at P1 and P2 is fixed, as is every P3 with a behavioural
consequence. What is left is recorded here rather than in a deleted folder:

Everything still listed here is blocked on something no amount of work in the
repository supplies - a device, a live API, or a decision that is the
maintainer's. Each says which, so none of them reads as unstarted work.

**Needs a user, or a decision already made:**

- **User-installed CAs on Android** - the webpki-roots trade documented in
  `net.rs`. Revisit only if a user with such a setup actually asks.
- **`MediaSessionManager` detection on Android** - needs the
  notification-listener permission, which Play reviews as a policy
  question. Not before the Play listing is through review, and then only
  as a decision of the maintainer's: Jellyfin stays the whole of Android
  detection until then.

### Needs testing

Written and checked by the gate, never seen where it matters. Each line is one
test on a real device, desktop or account. A line whose test passes is deleted;
one that fails becomes an issue that says what happened, with a report from
About, Save report.

#### Windows

- [ ] **Update from 1.85.0.** On a real Windows with 1.85.0 installed, take the
      next version through the app's own updater: it installs without a
      question, starts again, and keeps its folder, settings and sign-in.
- [ ] **Update from a current build.** Let a Nightly of 1.106.5 or later update
      itself to a newer Nightly. The updater inside the app changed there, and
      no build that carries it has been seen updating itself.
- [ ] **Updating an install from before 1.79.7.** Install one in a folder of
      your own and update it through the app: the new version lands in that
      folder, and there is one Karasu, not two.
- [ ] **The installer by hand over such an install.** Its folder page shows
      the old folder, and afterwards there is one Karasu, not two.
- [ ] **Notifications.** Click a notification while it is on screen: Karasu
      comes forward on the title it names. With "Ask before updating" on, the
      button on the notification saves the episode.
- [ ] **Start in the tray.** Turn on "Start with the system" and "Start in the
      tray", then sign out and in: only the tray icon appears. Update from
      that session: the restarted Karasu opens its window.
- [ ] **The "More players" card.** Play a file in a player Karasu does not
      know and add it from its window: the episode is detected and saved.

#### Linux

- [ ] **The tray on KDE Plasma.** The icon shows, a left click opens the
      window, every menu entry works, and closing the window keeps Karasu
      running.
- [ ] **The tray on GNOME.** With the AppIndicator extension on: the icon
      shows, a double click opens the window (a single click opens the menu),
      every menu entry works, and closing the window keeps Karasu running.
      With the extension off, and "Closing hides to the tray" never changed in
      this install, closing the window quits.
- [ ] **The tray in the Flatpak.** On Plasma, with a Flatpak built from this
      repository: the same as the Plasma line above.
- [ ] **Start in the tray, on Plasma and on GNOME.** With the `.deb` or `.rpm`
      (the AppImage and the Flatpak do not offer it), and on GNOME with the
      extension on, turn on "Start with the system" and "Start in the tray",
      then sign out and in: only the tray icon appears.
- [ ] **Start in the tray without a tray, on GNOME.** With the `.deb` or
      `.rpm`, turn on both options while the extension is on (without it
      "Start in the tray" is locked). Then turn the extension off and sign out
      and in: the window opens by itself after about half a minute.
- [ ] **Notifications on Wayland.** On Plasma and on GNOME, click a
      notification with Karasu behind another window and with it hidden: it
      comes forward on the title. With "Ask before updating" on, the button
      saves the episode.
- [ ] **The global hotkey on GNOME 48 or later.** With the `.deb` or `.rpm`
      on Wayland, set a key: GNOME asks once, and the key then brings Karasu
      forward while another app has the focus.
- [ ] **The AppImage updating itself.** Let a Nightly of 1.106.5 or later
      update to a newer one: the file is replaced and the new version starts.
- [ ] **Motion.** Watch the loading flock, the falling feathers and the crow's
      landing in the Linux build, whose web engine is not the one they were
      made in: they run without stutter, and the app stays responsive.

#### Android

- [ ] **The keyboard, on Android 15 or later.** Type in a field low on the
      screen (a reply, a status update, the notes of an entry): the field and
      its button stay above the keyboard.
- [ ] **Buttons outside the app.** With the release APK on a phone and a real
      account, press the step button in the widgets and Watched, Undo and
      Later on an episode's notification, with Karasu open, closed and
      offline: AniList shows the right episode each time.
- [ ] **Motion on a mid-range phone.** The loading flock, the falling feathers
      and the sheets run without stutter.
- [ ] **Android's backup.** Run `adb shell bmgr backupnow dev.kyu.karasu` and
      look at what the backup holds: the database is in it, the sealed token
      files and the log are not.

#### AniList, any platform

- [ ] **Locking replies.** Lock and unlock the replies under a status update
      and under a list activity of your own: anilist.co shows the lock, and
      the text of the post is unchanged.
- [ ] **A finished rewatch.** Finish a rewatch of a throwaway entry through
      detection. Karasu sends the progress and the status only; if AniList
      does not add the rewatch count and the completion date itself, Karasu
      has to send them.

#### At the next Stable

- [ ] **The APK can be rebuilt from its source.** The `Reproducible` workflow
      that starts after the tag ends green. The release build has new size
      settings, and no Stable has been compared with them yet.

### Considered

Looked at and left for now, not rejected:

- **Narrowing the "More players" window list to titles that look like a
  video.** The list shows every window no profile claims. The maintainer
  left it wide on 2026-11-10: not yet.
