---
paths:
  - "src/api/**"
  - "src-tauri/src/anilist/**"
  - "src-tauri/src/alerts/**"
  - "src-tauri/src/commands/**"
  - "src/pages/**"
  - "src/components/social/**"
  - "scripts/anilist-query.mjs"
  - "scripts/anilist-schema*"
  - "scripts/ratelimit-probe.mjs"
  - "scripts/sample-markdown.mjs"
---

# What AniList's API does, as measured

Moved out of CLAUDE.md word for word; CLAUDE.md still decides wherever the two could disagree.

## Notes that have cost real time

- **Validate AniList fields live before wiring them**, per the convention below,
  with `node scripts/anilist-query.mjs <CONST> '<variables-json>'`. It reads the
  constant off disk, so it checks the query the app actually ships. It runs
  signed out, so for a Viewer-scoped query it proves the query parses and
  nothing more: a nested relation that resolves null on every row passes it.
  Read a signed-in answer, with `--raw`'s eye for the values, before trusting
  one - see the note on activities nested under a notification.
- **`pageInfo.total` is a capped sentinel on most AniList collections, not a
  count.** Anything with many matches reports `total: 5000` with a `lastPage`
  that is just 5000/perPage - measured on user search, activities and threads
  alike. It is honest only for small sets (`User(name: "Kyusetzu")` really is 1,
  and follower/following totals are real). So a "Load N more" label is a lie on
  those three, which is why `UserList` takes a `countRemaining` flag and the
  feeds pass a countless button. A number on a button is a claim about what a
  click costs.
- **Entity search needs three characters, and it was measured per entity.**
  `Page.users(search: "ky")` returns the exact match followed by a fixed set
  of unrelated accounts; characters, staff and studios behave the same way
  (`"ky"` answered Levi and MADHOUSE before real prefix matches appear at
  three). `USER_SEARCH_MIN` gates all four scopes; media search is fine at
  two and keeps it.
- **One not-found root nulls every sibling root.** `{ good: User(id: 153164) bad:
  User(id: 999999999) }` returns HTTP 404 and `{"good": null, "bad": null}` - the
  good one dies with the bad. That is why `FOLLOW_COUNTS_QUERY` may alias two
  `Page` roots (a `Page` cannot 404) and why `User` is never aliased beside
  anything else. `Page.users` also has no `id_in`, so users cannot be batched by
  id at all.
- **`ThreadComment.childComments` is a raw `Json` scalar and costs 13×.** Twelve
  comments measured 52,801 bytes with it and 3,964 without, and the nesting ran
  **48 levels deep**. There is no depth control, so it is all or nothing: the
  query keeps it, pays for it with `perPage: 10`, and `lib/comments` flattens to
  two levels while reporting what it hides. Being untyped, "unexpected shape" is
  a normal outcome there rather than a defensive hypothetical.
- **`text(asHtml: true)` is the API's renderer, not the website's.** The
  site renders markdown in the browser with its own pipeline, and the two
  disagree inside HTML blocks: markdown inside a multi-line `<center>` is
  literal to the API and rendered by the site (`#__[t](u)__` is an `<h1>`
  holding a bold link there, a bare anime URL a media card), and the site's
  heading rule needs no space after the `#` (marked's, not CommonMark's).
  Spoilers and images agreed in every sample measured on 2026-09-10; that is
  why `anilistMarkdown.fixtures.test.ts` grades those two everywhere and
  headings/links only where `scripts/sample-markdown.mjs` says the API can be
  trusted. The oracle is the site's `.markdown` element in a browser, and a
  one-line `<div align="center">- x -</div>` is *not* a list there while a
  multi-line `<center>` block does get its markdown - measured, not derived.
  The sampler's `--rig` transport exists because an outage that refuses
  unauthenticated requests (HTTP 403 "temporarily disabled") still answers
  signed-in ones.
