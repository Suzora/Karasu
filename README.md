<p align="center">
  <img src="assets/logo.png" alt="Karasu" width="240" />
</p>

<h1 align="center">Karasu</h1>

<p align="center">
  A modern anime &amp; manga tracker - built exclusively for <a href="https://anilist.co">AniList</a>.
  <br />
  <sub>An app by <a href="https://github.com/Suzora">Suzora</a></sub>
</p>

<p align="center">
  <a href="https://github.com/Suzora/Karasu/releases/latest"><img src="https://img.shields.io/github/v/release/Suzora/Karasu?label=stable&amp;color=2ea043&amp;style=flat-square" alt="Latest Stable release" /></a>
  <a href="https://github.com/Suzora/Karasu/releases/tag/latest"><img src="https://img.shields.io/github/actions/workflow/status/Suzora/Karasu/release.yml?branch=main&amp;label=nightly&amp;style=flat-square" alt="Nightly build" /></a>
  <a href="https://github.com/Suzora/Karasu/releases"><img src="https://img.shields.io/github/downloads/Suzora/Karasu/total?label=downloads&amp;style=flat-square" alt="Downloads" /></a>
  <a href="https://github.com/Suzora/Karasu"><img src="https://img.shields.io/github/stars/Suzora/Karasu?style=flat-square" alt="Stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-blue?style=flat-square" alt="License: AGPL-3.0-or-later" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-x64-0078D6?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Linux-AppImage_·_deb_·_rpm_·_Arch-FCC624?logo=linux&amp;logoColor=black&amp;style=flat-square" alt="Linux: AppImage, deb, rpm, Arch" />
  <img src="https://img.shields.io/badge/Android-APK-3DDC84?logo=android&amp;logoColor=white&amp;style=flat-square" alt="Android APK" />
  <a href="https://f-droid.org/packages/dev.kyu.karasu/"><img src="https://img.shields.io/f-droid/v/dev.kyu.karasu?logo=fdroid&amp;logoColor=white&amp;label=F-Droid&amp;style=flat-square" alt="F-Droid" /></a>
  <img src="https://img.shields.io/badge/languages-40-8250df?style=flat-square" alt="40 languages" />
  <a href="https://discord.gg/bcrtEpssMM"><img src="https://img.shields.io/badge/Discord-Suzora-5865F2?logo=discord&amp;logoColor=white&amp;style=flat-square" alt="Discord" /></a>
</p>

<p align="center">
  <a href="https://suzora.github.io/Karasu/"><b>Website</b></a>
  &nbsp;·&nbsp;
  <a href="#installation"><b>Download</b></a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#platforms">Platforms</a>
  &nbsp;·&nbsp;
  <a href="#reporting-a-bug">Report a bug</a>
</p>

<p align="center">
  <img src="assets/screenshots/now-playing.jpg" alt="Now Playing - an episode detected in mpv, its window over the anime list" width="90%" /><br />
  <sub>An episode detected in mpv, with the progress it will write: update now, skip it, or fix the match</sub>
</p>

## What is Karasu?

Karasu watches your list for you. Play an episode in your video player, and
Karasu recognizes it and updates your AniList progress automatically - no
buttons to press. Read a chapter in your browser, and it recognizes that too,
asking once before it counts a chapter from a site it does not name.

