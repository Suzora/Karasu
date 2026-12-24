# Changelog

Notable changes to Karasu, newest first.

Format loosely after [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions are `MAJOR.MINOR.PATCH.COMMIT#`, where the fourth segment is a commit
counter that moves on every commit (see `CONTRIBUTING.md`).

**Cutting a release reads this file.** `scripts/release/release-notes.ps1`
slices the section between `## <version>` and the next `## `, and *throws* if
there isn't one - a release published with an empty body is not something
GitHub complains about, so the script does. So before pushing a `v*` tag:

1. rename `## Unreleased` to `## <version>` (a trailing ` - <date>` is fine,
   the match only needs the version to come first; brackets around it or a
   fourth dotted segment break the match and the tag build throws),
2. open a fresh empty `## Unreleased` above it, carrying a
   `<!-- generated-through: <sha> -->` marker so the generator knows where to
   resume,
3. make sure `package.json` already says the same version - the workflow
   refuses a tag whose version disagrees with the commit it points at,
4. and, in the same commit, write F-Droid's
   `fastlane/metadata/android/{en-US,de-DE}/changelogs/<versionCode>.txt`
   (at most 500 characters each) and check the section against
   `git log v<previous>..HEAD` for anything left out; the project skill
   `.claude/skills/karasu-changelog` has both procedures.

Commit subjects are the real record and are written to be read; this file is the
short version, grouped by what it means for someone using the app. The app
shows its lines as written, once after an update and under About, so each line
has to make sense on its own.

**How this file is maintained: by `scripts/changelog.mjs`, not by hand.**
Keeping two records of the same work in step by hand is the kind of chore that
gets skipped under pressure, and skipping it silently is worse than not doing
it - a half-updated changelog reads as complete. So the `Unreleased` section is
generated from the commits.

    node scripts/changelog.mjs           # bring it up to HEAD
    node scripts/changelog.mjs --check   # is anything undescribed?

The `<!-- generated-through: <sha> -->` marker in that section records how far
it has read; the script only ever appends past that point, so anything already
written by hand survives and a second run is a no-op. What makes the output
readable is that commit subjects here are prose, written to be read - a
conventional-commits parser would have had nothing to work with. A commit that
deserves a better line than its subject says so in a trailer:

    Changelog: Fixed: A declined update no longer re-downloads every day.
    Changelog: skip

Version-only commits and changes confined to docs, CI or scripts are left out
without needing the trailer.

It is kept rather than deleted for two concrete reasons:

1. **`scripts/release/release-notes.ps1` throws without it.** No `## <version>`
   section, or an empty one, and the tag build fails by design - a release
   published with an empty body is not something GitHub complains about, so the
   script does. The file is load-bearing at tag time whether or not it is
   pleasant to maintain.
2. **It is not the same artefact as the log.** Four hundred commit subjects
   ordered by when they happened, several of them internal, is not what someone
   deciding whether to update wants to read. This is grouped by what changed for
   *them*.

So the policy is: the section is generated, and the writing that matters
happens in the commit subject - or in a `Changelog:` trailer when the subject
is about the change and the reader needs to hear about the effect. Curating at
tag time is then optional rather than load-bearing.

## Unreleased

<!-- generated-through: 342cc20 -->

### Changed

- Posting a status update from a private AniList account asks first, since only you will see it, and a library scan spends far less of AniList's request budget identifying unknown titles.
- About's Discord link now invites you to the Suzora server, home of Karasu's release announcements and support.
- Android releases come as one APK per processor type besides the universal one, each a few megabytes smaller, and the app updates itself from the one that fits your phone.
- The Android app is smaller again, keeping only the translations it can show and the resources it uses.
- Buttons, fields and rows have softer corners, page titles share one set of sizes, and key figures are set in the Karasu typeface, larger on the Overview.
- Menus and dialogs appear a little sooner, statistics tiles show their figures and labels whole on mid-sized windows, and the widget preview's small covers keep their shape.
- On a phone, loading progress now sits in a row above the bottom bar instead of over the page title, and the chosen filter beside a page is drawn more quietly than the page's own place in the sidebar.
- A title's page now shows its episodes, reviews, cast and interest over time in one card with a switch, the first one already open, instead of four closed sections.
- A title's episodes are now compact lines with their number and name, six at first with the rest one click away, and the ones you have watched are marked.
- New motion throughout: covers soak in like ink, a progress count rolls on with a wave through its marks, menus fold open, and the mark of a switch flows across as a line.
- A page change is wiped by a wing while the new page's parts glide in behind it, and a title opens like a book from the cover you click and closes back into it.
- A cover list is dealt from a pile the first time it shows, and sorting it lets every cover glide to its new place.
- A title's links are grouped into streaming, official pages and social media, with the language or channel AniList notes beside them.
- Links inside posts, descriptions and activity sentences are underlined, so they stand out from the text around them.
- On Linux, a left click on the tray icon opens Karasu and its tooltip names what is playing. On a desktop that shows no tray icon, closing the window quits and a hidden start opens the window.
- Where AniList takes no more replies or reviews, Karasu says so instead of offering to write one.
- The Windows installer shows the privacy policy before it installs.
- The time within which AniList merges list updates into one post has no upper limit any more.
- "View newest replies" in the forum shows the newest comments first, in long threads too.

### Fixed

- Stepping the progress of a long show a tap at a time is saved once after a short pause, so it no longer runs into AniList's rate limit or jumps back to an older count ([#159](https://github.com/Suzora/Karasu/issues/159)).
- Scrolling back up to a banner, on the Overview above all, no longer stutters on Linux.
- When the rules that map a later season's episodes fail to download, Karasu tries again instead of going without them until the next start.
- Scrolling a list while the detection window is open is smoother on Linux.
- Names of characters, voice actors and staff follow the spelling chosen under "Staff and character names" in the AniList settings: Western order, Japanese order or the original script. Until now the choice was saved but changed nothing in Karasu.
- Liking an activity on its own page changes the heart and the count at once, as it does in the feed.
- Texts added in the last weeks no longer show in English when Karasu is set to one of the other languages.
- Screen readers now say which title a button belongs to, which page has opened, how a search ended and which value a filter holds.
- Updating the AppImage works when the temporary folder is on another drive, and notifications on GNOME no longer close at once.
- On a phone, a sheet you drag down stays under your finger instead of running ahead of it, and no longer jumps when you let go.
- A title's page no longer shows tags that give the story away, such as Time Skip or Reincarnation; they wait behind the spoiler button like the rest.
- Starting a show after a break from watching no longer announces its older episodes as new.
- A redacted diagnostics report no longer shows your account name in any home folder path, however the log wrote it.
- Very long and one-letter titles are fitted to Discord's limits, so they no longer keep your status there from updating.
- The Android app is now built for phones that use 16 KB memory pages, so it no longer depends on the compatibility mode Android shows a warning for.
- A link in a post, comment or bio now leads only to a web address or to a page inside Karasu; any other target is shown as plain text, so the page around it always opens.
- A web address written into a post opens the right page when a full stop or comma follows it or when it contains parentheses.
- A link in a post whose text is itself a web address or a mention opens one page per press, the one it points at.
- A spoiler in a very long review, post or description stays covered when the text is cut off in the middle of it.
- Liking something or following someone while comments, replies or a list still load no longer leaves them empty or loading forever.
- A new status update appears in the Activity feed right after it is posted.
- Locking the replies under a status update no longer undoes a change made to its text on the website.
- Pressing Reply on another forum comment keeps the text you had already written.
- A forum comment that was posted is no longer reported as failed when only loading the page afterwards fails.
- A second forum comment posted to the same page is shown there.
- The first and last date under a trend chart are no longer cut off.
- The scores beside genres, tags, people and studios in Statistics stay on screen on phones and portrait tablets.
- A list in a row view shows all the columns that fit even when you open it before it has loaded.
- The score and genre charts in Statistics take their full width when your list loads after them.
- On a phone, going back after choosing a section or a forum view no longer undoes the choice.
- Keyboard shortcuts on a stack act on the title its card shows.
- On the phone, the start screen's page dots no longer cover the progress count while Karasu is loading.
- The grey note beside a section title in the search no longer shrinks to one letter under "Show all" on a narrow phone.
- Long button labels no longer run out of their button on a narrow phone.
- With a local list, a title's page counts the time left from your own progress, and offers the next episode only while one is left to watch.
- Characters, their roles and their voice actors stay readable on a title's page in a narrow window.
- Settings no longer run past the edge of the screen on an upright tablet or in a narrow window.
- A title's page uses one column on an upright tablet or in a narrow window when the sidebar leaves too little room for two.
- The calendar, the local library, the command palette and the match dialogs blur explicit covers while that setting is on.
- "Not on my list" on the season page works with a local list and drops a title as soon as you add it, in the search too.
- The calendar shows an episode that airs exactly at midnight on the first day of the week.
- The Overview no longer states 0 manga and 0 chapters while your manga list is loading or could not be loaded.
- Person and studio pages count only the titles they show and say what your content filter hides.
- The search no longer offers genres that your content filter hides.
- Splitting a season says when AniList could not be asked for sequels, instead of saying that there are none.
- Counts show the right number in Filipino, French, Hindi, Portuguese, Russian and six more languages, also when you remove several titles at once.
- About no longer says that the Google Play version came from Flathub or F-Droid.
- On Android, the backup settings no longer offer to open a folder that cannot be opened there.
- Karasu's background notifications on Android show a crow in the status bar instead of a blank disc.
- Background notifications arrive on Android 7 too.
- On Android, the reminder set with Later names the day in Karasu's language instead of the phone's, and so does the year widget with its months.
- When Android System WebView is too old to show Karasu properly, Karasu says so at start and leads you to the update.
- Merging the local list after signing in no longer empties the notes, score, rewatches, volumes, dates or private flag of an entry that is already on AniList.
- Merging the local list after signing in now respects titles you keep only in a custom list, instead of treating them as missing on AniList and overwriting them.
- Episodes counted in the editor opened from a card's menu are saved even when you close it right away, and removing a manga from that menu takes it off your list at once.
- Taking back a tag, a note or a rewatch count in the entry editor is saved too, instead of the first change staying on your list.
- A note, a tag or a rewatch count you are still typing is saved when you close the entry editor with Escape or the back gesture.
- A title removed from the entry editor right after changing its progress stays removed.
- +1 on a title's page while offline shows the new episode count, and pressing it again counts the next episode.
- A title's page you had already opened shows the new count after an Undo, a tracked episode or a change made in your list, and counts on from it.
- Episodes counted one after another on a slow connection are all kept: the answer to an earlier save no longer sets the count back.
- Going back from a dialog opened out of the long-press menu, such as Edit or Remove, now closes only the dialog and keeps you on the page behind it.
- Going back out of a submenu in the long-press menu, or while a merge or a restore is running, no longer changes the page behind it on the next press.
- Going back from a page you opened out of a menu or dialog, such as More on the phone, now takes one press instead of two.
- Clicking on while a title closes back into its cover no longer leaves that cover lying over the page.
- An activity with more than 50 replies has a Load more button for the rest.
- Forum threads, activities, people and notifications no longer appear twice after Load more.
- The activity feed still offers Load more when the content filter hides everything on a page.
- A profile's Lists tab shows titles that are only in custom lists, and its affinity matches the Compare tab.
- An edited or deleted review, or a vote on one, shows in the search and on profiles too.
- The review, forum thread and bio editors ask before they discard what you wrote.
- An edit still on its way while you switch accounts stays with the account you made it in.
- Refreshing your profile no longer brings back an account you have just signed out of.
- Signing in again no longer announces every already known sequel at once.
- An episode that is playing while you switch accounts is now checked against the new account's list before anything is saved.
- On Android, widget and notification buttons left from another account no longer change your list.
- Custom list changes, restores, imports and bulk edits stop when you switch accounts while they run.
- The bell no longer shows the previous account's notifications after you sign out or switch accounts.
- Titles you hid from your status lists but keep in a custom list are recognised while they play.
- An episode past the end of the recognised title is no longer written there and no longer sets a finished title back to Watching; Karasu asks you to pick the right one.
- A paused episode in Jellyfin, or in mpv with the direct connection on, no longer counts as watched while a set delay or the wait after an episode gap runs.
- Watching several episodes in a row without a connection records all of them, not only the first.
- When your list changes while something plays, Karasu looks again, so an episode gap can clear and a title you just added is recognised.
- The "session expired" banner lets you start the sign-in again after closing the browser tab, and says why when a sign-in fails.
- When the system's password store is locked, Karasu keeps you signed in with your cached lists and holds your edits until it can be read, instead of showing the welcome screen.
- Turning portable mode off no longer signs you out silently when the saved sign-in cannot be read; Karasu says so and stays portable.
- On Android, you can sign in again when the system no longer hands out the key your saved sign-in was protected with.
- After you change your score format, on AniList or in Settings, your scores show on the new scale right away instead of only after a second sync.
- An AniList setting that was saved is no longer reported as "not saved" when Karasu cannot re-read your account right afterwards.
- After an update, Karasu follows your AniList choice for the spelling of names and your privacy setting without a sync first.
- An edit made offline is no longer lost when the connection breaks off while AniList is answering.
- A change made while your list is being refreshed no longer jumps back, and a removed title no longer returns.
- After a restart the editor shows the category scores you saved last and no longer writes older ones back.
- When a sync is interrupted, the remaining offline edits of the same title are sent later and no longer discarded.
- An offline edit you discard while a sync is running is no longer sent to AniList.
- The bell now also tells you about discarded offline edits when the sync that discarded them did not finish.
- When a file Karasu does not recognise starts, the detection card no longer shows the previous title's countdown under it or saves that title's episode.
- The detection card keeps its countdown, its messages and its buttons when a player was already running at launch or the page is reloaded.
- Correcting a wrong match no longer stores a wrong episode number when Karasu had already counted on into a sequel.
- For manga, the detection card's messages speak of chapters instead of episodes.
- Removing a stored correction in Settings no longer brings back an update you skipped.
- The detection card stops promising an update once you switch off tracking or the automatic update after an episode gap.
- The countdown matches the moment the update really happens in players that report their position, also after a seek.
- Without an AniList account, a corrected title no longer counts down to an update that can only fail.
- A title, character, staff member or studio you add to or remove from your favourites keeps its new heart after a restart, where it could show the old one for up to a day.
- When a damaged database cannot be replaced by a backup at the start, the original file is no longer lost.
- Corrections to library matches that come back with a backup take effect at once, without a new scan.
- Restoring Karasu's own data now also brings back the app language and the title language.
- The MyAnimeList import now keeps the start and finish dates from the file.
- Undo after completing manga in Tidy up also puts their volume counts back.
- On a phone, the buttons in Tidy up no longer cut off the title and date beside them.
- On Android, switching the update channel no longer leaves the old channel's update waiting to be installed.
- Android devices the Nightly has no build for are offered the Stable release on the Nightly channel instead of always reading as up to date.
- Downloading an update on Android no longer breaks off after two minutes on a slow connection.
- When a newer Nightly replaces the update Android was about to download, Karasu fetches the newer one instead of failing again and again.
- Turning on portable mode and taking the current data along now keeps the database already in that folder as a backup.
- Switching portable mode no longer uses one account's sign-in with another account's data.
- On a Linux desktop without a tray icon, closing the window quits Karasu even if hiding to the tray was turned on earlier.
- On Linux, a desktop that is slow to report its accent colour no longer holds up Karasu's window at the start.
- Karasu no longer freezes in rare moments while the tray menu is being updated.
- A title with an ampersand is shown in full in the tray menu.
- On Windows, starting with the system is set for your own account only, so it can be turned off again after Karasu ran as administrator.
- Starting Karasu again on a Wayland desktop brings its window forward when it is behind others.
- On Linux, a media player that has frozen no longer stops detection for every other player.
- An episode left paused in Jellyfin no longer hides what you are watching on your computer.
- On Linux, music is no longer taken for an episode when playerctld is running.
- On Windows, a player you add yourself now also detects the episode that was open when you added it.
- On a device whose web engine no longer gets updates, the +1 button on a cover shows its label again, and coloured tags are readable.
- A title set to rewatching or rereading counts again from its first episode or chapter, in detection and with every +1 button, and going back to an earlier one during the rewatch no longer lowers your progress.
- The Linux AppImage carries a web engine that still gets security fixes. On Ubuntu 22.04, Debian 12 and other older systems it uses the system's own WebKitGTK 4.1, which has to be installed there.
- The .deb and .rpm packages no longer install a tray library that Karasu does not use.
- On GNOME the window no longer gets a little smaller with every start.
- On Android the keyboard no longer covers the field you are typing in or the button below it.
- An action AniList refuses no longer claims that your sign-in has expired.
- Setting a title to rewatching while its first episode is already playing counts that episode.
- A start or finish date typed into the entry editor is saved as you typed it.
- The entry editor starts at zero when you set a finished title to rewatching, as AniList does.
- Right-clicking a title you have just added no longer offers to add it again.
- Deleting a custom list works again, after AniList changed how a list is deleted.
- The entry editor offers your custom lists when you open it from a title's menu, too.
- Catch up lists a running anime you are behind on even while AniList names no date for its next episode.
- Likes, replies and edits show at once on an activity that AniList has merged into another one.

### Added

- While Karasu catches up with AniList, a thin bar along the top of the window fills with each answer and the sidebar's sync line says how far it has got or how long it waits for the request budget; on the phone a row above the bottom bar shows the same.
- The crow lands on the detection window the first time you play something each day, a single feather sinks onto it after that, and feathers fall in the cover's colours when you finish a title. A flock of birds now shows that something is loading, and the crow greets you on the very first start. Reduce motion turns all of it off.
- Letters typed into a search tip in like a quill stroke and glow briefly in the accent colour.
- Press the number beside a heart to see who liked an activity, a reply, a thread or a comment.
- A bell on every activity turns notifications about its replies on or off.
- The cast on a title's page can show the voice actors of another language, and Karasu remembers which one you chose.
- A title's page shows how its average score moved from episode to episode, above the interest over time.
- A title's page has a Friends part with the status, progress and score of the people you follow.
- Your own threads, comments, status updates, replies and reviews can be edited and deleted in Karasu.
- Search can narrow to streaming services, a lowest score, several formats, a tag's strength, the number of episodes or chapters, and titles that are not on your list.
- A franchise now lists its titles in order of release beside the map, with the main story apart from side stories and a mark where to continue.
- The comparison with another profile opens with a suggestion out of what you both plan to watch or read.
- Tidy up, in the list's column, finds finished titles without a score or a date, titles seen to the end but still on Watching, and ones untouched for a year.
- An assistant in Settings restores from a backup, either chosen entries of your list or Karasu's own settings and corrections.
- On Android, the widgets for today's episodes and for continuing a title mark the next episode or chapter with a button, and the notification about a new episode offers Watched and Later. Both can be undone for a moment.
- Clicking a desktop notification brings Karasu forward and opens the title it names.
- On Android 13 and newer, swiping back on the first page shows the home screen behind Karasu before you let go, where the system supports it.
- Related titles that only share a world now say "Same universe" instead of "Other".
- Tags and genres on a title's page can be pressed to find other titles with them, and a tag says what it means.
- The Trends tab of an anime now also shows how many people were watching as each episode aired.
- You can lock the replies under your own activities, and allow them again.
- The search's year filter is now a slider, so you can look for a span such as 1990 to 1999 as well as a single year.
- The search page shows hidden gems, well-rated titles that few people have on their list, and a new filter sets how many users a title may have at most.
- The search page shows the anime and manga that started on today's date in earlier years, as a line of years.
- A title's page lists what others recommend to someone who liked it, with format, year, score and votes, and you can vote there.
- A title's page has a Forum part that lists its threads by episode or chapter, with those you have not reached yet folded away.
- You can start a forum thread from a title's page, with the title already filled in.
- The list can also be sorted by when you added, started or finished a title, by the community score and by length. The sort menu is split into your entry and the title.
- The page of a person, character or studio can show only the titles on your list.
- A genre, tag, score, format, year or country in your statistics opens the titles behind it, and people and studios open narrowed to your list.
- The search page shows which titles several of your friends are on right now, and "Show all" ranks them with everyone's progress.
- The search has a part for reviews, newest or most helpful, and a profile shows the reviews its owner wrote.
- You can pick your AniList time zone by name, and summer time is then handled for you.
- The bell shows the note someone wrote with their follow request.

### Security

- An oversized answer from a server is now refused while it loads instead of filling the memory.

### Removed

- The button that locked the replies under your own activity. AniList allows that to its moderators only, so it never worked.

## 1.85.0 - 2026-12-04

The fifth Stable release since 1.0.0 brings what the Nightly gained in the
three weeks after 1.82.0. You can ask to follow a private profile and answer
the requests sent to you, Karasu can start with the system straight into the
tray, and the cards of the list grid line up in every row, with each tag
filled in its colour.

On Android, AniList links open in Karasu without asking, going back to a list
lands exactly where you left it, and the build is brought up to date so the
F-Droid version can follow again. Three libraries are updated past published
flaws.

### Added

- Follow requests: ask to follow a private profile, see when a request is accepted, and accept or decline the ones sent to you from your profile.
- Karasu can start with the system straight into the tray without opening its window: turn on Start in the tray in Settings → Desktop ([#121](https://github.com/Suzora/Karasu/issues/121)).

### Changed

- Cards in the list grid line up in every row, whatever their title's length or tags, and a tag's colour now fills its chip so tags are easy to tell apart ([#126](https://github.com/Suzora/Karasu/issues/126)).

### Fixed

- The Android build works on F-Droid's build server again, so the F-Droid version can be updated past 1.68.0 ([#128](https://github.com/Suzora/Karasu/issues/128)).
- On Android, AniList links and links from the widgets open in Karasu directly instead of asking which part of Karasu should open them.
- On a phone, going back to a list returns it to the exact place you left instead of a little further down.

### Security

- On Linux, a library the media-session connection uses is updated past a published soundness flaw.
- A URL library is updated past a published flaw where a crafted address could crash a program asking for its origin (RUSTSEC-2026-0592); Karasu never asks for it.
- A cookie library Tauri uses is updated past a published flaw in its encrypted cookies after a process fork; Karasu uses neither.

## 1.82.0 - 2026-11-14

The fourth Stable release since 1.0.0 brings everything the Nightly gained in
the three weeks after 1.68.0. Karasu speaks 38 more languages, and your lists
gain new ways to stay in order: tags have colours and filter several at once,
a status tab can be grouped into folding sections, and entries can be stacked
by hand under one cover.

Beyond that: a title's trailer plays right in its page, the Overview greets
you with a new line and a new banner on every visit, and Discord names what
you watch and follows pauses and seeks. The Android widgets are rebuilt with
covers, statistics and settings of their own. On Linux there is a hardware
acceleration switch, and KDE Plasma under Wayland got several fixes. Karasu
is now published by Suzora, and About says so.

### Added

- Karasu speaks 38 more languages besides English and German, machine-translated, from French and Polish to Japanese, Chinese and Hindi; pick one in Settings → Appearance → Language.
- The tag filter takes several tags at once and shows entries that carry any of them ([#110](https://github.com/Suzora/Karasu/issues/110)).
- Tags can have a colour, one of eight or any you pick, chosen in Settings → Appearance under Tags, and show it wherever they appear ([#110](https://github.com/Suzora/Karasu/issues/110)).
- A status tab can be grouped by tag or by custom list into sections you can fold, with a bar that jumps between them; grouping has its own button and a "Group by" entry in the list's right-click menu ([#110](https://github.com/Suzora/Karasu/issues/110)).
- Entries of one list can be stacked by hand (Select → Stack); a stack shows as one cover in the grid, opens as a sheet with its members, and can be dragged into order and renamed ([#110](https://github.com/Suzora/Karasu/issues/110)).
- A title's trailer plays right in its detail page, behind its preview image, with a link to open it on YouTube beside it.
- The Overview greets you with a different line on every visit, from a catalogue of six hundred that knows the time, the day and your lists.
- Discord names the title you watch, links its cover and title to AniList and the crow to your profile, and can stay empty while nothing plays ([#100](https://github.com/Suzora/Karasu/issues/100)).
- Spoilers show their label, such as "Ending Spoiler", spoilers inside spoilers open as on AniList, and the composer can add a spoiler with a label.
- Activity feeds show who supports AniList, as the website does.
- On Windows, a video player Karasu does not know can be added in Settings by picking its open window, so its episodes are tracked like those of mpv or VLC.
- The Android home-screen widgets show covers and progress, three new widgets show your statistics, and every widget has its own settings for what it shows, its accent and its opacity.
- On Linux, Settings → Desktop has a hardware acceleration switch that draws with the graphics card and brings the page transitions back; it is off by default and applies at the next start.

### Changed

- The Overview's banner shows a different one of the season's ten most popular titles on every visit, and a click anywhere on it opens the title it shows; the search and the timeline keep their own.
- The Overview no longer draws its own week timetable beside the calendar's; "Coming up" now lists the next episodes from today on and links to the full calendar.
- The Overview's "Playing now" card shows the cover as a band behind its heading, is no longer cut off, and its progress matches the list.
- The Wrapped poster's name, figure labels and section headings are written in normal case instead of spaced capitals, like the rest of the app.
- A narrow list toolbar keeps room for the search ([#110](https://github.com/Suzora/Karasu/issues/110)).
- The diagnostics report reads as plain headings and lists instead of tables, in the app as well as in an issue.
- About names Suzora, who makes Karasu.

### Fixed

- A change made without a connection no longer overwrites a newer change to the same entry made on another device or on AniList in the meantime; Karasu tells you when it left one unsent.
- Discord's timer now follows mpv and Jellyfin: it stops while you pause, showing where you are, and jumps with a seek ([#101](https://github.com/Suzora/Karasu/issues/101)).
- Discord's timer no longer jumps back to zero every few seconds for a player that names no episode.
- On KDE Plasma under Wayland, the global shortcut now brings an open Karasu window to the front instead of doing nothing.
- On KDE Plasma, an episode playing in the browser is no longer read with the page's web address in front of the series name, so it can be matched to your list.
- On Linux, music players whose system name starts with a domain (such as Amberol, or the Tidal clients SONE, TIDAL Hi-Fi and High Tide) are no longer mistaken for something to track.
- A Jellyfin server that reports an unusual time zone in its session data no longer stops tracking.
- Looking around without an AniList account no longer sends list requests that fail and use up the request budget.
- The cover grid no longer overlaps its rows after the window changes size.
- On a wide window, the facts beside a title's cover (status, format, season and the rest) no longer break mid-word into narrow columns.
- An open genre or tag filter on the search page now stays inside the filter column instead of pushing it sideways, and the "Appears in" covers on a character or staff page are the same size as the covers above them.
- The Wrapped poster no longer draws a dark disc hanging off its corner; the crow leads the wordmark in the footer instead.
- The local library, the search filters and a sync of waiting edits now say when something could not be loaded or sent, where they used to look empty or stay silent.
- A library rescan that fails now says so, the back gesture closes the season picker instead of leaving the page, and the Overview's page dots respect Reduce motion.
- The entry editor opened from a right-click or a long press fades out like every other dialog, and an update download that stalls now gives up instead of waiting forever.

### Security

- The bundled SQLite is updated to 3.54.1, which fixes a flaw where a crafted database and write-ahead log could return stale memory.
- Images in profiles, posts and comments can no longer make Karasu send a request to your own network through a host name that resolves there.
- Changing the Jellyfin address to one that answers as a different server is refused while you are signed in, since your sign-in would otherwise be sent there.
- Playback history that an early version of Karasu recorded is deleted from the database.
- Signing in no longer leaves the address that carries your AniList sign-in in the browser's history, and Android's backup leaves your sign-in and the log on the device.

## 1.68.0 - 2026-10-25

The third Stable release since 1.0.0 brings everything the Nightly gained in
the two weeks after 1.44.0. Karasu has a new look: it is calmer, with rounder
corners and no hairlines. Every page now stands on a column of its own, which
keeps its sections and filters beside the content. The Overview is rebuilt
around your lists and this week, and title pages, lists, the season page,
the calendar, statistics and search are rearranged around the same column.

Beyond the look: there are new statistics cards, and a Catch up row for
airing anime you are behind on. Search browses AniList's sections before you
type, voice actors, characters and studios list everything by year, and your
own profile is one click away in the titlebar. Karasu now shows what changed
after an update, and its diagnostics report says far more when something
goes wrong. AniList's October changes are covered too: the weighted score,
the new adult options, mutual follows and removing a follower.

### Added

- The Overview has a Catch up section for airing anime you are behind on: each shows how many episodes have aired since your progress and which one is next, with +1, and leaves once you have caught up ([#79](https://github.com/Suzora/Karasu/issues/79)).
- Statistics show more: every title you scored against the community's mean as one chart, where you are harsher or kinder per genre and what you finish per genre, how your genres shifted over the years, the weekdays and months you are active, how fast you finish each format, where your watch time went, and your rewatches. The radar, the tag map and the separate formats card went, since other cards already show those figures.
- A voice actor's page lists every role AniList knows, grouped by the year the title started, newest first and undated titles at the top, 25 at a time with Load more ([#81](https://github.com/Suzora/Karasu/issues/81)). A character's page lists its appearances the same way, and a studio's page its productions, marking the ones it was the main studio of.
- Search shows AniList's browse sections while nothing is typed, each with Show all: for anime what is trending, popular this season and next, all-time popular and the top 100; for manga trending, all-time popular, popular manhwa and the top 100; for characters and staff today's birthdays and the most favourited. They replace the four quick lenses, three of which had shown nothing.
- Your avatar and name in the titlebar open your profile from every screen; the phone's More menu starts with your profile, and the command palette offers "My profile".
- Profiles show their mutual follows in a tab of their own, and you can remove someone from your followers on your own profile.
- The AniList account settings offer AniList's three new adult options (search, quick search, others' activities).
- After an update, Karasu shows once what changed (on a Nightly only the lines you have not seen yet), and the Changelog button under About opens it any time.

### Changed

- Karasu has a calmer look: surfaces without hairlines or frames, labels in normal case instead of capitals, the current page marked by a pill, and rounder corners. High contrast outlines every surface and card instead.
- Every page with sections or filters keeps them in a column beside the content, with the same width, the same title and the page's one action beside it; on the phone they open from a field above the content. The anime and manga lists show their statuses there with your custom lists beneath, and Search, Statistics, Activity, the forum, notifications, the local library, profiles, Settings and Wrapped keep theirs there too.
- The season page lets you pick the year and season from its column, filter by format or hide what is already on your list, and shows each title as a card with its genres and a countdown to the next episode.
- The calendar's week now starts today, and its week, tiles and agenda views show each episode on a card with its cover.
- The Overview is rebuilt: a greeting with search and the next 48 hours over the season's art, your lists as shelves, one row to continue watching and reading, this week as a timetable, and a column with what is playing, your statistics, your own activity and today's birthdays. On the phone, the statistics and your activity are one swipe to the right, each page scrolls on its own, and your activity shows five entries at a time with Load more.
- A title's page is rearranged. On the desktop, a column beside the content keeps the cover, your progress and the facts in view. On the phone, the cover and title sit in a tall banner, followed by your progress.
- Covers are the same size on every screen, set by Covers per row, titles sit under their covers again, and progress under every cover looks the same.
- Activity lets you switch between the people you follow, everyone and your own posts, and filter by status updates, anime or manga entries.
- The episode button reads "+1" so it can't be mistaken for adding a title, the AniList average no longer looks like your own score and follows AniList's new weighted score, staff roles and languages appear in your language, and pages load with placeholders instead of a spinner.
- The forum no longer lists AniList's retired Misc category.
- The diagnostics report starts with a summary of this run's problems, the AniList budget, the sync queue and what detection is doing. It folds the details into sections, and keeps every warning and error even with verbose logging on.

### Fixed

- On Android, the first start after installing no longer closes Karasu a moment after it opens, and an internal error in any action now shows as an error instead of closing the app.
- On the phone, a tap anywhere on the season page no longer opens one title's entry editor.
- The season page lists every title of the season again, including the movies, TV shorts and OVAs below the 50 most popular ([#76](https://github.com/Suzora/Karasu/issues/76)).
- A title you removed while offline drops out of Karasu's copy of your list once the removal reaches AniList, so the list no longer brings it back and tracking no longer re-adds it.
- The Year filter in Search finds manga by the year they started, where it found none before.
- On the phone, the statistics' Years tab no longer scrolls sideways, and the Wrapped poster shows straight away and keeps its colours in the light theme.

### Security

- The certificate checks no longer accept the emSign intermediates whose private keys became public (RUSTSEC-2026-0381, -0382, -0383), the TLS library is updated, and an unused archive library is no longer included.

## 1.44.0 - 2026-10-12

The second Stable release since 1.0.0, and what the Nightly gained in the
nine days after 1.32.0: titles in the language you choose everywhere Karasu
writes one, notifications that say what they are about, a Compare tab on
other users' profiles, custom lists you can manage from Settings, one compact
dialog for editing an entry, a sync panel that says what Karasu is doing and
what it will do next, and Back that returns you to where you were. Karasu
starts lighter, reads more clearly at 12 px, works with a keyboard and a
screen reader throughout, and on Linux no longer freezes on a file dialog or
a sidebar click.

Around the app: the website is one short page with the downloads, a gallery
of real captures and what changed lately, and Karasu now builds as a Flatpak
from source for Flathub.

### Added

- Settings → Appearance has a title language - English, Romaji or the original - for every title Karasu shows, notifications, the tray, the Android widgets and the Discord status included ([#50](https://github.com/Suzora/Karasu/issues/50), [#51](https://github.com/Suzora/Karasu/issues/51)).
- Notifications about an activity or a forum comment say which one: the list entry with its cover, the post or the comment, with spoilers hidden and nothing past your content filter. The system notification names the newest one (who did what, never what anyone wrote) instead of only counting them.
- Mute new-episode notifications for a single show from its context menu; Settings lists the muted shows.
- A Compare tab on other users' profiles shows how much your scores agree, where you disagree most and what they rated that you have not seen.
- Custom lists can be created, renamed and deleted in Settings, with every entry's membership checked and put back after the change.
- The sync panel says in plain words what Karasu is doing right now, what it just asked AniList and which checks come next, with the request budget as a bar and a countdown while AniList holds requests back.
- Back from a title returns you to the list, search, season, calendar, library or forum as you left it: the same filters, the same entry, the same scroll position.
- On a Wayland desktop the global hotkey goes through the desktop's own shortcut portal (GNOME 48+, KDE Plasma, Hyprland), with its status shown in Settings.
- Browser detection recognises Bilibili, and shows Disney+ and Prime Video titles as playing (series only, no episode updates).
- A chapter in any browser tab is recognised for a manga you are reading, and always asks before it updates ([#56](https://github.com/Suzora/Karasu/issues/56)).

### Changed

- Editing an entry from a list, a card, the franchise view or the right-click menu opens one compact dialog that saves every change as you make it, with Undo, instead of a form with a Save button.
- A title without an AniList banner shows its prequel's (or another relative's) banner, or its cover's colour, instead of a blurred cover.
- Right-clicking a title shows only what you can do with that title; Back, Reload and the other page commands are a right-click on the page.
- On season and search cards, a title on your list shows a small status dot instead of a check that looked like a button.
- The +1, complete and Play buttons on every row are quiet until you point at them, and Rewatching is teal instead of a second green.
- Places that need an AniList account stay in the sidebar, greyed out, and say what they need when you point at them.
- On the desktop, search filters fold behind one Filter button, the forum picks its category from one field, and the formatting toolbar of a post or a review appears once you start writing.
- Hints, timestamps and the lines under titles are set at 12 instead of 10 px, and numbers, scores, dates and durations read the way your language writes them.
- Keyboard and screen reader: every control has a name, buttons that open another page are one Tab stop, focus lands on the new page and stays in the palette, the bell and the sync panel speak their counts, and small controls have finger-sized targets on touch screens.
- Statistics name formats as "Film" and "Special", colour a status breakdown in the status colours, and keep chart labels readable at any size.
- A failed load says what went wrong and offers Retry, and a rate limit says how long the wait is instead of looking like a missing title.
- When Karasu will ask before updating, the now-playing card counts down to asking instead of promising an update.
- Adult art is veiled the same way everywhere while the blur is on; the related titles, the franchise graph, the random pick and the activity feed showed it unblurred.
- Android's status and navigation bars follow the light and high-contrast themes.
- Karasu starts with less to load: the app's code arrives in a few larger pieces, the detail, search and season pages load after the first paint, and the animation library is gone, about 100 KiB less in all. The Windows program is about 3 MB smaller.
- A store build (Flathub, F-Droid) leaves updates to the store.
- Manga detection names only official readers; Netflix is no longer claimed, since its tab never names the episode.

### Fixed

- On Linux, choosing the library folder, saving the Wrapped poster, exporting (calendar, backups, diagnostics) and importing no longer freeze the window ([#62](https://github.com/Suzora/Karasu/issues/62), [#68](https://github.com/Suzora/Karasu/issues/68)).
- On Linux, clicking a sidebar link no longer freezes or closes the window; page changes there switch without the cross-fade ([#54](https://github.com/Suzora/Karasu/issues/54), [#55](https://github.com/Suzora/Karasu/issues/55)).
- A detail page no longer scrolls sideways on a phone or jumps when it finishes loading, and its community chart no longer runs its counts together in a narrow window.
- On Android, the Search page's scope chips and Wrapped's export options no longer show scrollbars and a white corner square ([#48](https://github.com/Suzora/Karasu/issues/48)).
- On Android, the background-notification settings offer the battery exemption themselves instead of pointing at a Jellyfin row that only exists with a server connected ([#52](https://github.com/Suzora/Karasu/issues/52)).
- A custom-list membership you just saved no longer snaps back when the list screen is reopened soon after.
- A bulk edit on the manga list no longer reverts on screen until the next sync.
- The "how much you agree" line on another user's Lists tab no longer disappears on the phone after a while.
- Opening a title from a cover moves the cover into the detail page again instead of only fading.
- In list selection, a row's checkbox toggles once; the calendar no longer marks an upcoming episode with the same check as a watched one.
- Settings fields keep what you type and save once you leave them, instead of on every keystroke.
- The sidebar no longer says "synced" while AniList is holding requests back or cannot be reached.
- The titlebar names the player (mpv) instead of its file, Side Story is translated in German, and the last row of a list can scroll clear of the detection window.

## 1.32.0 - 2026-10-03

The first Stable release since 1.0.0, and everything the Nightly gained in the
four weeks between: a new way to act on any title (long press, right-click,
pull to sync), a floating now-playing window, an Android app that updates
itself and keeps Jellyfin tracking alive with the screen off, Jellyfin servers
found by name, a cache that makes a restart cost almost no requests, `.deb`
and `.rpm` packages beside the AppImage, a contrast setting and the second
version of Karasu's look across the app and the website.

Two things change around the app rather than in it. **Karasu is now licensed
under AGPL-3.0-or-later**; releases up to 1.30.x stay under MIT. And the
project has moved to **github.com/Suzora/Karasu** and
**suzora.github.io/Karasu**. The old repository address forwards, so an
installed 1.0.0 still finds this update; the old website address does not.

**On Android, 1.0.0 cannot update itself**: install this APK once by hand
(your data stays, the signing key is the same). From here on the app fetches
its own updates.

### Added

- Long-press a title on a touch screen, or right-click it with a mouse, for everything that can be done with it; the right-click menu finds entries as you type and stays on screen at any edge.
- Pull a screen down on the phone to sync; Android drops the separate sync row, and the list header no longer shows a reload button there.
- Swiping up from the phone's bottom bar opens the command palette, which opens on what you used lately beside the main shortcuts.
- The now-playing card is a small floating window over every screen, expanded or compact, with the cover, season and episode, the episode's name and the AniList details; its update, skip and fix-match buttons sit in its header, and on desktop it can be dragged anywhere and resized, and remembers both.
- Android downloads a new version by itself over Wi-Fi and installs it from About, the bell, or once at start; the update channel can be chosen there too.
- On Android, Jellyfin tracking can keep running with the screen off - a switch under Detection → Jellyfin starts a quiet permanent notification that stops Android from freezing the app, a button excludes Karasu from battery optimisation (which also keeps the notification check on schedule), and the tracking settings are no longer greyed out there.
- Settings → Detection → Jellyfin can find the servers on your network by name, and signing in checks the address is a Jellyfin server before your password is sent.
- Jellyfin settings take an optional external address for when the server is not reachable at the first one - Karasu switches over by itself, checks it is the same server before sending anything, and Test connection says which address answered.
- The bell has a titlebar glance at the newest three, a notifications page with a filter for Karasu's own and AniList's, and a sheet of its own on the phone.
- A formatting toolbar in every place you write on AniList - activities, replies, threads, comments, reviews and your bio - with shortcuts for bold, italic, strikethrough and spoiler.
- An "Interface size" setting under Appearance zooms the whole window (75-200 %), for 4K displays and TVs across the room; Ctrl+plus, Ctrl+minus and Ctrl+0 change it like in a browser, and the size sticks.
- A contrast setting under Appearance: System, Standard or High, where High lifts text, the accent and every border to at least 7:1 in both themes.
- Appearance can follow the system's accent colour on Windows, GNOME/KDE and Android 12+, with your own colour kept for when you switch back.
- The calendar has three views (week grid, tiles, agenda) and never scrolls sideways; "My shows" keeps the episodes that already aired, dimmed; a Density setting under Appearance sizes the calendar, the local library and the digests.
- A third, text-only list view beside the gallery and thumbnails, and all three views on the phone, laid out for its width.
- On the phone, swipe left or right on the anime and manga lists to move between the status tabs.
- Setting a title to Completed fills in the final episode or chapter (and the volume count for manga) wherever the status changes.
- Adding a title from its page uses your default status in one press, the chevron or a resting mouse offers the others, and a status colour too faint for the current theme is flagged in Appearance.
- On Android, a long press and an armed pull-to-sync give a short haptic tick, and a title can be shared to another app from its menu or its page.
- Linux releases ship a .deb and an .rpm beside the AppImage; the AppImage remains the one that updates itself.
- The window opens where and how large it was last closed.
- The sync panel and the diagnostics report show AniList requests per source since the app started.
- Detail, seasonal, franchise and similar pages are cached on disk with a per-page lifetime, so reopening one after a restart usually costs no request.

### Changed

- A calmer, sharper look across the app and the website: neutral hairlines, tighter corners, headings and labels in the Karasu typeface, and sheets and dialogs that arrive on a soft spring.
- Menus, sheets and panels share one row style with 44 px touch targets on the phone, every dialog shares one frame with its buttons in reach on short windows, and every search field, form field and choice looks and clears the same way.
- Chips and counts share one look: outlined labels and one badge shape; the status button, the +1 buttons, main buttons and chosen chips carry their colour as a tint instead of a solid fill.
- Every control shows the same focus ring when reached by keyboard, controls sink slightly while pressed, and small buttons are easier to tap on a touch screen.
- View switches slide to the chosen option and follow the arrow keys; statistics sections use the list's tab strip; expandable sections open and close with a short animation instead of jumping, and quick loads no longer flash a skeleton.
- Bottom sheets on the phone can be swiped away and sit above the bottom bar; receipts can be flicked away, stay put while hovered or focused, and give an Undo seven seconds.
- The anime and manga list header is rebuilt: single-row status tabs in their status colours, and one toolbar with search, sort, filter and preset panels, removable filter chips, and a More menu on the phone.
- The detail page edits your entry from the status button and shows how everyone else scored the title; on the phone it puts every fact below the cover.
- The overview shows your figures under the banner, one row of what you are watching and reading, and this week beside airing soon; its four figures take less height and stay centred on the phone.
- Banners on title pages, profiles and the season hero are shown whole with a blurred fill instead of cropped, blend into their surroundings, and take less room on the phone; the season hero is swiped instead of stepped with arrows, and it counts aired episodes for a running show.
- The calendar steps weeks from a bar of its own and shows a quiet stretch of days as one line; on a phone that bar holds only the arrows and the range.
- Settings has one Account pane for Karasu and AniList, groups Appearance into three cards with previews of each theme, and lists on a phone what each pane holds; on a phone, settings with a field or a menu stack the control under its description, and the Jellyfin card starts with the connection.
- On a phone, a profile shows the whole name with Follow across the width, the forum's categories are one menu instead of rows of chips, and the formatting bar keeps to one row with a More menu for the rest.
- The collapsed sidebar names its icons in tooltips, and its avatar is round again.
- Settings switches keep a readable thumb on pale accents and show their edge in high contrast.
- Your list is read from the local copy for fifteen minutes after a fetch and refreshed quietly in the background after that; "Sync now" still fetches at once.
- Karasu waits for the next episode's airing time instead of polling AniList every twenty minutes for new episodes.
- The Wrapped page is built from the list Karasu already holds, and saving from a title's page no longer reloads it.
- Every sync surface shares one lock, so a sync started elsewhere shows as running.
- The Android battery hint says which vendor setting keeps tracking alive with the screen off (nubia/ZTE: "Runs in background" → "Allowed").
- The Linux AppImage runs natively on Wayland in a Wayland session, like the .deb and the .rpm; GDK_BACKEND=x11 runs it through XWayland as before.

### Fixed

- With Karasu on both the PC and the phone watching the same Jellyfin account, an episode reaches AniList once - the desktop goes first, the phone waits three minutes and checks, and every instance asks AniList for the current progress before it writes.
- Find servers reaches the Jellyfin server on a PC with a virtual network switch (Hyper-V, VirtualBox).
- The Linux AppImage no longer opens a black window or crashes shortly after opening on Fedora 44, Ubuntu 26.04 and other systems with Mesa 26, and it starts under firejail --appimage and anywhere else it is mounted as root.
- Karasu exits cleanly when Windows ends the session instead of logging a crash.
- Pinning an activity no longer signs you out; a refusal shows AniList's reason, and the pin control is only offered on accounts that can pin.
- Spoilers that wrap several paragraphs, lists or images hide as one block, and comment previews no longer reveal spoiler text.
- Images in bios and forum posts that showed as a link now render - linked badges, <img> tags, URLs with parentheses, and hosts that mislabel the file - and each is fetched once.
- Bios and posts render as anilist.co does where they did not - a favicon-style ICO image loads inline, every HTML entity a browser knows is decoded, a heading written as #Title without the space is a heading, ~~~centred~~~ text inside a heading keeps its spoiler, <hr> draws a rule, and a one-line centred row starting with a dash is no longer a bulleted list.
- A link with a target Karasu refuses (javascript:, data:, AniList's layout blob) shows in the accent colour like on anilist.co, instead of as plain text.
- New-episode and sequel checks keep working through an AniList outage that refuses anonymous requests, by signing them with your account while you are signed in.
- Restarting Karasu right after it spent its AniList budget no longer fires a burst of requests into the limit, and the twice-daily sequel check spreads its requests out.
- A release name that carries the episode's title after its number parses the number, and Jellyfin's episode name reaches the now-playing card.
- The now-playing ring no longer restarts on a card mounted mid-session.
- An AniList profile link that carries the user's id, as the Statistics header's does, opens the profile in-app instead of "No such user".
- Reading notifications one by one clears the bell's badge, "Mark all read" is always available, notification links need one back press, and opening the bell over the notifications page no longer reloads it or clears its unread marks.
- A pull-to-sync gesture arms when two touch events arrive in the same frame, one left mid-way by a navigation no longer leaves its hint on the next screen, and a long press no longer selects the action sheet's title.
- A pinch on Android no longer zooms the whole screen; the interface size under Appearance is the one zoom.
- F5, Ctrl+F and Ctrl+P no longer reach the browser engine under the app on desktop; copying works the same on Linux as on Windows.
- The command palette's result groups are announced as groups, and its input has a name.
- The sidebar collapses to icons on a short window instead of pushing its lower entries out of view, and collapsing it from the keyboard keeps the focus on the toggle.
- Panning the franchise view on Android no longer triggers a sync, the view opens centred on the title it was opened from, it no longer scrolls sideways on a phone, and its legend names every status.
- A saved preset remembers the custom list it was filtered to.
- Episode, chapter, volume and rewatch fields no longer keep a 0 you cannot delete, and an emptied field saves as 0.
- Text in the phone's More sheet, the bell, the filter menus and the calendar uses its intended colour instead of inheriting the one above it.
- The status editor and the list's panels stay inside a short window instead of running off its bottom.
- High contrast marks the focused text field, and Escape in a dialog's search empties it before closing anything.
- The floating detection window is readable in the light theme again, and the shell's banners animate in and out.
- Grid covers show the keyboard focus ring again, keep the complete button when it fits, never clip a quick action - in the lists, search and the season pages - and the selection box no longer draws a second focus ring; the list view's score header is no longer cut off in German.
- The score label over the chosen bar, the overview's banner, the score badges, the 18+ badge, the complete button and the reveal label stay readable in the light theme and in high contrast, and the tag field shows keyboard focus.
- In high contrast and Windows' contrast themes the chosen status and chip stand out by more than colour, and a tapped +1 no longer stays highlighted on a phone.
- The overview no longer jumps while it loads, keeps airing soon full width on a quiet week, and shows the keyboard ring on its panel rows.
- The search page no longer starts its second row of chips with a stray divider.
- A second press on the calendar's next-week arrow no longer jumps back to this week, and the week grid no longer flickers near its width threshold.
- Settings cards are announced one level below their group, the phone's pane list names what the Android account and advanced panes really hold, and the chosen theme stays marked in Windows high contrast.
- On a phone no settings control runs past its card, buttons keep their label on one line, and the log, media-session and manual-token sections fold open smoothly and tell a screen reader whether they are open.
- The Jellyfin card no longer keeps an old error on screen after a later action succeeds, and on a narrow phone the "desktop only" label no longer covers a card's title.
- A profile's tabs show that more lie past the edge and take the arrow keys, and on a phone the formatting More menu returns the focus where it came from and closes when the window widens.
- Statistics shows every status in full beside the ring, the series-length labels are no longer cut off, "1 episode" reads in the singular, and on a narrow phone the page no longer scrolls sideways.
- Character and staff pages show roles and genders in your language, and the local library's title matches the other pages.
- The Android widgets' title shows Karasu's accent and their footer is readable against the widget.
- The colour picker's hex field and the log's level column are monospace again, and the About wordmark has its wide spacing back.
- Adding a title from its page keeps keyboard focus, closing the status choice before an add lands keeps it on the button, a hover-opened status choice no longer opens on its own after another panel closes, and a status colour picked to match an old default survives a restart.
- Settings describe the editor's instant save, the Detection pane and the density setting as they now behave.

### Removed

- The franchise graph no longer folds its branches.

## 1.0.0 - 2026-09-05

Karasu 1.0.0 is the first tagged release: a desktop and Android tracker built
exclusively for AniList, in the spirit of Taiga. It watches what you play or
read - the system's media sessions on Windows and Linux, player and browser
windows on Windows, and a Jellyfin server anywhere - parses the release name,
matches it against your list and scrobbles the progress, asking first when it
is not sure. Around that sit the list itself with offline editing and a sync
queue, a local library scanner that knows which episode you have on disk,
statistics and a year-in-review poster, AniList's forum and activity feed,
and on Android four home-screen widgets and background notifications that
run with the app closed.

This release also opens the **Stable** update channel: new installs follow it
by default, and the per-commit build lives on as **Nightly** for anyone who
wants to stay on the edge. Everything below is what changed on the way here,
grouped by what it means for you rather than by commit; the full record is
the commit log.


### Fixed

- **Account-free mode no longer wipes an entry when you edit one field of it.**
  Every quick control - `+1`, the status dropdown, the score select, the bulk
  bar, the detail editor - sends only the field you changed, and the local list
  was filling in the rest with defaults: a `+1` reset the status to Planning and
  zeroed the score, repeat count, volume count, notes and tags. Absent now means
  "leave it alone" for every field, as it always has for AniList.
- **The sign-in merge no longer deletes local rows it never pushed.** A local
  entry that agreed with AniList on status, progress and score was cleared
  without being sent - so notes, tags, rewatch count, volume count, privacy and
  both dates that existed only locally were lost, and the merge reported
  success. It now pushes whatever the AniList row is missing before clearing,
  and never overwrites a value AniList already has.
- **A library scan can no longer wipe the index because the drive was offline.**
  An unreachable folder produced zero files, and zero files were written down as
  the truth across all three library tables - reported as a successful scan, and
  surviving a restart. The folder is checked before anything is replaced, and
  finding nothing where something was indexed before keeps the index and says so.
- **Queued offline edits can no longer land on a different account.** Signing out
  left them in the database with no record of who made them, so the next account
  to sign in drained them onto its own list. Each queued edit is now stamped with
  the account that made it and is only ever replayed for that account - so
  signing back in still syncs what you were waiting on, and nobody else's client
  ever sees it.
- **The JSON backup carries every list field again.** It dropped advanced
  scores, custom-list membership and hidden-from-status-lists - the three that
  AniList writes wholesale with no undo, and so the three a backup is most
  needed for.
- **Undo is no longer offered for a save it cannot reverse.** It covered six
  fields and silently skipped the rest; it now reverses dates, privacy and
  hidden-from-status-lists too, and declines outright when a save touched custom
  lists or advanced scores.
- **The score rescale reads the list as it is now**, not as it was when you
  opened Settings - it could claim there was no list at all, and otherwise
  planned real score writes from a stale snapshot.
- A daily backup that was truncated (a full disk, a process killed mid-write) is
  checked and rewritten instead of occupying a retained slot unusably.
- **Clicking the tag box no longer deletes a tag.** A `<label>` around the tag
  editor made the first chip's remove button its target, so clicking the caption,
  the box's padding, or another chip's text removed the first tag silently.
- **The list view's keyboard shortcuts no longer fire against the wrong entry.**
  After one arrow press, Enter/Space/e/c/s acted on the highlighted row whatever
  else had focus - Space on a focused button wrote a `+1` to your real list for a
  title you weren't looking at, and cancelled the button you actually pressed.
- Ctrl+K no longer opens the command palette behind an open editor and discards
  what you were typing; the season picker no longer lets `/` and Ctrl+1/2/3 fire
  underneath it.
- **The Stable update channel no longer claims you are up to date.** No stable
  release has ever been published, so its manifest 404s - and a manual check
  answered that with a green tick. It now says the channel has no release yet.
- An update check that fails no longer burns the once-a-day throttle, and the
  request has a timeout like every other one in the app.
- Switching update channel clears the download held for the old one, instead of
  offering to install a build the new channel does not have.
- On Linux, an update is only offered to a running AppImage. A self-built binary
  was offered one whose install would have overwritten the user's own build.
- **Settings that failed to save no longer look saved.** The content filter and
  every detection toggle were fire-and-forget: the switch moved, the write was
  dropped, and the choice quietly did not survive a restart. They put the
  control back and say what went wrong.
- The bell no longer answers a failed read with "You're all caught up."
- The media-session diagnostic distinguishes "no player is reporting anything"
  from "the system service could not be reached" - on Linux the second means
  detection is down, and it used to send you to debug your player.
- Turning airing notifications off no longer arms them: re-enabling months later
  used to replay every episode that had aired in between.
- A title hidden by the content filter can no longer surface in an on-hold
  reminder.
- **"No such user" is no longer what a dropped connection looks like.** Profiles,
  threads and character/staff pages rendered every failure as "this does not
  exist" - a definite claim about someone else's account, made because the
  network was down. A real not-found still reads as one; everything else says
  what failed and offers a retry.
- Relative timestamps ("3m", "5h", "2d") are translated. They were hardcoded
  English sitting directly beside a translated "now"; German now reads 3 Min. /
  3 h / 3 T.
- The franchise graph's status legend uses the right vocabulary - it said
  "Watching" over a manga graph whose own cards said "Reading".
- Jellyfin's sign-in errors are translated. "Wrong username or password" was
  composed in Rust and printed verbatim, so a German UI showed it in English.
- **Five things that were reading or writing the wrong cache entry.** The
  sidebar's Anime and Manga counts were blank for the whole of account-free mode
  and the franchise rail could not see a local entry (both keyed on `undefined`
  where every other screen keys on `0`); the favourite heart on a character,
  staff or studio page patched a *media* entry keyed by a character id and never
  moved; liking a thread updated nothing on screen; and the thread author's
  avatar was always missing, because the query asked for a size the page does
  not read.
- Fetching media in bulk no longer fires every batch at once into a shared
  ~30/min budget.
- Portable mode's "replace the database that's already there" works. It called
  a copy that refuses an existing file, so it could only ever print a raw SQLite
  error - the only route to a portable copy was deleting the old file by hand.
- Two list screens opening at once no longer each send the whole offline queue,
  and a queued edit AniList refuses outright now says so instead of vanishing.
- The trailer card and the streaming-episode tiles no longer render as broken
  images. Their thumbnails live on hosts the content-security policy does not
  allow, and widening it to cover them would hand those hosts your IP and what
  you are looking at - so the cards are drawn instead, and still open the same
  link.
- The command palette's keyboard cursor follows the list. Twelve navigation
  items do not fit its box, so the last one was unreachable: arrowing down moved
  an invisible highlight and Enter opened something never on screen. It also
  announces the highlighted row to a screen reader now.
- On Linux, mpv's IPC socket defaults to your own runtime directory rather than
  a `/tmp` path shared with every other account on the machine.
- The detail page's play button appears as soon as a library scan finds the next
  episode, instead of waiting for something else to redraw the page.
- An episode that has just aired no longer shows an empty pair of brackets where
  its countdown was.
- The franchise graph says when it stopped expanding, instead of only when it ran
  out of room for nodes.
- The match picker shows "TV Short" rather than `TV_SHORT`.
- The context menu takes focus when it opens and announces itself as a menu, so
  it can be used from the keyboard at all.
- Grid-card buttons become visible when tabbed to, instead of being focusable
  while fully transparent.
- The review composer's body label no longer points at a field that isn't there
  in preview mode.
- An offline edit is no longer deleted when AniList answers with something
  recoverable - an expired token, a rate limit, a server fault. Only a payload
  AniList rejects on its own terms is dropped, and when one is, it says so.
- Repeated offline edits to the same entry collapse instead of replaying as one
  request each into a ~30/min budget.
- The sign-in merge refuses to run unless it has read both live AniList lists
  first. A failed read used to look like an empty account, at which point the
  local list was pushed over real progress.
- A merged entry whose write only reached the offline queue keeps its local row
  until the write lands.
- Enabling portable mode with a database already beside the executable asks
  which copy to keep instead of silently adopting the older one. Disabling says
  which database it is going back to.
- A panic in a background loop can no longer poison a lock and take detection or
  the alert passes out for the rest of the session.
- A failed request stops reading as an empty result: Wrapped, the recommendation
  sections and activity replies say the request failed rather than showing an
  empty year, a missing section, or "no replies yet".
- A bulk edit that stops partway reports how much it wrote, and the list
  refetches instead of rolling back entries AniList has already changed.
- A scrobble can only ever move progress forward; "Update now" from a blocked
  session can no longer write episode 1 over episode 27.
- A season Karasu cannot place is refused with the sequels offered, rather than
  guessed at against season one.
- One slow Jellyfin response no longer flips the now-playing card to another
  source.
- A paused mpv no longer outranks the thing actually playing.
- Scores got their colour back in the list, and a bio's centred lines render as
  lines.
- **Signing out of one account and into another no longer carries the first
  account's data across.** Queued offline edits, bell rows and the alert dedupe
  keys belong to the account that made them; the queue could drain one
  account's unsent edits onto another's list.
- **A scrobble can no longer overwrite an edit you just made.** Every write
  path keeps the cached list in step, which is what the scrobbler reads to
  decide whether progress moved backwards.
- **A queued edit is no longer reported as a saved one.** An edit that can only
  be sent later says so, instead of showing a green receipt and a progress bar
  that had not moved on AniList.
- **A deleted entry stays deleted.** It used to remain a scrobble candidate,
  and playing that title recreated the row.
- **A paused player stops the clock.** Detection reads the audio session, so an
  episode left paused mid-watch is no longer eventually written as watched.
  Windows only - the other detection sources already reported their own play
  state.
- **A database that will not open falls back to the newest daily backup**
  rather than blocking the app whose only recovery path runs through it.
- **A declined update stops re-downloading itself.** It fetched the whole
  installer again every 24 hours and announced the same release each time. A
  clock pushed backwards no longer disables update checks either.
- The local library only renders the rows on screen, so a large collection
  opens without the pause.
- The background notification check reports it when Android refuses to register the job, instead of showing a schedule that does not exist.
- A title's page now shows what your list already knows when you are offline, with a working +1, instead of a raw network error.
- Switching AniList accounts no longer carries the previous account's notification cursor along.
- AniList activity permalinks open in Karasu on Android.
- The Android background notification check now actually registers with the system; before, Android had been refusing it silently since the feature existed.
- An anilist.co link that launches Karasu on Android now opens the page it names instead of the dashboard.
- The local library's scrollbar no longer creeps while scrolling into rows it has not drawn yet.
- On Android, "Save report", the poster export and the calendar export write a file instead of leaving an empty one behind.
- Switching update channel no longer leaves the other channel's "ready to install" notice in the bell.
- Sharing a link to Karasu on Android works from apps that share styled text.

### Added

- Arrow keys move a cursor across the Seasonal and Search grids, and Enter opens
  the highlighted title - the same movement the list view has had.
- A clear button in the search and filter boxes - Search, the list filter, the
  forum search, the unplaced-titles filter and the filter dropdowns.
- The sidebar collapses to icons, and remembers it. The button sits below the
  navigation; collapsed, every icon keeps its name as a tooltip, the group
  headings become dividers, and an unsent-changes dot stays on your avatar.
- Karasu's own bell rows open the title they are about, the way the AniList rows
  beside them already did. Rows from before this update carry no title to open
  and behave as they always have.
- Detection corrections: tell Karasu which entry a detected title really is, and
  which episode number that season starts at.
- Position-aware scrobbling - Jellyfin's playback position and a direct mpv IPC
  probe, so progress is written where you actually are in the episode.
- Reviews on the detail page, with a composer that knows AniList's rules.
- AniList's own notifications in the bell, merged with Karasu's into one
  stream (the grouping is presentation only - `lib/notifGroups`).
- Export: MAL XML per medium and Karasu's own JSON; MAL import into the local
  list; a daily local database backup.
- A global hotkey, a real tray menu, and a working button on the scrobble
  confirm toast.
- Statistics: Ratings, Years and themed tabs, all charts drawn here.
- The whole app reads, edits and charts in the account's own score format.
- Search filters, sorting and paging, which makes it the browse page.
- Custom list membership per entry; entry dates, privacy and repeat count.
- A one-pass score rescale that prints the request count before it runs.
- The airing week exports to any calendar app.
- Profiles gained a Lists tab with an affinity score.

### Changed

- An aired episode no longer arrives twice. When your AniList account raises its
  own airing notification, Karasu still shows the desktop notification - the one
  thing the website cannot do while Karasu sits in the tray - and leaves the bell
  row to the AniList tab, where it opens the entry. Turn AniList's off and Karasu
  writes that row itself, as before. Both settings say so, on both screens.
- The Social tab is now called Activities.
- New installs follow the Stable update channel; the per-commit build is the Nightly channel, and every install that was on it stays there.