- **The website reaches a forum page Karasu cannot, and that is deliberate.**
  anilist.co renders page 470 of thread 1 because its **Web Worker** posts to
  **`anilist.co/graphql`** - a different endpoint from `graphql.anilist.co` -
  with an `x-csrf-token` bound to a site session. That endpoint does not enforce
  the 5,000-entry page-depth cap; without the header it answers **403
  `Forbidden. (Use graphql subdomain)`**. An account does not lift the cap
  either: the measurement was taken logged *out*, and the site needs the
  separate endpoint for its own signed-in users too. Using it would mean
  scraping a CSRF token and impersonating the website past an explicit access
  control. **Do not.** The supported route is `Thread.replyCommentId` → the root
  `ThreadComment(id:)` field, which is a **LIST rather than a `Page` and so is
  not capped at all**; it resolves any id to the **root of its tree** and returns
  the whole conversation in one request. Since 2026-12-23 the newest comments are
  also page 1 of a newest-first read (the note on `sort` below), so that field is
  needed only for a reply under an old comment and for a linked one - the worker is also why a normal network trace
  of anilist.co shows no GraphQL at all.
- **One not-found root nulls every sibling on `ThreadComment` too.** The trap
  `FOLLOW_COUNTS_QUERY` documents for `User` is not special to `User`: forty
  aliased `ThreadComment(id:)` roots in one request all came back `null` with a
  single `"Not Found."` because one comment had been deleted. Alias-batching
  otherwise works there (20 roots for one request), which is exactly what makes
  it tempting. Deleted comments are ordinary, so any id-walking scheme built on
  it fails most times it runs.
- **`ThreadComment(threadId:, userId:)` and `Page.threadComments(threadId:,
  userId:)` are different resolvers.** The root field returned **1** comment for
  a user in thread 1; the `Page` field returned **144**, because it includes
  their nested replies and the root field does not. Unbounded
  `ThreadComment(threadId:)` with no other filter answers **HTTP 500** - but
  `Page.threadComments(userId:)` with **no `threadId` works**, resolves
  `thread { id title }` per row, reports an honest `total`, and - unlike every
  `threadId` call - **actually honours `sort: [ID_DESC]`** (ids measured
  reversed against the unsorted call). Until 2026-12-23 "sort is inert" was a fact about the
  `threadId` shape only. Measured signed out on 2026-12-24, after AniList's changelog of the day before
  named the fix: `sort` now orders a thread's comments too, as a literal and as a variable alike, and a
  null one leaves them oldest first. It orders the **top-level** comments alone: on eight of nine busy
  threads the newest reply (`replyCommentId`) was inside page 1 of `ID_DESC`, and on the ninth it sat
  under an old comment and was on no early page. So "View newest replies" reads that page and asks for
  the reply's own tree beside it only then (`missesNewest`).
- **`Page.threadComments` returns `perPage + 1` rows, and the extra one is a
  nested reply served as a root.** At `perPage: 10`, page 1 of thread 1 came
  back as `17,18,19,23,30,`**`2088149`**`,32,40,43,44,53` and page 2 carried
  `1618189` between `163` and `165` - eleven rows both times, while
  `pageInfo` kept reporting `perPage: 10`. Re-measured identically on
  2026-09-03 (page 3 was a clean ten), and the cause narrowed by one more
  request: `ThreadComment(id: 2088149)` resolves to the tree of root comment
  **30**, the root just before it on the page - so the extra row is a reply
  buried inside the preceding root (posted years later), which AniList hands
  out as if it were a root of its own. Each "Load more" therefore draws one
  row that belongs inside another; `lib/comments` degrades gracefully, and
  this is the datum an upstream report needs.