It is a small native app built with Tauri, React and Rust, for Windows, Linux
and, as a sideloaded APK, Android. It lives in your system tray where your
desktop has one, and is inspired by the wonderful
[Taiga](https://github.com/erengy/taiga). Karasu is an app by
[Suzora](https://github.com/Suzora).

## Why use it over the website?

Because a local app can do things anilist.co simply can't:

| | |
| --- | --- |
| **It knows what you're watching** | Local players and browser tabs are detected and scrobbled for you. |
| **It plays your files** | Point it at your anime folder and launch the next unwatched episode with one click. |
| **It keeps you in the loop** | Notifications for new episodes, announced sequels and titles you've left on hold. |
| **It shows up on Discord** | Optional Rich Presence that reflects what you're doing. |
| **It works without an account** | A fully local list with editing, statistics, export and import, and a one-time merge into AniList when you connect. |

Two things do need an account, because they have nothing to match against
without one: automatic scrobbling and the local library scan.

## Screenshots

<table>
<tr>
<td width="50%"><img src="assets/screenshots/overview.jpg" alt="Dashboard overview" /><br /><sub>Overview - the next 48 hours, your lists as shelves, what to catch up on, your numbers and your activity</sub></td>
<td width="50%"><img src="assets/screenshots/local-library.jpg" alt="Local library" /><br /><sub>Local library - your files, matched to your list, next unwatched episode first</sub></td>
</tr>
<tr>
<td width="50%"><img src="assets/screenshots/anime-list.jpg" alt="Anime list, grid view" /><br /><sub>Anime list - covers, the statuses and custom lists beside them, filters and presets</sub></td>
<td width="50%"><img src="assets/screenshots/anime-list-columns.jpg" alt="Anime list, row view" /><br /><sub>…or as rows, with score and progress edited in place</sub></td>
</tr>
</table>

<details>
<summary><b>More screenshots</b> - manga, seasons, statistics, calendar, franchise, year in review, Android</summary>

<table>
<tr>
<td width="50%"><img src="assets/screenshots/manga-list.jpg" alt="Manga list, grid view" /><br /><sub>Manga list - the same list, counting chapters and volumes</sub></td>
<td width="50%"><img src="assets/screenshots/season-overview.jpg" alt="Seasonal chart" /><br /><sub>Seasonal - one season's titles by format, with their genres and a countdown</sub></td>
</tr>
<tr>
<td width="50%"><img src="assets/screenshots/statistics.jpg" alt="Statistics overview" /><br /><sub>Statistics - your list by status and format, where your time went, series lengths</sub></td>
<td width="50%"><img src="assets/screenshots/statistics-genres.jpg" alt="Statistics, genres and tags" /><br /><sub>…and the shape of your taste: where you score harsher or kinder, what you finish, per genre</sub></td>
</tr>
<tr>
<td width="50%"><img src="assets/screenshots/calendar.jpg" alt="Airing calendar" /><br /><sub>Calendar - the week from today as a timetable, tiles or an agenda, your shows or everything, with iCal export</sub></td>
<td width="50%"><img src="assets/screenshots/franchise.jpg" alt="Franchise graph" /><br /><sub>Franchise - the whole relation map, each node coloured by your status</sub></td>
</tr>
</table>

<p align="center">
  <img src="assets/screenshots/year-in-review.jpg" alt="Year in review card" width="80%" /><br />
  <sub>Year in review - a shareable poster of your year or a season, in five shapes</sub>
</p>

<table>
<tr>
<td width="33%"><img src="assets/screenshots/android-overview.jpg" alt="Android - overview" /></td>
<td width="33%"><img src="assets/screenshots/android-list.jpg" alt="Android - anime list" /></td>
<td width="33%"><img src="assets/screenshots/android-detail.jpg" alt="Android - a title, with its entry open" /></td>
</tr>
<tr>
<td colspan="3" align="center"><sub>Android - the same list, statistics and social pages, with a bottom bar instead of a tray</sub></td>
</tr>
</table>

Karasu 1.128 at 1440×900 on the desktop and in the phone's shell - the same set
the [website](https://suzora.github.io/Karasu/) shows at full size, rendered by the screens harness
(`node scripts/screens.mjs site`): the real app over a mocked backend, with
AniList's own titles, covers and people and an invented account's list.

</details>

## Features

| Area | In short |
| --- | --- |
| **Tracking** | Detects episodes in mpv, VLC, MPC-HC/BE, PotPlayer and SMPlayer, in browser video and through your Jellyfin server, and updates AniList after a threshold you set. |
| **Lists** | Anime and manga lists with quick editing, bulk edits, presets, custom lists, Undo and an offline queue. |
| **Discovery** | Search, seasonal charts, an airing calendar, recommendations and a franchise graph. |
| **Activities** | Profiles, activity feeds and the forum, read and written from inside the app. |
| **Insights** | Statistics in five tabs, your scores against the crowd's, and a shareable year in review. |
| **Notifications** | New episodes, announced sequels, on-hold reminders and your AniList notifications in one bell. |
| **Integrations** | A local library with one-click playback, Discord Rich Presence, local-only and portable mode. |
| **Personalisation** | Themes, an accent colour, interface size, title language, a content filter and keyboard shortcuts. |

Each group in full:

<details>
<summary><b>Tracking and scrobbling</b></summary>

- Automatic detection in local players (mpv, VLC, MPC-HC/BE, PotPlayer, SMPlayer)
  and in the browser (Bilibili, ADN); Disney+ and Prime Video
  name only the series in their tabs, so Karasu shows what is playing there
  but cannot update an episode. A paused player is read from its audio
  session, so a pause defers the update rather than faking a watch
- An opt-in **mpv IPC** source - point Karasu at mpv's JSON IPC socket and it
  reads the real file path and the live position instead of a window title
- Manga reading detection on Windows: a chapter on MANGA Plus, and on any other
  site a chapter of a manga you are reading, in the tab a browser window shows -
  that one at most two chapters past your progress, and always confirmed before
  it is written
- **Media-session detection** (SMTC on Windows, MPRIS on Linux) for players
  that report to the system media controls instead of writing the title into
  their window - Jellyfin Media Player, Plex and browser video
- **Jellyfin server integration** (optional) - ask your server instead of
  guessing from a window title, and it reports the series, season and episode
  as exact fields rather than a filename to parse. Sign in with your ordinary
  Jellyfin account (no administrator rights, no API key); the server then only
  ever reports your own playback, so nobody else on a shared server ends up on
  your list. Your password is exchanged once for an access token and never
  stored. On Android this is the whole of detection - a phone shows no window
  titles and hands out no media sessions
- The Jellyfin pane **finds the servers on your network by name**, the way
  Jellyfin's own clients do, and checks that an address really is a
  Jellyfin server before your password is sent anywhere. An optional
  **second, external address** takes over when the first is out of reach -
  a phone away from home - and only once it has answered as the same
  server, so the token never travels to a stranger
- **Two Karasus, one write.** The PC and the phone signed in as the same
  Jellyfin user see the same playback; the desktop goes first, the phone
  waits, and both ask AniList for the live progress right before writing, so
  an episode lands once
- On Android an opt-in **foreground service** keeps Jellyfin tracking alive
  with the screen off, and the settings hint names the vendor rule that
  actually matters where a ROM freezes background apps anyway
- Automatic scrobbling after a configurable threshold, with optional
  confirmation, episode-gap protection and
  [anime-relations](https://github.com/erengy/anime-relations) episode redirects
- The **Now Playing window** floats over every screen: the cover, the title
  with its native line, season and episode (`S2 · E5`) or chapter with the
  episode's own name where the source knows it, the AniList line (format,
  season, length), the countdown ring and the three verbs - update now, skip,
  fix the match - in its header. On desktop it drags anywhere by that header,
  resizes by its edges and remembers both; on the phone it docks above the
  bottom bar; a chevron collapses it to one line

</details>

<details>
<summary><b>Lists and editing</b></summary>

- Anime and manga lists with status tabs, grid/list views and an **offline queue**
  that syncs once you're back online - inspectable in Settings down to the
  single queued edit, each one discardable, with a sync button beside it
- Taiga-style quick editing (progress/score dropdowns, +1, one-click *Completed*)
  and a shared edit dialog straight from search results
- A **default status for new adds** - decide once, in settings, what *Add to
  list* means, instead of answering per title
- **Sorting** by your own entry (added, started, finished, score) or by the
  title (community score, length)
- **Tidy up** finds finished titles without a score or a date, titles seen to
  the end but still on *Watching*, and ones untouched for a year
- **Bulk multi-select** edits, saved **filter/sort presets**, a **random pick**,
  **notes** and custom **tags** (with a tag filter), and a
  **rewatch/reread counter**
- **Custom lists** you can create, rename and delete in Settings, one change at
  a time; after a rename or a delete Karasu reads your list again and puts
  back any entry AniList moved
- Manga counts **chapters and volumes** as two separate axes, the way AniList
  stores them
- Scores read and write in **your account's own format** - 100-point, 10-point
  (with or without decimals), 5 stars or 3 smileys - and every control,
  badge and chart follows when you change it
- Every edit can be **undone** from the toast it raises - and a failed write
  says so, queues itself and offers a retry
- **Frugal with AniList's rate limit.** Your list is read from the local
  copy for fifteen minutes after a fetch and refreshed quietly behind it after
  that; details, seasons, franchises and recommendations are cached on disk
  and survive a restart; the airing check wakes for the next episode instead
  of polling. When many screens load at once, a request waits for a free slot
  instead of being refused, and the loading bar says how long. *Sync now*
  still fetches at once, and the sync panel shows every request by what
  spent it

</details>

<details>
<summary><b>Discovery</b></summary>

- Search with an anime/manga toggle, seasonal charts, rich detail pages -
  and a **fullscreen cover viewer** on every detail page, with pinch zoom
- **Search filters** for streaming service, score, format, tag strength, length,
  a span of years, how many users have a title, and what is not on your list
- A **browse page** before you type: what several of your friends are on,
  hidden gems, and what started on this day in earlier years
- Search scopes for **users, characters, staff, studios and reviews** too. The
  first four ask for three characters before firing - below that AniList answers with
  noise, measured rather than assumed
- **A title's page** shows its episodes, reviews, cast (with the voice actors of
  the language you choose), how its average score moved, the friends who have it
  on their list, its forum threads by episode or chapter, and what others
  recommend, which you can vote on. A tag or a genre there opens titles like it
- **Descriptions in your language** - translated on your device by the engine of
  Firefox Translations, so nothing you read is sent anywhere. It works in every
  language Karasu speaks. The first time, Karasu asks before it downloads the
  language pack from Mozilla (15 to 38 MB)
- **Typo-tolerant local search** - your own lists and the command palette
  match with per-title trigram scoring, so a misspelled title still finds
  its show
- **Person, character and studio pages** - voice actors, staff and studios each
  get a page of their own, with their roles and works, reachable from any
  detail page or statistic, and each can show only the titles on your list
- **Airing calendar** - Monday-first, in whichever shape fits: a real week
  grid, a tiled overview or a running agenda, with two lenses on each (just
  your shows, instant and offline, or the complete schedule). Episodes that
  have already aired stay in view, greyed once you have watched them, so a
  week reads as what happened as well as what is coming. The week grid needs
  980 px; narrower than that, or on a phone, the agenda takes over
- **Recommendations** for anime and manga on the dashboard, built from the
  titles you've completed - the higher you scored something, the more its
  suggestions count, and anything already on your list is left out
- The dashboard's continue-watching strip has a **continue-reading twin** for
  manga, chapter +1 right on the card
- **Franchise graph** - the whole franchise as a relation map (sequels, side
  stories, cross-medium sources/adaptations), each node coloured by your status,
  pan and zoom, double-click to open a title - and beside the map a list in
  order of release, with a mark where to continue

</details>

<details>
<summary><b>Activities</b></summary>

- **Profiles** - yours and anyone's: bio, banner, favourites, statistics and
  their lists and reviews, with follow/unfollow, a follower browser, and a forum
  tab that opens on their comment history
- **Activity feeds** - what the people you follow watched, read, posted and
  replied to, with likes, replies and a status composer of your own. Activity
  permalinks open in-app: a link to a post lands on the post. See who liked
  something and follow an activity's replies with its bell
- **Your own posts** - statuses, replies, threads, comments and reviews - can be
  edited and deleted
- **Forum** - browse and read AniList's forums, follow comment threads, and
  start threads or reply from inside the app. Comment permalinks land **on the
  comment**, highlighted - even in threads deeper than AniList's own
  5,000-entry paging cap, which Karasu routes around via the uncapped
  comment tree
- Every composer - status, reply, thread, comment, review, bio - has a
  **formatting toolbar** for AniList's markdown (bold, spoiler, headings,
  lists, links, images, YouTube, centre) and a preview, and renders
  posts the way anilist.co does
- **Report and block** - three dots on anyone else's post, comment, review or
  profile. A report opens its page on AniList, whose moderators decide; a block
  hides the person in Karasu on this device, and is undone under Appearance
- All of it is AniList's own data, fetched live - Karasu stores none of it but
  the list of people you blocked

</details>

<details>
<summary><b>Insights</b></summary>

- **Statistics in five themed tabs** - overview, ratings, years, genres &amp;
  tags, people &amp; studios - drawn with a sunburst, area charts, gradient
  bars, dot plots and an activity heatmap
- **Your scores against the crowd's** - mean deltas and the titles you disagree
  on hardest, computed from the list you already have, at zero request cost
- **Open the titles behind a number** - a genre, tag, score, format, year or
  country in your statistics leads to them
- **Year in review** - a shareable poster of your year, or of a single
  season, in five crops (banner, square, page, compressed, detailed),
  exported as PNG or JPEG at 1×, 2× or 3×
- Time-to-finish estimates and a Dashboard "this week" digest

</details>

<details>
<summary><b>Notifications</b></summary>

- New-episode desktop toasts, opt-in **sequel-announcement** alerts and
  **on-hold reminders**; a show you watch but don't want pinged about can be
  **muted** from its context menu, and Settings lists the muted ones. A click on
  a desktop toast opens the title it names; on Android the notification about a
  new episode offers *Watched* and *Later*
- An opt-in **background check for your AniList notifications** - off by
  default, with 15/30/60-minute presets or your own interval. On desktop it
  runs while Karasu sits in the tray; on Android it runs even with the app
  closed. The notification names the newest one - who did what, never what
  anyone wrote, and no title your content filter hides - and opens the bell
- A bundled in-app **notification centre** - the bell in the title bar on
  desktop, in the bottom bar's More area on the phone - with read /
  mark-all-read. Karasu's own alerts and your AniList notifications arrive
  as **one merged stream**, and bursts collapse: one person liking five
  posts is one row, and so are consecutive airings of the same series
- A notification row opens the thing it is about - an activity notification
  lands on the activity itself, the actor's name on their profile - and
  **says which one**: the list entry with its cover, the post or the forum
  comment, spoilers named rather than shown and nothing past your content
  filter

</details>

<details>
<summary><b>Integrations and flexibility</b></summary>

- **Local library** - your folder scanned and matched to your list, each title
  showing the next unwatched file and how confident the match was, with every
  episode on disk one click away
- **Season splitting** - a folder that holds more episodes than its show is
  flagged, and a guided dialog re-points the overflow at the right season
  (community rules pre-select the likely answer, you always confirm); splits
  persist, chain, and can be corrected
- Titles the matcher can't place get **AniList's best guess** to confirm with
  one click, or a search to answer by hand
- **Discord Rich Presence**, optional, with an idle state and a link back to
  the project
- **Local-only mode** (no account needed) with a later sign-in merge
- **Portable mode** - keep everything in a folder next to the executable

</details>

<details>
<summary><b>Personalisation</b></summary>

- Light / dark themes and a full **accent colour picker** - every shade and
  the readable ink on top are derived from the one colour you pick, so nothing
  is hardcoded
- **Covers per row** as a typed number, 1-40, previewed live as you type -
  and a **reduce motion** switch
- **Interface size** - zooms the whole window in eight steps from 75% to 200%,
  on <kbd>Ctrl</kbd>+<kbd>+</kbd>, <kbd>Ctrl</kbd>+<kbd>-</kbd> and
  <kbd>Ctrl</kbd>+<kbd>0</kbd> as well as in Settings, for a 4K display or a TV
  across the room. On a short window the sidebar collapses to its icon rail
  by itself, so nothing drops off the bottom
- **Density** - compact, comfortable or spacious for the screens that crowd:
  the calendar and the local library. Everything else keeps its size
- **Title language** - English, Romaji or the original, per device, for every
  title Karasu shows: lists, detail pages, notifications, the tray, the
  Android widgets and the Discord status. A title without that version falls
  back to the next one
- A **content filter** for adult and suggestive titles, with a disclosure
  line wherever it hides something - explicit (18+) and suggestive (Ecchi)
  counted separately, linking straight to the setting. AniList marks no picture
  in a post as explicit, so while the filter is on, those of people you do not
  follow stay blurred until you show them
- **Keyboard shortcuts** throughout, with a <kbd>?</kbd> reference sheet: a
  command palette on <kbd>Ctrl</kbd>+<kbd>K</kbd>, <kbd>/</kbd> to search,
  <kbd>Ctrl</kbd>+<kbd>1</kbd>-<kbd>3</kbd> between screens, and arrows,
  <kbd>Space</kbd>, <kbd>E</kbd> and <kbd>C</kbd> inside a list
- **Settings in seven panes** - account, appearance, detection, library,
  desktop, import & export, and a marked-dangerous advanced pane. The account
  pane holds both halves: what stays in Karasu, and, under *Kept on AniList*,
  your *account's* own settings edited in place - title language, score
  format, activity posting, AniList's own notification toggles - so they
  apply on anilist.co and in every client at once. On Android the library
  and desktop panes are hidden, because nothing behind them exists there
- **Compare your list with anyone's**: a profile's Compare tab shows how
  much your scores agree, where you disagree most, what they rated that
  you have not seen, and a suggestion out of what you both plan, from the list the profile already loads
- **One interaction model, three presentations**: right-click on a title
  opens a context menu, a long press on the phone opens the same actions as
  a bottom sheet, and the command palette lists them too - update progress,
  change status or score, open, fix a detection, all resolved from one list
  that only offers what would actually change something
- On the phone: **pull a list down to sync**, and **swipe up from the
  bottom bar** for the command palette
- System tray, single instance, autostart (optionally straight into the
  tray), and a global hotkey that shows or hides the window - on a Wayland
  desktop through the desktop's own shortcut portal (GNOME 48 and later, KDE
  Plasma, Hyprland), which may ask you to confirm the key
