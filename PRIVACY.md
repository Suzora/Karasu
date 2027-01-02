# Privacy policy

Effective 2027-01-01. This policy covers Karasu, an open-source anime and
manga tracker for AniList made by Kyusetzu (Suzora), on Windows, Linux and
Android, including the version on Google Play.

## The short version

- Karasu has no server of its own. Nothing you do in it reaches us.
- There are no ads, no analytics, no tracking and no crash reporting.
- You need no account with us. Signing in means signing in to AniList.
- Your data goes only to the services listed below, and only to do what you
  asked the app to do.

## What stays on your device

- **Your sign-ins.** The AniList token, and the Jellyfin token if you connect
  a server. On Android they are sealed with a key held by the Android
  Keystore; on the desktop they sit in the system's credential store. The
  app's interface never sees them.
- **A copy of your lists, your settings and your local library**, in a
  database in the app's own folder, with daily backups beside it.
- **Your birthday**, if you enter one in Settings: the day and the month,
  never a year. Karasu uses it to greet you on the day and sends it to nobody.
- **The people you block in Karasu**, by name and AniList number, in the same
  database. Karasu sends the list to nobody, AniList included, and does not
  tell the person. Reporting something opens its page on AniList in your
  browser; Karasu sends no report itself.
- **That you agreed to the posting rules**, with your AniList number, the
  version of the rules and the date, in the same database. Karasu asks once
  before the first text you post from a device and sends the answer to nobody.
- **A log file** for troubleshooting. Credentials are replaced with a
  placeholder before anything is written to it. With verbose logging switched
  on, it also records what the player detection saw. It is never uploaded;
  you choose whether to attach it to a bug report.

Android's backup and its transfer to a new phone leave the sign-ins, the log
and any language pack on the device. The database is part of both.

## What leaves your device, and to whom

- **AniList** (`anilist.co`). Your list, your edits, your profile, the social
  feed, the forum, notifications, and anything you post. This is the purpose
  of the app. AniList's own privacy policy applies to that data.
- **Your Jellyfin server**, if you add one. Karasu asks it what is playing so
  it can update your list. The server is yours or one you chose.
- **GitHub** (`raw.githubusercontent.com`), at most once a week, to download a
  public dataset that maps episode numbers across seasons. No personal data is
  sent.
- **Mozilla's model storage** (`storage.googleapis.com`), once per language,
  when you have a description translated and agree to download the language
  pack for it. Mozilla publishes the packs there for its own Firefox
  Translations and keeps that storage at Google, so Google sees your IP
  address and which language you asked for. The translation itself runs on
  your device: neither the text nor its title is sent to anyone.
- **Image hosts, where Karasu shows text that AniList users wrote.** That is a
  profile's bio, the social feed and its replies, forum threads and their
  comments, reviews, and the descriptions of characters and staff. These
  texts can embed images from sites their authors chose. Karasu fetches each
  image without cookies and without telling the host which page you came
  from, and keeps it for a while instead of asking again, but the host sees
  your IP address, as with any image on the web.
- **YouTube or Dailymotion, when a title has a trailer.** Its preview image is
  fetched when you open the title's page, so that host sees your IP address;
  the player itself loads only when you press play.
- **GitHub, for updates, only in the version downloaded from GitHub.** That
  version checks GitHub for a newer release. The versions on Google Play and
  F-Droid do not; their store updates them.
- **Discord, on the desktop, if you switch Rich Presence on.** Karasu tells
  the Discord app running on your computer what you are watching, so it can
  show it on your profile.

None of these services receives data from us; each receives only what your
own device sends it.

## Permissions on Android

- **Internet and network state**, to reach the services above.
- **Notifications**, for new episodes and AniList notifications, if you allow
  them.
- **A foreground service and an exemption from battery optimisation**, used
  only if you switch on background tracking for Jellyfin, so detection keeps
  running with the screen off.
- **Run at startup**, so scheduled notification checks survive a restart.

## Children

Karasu is not directed at children under 13. AniList's own age requirements
apply to signing in.

## Deleting your data

Signing out removes the sign-in from the device; uninstalling Karasu removes
everything it stored. Data held by AniList is managed and deleted on AniList.

## Changes and contact

Changes to this policy are made in this file, and its history is public. For
questions, open an issue at <https://github.com/Suzora/Karasu/issues>.