- **A list activity nested under a notification resolves its scalars and
  neither its media nor its user.** Measured on 2026-10-07 with the
  maintainer's token (read-only, `reset: false`): on 13 of 13 activity
  notifications the nested `ListActivity` came back with `__typename`, `id`
  and `status` filled and `media` and `user` null; a nested `TextActivity`'s
  `text` (its `user` was not checked) and a nested `ThreadComment`'s
  `comment` were filled. The twelve activities those rows named, asked for by
  id - `Page(perPage: 50) { activities(id_in:, type_in: [TEXT, ANIME_LIST,
  MANGA_LIST]) }` - all came back with `media` (title, `isAdult`, genres,
  cover) and `user` filled, and `isFollowing` made no difference; an id that
  does not exist simply drops out of that answer, HTTP 200 and no error. So
  the bell from 1.34.0.782 and the toast's caption from 1.35.0.783, both
  until 1.40.7.812, drew no list subject and never had a title, and nothing
  said so: the schema accepts the relation, the query script runs signed
  out, and every fixture - the vitest suites', the Rust tests' and the
  screens harness's - filled in the relations AniList does not send. The
  bell and the toast now ask for the activities by id (their two Conventions
  notes), and a test on each side pins that a nested activity with null
  relations names nothing. Only the nested `__typename` is still read, by the
  toast, to ask for a list activity alone. Whether a
  `MESSAGE` id is kept out by `type_in` could not be measured signed out (no
  public message activity answered); the fragment and the reader guard it.
- **AniList's rate window steps; it does not roll.** Measured twice on
  2026-09-03 with `scripts/ratelimit-probe.mjs` (unauthenticated, the phone in
  airplane mode, two minutes apart, identical both times): a cold client reads
  `remaining: 29` of 30; a burn to 21 then reads 20, 19, 18, 17 at
  +5/+15/+30/+45 s - each sample costing exactly one and nothing returning -
  and 29 at +60 s, 28 at +90 s. Flat, then the whole budget at once, about
  60 s after the first request of the window. `headroom` in
  `anilist/client.rs` models exactly that step and stays as it is. Since
  2026-12-28 a request that does not fit waits for the window instead of
  going out after five seconds, because a 429 costs the same minute and fails
  the request on its second try: it parks until the window is due back
  (`reset_due`), the requests behind it queue behind that park, and any answer
  with budget left lifts it. The window's start is read off an answer whose
  budget rose since the last one (`observe`, `window_from`), and without one
  the count heals a window after the last answer, which is later than AniList
  and so safe. `MAX_PACE` (70 s) now only ends a wait the model never heals. Do
  **not** heal proportionally: right for a rolling window, and for this one it
  hands out budget that does not exist and earns the 429s the limiter exists
  to avoid. **The bucket is per IP, not per token** - measured on
  2026-09-13: the anonymous probe read 17 after a burn, one signed-in
  request through the rig then read 16, and the next anonymous sample 15.
  So the phone and the PC share one budget only on the same network, and
  the rig and the installed app always do. Every request is tagged with a
  source (`AniList::query_from`; the passthrough takes `gql(query, vars,
  { source })`), tallied per source, and reported three ways: the verbose
  line `N requests in the last 5 min: …; 429s n, min remaining m` every
  five minutes, the "AniList requests this run" rows of the diagnostics
  report, and the "Requests by source" table in the sync panel. A cold
  start measured 8 requests in its first 30 s on 2026-09-13 (two lists,
  two recommendation sets, season hero, birthdays, bell count, airing).
- **Everyone's feed has no status-updates-only view, because AniList answers it
  empty.** The activity page's column (`lib/feedView`, since 2026-10-18) asks
  `ACTIVITY_QUERY` for the following feed, everyone's (no `isFollowing`, no
  `userId`) or the viewer's own, with `type_in` from the kind and never
  `MESSAGE`. Measured signed out on 2026-10-18: everyone's feed answered 25
  rows for every kind and pair of kinds, and none at all for `TEXT` alone,
  with or without `isFollowing: false`, while one user's `TEXT` answered.
  So `kindsFor("everyone")` leaves status updates out and the URL falls back
  to everything. Whether a signed-in request answers it was not measured;
  read a signed-in answer before offering it.