- On Linux, an optional **hardware acceleration** switch draws with the
  graphics card and brings the page transitions back; it is off by default,
  because WebKitGTK shows a blank window on some drivers
- **Daily local backups** of the database (one per day, the newest kept) -
  what the app restores from by itself when the file will not open, and what
  the **restore assistant** in Settings takes chosen list entries or Karasu's own
  settings back from
- **40 languages** with automatic system-language detection - English and
  German written by hand, the other 38 machine-translated, with English
  showing wherever a text is still missing
- One-click AniList login and a built-in *Check for updates* - on Android
  the app downloads the APK for your device over Wi-Fi, verifies it, and opens
  the system installer when you tap

</details>

## Platforms

| | Windows | Linux | Android |
| --- | :---: | :---: | :---: |
| Window-title detection (players, browser tabs) | ✅ | - | - |
| System media sessions | ✅ SMTC | ✅ MPRIS | - |
| Jellyfin server | ✅ | ✅ | ✅ |
| Manga chapters in the browser | ✅ | - | - |
| Local library and one-click playback | ✅ | ✅ | - |
| System tray | ✅ | ✅ with a StatusNotifier host | bottom bar instead |
| In-app updates | ✅ | ✅ AppImage | ✅ APK |
| Home-screen widgets | - | - | ✅ |

