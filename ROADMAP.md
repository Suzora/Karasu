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
  are declared there, and Play grants the second only to apps whose core
  function needs it; if it refuses, the Play build drops the permission.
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

Written and checked by the gate, never run where it matters. Each names what
it waits for:

- **The "More players" card, on Windows.** `list_player_windows` has never
  listed a real window, and no player added through the card has been
  tracked. Wants: play a file in a player Karasu does not know, add it from
  its window, and see the episode detected and scrobbled.
- **Android's backup, on a device.** The manifest names backup rules that
  leave the sealed token files and the log out of Auto Backup and of a
  transfer to another device; the database stays in. The rules were built
  into an APK and never exercised: `adb shell bmgr backupnow dev.kyu.karasu`
  and a look at what the backup holds is the check.
- **A finished rewatch, against a live entry.** The scrobbler sends
  `mediaId`, `progress` and `status` when a rewatch completes and never
  `repeat` or a completion date. Whether AniList adds both itself needs one
  write to a throwaway entry; only if it does not, send them.

- **The publisher migration, on Windows itself.** An update from an install
  made under the old publisher name was run under Wine, passive and silent,
  and landed where it should. Not seen: the same update through the app's
  own updater on a real Windows, and the folder page of an installer started
  by hand over such an install, which should show the old folder.

### Considered

Looked at and left for now, not rejected:

- **Narrowing the "More players" window list to titles that look like a
  video.** The list shows every window no profile claims. The maintainer
  left it wide on 2026-11-10: not yet.