- **`weightedScore` is `averageScore` under its new name.** AniList's change of 2026-10-25 renamed the
  site's "Average Score" to "Weighted Score"; measured on 2026-10-24, signed out, both fields answered the
  same number on every title that had one (67/67 where `meanScore` read 68) and null together below the
  popularity floor, and introspection no longer lists `averageScore`. So every query asks
  `averageScore: weightedScore`, an alias that keeps the field name the types, the list cache, the MAL
  export and the statistics read. The same change folded the forum's Misc category (17) into General: it
  answers no threads, so it left `THREAD_CATEGORIES` and an old `?cat=17` reads as all categories. The
  new Events category answered no thread under any id up to 30, so it is not listed until one does. The
  three adult sub-options (`includeAdultContentInSearch`, `includeAdultContentInQuickSearch`,
  `displayAdultActivities`) are AniList's own and change nothing Karasu shows, since every search sends
  `isAdult` from the content filter and the feeds filter locally.
- **`mutualFollowers` means both ways, and answers signed out.** Measured on 2026-10-25 for user
  6421433: its eight rows were exactly the intersection of that user's followers and following, so a
  profile's Mutuals tab is about that profile, not about the viewer, and its total is a real count (8
  against 8). `FOLLOW_COUNTS_QUERY` carries it as a third `Page` alias, which cannot 404. `DeleteFollower`
  was validated by sending it signed out: it parses and answers `Unauthorized`, while a misspelt field
  is refused before that; it has not run against a real account. Removing a follower patches the
  viewer's own lists after AniList answers (`useRemoveFollower`), never optimistically, since a wrong
  guess there cannot be put back.
- **Follow requests arrived on 2026-11-29, and only their schema has been read.** Introspected signed out on
  2026-12-02: `User.privacy` is `PUBLIC | SEMI_PUBLIC | PRIVATE | FOLLOWER_REQUESTS`, `User.isFollowRequested`
  is new, `NotificationType` has 22 values with `FOLLOW_REQUEST` and `FOLLOW_REQUEST_ACCEPTED`, the request
  notification carries `pending`, `ApproveFollowRequest`, `DeclineFollowRequest` and `CancelFollowRequest`
  take a `userId` and answer a `User`, and `Page.followRequests` / `Page.sentFollowRequests` take no
  argument and answer `Unauthorized` signed out. `UpdateUser` has no privacy argument, so the setting is
  the website's and Karasu only reads it. `NOTIFICATION_TYPES` must carry all 22, because a
  `notificationOptions` write disables every type it leaves out. Not measured: what `ToggleFollow` answers
  on a request-only profile (the button trusts `isFollowRequested` in the answer) and what a closed
  profile's lists and feed answer (the profile page asks for none of them; `profileHidden` decides).
  `SEMI_PUBLIC` is treated as open until a signed-in answer says otherwise. The two request lists are
  sources `followRequests` and `sentFollowRequests`, never in `CACHEABLE`, and the incoming one is asked
  for only on the viewer's own profile while it takes requests.
- **Every alias costs one unit of the rate budget, and AniList announced a cap of eight per field.**
  AniList's changelog of 2026-12-06 says "the number of field aliases within a single request has been
  capped to 8 per field". Measured signed out on 2026-12-07 with aliased `Page(perPage: 1)` searches: 8, 9,
  20 and 25 aliases all still answered in full with no error, so the cap was not enforced yet, but
  `X-RateLimit-Remaining` read 29 after a plain request, 21 after 8 aliases and 9 after 20, and a 12-alias
  request after a 25-alias one answered 429 with `Retry-After: 57`. So an aliased request is as many
  requests to the limiter as it has aliases. Since 2026-12-28 the limiter books them before sending
  (`root_cost`: one unit per root field, aliased or not; three plain roots read like three aliases on
  2026-12-28, through a proxy whose several addresses made the readings noisy), where it had booked one. The
  library's identify pass sent 25 aliases a request and up to 8 requests a scan, 200 units, more than six
  minutes of the whole shared budget; it now sends at most 8 a request and 4 requests a scan
  (`identify.rs`), the rotation covering the rest over later scans. The other aliased queries stay under
  the cap: the browse sections (5 and 4), the people browse (4) and `FOLLOW_COUNTS_QUERY` (3), and they
  cost that many units each.