Windows and Linux are x86_64; Android is a sideloaded APK. It needs Android 7.0
or newer and Android System WebView 111 or newer, which your app store keeps
up to date; Karasu says so at start when the installed one is older.

<details>
<summary><b>Why detection differs per platform</b></summary>

Detection differs. Window titles are read on Windows only: there is no
X11/Wayland enumerator, and under Wayland one application cannot read
another's windows at all. On Linux the sources are **MPRIS** - which covers
mpv (with the `mpv-mpris` plugin), VLC, SMPlayer and browser video - plus the
optional Jellyfin server. Manga sites, which publish no MPRIS, are not
detected there. On Android the answer is shorter still: Jellyfin is the
whole of detection; the desktop *sources* sit greyed out under a "desktop
only" badge rather than pretending to work, while the tracking settings -
threshold, confirmation, automatic updates - are live, since the phone
writes with them.

</details>

## Installation

| Platform | File | Notes |
| --- | --- | --- |
| **Windows** | `Karasu_<version>_x64-setup.exe` | Installs for the current user, no UAC prompt. Unsigned, see below. |
| **Linux** | `.AppImage`, `.deb` or `.rpm` | The AppImage updates in-app; the packages update with your package manager. Needs glibc ≥ 2.35, and the AppImage below 2.38 also the system's WebKitGTK. |
| **Arch Linux** | `karasu-bin`, `karasu` or `karasu-git` | Build files for pacman under [packaging/aur](packaging/aur); see the Arch Linux note below. |
| **Android** | `Karasu_<version>_arm64.apk` | Sideloaded; `_arm`, `_x86_64` and `_x86` for other devices, `_universal` if unsure. Updates itself. |
| **Android (F-Droid)** | [dev.kyu.karasu on F-Droid](https://f-droid.org/packages/dev.kyu.karasu/) | Built and signed by F-Droid, updated by the F-Droid client; follows Stable releases on F-Droid's own schedule. |

<p>
  <a href="https://f-droid.org/packages/dev.kyu.karasu/"><img src="https://fdroid.gitlab.io/artwork/badge/get-it-on.png" alt="Get it on F-Droid" height="80" /></a>
</p>

**[Download from the releases page](https://github.com/Suzora/Karasu/releases)**, or from the
[website](https://suzora.github.io/Karasu/#platforms), which carries the same
files with each platform's notes beside its button. Every release also ships
`SHA256SUMS.txt` and `latest.json`, the manifest every updater reads.

Two releases sit on that page. **Karasu `<version>`** is the Stable channel and
the one to take; **Nightly build** is the rolling per-commit build for anyone
who wants to stay on the edge. The built-in updater follows Stable on a fresh
install; the channel is chosen under **Settings → Desktop → Updates** (on
Android, under **Settings → Account**, where the desktop pane does not exist).

### First start

1. Open **Settings → Log in with AniList**. Your browser opens AniList, you
   approve access, and Karasu logs you in automatically.
2. On Android, the page you land on after approving shows a **Return to
   Karasu** button that brings the app forward.
3. Or pick **Use without an account** to track locally and connect later.

A manual token paste is available as a fallback.

> [!IMPORTANT]
> **About the SmartScreen warning.** The installer is **unsigned** - Karasu
> is a small solo-maintained project, and a Windows code-signing certificate
> costs money that doesn't currently make sense here. On first run, Windows
> SmartScreen may show a "Windows protected your PC" prompt (**More info →
> Run anyway** to continue). If you want to verify the download before
> running it, every release ships a `SHA256SUMS.txt` checksum and a
> [VirusTotal](https://www.virustotal.com) scan result linked right in its
> release notes. Karasu's own built-in updater (Settings, or the About page)
> independently verifies every update it installs against its own signing
> key, regardless of SmartScreen.

<details>
<summary><b>Windows</b> - where it installs, and upgrading by hand</summary>

On Windows it installs for the current user only - into `%LOCALAPPDATA%`,
with no UAC prompt and nothing written outside your own profile.

Run the installer with `/UPDATE` and
it skips the "uninstall the existing version or keep it" page and simply
replaces what is there:

```text
Karasu_<version>_x64-setup.exe /UPDATE
```

Add `/P` for a passive run, which also skips the Welcome and Finish pages and
shows only a progress bar. Karasu's own updater already passes `/P /R /UPDATE`,
so **none of this applies to an in-app update** - it is only worth knowing
when you have downloaded a `setup.exe` and are running it by hand.

</details>

<details>
<summary><b>Linux</b> - the three packages, Wayland and the tray</summary>

Linux ships three ways: an **AppImage** - one file for Ubuntu, Debian and
Arch alike, and the one the in-app updater replaces - plus a **`.deb`** and an
**`.rpm`** for the package manager, which update with the next release rather
than in-app. Karasu itself is built on Ubuntu 22.04, so all three need **glibc
≥ 2.35**. The AppImage carries WebKitGTK and GTK from Ubuntu 24.04 and takes
only the display libraries (Mesa, X11, Wayland) from the system. On a system
with a glibc older than 2.38, such as Ubuntu 22.04 or Debian 12, it cannot load
those and uses the system's WebKitGTK 4.1 instead: install
`libwebkit2gtk-4.1-0` there if it is missing. The `.deb` and `.rpm` use the
system's **webkit2gtk-4.1** (`libwebkit2gtk-4.1-0` on Ubuntu/Debian,
`webkit2gtk4.1` on Fedora) and pull it in as a dependency. A tray icon needs a
StatusNotifier host - on GNOME, the AppIndicator extension - and without one
Karasu still runs, but closing the window quits instead of hiding it.

Like the `.deb` and the `.rpm`, the AppImage runs natively on Wayland in a
Wayland session and on X11 everywhere else. `GDK_BACKEND=x11
./Karasu_*.AppImage` runs it through XWayland instead, which is the first thing
to try if the window stays blank or crashes under Wayland. Two things behave
differently on Wayland by its design: the window comes back at its last size
but not its last position, and the summon shortcut goes through the
desktop's shortcut portal, which needs Karasu's desktop entry to know the
app: the `.deb`, the `.rpm` and the Flatpak install one, a bare AppImage
does not, and there the shortcut only fires while an X11 window has focus.

</details>

<details>
<summary><b>Arch Linux</b> - three packages, and how each one updates</summary>

| Package | What it installs | New versions |
| --- | --- | --- |
| `karasu-bin` | the Stable release as it was published, in seconds | Karasu says when one is out |
| `karasu` | the same Stable, built on your machine | not announced in the app |
| `karasu-git` | the latest commit on `main`, built on your machine | not announced in the app |

They replace one another, and all three keep your list and your sign-in.
Building from source takes about ten minutes. None is on the AUR yet, but
**paru** can take them straight from this repository. Put this into
`~/.config/paru/paru.conf`; if you already have that file, add only the last
three lines:

```ini
[options]
Include = /etc/paru.conf

[karasu]
Url = https://github.com/Suzora/Karasu
Path = packaging/aur
```

Then fetch the list and install the one you want:

```bash
paru -Sy --pkgbuilds
paru -S karasu/karasu-bin
```

From then on `paru -Syu` updates it with everything else. For `karasu-git` that
takes `paru -Syu --devel`, or `Devel` in paru's configuration.

Without paru, build it by hand, and run `git pull` and `makepkg -si` there again
for an update:

```bash
git clone --depth 1 https://github.com/Suzora/Karasu.git
cd Karasu/packaging/aur/karasu-bin
makepkg -si
```

Releases after 1.85.0 also carry the finished package as `Karasu_<version>_x86_64.pkg.tar.zst`, which
`sudo pacman -U` installs. pacman owns the files, so Karasu never replaces
itself here; the two source packages leave the update check out altogether.

</details>

<details>
<summary><b>Linux</b> - a black window or a crash on Mesa 26 with an old AppImage</summary>

On systems with Mesa 26 (Fedora 44, Ubuntu 26.04) an AppImage up to
1.19.1.664 shows a black window and prints `Could not create default EGL
display: EGL_BAD_PARAMETER`, and 1.19.2.665 can crash with a segmentation
fault shortly after opening. Both come from libraries the AppImage bundled
from Ubuntu 22.04; later builds leave the display libraries to the system and
keep GTK's Wayland input-method module out of an X11 session. For an older file,
take the `.rpm` or `.deb`, or download the current AppImage by hand, since
the in-app updater cannot run in an app that does not start.

</details>

<details>
<summary><b>Android</b> - the APKs, F-Droid, updates, widgets and links</summary>

Android ships as one APK per processor type: almost every phone takes
`Karasu_<version>_arm64.apk`, old 32-bit phones `_arm`, emulators and a
few tablets `_x86_64` or `_x86`, and `_universal` holds all four for when
you are unsure (releases carry all five; a Nightly is arm64 alone). All are
release-signed by CI with the same key every time, which is what lets a
newer version install straight over the older one with your data intact.
From 1.11 the app updates itself: it downloads the APK for your device's
processor, or the universal one where a release has none,
over Wi-Fi (mobile data is a switch), checks its sha256 against the
release manifest and its signing certificate against the installed app's,
and opens the installer when you tap - from
About, from the bell, or once at start. Android asks once for the
"install unknown apps" permission for Karasu; that switch is the consent. The phone gets its own shell - keyed on width (767px),
not on the device, so a narrow enough window gets it anywhere: navigation
moves to a bottom bar, the back gesture closes whatever is open instead
of leaving the page, and system notifications ask for their runtime
permission before the first one is sent. Seven home-screen widgets -
Airing today, Continue watching, Continue reading, the week's airings, your
figures, a status ring and your year - render straight from the cached list,
no network needed. In the first three a button marks a title's next episode
or chapter, with Undo, and the notification about a new episode offers the
same; and
sharing an anilist.co link from any browser opens it in Karasu. Sharing is
the supported route on purpose: making Karasu open anilist.co links
*directly* would need Android to verify the domain against a file hosted on
anilist.co, which is not ours to put there. If you want tapping a link to
land in Karasu anyway, Android will let you say so by hand - **Settings →
Apps → Karasu → Open by default → Add link** - and the share sheet needs
none of that.

Karasu is also [on F-Droid](https://f-droid.org/packages/dev.kyu.karasu/).
F-Droid builds it from the tagged source and signs it with its own key, so
an F-Droid install and a GitHub APK cannot update over each other: switching
means uninstalling first, which removes the app's data. The F-Droid build
leaves out the in-app updater, since the F-Droid client delivers the
updates, and a new Stable reaches it on F-Droid's own build schedule.

</details>

### Privacy

What the app sends, and to whom, is in the [privacy policy](PRIVACY.md).

## Development

```sh
npm install
npm run tauri dev      # development build with hot reload
npm run verify         # the commit gate
npm run verify:full    # the push gate
```

Contributions are welcome - [CONTRIBUTING.md](CONTRIBUTING.md) has the commit
loop (which is mandatory), where code goes, and the list of things that are
refused on purpose so nobody builds one by accident.
[CHANGELOG.md](CHANGELOG.md) is the short version of what has landed, and
[ROADMAP.md](ROADMAP.md) is the honest version of what might come next.

<details>
<summary><b>Prerequisites</b></summary>

Prerequisites: [Node.js](https://nodejs.org) 22 (what CI runs), [Rust](https://rustup.rs)
(MSVC toolchain on Windows), VS Build Tools with the C++ workload, WebView2
(included in Windows 11). On Ubuntu, install `libwebkit2gtk-4.1-dev`,
`libgtk-3-dev`, `librsvg2-dev`, `libglib2.0-dev`, `libdbus-1-dev`, `patchelf`, `file` and `rpm` (to build the `.rpm`) - what
`scripts/ubuntu-2204.sh` installs for CI. Android builds
additionally need JDK 17 (Temurin), the Android SDK (platform 36, build-tools
36 and 35) and NDK 27.1.12297006.

</details>

<details>
<summary><b>Every command</b> - builds, lints and tests</summary>

```sh
npm install
npm run tauri dev                # development build with hot reload
npm run tauri build              # release build (NSIS on Windows; AppImage, deb and rpm on Linux)
npx tauri android build --apk    # Android release APK

npm run verify       # the commit gate: typecheck, audits and lints, then vitest and cargo test together
npm run verify:full  # the push gate: the commit gate plus knip, clippy, cargo-deny, machete, the site, the bundle budget, the Android check, a bundle
npm run lint         # oxlint: react-hooks, a11y, imports, vitest rules; part of verify
npm run typecheck    # TypeScript alone
npm test             # frontend unit tests (vitest) alone; test:watch, test:node, test:dom, test:changed narrow it
cargo test --manifest-path src-tauri/Cargo.toml   # backend tests alone
scripts/android-check.ps1   # fast cfg(mobile) compile gate - the checks above build none of the Android-only Rust
```

**Versioning.** Every commit bumps a four-part version
`MAJOR.MINOR.PATCH.COMMIT#` (breaking / feature / fix / commit counter); the
running version is shown in the About window.

</details>

<details>
<summary><b>Architecture</b></summary>

| Layer | Technology |
| --- | --- |
| Shell | Tauri 2 (Rust backend; WebView2 on Windows, WebKitGTK on Linux, the system WebView on Android) |
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS v4 |
| State | TanStack Query (server), Zustand (client), i18next (i18n) |
| Rendering | `@tanstack/react-virtual` for the anime and manga lists, so a several-thousand-entry list only mounts the rows near the viewport |
| Storage | SQLite via rusqlite (cache, offline queue, local list, notifications, settings) on every platform; tokens in the OS credential store on desktop (Windows Credential Manager, Secret Service on Linux) and, on Android, in a file sealed by the Android Keystore - AES-256-GCM, with a key that never leaves the Keystore. In portable mode the token is a file instead, encrypted with DPAPI on Windows and XChaCha20-Poly1305 under a Secret Service-held key on Linux - bound to the machine and account either way |
| Detection | System media sessions (SMTC on Windows, MPRIS on Linux) + Win32 window enumeration (Windows only) + an optional Jellyfin `/Sessions` source on all three platforms - and the only source on Android; titles resolved by a custom release-name parser (Anitomy equivalent) |
| Theming | One accent colour in, a whole palette out - shades, the two companion wash hues and a readable ink are derived at runtime in `src/lib/contrast.ts`, contrast-checked against both themes |

</details>

<details>
<summary><b>The website</b></summary>

The website is its own npm project under [`site/`](site/README.md), deployed
to GitHub Pages by `.github/workflows/pages.yml`. Nothing in it is imported by
the app, a site-only commit builds no Nightly, and every claim on the page has
a row in [`site/CONTENT-AUDIT.md`](site/CONTENT-AUDIT.md) naming the code that
makes it true.

</details>

<details>
<summary><b>Shared application IDs</b></summary>

Karasu ships with a built-in AniList client ID and Discord application ID (see
`BUILTIN_ANILIST_CLIENT_ID` in `src-tauri/src/commands/auth.rs` and
`BUILTIN_DISCORD_APP_ID` in `src-tauri/src/discord.rs`), so users don't need
to register anything themselves. Discord uses the built-in application. If you
build with your own AniList API client, set its redirect URL to
`http://localhost:46231/callback` so the one-click login works - that is
where desktop sign-in lands. On Android the app additionally registers the
`karasu://` scheme, which is what the post-login page's *Return to Karasu*
button uses to bring the app back.

</details>

## Built with AI

Karasu is developed with heavy assistance from AI coding tools - primarily
[Claude Code](https://claude.com/claude-code) (Anthropic's Claude models). AI is
used across the codebase: writing and refactoring features, tests and
documentation, and reviewing changes. Every change is directed, reviewed and
verified by a human maintainer before it lands, and the same checks apply to
AI-written and hand-written code alike (`npm run verify` - typecheck, the
comment audit, `vitest`, `cargo test` - and a build smoke check per commit). The repository-level [`CLAUDE.md`](CLAUDE.md)
documents the conventions and guardrails these tools follow.

## Reporting a bug

**[GitHub Issues](https://github.com/Suzora/Karasu/issues) is the place** -
that's where things get tracked, and it's the only channel where a report won't
be lost. There are three forms: a
[bug report](https://github.com/Suzora/Karasu/issues/new?template=bug_report.yml),
a
[feature request](https://github.com/Suzora/Karasu/issues/new?template=feature_request.yml)
and a
[translation](https://github.com/Suzora/Karasu/issues/new?template=translation.yml)
that reads wrong in your language.

Most of the bug form fills itself in. Open **About → Copy diagnostics** and
paste into the first field: it carries the four-part version, your OS, whether
you're portable, which detection sources are on, and - on Linux - your distro,
desktop, and whether you're on Wayland or X11. Your data folder is redacted, and
no token, password, server address or library path is included.

For more detail, **Settings → Advanced → Log** shows what Karasu recorded while
it was running, and **About → Save report** writes the whole thing to a file.
Credentials are replaced with `<CREDENTIAL_…>` before anything is written.

## Contact

For setup help, questions and anything that isn't a confirmed bug:

- Discord server: [**Suzora**](https://discord.gg/bcrtEpssMM)
- Discord: **Kyusetzu**
- Email: **<contact@kyusetzu.de>**

Security issues go to the email above, privately - see
[SECURITY.md](SECURITY.md).

## Star History

<a href="https://www.star-history.com/?repos=Suzora%2FKarasu&type=date&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=Suzora/Karasu&type=date&theme=dark&legend=bottom-right&sealed_token=wD9hOwb3V9tV9aBn8pB5v3P3R9mx32eNah89z1faDXSk7uuC-bfGk_EFXRqA-U3IBWRDkycBdsjnERi9KzpRL1PxxwoJX52QqbLUogY_MzE3c9L-TPox0g__0o26pRTFPufcT2SREyGF0W3HUiHfbpJ4CuEiLJmvarc2y_esaWJMDZc7IS2skrZOppyA" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=Suzora/Karasu&type=date&legend=bottom-right&sealed_token=wD9hOwb3V9tV9aBn8pB5v3P3R9mx32eNah89z1faDXSk7uuC-bfGk_EFXRqA-U3IBWRDkycBdsjnERi9KzpRL1PxxwoJX52QqbLUogY_MzE3c9L-TPox0g__0o26pRTFPufcT2SREyGF0W3HUiHfbpJ4CuEiLJmvarc2y_esaWJMDZc7IS2skrZOppyA" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=Suzora/Karasu&type=date&legend=bottom-right&sealed_token=wD9hOwb3V9tV9aBn8pB5v3P3R9mx32eNah89z1faDXSk7uuC-bfGk_EFXRqA-U3IBWRDkycBdsjnERi9KzpRL1PxxwoJX52QqbLUogY_MzE3c9L-TPox0g__0o26pRTFPufcT2SREyGF0W3HUiHfbpJ4CuEiLJmvarc2y_esaWJMDZc7IS2skrZOppyA" />
 </picture>
</a>

## License

Copyright (C) 2026 Kyusetzu and Karasu contributors.

Karasu is free software: you can redistribute it and/or modify it under the
terms of the [GNU Affero General Public License](LICENSE) as published by the
Free Software Foundation, either version 3 of the License, or (at your option)
any later version. It is distributed in the hope that it will be useful, but
without any warranty; see the licence for details.

Releases up to and including 1.30.x were published under the MIT licence, and
those releases stay MIT. Everything from 1.31.0 on is AGPL-3.0-or-later.

Shipped builds embed two fonts whose licences travel with them - SN Pro under
the SIL Open Font License 1.1 and Kosugi Maru under Apache-2.0 - along with the
Rust and npm dependencies they are built from.
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has the attributions and the
full licence texts.