- **`averageScore_greater` lets its own value through, and no other bound tried does.** Measured live on
  2026-12-19 on `Page.media`: `averageScore_greater: 79` answered 50 titles of exactly 79, and `greater: 69,
  lesser: 71` returned 69 and 70. `minimumTagRank: 90` began at 91, `episodes_greater: 11, episodes_lesser: 13`
  returned 12 alone, and `chapters_greater: 9, chapters_lesser: 21` ran from 10 to 20. `minimumTagRank` also
  applies to `tag_not_in`, so an exclusion then drops only the titles the tag fits that strongly. Services are
  `licensedById_in` with ids from `ExternalLinkSourceCollection` (36 streaming services for anime, 149 for manga,
  the manga ones with a language); `onList: false` without a token filters nothing and is no error.
- **`relationType` without a version still answers the old names.** Measured live on 2026-12-19 over the 50
  most popular anime: asked bare, `SAME_UNIVERSE` arrives as `OTHER` (6 edges, Steins;Gate and Robotics;Notes
  among them), and it needs `relationType(version: 3)`. Versions 1 and 2 differ from the bare answer too, so
  name the version. On those 50 and the 50 most popular manga, version 3 changed nothing else. The franchise
  walk shows such a title and does not walk on from it, or one hub would pull in whole other series.
- **A tag is a spoiler in two ways.** `isMediaSpoiler` marks it on one title, `isGeneralSpoiler` wherever it
  appears, and neither implies the other: 23 of the 50 most popular anime carry a tag with only the second
  (2026-12-19). `lib/spoilerTags` asks both.
- **Only AniList's moderators may lock replies.** Tried from Karasu on 2026-12-24 with an ordinary account and its own
  posts: `SaveListActivity(id, locked)` answered HTTP 401 "Unauthorised", and `SaveTextActivity(id, text, locked)`
  answered without an error and changed nothing, the text included. The schema's own notes say "Mod Only" for both, and
  for `locked` on a thread and a comment too. So the app shows a lock (`isLocked`) and offers none; the button it had
  from 1.114.0 on could never work. The refusal is spelt the British way and its status is 401, and Karasu
  took it for an expired session; since then `bare_refusal` knows both spellings and the token probe decides.
  `isLocked` answered false for 49 of 49 recent text activities on 2026-12-19, and `isReviewBlocked` false for all 100
  titles asked, so neither has been seen true. `childComments` carries `isLocked` when the parent query asks for it.
- **`MediaTrend.inProgress` is who had the title on Watching that day, not who stayed.** It rose for Frieren from
  93,807 at episode 24 to 104,352 at 28, so the curve is labelled viewers and never a drop-out rate.
- **An upper date bound alone lets undated titles through.** Measured live on 2026-12-19: `startDate_lesser`
  without a lower bound also answers titles with no start date, and `startDate_greater: 10000` beside it removes
  them. A date with only a year is `YYYY0000`, so a span asks from `<year before>1231` up to `<year after>0000`.
  `startDate_like: "%1219"` finds a day of any year; `%0101` is full of placeholder dates. `popularity_lesser`
  leaves its own value out. Both browse queries answered with 200 at seven and six `Page` aliases.
- **AniList counts a rewatch itself, measured on 2026-12-24** with a private three-episode entry. Setting `REPEATING`
  on a completed entry puts `progress` back to 0 without being told, so `lib/completion` (`startsOver`) shows the same.
  Reaching the last episode answers `COMPLETED` with `repeat` one higher, though Karasu sends no `repeat`. The first
  completion sets `completedAt` to the day; finishing a rewatch leaves the older date as it is. No public activity
  appeared for the private entry.
- **A time zone is a name since 2026-12-23, and the offset only follows it.** Introspected on 2026-12-24:
  `UpdateUser(timezoneName:)` takes an IANA name and "replaces any timezone offset", `timezone` then reads as that
  zone's offset of the day, and a `timezone` that does not fit the name is refused, so Karasu sends the name
  alone. Browsers list 19 zones under the name they had first (`Asia/Calcutta`, `Europe/Kiev`), which
  `lib/timeZones` turns into today's. `activityMergeTime` has no upper bound: above 20160 minutes, two weeks,
  AniList reads it as "always". Written with an account the same day: the renamed `Africa/Asmara` and 2000
  minutes were both taken.
- **The `User` root can answer up to a minute old, `MediaListCollection.user` answers fresh.** Measured on
  2026-12-24 with an account's custom lists. After `DeleteCustomList` the `User(id:)` root named the deleted list for
  up to 45 seconds, signed in and signed out, while `MediaListCollection { user { mediaListOptions } }` and the
  entries' own `customLists` had dropped it within four. After an `UpdateUser` the signed-in answer was right at
  once. So anything read in order to be written back is read beside the list. A rename through
  `UpdateUser(mangaListOptions:)` still works and kept its one entry on the list; an array with one name fewer is
  refused, which is how Karasu deleted until then.
- **User id 153164 in `scripts/anilist-query.mjs`'s examples is a stranger's
  public account, not the maintainer's.** Kyusetzu is **6421433**. A plan
  built on the wrong one reads someone else's list and then "finds" bugs in
  the offline page for titles that were never on the list.
- **A title's threads, measured on 2026-12-19.** `Page.threads(mediaCategoryId:)` lists them, and its `search`
  finds nothing for common words ("episode" 0, a title's own name works), so the part has no search field. An
  episode's discussion is titled "[Spoilers] X - Episode 12 Discussion", also "Episode 1-2" and "Premiere/Episodes
  1-4", and some end in a full stop or a line break; `lib/titleForum` reads those and no other title. `total` there
  is a cap (5000). `Media.recommendations` serves 25 a page, carries `mediaRecommendation: null` for deleted titles
  and goes below zero; the page's first eight ride on `DETAIL_QUERY` (3.5 KB of 17.4).
- **The statistics, the list and `onList`, measured on 2026-12-19** (read only, a public list of 324 titles).
  A statistics row's `mediaIds` holds at most 25 and doubles the answer (33.0 KB against 15.7), so the titles behind
  a row come from the saved list. `UserStatistics` leaves PLANNING out; without it the list matches the counts for
  genres, formats and years within a few titles. A tag's count sits nearest at rank 60 and up (153 against 169).
  Tags are one request of their own, `LIST_TAGS_QUERY` (about 19 KB gzipped). `onList: true` is accepted on
  `Staff.staffMedia`, `Staff.characterMedia`, `Studio.media` and `Character.media` and filters nothing without a
  token; signed in it answers with list titles only on all four (checked on 2026-12-20). `MediaList.createdAt` can be 0, which `lib/listSort` reads as unknown.
- **What friends are on and the newest reviews, measured on 2026-12-20** (read only). `Page.mediaList(isFollowing:)`
  answers with the viewer's own entries too, 16 of 150 for anime and 51 of 150 for manga, so `lib/popularFriends`
  drops them; three aliased pages in one request leave a hundred. Without a token the same query sorted by
  `UPDATED_TIME_DESC` answers 500. Eight friends' hundred newest entries share 11 to 13 titles, never more than four
  on one. These rows stay in memory: no `ttlSec`, no line in `CACHEABLE`, because they say what other people do and
  when. `Page.reviews` takes `mediaId`, `userId`, `mediaType` and `sort` and no search. Twenty reviews with `body`
  weigh 110 to 260 KB, so the feed leaves it out and `Review(id:)` fetches one on opening.
- **AniList's changes of 2026-12-23, as far as they reach Karasu** (measured signed out on 2026-12-24 unless
  said otherwise). `Media.previousAiringEpisode` names the last episode that aired. Of the 50 most popular
  running anime 10 had no next episode and 9 of those a previous one, always exactly one below the next where both
  exist, so `catchUp` falls back to it for a title AniList still calls `RELEASING`. In a whole list of 685 anime
  it adds 0.7 % to the compressed answer (125.5 to 126.3 KB). `Activity(id:)` may answer with an activity whose id
  is not the one asked for, because it was merged; `patchActivity` therefore finds a page's activity by the id it
  carries; whether `Page.activities(id_in:)` finds a merged one by its old id was not tried. A follow request can
  carry a `note`, which the bell quotes and the system notification never does. Neither a merged activity nor a
  note had been seen in a real answer when this was written.
