# Karasu design language

This file is the brief for how Karasu looks and moves. It holds the principles,
the vocabulary and the decisions. CLAUDE.md keeps the invariants and the
measurements that justify them.

**This file wins.** A design skill, a library's defaults or a mockup may disagree
with it. When that happens, either follow this file or change it first in its own
commit and say why. The app's tokens live in `src/app/index.css` alone. The
website receives them through `site/scripts/sync-tokens.mjs` and never copies or
redefines one; its own `@theme` may add page-only steps the app has no use for
(the fluid type, the device corner, the screenshot shadow, the stage ground).

## Principles

1. **Dark, dense, quiet.** The maintainer's own words, from the design-system
   sync of 2026-09-14:
   > One accent colour, a lot of near-black surface, small uppercase labels,
   > hairline rules. Every screen you build is a screen of that app.
   Since the redesign of 2026-10-17 two halves of it are history: labels are
   sentence case and tone steps replace the hairline rules. Dark, dense,
   quiet and one accent still hold, and everything below serves them.
2. **A redesign, close to Material Design 3.** Decided on 2026-10-17 (decision
   log): the overhaul of 2026-09-25 was an evolution of one identity; this one
   replaces the look while the palette, the default accent, the fonts and the
   dark lead stay.
3. **Three looks, one standard.** Dark, light and high contrast are each designed
   in their own right. High contrast comes in both dark and light. None of them
   may be a filter over another, and none may be the one that is checked last.
4. **One accent, derived, never hand-picked.** The user picks a single hex (or
   takes the OS accent). `accentShades` in `lib/contrast` derives the text
   shade, the fill, the pressed shade, the readable ink on top, and the two
   sheens behind the washes. Never write white on an accent fill: write
   `text-accent-ink`.
5. **Meaning is never colour alone.** A status also carries a label, a position
   or a glyph. A chart keeps its colours under forced colours (`data-keep-colors`,
   `svg[data-chart]`) because there the colour *is* the data.
6. **Motion answers something.** It answers the user's action, or it announces
   an arrival the user should notice. Surface motion is quick and quiet. Springs
   are for arrivals only, never for hover and never for leaving. Ambient motion
   has a budget of three consumers. What moves comes to rest calmly, and the
   crow itself is kept for the few moments that earn it.
7. **Nothing is rebuilt.** Each recurring shape has one primitive. A second
   hand-made copy of a shape is a missing primitive, not a variant.
8. **Width decides the shape, the pointer decides the target.** The phone shell
   is chosen by width (`usePhoneShell`), capabilities by platform (`isAndroid`),
   and touch-sized targets by `pointer: coarse`. A narrow desktop window keeps
   mouse-sized targets. A tablet at desktop width still gets finger-sized ones.

## Platform floor

- **The CSS floor is Tailwind v4's**, which targets Chrome 111, Safari 16.4 and
  Firefox 128. Anything newer is progressive enhancement behind `@supports` or
  feature detection, and the screen must work without it.
- **WebView2** (Windows) is evergreen Chromium.
- **The Android System WebView** updates through the Play Store. `minSdk` 24
  still allows a device whose WebView has stopped updating, so feature-detect
  there too.
- **WebKitGTK** (Linux) is the engine that lags. The AppImage carries
  Ubuntu 24.04's. The `.deb`, the `.rpm`, the Flatpak and an AppImage on an
  older system use the host's copy.
  Consequences:
  - Exits stay on `usePresence`, not `transition-behavior: allow-discrete`.
  - Scroll-driven animations and anchor positioning are enhancements, never
    the layout.
  - `@starting-style` may animate an entry, never a required state.

## Vocabulary

Everything here is a token or a utility in `src/app/index.css`. Pure black,
pure white, a hex literal or an arbitrary `[…]` value in a class is drift.

### Surfaces and ink

| Token | Dark | Light | Role |
|---|---|---|---|
| `surface-950` | `#0b0d12` | `#f4f6f8` | the page |
| `surface-900` | `#12141a` | `#ffffff` | a panel |
| `surface-850` | `#181c22` | `#eef0f4` | hover on a panel |
| `surface-800` | `#1f232b` | `#e5e8ed` | a control's fill |
| `surface-700` | `#2a2f39` | `#d5d9e1` | pressed, a control's border |
| `surface-600` | `#353b47` | `#b8beca` | a hovered control's border, scrollbar hover |
| `ink-100` | `#f0f2f5` | `#1a1e26` | primary text |
| `ink-300` | `#c8ccd6` | `#343944` | secondary text |
| `ink-500` | `#9da3af` | `#494e5b` | muted text |
| `ink-600` | `#868c99` | `#616876` | labels, placeholders |

The scale has **only these steps**. The theme does not define `ink-200`,
`ink-400`, `ink-700` or `surface-500`, so Tailwind emits nothing for them and
such a class silently renders the inherited colour.

### Meaning

- `gold`: scores only.
- `danger`: destructive actions and failure states.
- `success`: done and rising, a watched mark or an upward trend. Over cover
  art `on-cover-success` stands in for it.
- `graph-none`: a mark or a node with no status.

Each has a light-theme twin. The first three are darker there, because in light
they are text; `graph-none` is lighter, because its dark grey would read heavy.

The six **status colours** (`status-current` … `status-planning`) are defaults
that the user can override. Read them through `lib/statusColors`. The defaults
are deliberately not the accent, so a status never reads as a selection.

A chart of statuses takes the status colours; only categories with no meaning
(countries, formats) take the tone ramp in `components/stats/tones`.

### Accent

`accentShades(hex, context)` returns the whole family:

- `accent-400`: the accent as text and icons, stepped until it reads on the
  page.
- `accent-500`: the fill.
- `accent-600`: pressed.
- `accent-ink`: text on the fill, the better of the two ink ends by measured
  ratio.
- `--w1` and `--w2`: the two sheens rotated off the hue, which the washes use.
- `--hair`: the border role `border-hair` draws in high contrast; the standard
  looks show no hairline since the redesign of 2026-10-17.

The values in `@theme` are first-frame fallbacks, not the colours a user sees.
The default accent is `#4b3fc7`.

### Surfaces that carry the identity

| Utility | What it is |
|---|---|
| `surface-outline` | nothing in the standard looks; the border role round a surface in high contrast |
| `border-hair` | transparent in the standard looks, the border role (`--hair`) in high contrast |
| `nav-pill` | the current place in a navigation bar: the accent mixed into the panel, its text mixed towards ink |
| `column-pill` | the chosen row in a column beside the sidebar: `nav-pill` at 9 % accent instead of 24 %, so the current place stays the loudest |
| `label-text` | a label: the system face at 12 px, sentence case, no letter spacing; its colour stays a class |
| `panel-wash`, `panel-top`, `section-rule` | kept as names for their callers; since 2026-10-17 they draw nothing |
| `inset-well` | cut into the page, for a card that arrives unprompted |
| `well-edge` | the accent stripe down an inset well's left edge |
| `avatar-wash` | a picture-less avatar that still reads as an object |
| `cover-scrim` | the deterministic backdrop at the foot of arbitrary cover art |
| `cover-wash` | a title's wide frame when no banner can stand in: its cover's colour (`--tint`) as light from above; none in high contrast |
| `ink-halo` | a black ring round light text on artwork |

**The canonical raised panel** is `Card`: `rounded-panel bg-surface-900
surface-outline`, separated from the page by its tone alone. **The canonical
floating surface** (popover, menu) is `rounded-panel border border-hair
bg-surface-900 shadow-float`.

### Type

- `font-sans` is the system UI face (Segoe UI Variable on Windows).
- `font-brand` is SN Pro, for the wordmark and display.
- `font-brand-jp` is Kosugi Maru, for `title.native`. Its subset cannot be
  trimmed; CLAUDE.md says why.
- Only weight 400 of the two brand faces ships. Headings `h1` to `h3` render
  at 400 by rule, so a weight utility on one does nothing and is not written.

| Step | Use |
|---|---|
| `text-2xs` (10 px) | badges, counts, the dense `xs` chip |
| `text-xs` (12 px) | dense rows, secondary lines, sentences and hints, chips from `sm` up |
| `text-ui` (13 px) | the shell's panels, toolbars and dense titles |
| `text-sm` (14 px) | body, controls |
| `text-base` (16 px) | card titles |
| `text-lg` (18 px) | a section's heading inside a page (the detail's sections, a settings pane), a calendar day, a score field |
| `text-xl` (20 px) | a figure in a statistics tile, in the brand face |
| `text-page` (22 px) | a column page's title over its Japanese line (`PageTitle`), a thread's, the franchise's, and every title on the phone's detail and profile heads |
| `text-2xl` (24 px) | the community score, the largest avatar's initial |
| `text-figure` (24 px) | a key figure, in the brand face: the Overview's figures, the detail's progress |
| `text-heading` (26 px) | a title's own heading on its detail page |
| `text-hero`, `text-hero-lg` (28 / 36 px) | the first-run greeting |
| `text-title` (30 px) | titles outside the column pages (detail, Overview, empty states) |

Headings (`h1` to `h3`) are set in SN Pro at its one weight by element, in
unlayered rules in `index.css`, so no weight utility can pull one back to the
system face. A heading that shows a Japanese title carries `font-brand-jp` and
keeps it. `font-bold` is 650.

Weights: `font-medium` (500) is the emphasis in running text, in titles
of rows and cards and in controls; `font-semibold` (600) is for labels
that have to hold their own, mostly small ones (badges, counts, captions
over cover art); `font-bold` (650) is a score or a +1. The brand faces
ship 400 alone, so a weight beside `font-brand` is drawn synthetically;
the titlebar's wordmark, the key cap and the outlined year of an empty
Wrapped do it.

Labels are `label-text`: sentence case in the system face. The uppercase
eyebrow with `tracking-eyebrow` went with the redesign of 2026-10-17, and the
style audit's `eyebrow` rule refuses it; the wordmark keeps its own tracking.

### Radius

A radius is named by what it rounds, never by its size. A retune then moves
every control, panel or sheet at once, and the style audit refuses the size
names (`rounded`, `rounded-lg` …).

| Role | Size | For |
|---|---|---|
| `rounded-inner` | 8 px | a segment inside a track, icon buttons, small chips, small cover thumbnails |
| `rounded-control` | 10 px | buttons, fields, list rows (navigation items and text buttons are `rounded-full`) |
| `rounded-panel` | 16 px | cards, popovers, menus, dialogs |
| `rounded-sheet` | 28 px | the phone's bottom sheets |
| `rounded-hero` | 28 px | the Overview's banner |
| `rounded-cover` | 12 px | cover art |
| `rounded-mark` | 2 px | a data mark: a chart bar's end, a heatmap cell, a legend swatch; a cover too small for its own corner (the widget preview's) |
| `rounded-full` | - | avatars, dots, round icon buttons |

Nested corners are concentric: an element that sits closer to its
container's edge than the container's radius takes that radius less the
gap, rounded to the nearest role, and may miss it by 3 px at most. A
segment in its track is exact (10 less 2 is 8); a menu row is 3 px under
(16 less 5 would be 11). An element farther in than the radius keeps its
own role.

### Icons

Icons are lucide at four sizes: `size-3.5` (14 px) beside small text, `size-4`
(16 px) in controls, `size-5` (20 px) in the shell, `size-8` (32 px) in empty
states. The style audit holds every icon to these four.

### Elevation and layers

- Flat content sits on its surface step.
- Raised panels add the catch-light and the wash, not a shadow.
- Floating surfaces take `shadow-float`, and the phone's sheets
  `shadow-sheet`. The style audit refuses the size names (`shadow`,
  `shadow-xl` …).
- The dim behind a dialog or a sheet is `bg-scrim`, near-black at 55 % in
  both themes.
- Chips are outlined on a clear ground, so coloured text keeps the contrast
  it was derived against on any surface. Over cover art they take
  `on-cover` at an alpha tuned to what each one covers; the 86 % plate
  under text is pinned by a test.
- Layers:
  - Tailwind's plain `z-5` (the titlebar over the page), `z-10`, `z-20` (a
    grid card's quick buttons), `z-30` and `z-50` cover sticky headers, the
    detection window, dialogs, a popover's desktop dropdown and the other
    anchored panels.
  - `z-popover` (100) covers menus, tooltips and every sheet (the action
    sheet, a popover's phone form).
  - `z-alert` (110) covers an alert (`Modal`'s `alert`), so a confirm
    stands over any other dialog.
  - `z-skip` (200) covers the skip link.
  - A dialog opened from a popover or a menu replaces that surface as it
    opens (`Popover`'s `closeThen`, the action host's overlay), which is why
    `Modal` can sit below them.

### Motion

**Three registers.**

- *Surface* motion: hover, focus, background and border. It uses
  `transition-surface` on the 140 ms `--ease-karasu`. Never use
  `transition-colors`: animating `color` holds the old value across a theme
  swap.
- *Feature* motion: a dialog arriving, a scrobble landing, a chart drawing. It
  may use `--ease-spring-soft`, `--ease-out-expo` and `--duration-expressive`.
  Reach for the first register unless there is a reason.
- *Scenes*: the named motions of 2026-12-16 in the second table, Karasu's own.
  They run on `--ease-calm`, which comes to rest without an overshoot, and on
  `--ease-glide`, for what travels from one place to another. A new screen
  uses the scene that fits and never invents a second one for the same moment.

**Vocabulary.**

| Token | Motion |
|---|---|
| `settle` | down from above, no bounce; the bird landing |
| `rise-in` | up from the bottom edge on the soft spring, fading in apart from it: the bulk bar, the detection window, the toast, rows added to a feed or a list; sheets rise through `sheet-popup` |
| `pop-in` | scale from .97 on the soft spring, fading in apart from it: the tooltip, the playback error |
| `fade-in` | opacity only |
| `spring-in` | dialogs, on the soft spring: a slight overshoot that settles, fading in apart from it |
| `land` | a success arriving, the scrobble confirmation |
| `*-out` | each entry's exit, quicker than the entry, on `--ease-exit` |
| `idle-glow`, `idle-float`, `idle-pulse` | ambient; three consumers, the budget is full |
| `shimmer` | a skeleton's sweep, which holds back for `--delay-skeleton` before it fades in, so a quick load never shows one |

**Scenes.** What answers which moment, and what the phone leaves out.

| Moment | Scene | On the phone |
|---|---|---|
| A cover loads | it soaks in from its middle like ink, once a session (`InkImage`) | the same, without a stagger |
| A count goes up | the figure rolls on and a flat wave runs through the marks to the new one (`RollingCount`, `useProgressWave`) | the figure alone |
| A menu or a dropdown opens | it folds open like a letter, a menu row by row (`fold-rows`, `fold-panel`) | in one piece |
| A switch changes | the ground drains into its line, the line flows across and fills the next segment (`Segmented`, `lib/inkLine`) | the same |
| The page changes | a wing wipes the page and its parts glide in behind it one by one (`useViewTransitions`) | a crossfade |
| A title opens | the cover is a book's lid: it travels to its place and opens while the page grows from under it, and Back closes it | the lid only lifts |
| A list loads | empty cards are dealt from a pile, then the covers soak in (`useDeal`) | the cards stand at once |
| A list is sorted | each cover lifts a little and glides to its new place (`Reorder`) | without the lift |
| A wait without a shape | a flock circles, gathers into a wedge and lets go again (`Loader`) | nine birds instead of nineteen |
| A title is finished | its marks turn gold and feathers fall, half of them gold and half in the cover's colours (`Feathers`) | six feathers instead of twelve |
| A festive day on the Overview | the occasion's pieces drift over the whole page at 16 %, for one minute a day, then slow down, rest and fade to 8 % (`EventScene`) | ten pieces instead of twenty-four |
| Playback is recognised | a ring draws the window; the first time each day the crow lands on it, later a single feather (`Arrival`) | the ring alone |
| The very first start | the crow lands on the name before the first screen, and any key or press ends it (`Greeting`) | the same |
| A letter is typed into a search | it tips in like a quill stroke, springs into the line and cools from the accent to the text colour (`SearchField`, `lib/typedInk`) | the field's own text, since the keyboard composes |

The crow appears in the last two rows and nowhere else.

**Durations.** Every plain motion takes one of five, and none is written as a
number outside `index.css`.

| Token | Length | For |
|---|---|---|
| `--duration-exit` | 120 ms | every exit, a fade, the old screen of a page change |
| `--duration-surface` | 140 ms | surface motion, `settle` |
| `--duration-expressive` | 280 ms | a disclosure, a chart drawing, the new screen of a page change that only fades |
| `--duration-spring-sm` | 340 ms | `pop-in`: the tooltip |
| `--duration-spring` | 440 ms | `rise-in`, `spring-in`, `land`, sheets, an image fading in |

A scene has a length of its own, named after it beside those five in
`index.css`, or in `MOTION` in `lib/motion` where JavaScript holds it.

**Rules.**

- A spring moves position and size only. Opacity and colour never
  overshoot: beside a spring they fade on their own, linear over
  `--duration-exit`.
- React unmounts before CSS can animate, so an exit goes through `usePresence`
  (or `usePresentValue`) for a hand-rolled node, or through Base UI's
  `data-closed` / `data-ending-style` inside the `ui/` wrappers. Never through `transition-behavior: allow-discrete`, which WebKit
  lacks for overlays.
- Motion that CSS cannot see must ask `lib/motion` first: a View Transition,
  a scroll handler, a WAAPI call or a timer.
- Staggers use `staggerDelay`, which collapses the delay too.
- Reduced motion is the OS setting *or* the app's own toggle. Both collapse
  every animation and transition in CSS.

### Interaction

- **Focus.** Everything a keyboard reaches shows one ring: 2 px of
  `accent-500`, 2 px out. It comes from `@layer base`, so a primitive that
  draws its own ring, or a field that marks focus with its border, still
  wins. High contrast makes the ring 3 px. Grid cells draw their ring
  themselves, because the roving cursor is not real focus. A control that
  fills an edge of the window or of a clipping frame (the titlebar's
  buttons, the bell) draws it inside with `focus-inset`, or half the ring
  falls outside.
- **Press.** `press` sinks a control to 97 % while it is held.
  `transition-surface` carries the scale, and reduced motion sets it back
  to 100 %. `Button`, `IconButton`, `Pill`, `Segmented`, `Switch` and
  `RemovableChip` carry it.
- **Touch.** `coarse:` is a pointer variant, `(pointer: coarse)`, never a
  width. A narrowed desktop window keeps mouse-sized targets, and a tablet
  at desktop width gets finger-sized ones. `coarse:hit-area` gives a small
  control a 44 px tap area without changing how it looks; the same six
  primitives carry it. `coarse:hit-area-y` grows the area up and down only,
  for controls that sit flush in a row, such as the hero's dots.

## Contrast obligations

Every pair below must hold in every theme and contrast mode, for every accent
preset and for extreme custom accents:

| Pair | Standard | High contrast |
|---|---|---|
| `ink-100`, `ink-300` on `surface-950` … `800` | 4.5 : 1 | 7 : 1 |
| `ink-500`, `ink-600` on `surface-950`, `900` | 4.5 : 1 | 7 : 1 |
| `accent-400` (text) on the page | 4.5 : 1 | 7 : 1 |
| `accent-ink` on `accent-500` | 4.5 : 1 | 7 : 1 |
| `accent-500` against a panel (non-text) | 3 : 1 | 3 : 1 |
| the focus ring against what it touches | 3 : 1 | 3 : 1 |
| a control's border against its surface | - | 3 : 1 |

Every default status colour reaches 3 : 1 against the page and the panel in
all four themes, which `tokens.test.ts` asserts. A colour the user picks that
falls below it in the theme on screen gets a warning in its row of the
settings, with the ratio, never a refusal.

`src/lib/tokens.test.ts` reads these values out of `index.css` and asserts the
standard rows for text in both themes. It also checks accent text against the
page, for every preset and for the extremes. Two rows fall short today. The
test names the presets that fail them exactly, so a new shortfall fails the
test, and so does a fix that leaves its entry in the list. The contrast phase
empties the list:

- `accent-ink` on the fill reads 3.9 : 1 for the feather-sheen and rose
  presets in light.
- The default accent's fill stands 2.5 : 1 off the dark panel, and pale
  accents stand under 3 : 1 off the light one.

The same file keeps the token blocks in step, so a themed colour or root value
without a light twin fails.

### The contrast setting

Settings › Appearance › Contrast offers three choices:

- **System** (the default) follows the OS's `prefers-contrast: more`.
- **Standard** holds the standard palette.
- **High** holds the high-contrast palette, in dark and in light.

When the result is high, the theme store sets `data-contrast="more"` on
`<html>`, and `index.css` changes these things:

- It swaps in the high-contrast palette from the decision log.
- It makes `surface-600` the border role and redraws `border-surface-700`
  with it.
- It outlines every surface (`surface-outline`) and draws `border-hair` in
  the border role, since tone steps alone do not separate there.
- It turns off the float shadow's blur and glass, and gives the current
  navigation pill a 2 px outline in `accent-400`.
- It thickens the focus ring.

`accentShades(…, { contrast: "high" })` pushes accent text to 7 : 1 on the
page and the fill away from its ink until the label reads at 7 : 1.
`tokens.test.ts` asserts every one of these, for every preset and the
extreme accents.

Windows' forced colours stay separate: the OS replaces the palette, and
`index.css` only keeps the data colours.

The website stays dark. The token sync rewrites the dark high-contrast
blocks into `@media (prefers-contrast: more)`, so the site answers the OS
request directly - the top-level blocks and the rules nested inside a
utility alike. The site's own light (its washes, the feathers, the hero
stage's glow and the screenshot shadows) goes under the same query.

**Known gap:** grey data fills stand under 3 : 1 in high-contrast light, and
the score histogram's upper bars are one of them. They get the border role
when their area is restyled.

## Primitives

`src/components/ui/` holds the primitives; `EmptyState` and `Skeleton` sit
beside them in `src/components/`. Use them, never a lookalike. When a need has
no row here, add the primitive first.

| Need | Use |
|---|---|
| an action | `Button` (`default`, `secondary`, `outline`, `ghost`, `danger`, `dangerGhost`, and `text`, Material's text button for a link-like "show all"); a navigation that looks like one is a `Link` spelling `buttonClass`, never a `Button` inside a link, which is two Tab stops for one action |
| an icon-only action | `IconButton`, always with `aria-label` |
| a control's name beside it, where the label cannot show | `Tooltip`, on hover and keyboard focus; visual only, so the control keeps its `aria-label`. A rail of them sits in one `TooltipProvider`, which opens the next at once |
| a key or a key combination | `Kbd`, a cap. The reference sheet lays a combination out one cap per key with `KeyCombo`; a hint in passing, at the end of a field or in the palette's shortcut column, is one `quiet` cap for the whole combination. The keys come from `lib/shortcuts`, which both read |
| one value of several | `Pill` |
| on or off | `Switch`, which is `role="switch"` and never a checkbox |
| a fact about something (genre, tag, category, state) | `Chip` with a tone (`neutral`, `muted`, `accent`, `gold`, `success`, `danger`) and a size (`xs`, `sm`, `md`); a link spells `chipClass` |
| a link inside running text (a description, a post, a sentence) | `textLinkClass`, underlined at rest; a link that stands alone stays plain until the pointer is over it |
| a chip the user can take away | `RemovableChip`, the whole chip one button named by `removeLabel` |
| a count or an unread dot | `Badge`; `floating` over an icon rings it in the page colour |
| one lens of two to six | `Segmented`, a radio group with one tab stop whose thumb slides to the choice; `fill` shares a card's width among the segments |
| a page's sections, or the list's statuses | `StatusTabs`, one row that scrolls rather than wraps |
| a panel | `Card`: `raised` by default (the wash and the catch-light), `flat` for a bordered row or block, `sunken` for a well inside either; `interactive` borders it on hover, and a card that must be a link, a form or an article spells `cardClass`. `CardTitle` heads a raised one |
| a title's wide art (the detail header, the Overview's hero) | `MediaBanner` over `lib/bannerSource`: its own banner, else a relative's, shown whole by `BannerImage`, else `cover-wash` |
| a titled page section | a `<section>` headed by `SectionHeader`; it has no chrome of its own |
| an Overview section heading | `SectionHeader` |
| a text field | `Input`; a count is `NumberInput`; several lines are `Textarea`, and a post is `MarkdownTextarea` |
| a labelled control in a form | `Field`: the label above, the control, then a hint or, while there is one, the error; without `htmlFor` it names its children as a group |
| a search | `SearchField`: `sm` in a panel, `md` in a toolbar, `lg` where the search is the page, `inset` as a panel's own top edge; `markFilled` where a query is a filter in force, `busy` while a request is out, `trailing` for a count or a shortcut. Escape empties it and stops there; `blurOnEscape` adds the find bar's second press |
| a native choice | `Select` in a form or a setting; `FilterSelect` and `MultiFilterSelect` in a filter bar |
| a menu of actions, at an element or at the pointer | `Menu` with `MenuPanel`, `MenuItem`, `SubMenu` and `MenuSeparator` |
| a row of a sheet, a panel or a list of choices | `MenuRow`; a link, a radio's label or a Base UI item spells `menuRowClass` with `MenuRowBody`. `menu` size at the pointer and `panel` in a dropdown or a sheet, both 44 px under a coarse pointer, and `touch` for a sheet only a finger opens; `current` for the chosen row, `managed` where the keyboard's place is `data-highlighted`; `MenuGroupLabel` over a group, `MenuRowSeparator` between two |
| an anchored panel, or its phone form | `Popover` (`dropdown` or `sheet`); `panelClassName` for content that draws its own edges, as the bell's rows do |
| a modal sheet from the bottom | `Sheet`, on Base UI's drawer: swipe, dim, Escape and back all close it; `tall` reaches to just under the top whatever it holds, for a list that is read rather than picked from |
| a section that folds open | `Disclosure`; a custom trigger pairs with `DisclosurePanel`; never in a virtual row, whose remount would replay the growth |
| a write receipt | `showToast`; one at a time, held while hovered or focused, longer with an action |
| something a finger flicks away | `useFlickDismiss` (the toast): follows a downward drag at 60 %, dismisses past 40 px or 400 px/s, springs back otherwise, and swallows the click its release fires |
| a dialog | `Modal`: `size` from `sm` to `2xl`, `description` and `icon` in the header, `footer` pinned under a body that scrolls; `alert` for a question that interrupts (`alertdialog`, over other dialogs, answered by its buttons with the harmless one first); `bare` for a full-screen view such as the cover; `dismissable={false}` while something runs that must not be left half done. Escape closes only the dialog holding focus |
| keeping an overlay alive through its exit | `Presence`, `PresenceIf` |
| a row of choices wider than its room | scrolls sideways under a fade at whichever edge hides more (`useScrollEdges` in `ui/scroll-row`), never cutting the last item mid-word, as the status tabs do |
| a wait with no shape | `Loader`; a known shape is `Skeleton`, built from `Shimmer`, which a quick load never shows, inside one `Busy` (a single status with a hidden caption, the blocks silent) |
| a busy icon (sync, refresh, install) | `Spinner` with `spinning`, the only place `animate-spin` may appear |
| nothing to show | `EmptyState`, with a drawn `visual` or, where none fits, `icon` for a plain glyph at 32 px |
| a load that failed | `ErrorState`: the reason in the reader's language (`backendErrorText`, never a raw backend code) and one Retry the user presses; the full form for a page, `inline` for a fold, a footer or a page whose rows are already showing; a later page that failed says why above its own Load more, which is what asks again, and the loaded rows stay |
| adult art while the blur setting is on, and a stranger's picture in a text (`veilsPictures`) | `veil` on a cover or a picture its frame clips, `veil-thumb` on a thumbnail; never a blur picked per site, which is how three places came to show the art unblurred |
| a score picker | `ScoreBars` |
| a season picker | `SeasonPicker` |
| a user's name and face | `UserLockup` |

The menu row covers the context menu, the action sheet, the More sheet, the
sort and preset panels, the palette and the match picker. The rows that
carry more than a label keep a shape of their own: the bell's and the sync
panel's feed rows share the bell's tile, and the phone's settings list has
its own rows (both in the decision log). The tri-state filter options and
the season split's cover rows are still their own and move to it when those
areas are next restyled.

The cards cover the Overview's tiles, the composer, the franchise pane,
the feed's and the forum's rows, the offline entry and three wells, and
since 2026-10-08 the settings lists: their rows sit in a sunken well, so a
row shows its shape against it. Three shapes move with their areas
instead: the borderless code and log wells on `surface-850`, the tinted
notices, and the frames around the virtual lists.


**The Overview's own elements** (2026-10-17), in `components/dashboard/`:
the list shelf (a status's titles as cover spines on a rule in the status
colour), the continue card (one tick per episode up to 40, a bar past it,
a progress ring round +1, and on the catch-up row an outlined tick per aired
episode not yet watched) and the banner's 48-hour strip (the week plan
went on 2026-10-31; the week as a grid is the calendar's), and on the phone the pager (two pages, each the phone's width and its own scroller,
floating dots above the bottom bar). Text on the banner and the cards is `on-cover-edge` on the
`on-cover` scrim (`banner-scrim`) in every look.

## Libraries

Each library below is either in the bundle or approved for it. A new one needs
four things before it lands:

- a measured size, and the headroom in `scripts/bundle-budget.json` it spends;
- a reason no token or primitive covers;
- a row here;
- a line in THIRD-PARTY-NOTICES.md.

| Library | Status | For |
|---|---|---|
| `lucide-react` | shipped | icons |
| `class-variance-authority`, `clsx`, `tailwind-merge` | shipped | variant classes, `cn` |
| `d3-array`, `d3-scale`, `d3-shape` | shipped | chart maths only; the renderer is ours |
| `@base-ui/react` 1.10.0, pinned | shipped: `ui/menu` (the context menu), `ui/sheet`, the dropdown of `ui/popover`, `ui/tooltip` | menu and context menu (typeahead, safe submenu, long press), the one swipeable sheet, flip-aware dropdown positioning. Always controlled, so `useBackClose` and `data-overlay` keep working; wrapped under `ui/` only. The menu cost 40 KiB gzipped in the startup script, the drawer 12 more and the popover 2.5, since it shares Floating UI with the menu. Select and ScrollArea insert a `<style>` and stay unused: a `<style>` without a nonce passes the CSP only while `index.html` carries no inline style for Tauri to hash, a condition `tokens.test.ts` guards and the app must not lean on |

Considered and declined on 2026-09-25:

- **Radix.** A second layer stack beside Base UI.
- **React Aria.** Heaviest, and its press model fights the existing triggers.
- **Ark, Headless UI.** No gain over Base UI.
- **The shadcn CLI.** Brings the templated look; kept as a wiring reference
  only.
- **Vaul.** Unmaintained by its author's notice.
- **Sonner.** Karasu shows one toast at a time, and Sonner has live-region
  gaps.
- **cmdk.** The palette is already a correct combobox with our own fuzzy
  scorer.
- **tw-animate-css.** A second motion vocabulary.
- **GSAP.** Licence terms beside an AGPL project, and an imperative timeline
  model.
- **React Spring.** A spring library for one toast, the same reason Motion went.
- **Motion.** Approved on 2026-09-25 behind a budget, removed on 2026-10-06:
  its one user was the toast's entrance, exit and flick, which CSS keyframes
  and `useFlickDismiss` now do. It cost 17.6 KiB gzipped at start and a
  27 KiB chunk after it.

## Enforcement

`scripts/style-audit.mjs` runs in `npm run verify` and holds every app file to
the vocabulary above. `scripts/style-baseline.json` froze the drift it found
and has been empty since 2026-09-26, so any new finding fails the gate. A
count may only ever fall, lowered with `--tighten` in the same commit. A reasoned permanent exception goes into
`scripts/style-allowlist.json`. `node scripts/style-audit.mjs --stats` shows
where the drift is.

## Mockups before arrangement changes

Every change to how a screen is *arranged* gets three mockups first; the
maintainer picks. A pure restyle that moves nothing does not. The rules:

- **Rendering.** Mockups use the real components with real data, at 405 px
  (phone) and 1232 px (desktop).
- **Themes.** Dark is always shown. Light and both high-contrast variants are
  shown whenever the change touches colour or elevation.
- **Choosing.** The maintainer may mix axes across the three ("B's radius with
  A's motion").
- **Recording.** The choice lands in the decision log below with its date.

## Decision log

- **2026-09-14:** The design-system sync records the identity: dark, dense,
  quiet; one accent; `rounded-lg` controls, `rounded-xl` panels; springs only
  for arrivals.
- **2026-09-25:** The detail header on the phone floats the cover; the facts
  and the action row sit below it (CLAUDE.md, "The phone's detail header").
- **2026-09-25:** Style overhaul decided:
  - The approach is an evolution.
  - Dark, light and high contrast are designed at equal quality.
  - Contrast is its own setting: System, Standard or High.
  - Base UI and Motion are approved, each behind a measured budget.
  - The website stays dark and follows the tokens and `prefers-contrast`.
  - Directions first, then area by area, with three mockups wherever the
    arrangement changes.
- **2026-09-25:** The direction is chosen from three rendered on the real app,
  "Sharpened", "Depth" and "Line". The maintainer picked a mix of them:
  - **Base: Sharpened.**
    - Neutral hairlines instead of the tinted one.
    - Tighter corners, per role: inner 4, control 6, panel 10, sheet 16,
      cover 6 px.
    - One shadow, only for what floats. Depth comes from tone steps and the
      catch-light, and the panel wash only lights the top edge.
  - **Motion: the soft spring from Depth.** Dialogs, sheets and menus arrive on
    a `linear()` spring with a slight settle, and leaving stays quick.
  - **Type: the brand face from Line.** Page titles, headings and the small
    uppercase labels are set in SN Pro at its one weight. Page titles are
    30 px.
  - **The palette**, even steps in OKLCH:

    | Token | Dark | Light | High contrast dark | High contrast light |
    |---|---|---|---|---|
    | surface-950 | `#0b0d12` | `#f4f6f8` | `#050608` | `#ffffff` |
    | surface-900 | `#12141a` | `#ffffff` | `#090b0f` | `#ffffff` |
    | surface-850 | `#181c22` | `#eef0f4` | `#111419` | `#eff2f7` |
    | surface-800 | `#1f232b` | `#e5e8ed` | `#191c22` | `#e3e6ed` |
    | surface-700 | `#2a2f39` | `#d5d9e1` | `#2a2e36` | `#cdd1da` |
    | surface-600 | `#353b47` | `#b8beca` | `#a0a5af` | `#494d56` |
    | ink-100 | `#f0f2f5` | `#1a1e26` | `#ffffff` | `#050608` |
    | ink-300 | `#c8ccd6` | `#343944` | `#edf0f6` | `#14161b` |
    | ink-500 | `#9da3af` | `#494e5b` | `#dce0e6` | `#23252b` |
    | ink-600 | `#868c99` | `#616876` | `#cdd1d9` | `#30333a` |

    In high contrast, `surface-600` is the border role, at 8 : 1 against the
    panel. The accent text and the fill's ink are pushed to 7 : 1. Washes,
    shadows and glass are off.
  - **The boards** compare today, the three directions and the chosen mix
    across ten screens, in dark, light and both high-contrast themes. They
    were rendered by the screenshot harness from the real app.
- **2026-09-25:** Base UI and Motion were measured before they were added.
  The estimate had been a few kilobytes; the build said otherwise.

  | Added to the startup script, gzipped | KiB |
  |---|---|
  | Base UI menu and context menu | 43 |
  | Base UI popover | 34 |
  | Base UI drawer | 22 |
  | all four together, sharing Floating UI | 49 |
  | Motion's `LazyMotion`, `m` and `AnimatePresence`, features loaded later | 16 |

  Offered three ways (no library, Base UI loaded on first use, both in the
  startup script), the maintainer chose both in the startup script, with the
  budget raised by what each one measures when it lands. Icons and hand-built
  buttons stay with the area passes rather than one sweep.
- **2026-09-25:** One row for every menu, sheet and panel. A hover is the
  app's usual `surface-850` step. The chosen row and a managed highlight take
  `surface-800`, because there the fill is the only sign of where the
  keyboard is. High contrast rings both in the border role. The rows of the
  More sheet and the preset and sort panels were 36 px on the phone and are
  44 px under a finger now, like the action sheet's; the sort direction is a
  `Segmented`, which it always looked like.
- **2026-09-25:** One dialog. The confirm, the match picker and the cover
  viewer stopped copying the modal's scrim, focus, Escape and back code and
  became `Modal` with `alert`, a footer and `bare`. A dialog's buttons sit
  in a footer pinned under a body that scrolls, so a tall form on a short
  window keeps them in reach. An alert's harmless answer takes the focus,
  where the confirm used to focus the destructive one. Escape closes only
  the dialog holding focus, so a menu or a confirm inside a dialog closes
  alone.
- **2026-09-25:** One search field. Nine were built four ways at seven
  heights, with four clear buttons. Eight share `SearchField` now, which is
  the list's own field grown into a primitive: a searchbox with its name,
  a clear button that keeps the caret and hands it back, and Escape that
  empties before it does anything else. The command palette keeps its own
  input, a combobox the palette owns. `Input` lost its clear button, which
  only the searches used.
- **2026-09-25:** Forms share `Field`, `Select` and `Textarea`. The settings
  panes' `SELECT` class, the Wrapped year picker's copy of it and the two
  copies of the notes box became primitives; three settings fields that
  wore the select's class became `Input`s; the forum, review and profile
  dialogs label their fields through `Field`, whose error replaces the
  hint rather than sitting under it.
- **2026-09-25:** `Card` has three variants. A skeleton now wears the frame
  of the card it stands in for, and the franchise pane is raised whether a
  title is picked or not; before, the empty pane was flat and the filled
  one raised without the catch-light.
- **2026-09-25:** A skeleton waits a quarter of a second before it fades
  in, in CSS alone, so a load that answers from the cache in that time goes
  straight from nothing to the content instead of flashing grey bars.
  Reduced motion shows it at once, as it collapses every delay. The empty
  states that show a plain glyph take it through `EmptyState`'s `icon`, at
  the 32 px step, where the blocked profile drew a 20 px one in a disc.
- **2026-09-25:** The bell and the More sheet, chosen from three mockups
  each, and the bell mixed across them. On the desktop the bell is
  compact plus a page: the dropdown shows the latest three and leads to a
  notifications page with a filter for all, Karasu's own and AniList's.
  On the phone it is a tall sheet of its own, grouped into today and
  earlier, which the More sheet gives way to; the panel that lay over the
  open More sheet goes. The More sheet stays a list, one destination per
  row, over a two-column list and a tile grid.
- **2026-09-25:** The collapsed sidebar and the palette's recent list,
  chosen from three mockups each. The collapsed rail stays icons only and
  names each one in a tooltip of its own on hover and focus, over a
  labelled rail that needed to scroll and a rail that widened under the
  pointer. The empty palette shows only what was used recently, commands
  and screens and never a title, beside the main shortcuts; everything
  else answers typing.
- **2026-09-25:** The shell's polish, shown as before and after and kept
  as shown. Every floating panel, the detection window included, takes
  the panel radius; every small uppercase label takes the one eyebrow
  spacing; the sync panel's rows wear the bell's tile and glyph. The
  expired-session banner grows in and collapses away, the playback error
  pops in and out, and the pull indicator fades where it stands. The
  detection window's backdrop fades to the panel colour rather than the
  cover scrim's black, which had left its lower lines unreadable in the
  light theme.
- **2026-09-25:** The lists' polish, shown as before and after and kept as
  shown. The toolbar and the filter selects take the eyebrow and the icon
  scale, the selection bar leaves the way it arrives, and the list view's
  score column reads "Score" where the German "Bewertung" was cut. A cover
  in the grid draws its focus ring on its frame, since the frame's clip had
  cut the ring off the link inside it, and a cover too narrow for both
  quick actions shows the one that fits rather than a clipped second.
- **2026-09-25:** The detail page and its editor, shown as before and after
  and kept as shown. The title takes a heading step of its own on the type
  scale and the native title the body step, the cover floats on the one
  float shadow, and the action row's icons and the links' glyphs take the
  icon scale. The label over the chosen score bar takes a gold-ink token,
  white on the light theme's dark gold where near-black was unreadable,
  and the tag field shows its focus on its border.
- **2026-09-25:** The franchise graph loses its fold. Three places for the
  collapse button were mocked, since under the node it sat on the relation
  line, and the maintainer chose none of them: the button and the folding
  go, and every related title is always drawn.
- **2026-09-25:** The status button and the +1 buttons, chosen from three
  directions (tinted, neutral with a dot, a refined solid). A status or the
  +1 carries its colour as a tint: `tint-fill` mixes `--tint` into the
  panel with a rim at half strength and keeps the page's own ink, the
  status adding its dot; over cover art `tint-fill-on-cover` puts the same
  tint on the cover controls' near-black with a glyph lifted toward white.
  High contrast drops the tint from the fill and draws the rim in ink, since
  a raw status colour fell under the 3:1 border obligation; a chosen tint
  there takes a fill and a doubled rim, and forced colours the system
  highlight, so a choice never shows by colour alone. The hover waits for a
  real pointer, or a tapped +1 stays lit on a phone.
  The status button's progress reads in `ink-300`, since `ink-500` fell to
  4.4:1 on the paused tint under the pointer.
- **2026-09-25:** The main buttons and the chosen chips, chosen from three
  directions (all tinted, two tiers with a solid confirm in dialogs, a
  refined solid), and all tinted won. `Button`'s default, the chosen
  `Pill`, the chosen season year and the not-found link take the accent
  as a tint with the page's ink, as the status and the +1 do. A pill that
  stands for a status takes its `tint`: the status dot on every choice and
  the status tint once chosen, never the accent, so the edit dialog and a
  profile's lists read like the quick editor. On a search or season cover
  too narrow for two circles the quick add stays for a new title and the
  editor for a listed one, the status badge giving way. Checkboxes, switches and count badges stay solid: their fill
  is the statement.
- **2026-09-26:** The overview, chosen in two rounds. Of three arrangements
  (continue first in one column, two columns with a rail, compact on top)
  the maintainer took the compact one and asked for three designs of it
  (panels, a typographic timeline, chips); the panels won, with each figure
  centred in its own unit. Under the banner sits one panel of four
  figures, each a tinted glyph over the number and its label; then one row
  of each continue strip, its count and "Show all" in the header's rule;
  and this week and airing soon side by side as panels with the heading
  inside the frame, a hairline between rows and when as a one-line chip.
  The section header keeps its title whole and lets the meta line give
  way, where the title used to lose to it ("Die…" on a phone).
  A third round asked for the figures to be more compact: the glyph beside
  the number put each unit off centre on the phone, where two columns hold
  labels of different widths, so the maintainer kept the glyph above and
  took the tightest stack that still reads - a smaller glyph circle, the
  number one step down, and closer spacing - on both shells.
- **2026-09-26:** The hero reads the same in every theme. Its frame is the
  cover near-black, since the art's feathered edges faded into the light
  theme's white page as a grey band; the kicker is a neutral near-black
  plate the art shows through a little, with only its text lifted toward
  the accent (`tint-label-on-cover`) - a first, fully tinted plate was
  judged too coloured; and the score over cover art, there and on every
  cover's badge, is one bright gold in every theme (`on-cover-gold`),
  where the light theme's text gold went dark on dark; the 18+ mark, the
  complete glyph and the reveal chip followed the same day
  (`on-cover-danger`, `on-cover-success`, `on-cover-edge`). In high contrast,
  glass over cover art turns solid in that near-black, not the page's
  panel colour, which had left the carousel's white dots on white.
- **2026-09-26:** The calendar's week moved into a bar of its own, chosen
  from three mockups (two rows, a week bar, one compact row) after the
  phone header broke - the Japanese subtitle stood one glyph per line. The
  bar sits beside the lens and view switches on a desktop and takes the
  full width on a phone, where the subtitle is dropped; the export moved
  up beside the title. In the stacked views (tiles, agenda) a run of days
  with nothing airing folds into one muted line ("Monday - Friday ·
  Nothing airs"), today always standing alone; the week grid keeps its
  seven columns, because there the position is the date. The maintainer
  asked for the choice to hold for every view, not only the agenda.
  "This week" sits inside the bar before the next arrow, so neither arrow
  moves under a second press; the phone leaves it out, at the
  maintainer's word, and steps back with the arrow.
- **2026-09-26:** Settings, chosen from three mockups each. Appearance is
  three cards by what a setting changes - colour, size and density,
  language and motion - with the theme as three miniatures of the window
  (the system one split corner to corner) over native radios, and the
  contrast as a segmented switch beneath them. On the phone the pane list
  is one card of rows, each an accent-tinted glyph, the pane's name and a
  line of what it holds. The account and AniList panes became one,
  "Account" ("Konto"): the sign-in first, then "In Karasu" and "Kept on
  AniList" as group headings, so it reads at a glance what another client
  sees too; an old link to the AniList pane lands there.
- **2026-09-26:** Two more settings arrangements, three mockups each. On
  the phone a row whose control is a field, a select or a button stacks:
  the label and its hint across the card, the control beneath at the full
  width, so no hint is squeezed into a column beside a wide select; a
  switch stays on the right, and the desktop keeps label and control side
  by side. The Jellyfin card leads with its connection: signed out, a
  well holding the server search, the address and the sign-in with its
  explanation; signed in, a status line naming the server and the account
  with Test and Sign out beside it. Beneath, the device filter and the
  external address are labelled fields with their explanations as hints,
  and Save stores just those two.
- **2026-09-26:** Three social arrangements on the phone, three mockups
  each; the desktop keeps its own. A profile's header stacks: the avatar
  beside the whole name and its badges, the counts and the AniList link
  under them, then Follow or Edit profile across the width, so no name is
  cut short and the button sits under the thumb. The forum's categories
  become one select, "Category: all", instead of six rows of chips, the
  lenses above it staying chips. The composer's toolbar keeps one row: the
  six marks used most (bold, italic, strike, spoiler, link, image), a
  "More" menu holding the rest, and Preview at the end.
- **2026-09-26:** The website takes the app's vocabulary, shown as before
  and after in both contrasts. Its copied button, card and pill match the
  app's; radii go by role, with a device corner for the phone screenshot;
  one eyebrow, in the accent over a section and muted over a group; chips
  outlined on the inner radius, as the app's are; panel edges on the hair
  line; shadows and the lightbox scrim from tokens; the feathers take
  their colours from the accent. The download button is the app's main
  action, the accent as a tint, rather than a solid fill of its own.
- **2026-09-26:** The Android home-screen widgets take the dark tokens,
  shown as before and after: surface-950 with a surface-800 edge, the
  title in the default accent's text shade, rows in ink-100 and the footer
  in ink-600, which lifts it from 4.0 : 1 to 5.8. The widgets cannot read
  the stylesheet, so `tokens.test.ts` reads their resources and holds them
  to it, as it does the window's background.
- **2026-09-26:** Adding a title from its detail page follows the "Default
  status" setting again. The button splits: its label adds with the default
  at once, the chevron opens the six statuses with the default marked in its
  place (B of three mockups), and on the desktop a resting mouse opens them
  too, without taking focus. The phone, which has no hover, keeps the
  chevron.
- **2026-09-26:** A status colour below 3 : 1 in the theme on screen says so
  in its row of the settings, with the ratio (B of three mockups), for every
  colour and not only a picked one. The two defaults that failed it in the
  light theme moved instead of being warned about: Watching from `#3fb950`
  to `#2f9e47` and Paused from `#d9a13b` to `#b87a14`, the same hues a step
  darker, now at least 3.1 : 1 on every page and panel. A saved palette that
  still holds a retired default follows the move; a colour the user chose
  stays.
- **2026-10-04:** A title without an AniList banner no longer shows a blurred
  copy of its cover (A of three mockups, over B, a colour wash alone, and C, no
  wide frame at all). It borrows the nearest relative's banner - prequel first,
  then parent, sequel, side story and spin-off, then compilation, summary,
  contains and alternative, then source and adaptation, never a character or
  other relation - shown whole like its own, under its own veil and never past
  the content filter. With nothing to borrow it wears `cover-wash` in its
  cover's colour. The phone surfaced it: of the Fall 2026 top 50, 31 had no
  banner a week into the season, and 20 of those had a relative to borrow from.
- **2026-10-04:** The detail page's two community cards pair up by the width
  their section gets, not the window's (A of three mockups, over B, every other
  count in a narrow chart, and C, the counts staggered over two lines). They
  sit side by side only where each keeps every count and every legend label
  whole. Narrower, the score chart takes the full width with the status card
  beneath it, as on the phone. A status legend falls to one column wherever two
  no longer fit, so no status name is cut. A narrow desktop window surfaced it:
  at 768 px with the sidebar open the ten counts ran together and the legend
  read "Ab…", "Gep…".
- **2026-10-05:** Karasu's own title language sits in Appearance under
  "Language & motion", as a Select beneath the interface language (A of three
  mockups) with the example from C under it: one title from the list, spelt
  the way the lists will spell it, the native line in Kosugi Maru. A link
  from the AniList pane's note lands on the row centred and outlined in the
  accent at 40 % on a 5 % wash until the first press, the same vocabulary as
  a comment a thread link lands on.
- **2026-10-05:** Android's battery exemption also sits in the card it slows,
  "Background notification check", under the interval behind a hairline, as
  the same row the Jellyfin card keeps under its tracking switch. The card's
  old hint sent the reader to Detection → Jellyfin, a row a phone without
  Jellyfin never shows. The row's hint names no phone maker: vendor rules
  change by firmware, so it links dontkillmyapp.com, which keeps them per
  phone.
- **2026-10-05:** A bell row about an activity or a forum comment says which
  one, as a quote block under its verb (C of three mockups, over A, a second
  line, and B, the subject run on from the verb): a hairline rule on the
  left, the words in `ink-300` and two lines at most, and a list activity's
  cover beside them at 24 px. A group names its subjects on one line, their
  covers in front. Explicit art is veiled by the blur setting and never
  revealed there, since the whole row is the press; a title the filter hides
  takes the block with it and leaves the row. The maintainer surfaced it:
  a row reading "Mikan liked your activity" did not say which one.
- **2026-10-05:** The titles muted for new-episode notifications are listed
  under the switch they belong to, indented behind a hairline rule, and leave
  with it when it is off (B of three mockups, over A, a card of their own
  after the tracking card, and C, removable chips). Each row is a link to the
  title and a cross; muting itself lives in the context menu and the long-press
  sheet of a title being watched, since that is where the noise is noticed.
- **2026-10-06:** Motion leaves the app, decided by the maintainer as part of
  "optimise what can be optimised". The toast keeps its look: it rises on the
  soft spring (`rise-in`), leaves on `rise-out`, and goes with a downward
  flick through `useFlickDismiss`. Replacing one toast with the next now
  swaps at once with the new one's entrance, where Motion waited for the old
  one's exit.
- **2026-10-06:** Comparing lists with another user is a tab of its own,
  "Vergleich" beside "Listen", only on someone else's profile and only signed
  in (A of three mockups, over B, a compact form above the Lists tab's list,
  and C, the same at the head of the overview). The tab shows the figures,
  the widest disagreements on the viewer's scale and what the other person
  rated that the viewer has not seen; the one-line strip in the Lists tab
  stays. An affinity in per cent appears from ten titles both scored, and a
  value below zero is shown as a number with a real minus sign.
- **2026-10-06:** On a Wayland session the hotkey row's hint says the desktop
  owns the key, a status line under it gives the desktop's answer, and a
  button opens the desktop's own shortcut dialog where it has one; Windows and
  X11 keep the row as it was (a before/after board, accepted as shown).
- **2026-10-06:** Custom lists are managed in Settings › Account › List
  display as rows inside the card (A of three mockups, over B, today's chips
  each opening a menu, and C, a dialog behind a "Manage lists" button): a
  Segmented control for Anime and Manga, one row per list with its member
  count, a pencil that renames in place and a bin that asks first, and a field
  that adds a list at the end. The list's filter panel links there.
- **2026-10-08:** The quick editor's status choices stay a 3×2 grid of
  tiles, each with its colour dot above the full status name, and the
  desktop dropdown is 400 px wide instead of 380 (C of three mockups, over A,
  a two-column grid, and B, a wrapping row of pills with dots). The German
  names ("Abgeschlossen", "Abgebrochen") read whole instead of cut at the
  tile's edge.
- **2026-10-08:** An open settings pane on the phone heads itself with one
  row: an icon back button named "Einstellungen", the pane's tinted glyph
  circle from the list (red for Erweitert) and the pane's name as the
  page's h1 (C of three mockups, over A, the back button on its own line
  above a heading, and B, the back button and the heading without the
  glyph). Before, an open pane never named itself.
- **2026-10-08:** The content filter is a Segmented control of its three
  levels with the chosen level's meaning under it (A of three mockups,
  over B, three radio rows each with its own hint, and C, a Select in a
  settings row). The slider and the three text buttons beside it, which
  said the same thing twice and named nothing to a reader, are gone.
- **2026-10-08:** A profile's Lists tab filters with the Anime and Manga
  pills and, at the row's end, one Select of the six statuses, each option
  carrying its count ("Schaue (14)") (C of three mockups, over A, the pills
  and the statuses in one row that scrolls sideways, and B, a Segmented
  control for the type over a scrolling row of statuses). The filter is one
  row at every width; before, the phone wrapped it to three.
- **2026-10-12:** The sync panel opens with one sentence of what is happening,
  the budget bar under it (a countdown while AniList holds requests back) and
  a line saying what the budget is, then lays everything on one time axis:
  the last requests above, a "now" rule with what runs and what waits, and
  the planned passes and list refreshes below (B of three mockups, over A,
  the same three groups as stacked sections with "now" first, and C, three
  tabs under the head). Every request names its sender in words; the raw
  operation, timings and per-source counts fold away under Details. It grew
  from 304 to 380 px.
- **2026-10-12:** Decided from the first Impeccable critique, each built
  through its own mockups or before/after board:
  - One editor, saved as it is touched (superseded the same day, see the
    next entry for its shape).
  - A right-click on a title offers the title's actions and links only;
    Back, Forward, Reload, the palette, Settings, Search and Sync stay for
    a right-click on the page itself.
  - A card's "on your list" mark leaves the action corner and becomes a
    status mark on the cover, so that corner holds buttons alone.
  - An action repeated on every row (the list's +1, the library's Play)
    is a neutral icon button that takes the accent on hover and focus;
    the accent stays for the one primary action of a region.
  - The default Rewatching colour moves away from Watching's green.
  - On the desktop, Search folds its filters behind one "Filter" control
    and the forum's categories become one select, as on the phone; this
    replaces the desktop half of the 2026-09-26 forum entry.
- **2026-10-12:** A card for a title already on the list marks it with a
  status point in the cover's top corner, beside the 18+ badge where there
  is one, named for screen readers and titled for the pointer (C of three
  mockups, over A, the status as a word in the status colour on the meta
  line, and B, a tinted status label on the art, which a phone's narrow
  cover cut short). The status ring stays; the action corner holds buttons
  alone.
- **2026-10-12:** The entry editor every list, card, franchise rail and
  context menu opens is one compact dialog, saved as it is touched with a
  receipt and Undo, and fits an 800 px window without scrolling: on the
  left the quick editor's status tiles, the progress stepper and the flat
  score bar; on the right tabs for notes, dates and custom lists; Remove at
  the foot (A of three mockups, over B, one column with the same tabs, and
  C, two columns with everything open). A first round of three, the quick
  editor with "More" unfolded in a dialog, a side panel or a dropdown, was
  rejected outright as taking too much room. On the phone it is a sheet in
  the same order, one column. The detail page keeps its quick editor.
- **2026-10-12:** On the desktop, Search's filters fold behind one
  "Filter (n)" control that unfolds them above the results, the phone's own
  pattern on every width (A of three mockups, over B, a popover like the
  list's toolbar, and C, genre, year and sort left open with the rest
  behind "More filters"). The forum's category is one labelled filter in
  the filter bars' shape, right after the lenses (C of three, over A, a
  native select at the row's end, and B, a native select on a row of its
  own); the phone keeps its native select.
- **2026-10-12:** On the desktop, a full markdown composer (an activity,
  a thread, a review, a bio) shows its toolbar only while the field is
  focused or holds text, all thirteen marks then, as a reply's compact
  composer already did (C of three mockups, over A, the phone's six marks
  and More, and B, all thirteen always shown in four groups). The phone
  keeps its folded row at all times.
- **2026-10-12:** An own profile with no favourites offers "Edit
  favourites" inside its empty state, under a sentence on what favourites
  are, and nowhere else (B of three mockups, over A, the button alone in
  the empty state, and C, a "Favourites" header row carrying it always).
  A place the profile in use cannot open stays in the sidebar, greyed with
  a lock, and says on hover and focus what it needs: Activities and
  Wrapped an AniList account, Statistics any profile (B of three, with the
  maintainer's addition of the hover; over A, hiding them, and C, one
  sentence in their place). The phone's More sheet writes the reason under
  the row, since a touch has no hover. `lib/navLock` is the one rule.
- **2026-10-12:** The `xs` chip stays at 10 px: it is the dense chip for
  short words in tight rows (genres, tags, forum categories, a profile's
  badges), and the type table now says so beside the 12 px rule for
  chips from `sm` up, which had read as a contradiction. The Advanced
  settings pane stays red in the pane list: it holds the risky operations
  and opens on a warning, so the colour is the warning's first line, not a
  fault (asked after the first Impeccable critique, kept).
- **2026-10-12:** The website is one short page, rethought after the
  first Impeccable critique. Its goal is to bring people in: install it,
  report what breaks, join the community. Its first readers are AniList
  power users. The page has a centred pitch, then the three downloads
  with every caveat beside them (no code signing, experimental Linux,
  sideloaded APK, no macOS). Below that sit the anime grid screenshot and
  a "What changed" card, which reads the newest Added, Changed and Fixed
  line from `CHANGELOG.md` at build time. After them come a panel asking
  people to try it and report back, and the FAQ. C2 of three variants of
  the "everything on one page" structure won, over C1 (the feed beside
  the pitch, which left a gap under the buttons) and C3 (a full-width
  screenshot with the changes laid on its edge). That structure had won
  over a comparison with anilist.co and an open testing programme.
  Removed: the animated hero scene, the trust strip, the eleven feature
  sections, the gallery, the platform cards and the closing call to
  action, together with the `motion` dependency. Kept: the honesty, the
  feathers and the tokens.
- **2026-10-12:** The website gains a gallery, "The app, as it is",
  between the changelog card and the join panel: six desktop captures in
  three columns, with a toggle to four Android ones, each opening in the
  lightbox. B of three mockups won, over A (one strip of desktop and
  phone shots scrolled sideways, five visible at a time) and C (the big
  screenshot switched by thumbnails, with a phone laid over its corner).
  On the desktop the changelog card now takes the screenshot's height and
  fades out whatever does not fit.
- **2026-10-13:** After an update Karasu shows once, over the first screen,
  what changed: CHANGELOG.md word for word in English, compact (the first
  five lines without the intro, then "Show all N changes" for the whole
  section; six lines or fewer show whole), with a release a Nightly user
  crossed as a fold under the new lines (C of three mockups, over A,
  everything stacked with the intro first, and B, the groups on tabs). At
  the maintainer's word, About opens exactly the same view, not a list of
  its own, and no text sits in a frame: the folds are plain rows. About's
  entry is a "Changelog" button beside "Check for updates" (C of three,
  over A, a link after the version line, and B, a card of its own); a store
  build keeps it in its shortened Updates card.
- **2026-10-14:** What's new is as tall as its text and never more than
  80 % of the screen, on the phone and the desktop alike, at the
  maintainer's word after the first Nightly showed one line in a sheet that
  filled the phone: the phone's sheet is no longer the tall one, and the
  desktop dialog takes the same limit instead of the window's height.
- **2026-10-16:** Search with nothing typed browses, as AniList's own search
  page does: anime show Trending now, Popular this season, Upcoming next
  season, All-time popular and Top 100; manga Trending now, All-time
  popular, Popular manhwa and Top 100; characters and staff Birthdays today
  and Most favourited; users and studios keep their prompt. Each section is
  a section header with "Show all" over one row of covers cut to the
  covers-per-row setting, the Top 100 is ten ranked rows (rank, cover,
  title, genres, score with its user count, format and season), and a
  person is a portrait card (A of three mockups, over B, a sideways strip of
  twelve covers per section with the lens chips kept, and C, trending at
  full width over the seasons in rows of four beside a compact top ten).
  The four lens chips go, since "Show all" opens the same views with a
  heading and a way back.
- **2026-10-17:** The maintainer orders a redesign, not an evolution: the
  Overview read as AI-generic in its arrangement, frames, colour accents,
  transitions and highlights, while its content stays. Fixed by him: dark
  leads, the default palette and accent stay, quiet, the fonts stay, close to
  Material Design 3. This supersedes principle 2 and the "small uppercase
  labels, hairline rules" half of principle 1; both are rewritten when the
  foundation lands.
  - **The foundation, app-wide at once** (his choice over "shell and Overview
    first"): no hairlines or frames round surfaces, tone steps instead; no
    wash or catch-light; sentence case for headings and labels; navigation
    selection as a tonal pill instead of the accent rail; text buttons and
    chips in Material's manner; larger corners per role (banner 28, panel 16,
    cover 12 px). Text on artwork is light on the fixed dark scrim in every
    look; high contrast outlines every surface and lifts muted text a step.
    Every other screen keeps its arrangement and gets a before/after board.
  - **The Overview's arrangement**, dictated by him after three rounds of
    mockups (Material restyles of today's layout, then three layouts after a
    reference he supplied): the sidebar; in the middle the banner with
    greeting, search and the image's source, My lists, Continue watching and
    reading, This week, Coming up, anime and manga recommendations; on the
    right the detected title when something plays, the statistics, his own
    AniList activity to the window's end and today's birthdays, small. Coming
    up shows what this week does not: later episodes and planned titles.
  - **Elements of its own**, picked from a round of three sets: the lists as
    a shelf of cover spines on a rule in the status colour, one tick per
    episode on the continue cards, a progress ring round +1, This week as a
    timetable with a now line, and a 48-hour strip in the banner. Not taken:
    the activity thread, the figures-first statistics, a signature corner and
    landscape continue cards.
  - On the Overview the detected title moves into the right column and the
    floating detection window steps back there on the desktop; everywhere
    else it stays the shell's. His own activity costs one uncached request
    per visit, waits for the lists, and pages by button only.
- **2026-10-17:** On the phone the Overview is two pages side by side: the
  middle as it was, then the statistics and his own activity (the detected
  title stays in the dock above the bottom bar). The next page peeks in at
  the right edge, and floating dots above the bottom bar say which page is
  showing and switch on a tap (C of three mockups, over A, dots with the
  page's name at the top, and B, two named tabs at the top). His words: the
  statistics sat too far down the single column.
- **2026-10-17:** The detail page is rearranged. On the desktop B of three
  mockups: the title, native title and facts in the banner, a column on the
  left that stays while the page scrolls (large cover, the progress band with
  status, ticks and next episode, information, links) and everything else
  one under the other on the right (over A, tabs under today's header, and
  C, the Overview's banner card). On the phone his own mix: a tall banner
  with cover, titles and facts bundled in it, the progress band, then
  description (with "View franchise"), alternative titles, information, tags,
  episodes, trailer, other people's lists, the community score, cast and
  staff, related titles, reviews and external links; tags, trailer and
  related placed by Claude where his list had none. This supersedes the
  phone header of 2026-09-25 that floated the cover. Cast, episodes, trend
  and reviews stay folds that load when opened, since open ones would spend
  requests on every visit.
- **2026-10-17:** The lists take B of three mockups on the desktop and the
  phone: the statuses become a column on the left with their colour and
  count, with the custom lists under them, in place of the tabs (over A,
  status chips above the search, and C, one page grouped by status). On the
  phone the column is a picker field above the grid, and a swipe still
  steps through the statuses. The covers take the Overview's card (title,
  count and ticks on the picture, no status frame), and the toolbar becomes
  one search bar. A touch cover keeps the +1 alone, since a long press
  already reaches the editor and two circles hid the score.
- **2026-10-17:** The season page takes a mix of two rounds of mockups: B's
  format column with C's broadcast cards (round one: A, a season banner with
  format chips, and C alone were passed over), and in round two A, the year
  with arrows at the top of the column and the four seasons as a 2×2 field
  beneath (over B, a grid of years and seasons, and C, a year list with slim
  rows). Each card carries cover, title, format, episodes, score, up to three
  genres, the next episode as a countdown and the list state or a Plan button.
  On the phone the column becomes the year with arrows, the seasons as one
  row and a format field above the cards.
- **2026-10-17:** The calendar takes C of three mockups, the column the lists
  and the season page already stand on (over A, a timetable on an hour axis,
  and B, a week strip with today, next up and missed). The column holds the
  week with its arrows and "this week", My shows / Everything with a count,
  and the view (week, tiles, agenda); the .ics export is a small icon beside
  the title. Week is seven columns of picture cards, tiles are covers by day
  with the time on the art, agenda is rows of cards, two abreast on the
  desktop. On the phone the column turns into the week stepper, a field for
  My shows / Everything and two icons for tiles and agenda.
- **2026-10-17:** Statistics takes A of three frames, the column the lists,
  the season page and the calendar stand on (over B, a profile stage with
  three large figures, and C, every section on one long page). The column
  holds the profile with its AniList link, Anime/Manga, the five sections
  and Wrapped; the charts take the width beside it. The key figures become
  tonal cards instead of numbers under an accent stroke. On the phone the
  sections are a field that opens them in a sheet.
- **2026-10-17:** Search takes A of three mockups, the column the lists, the
  season page, the calendar and statistics stand on (over B, a Material bar
  holding the scope with filters as chips and shelves that scroll sideways,
  and C, a search stage over the season art with a top-ten rail). The column
  holds the six scopes and every filter; the large rounded search bar and
  the sections take the width beside it. Discovery covers take the
  Overview's card: title and meta on the art, score top left, and one circle
  top right, the quick add for a new title or the editor for a listed one
  (two hid the score on a narrow cover); the list state is a point in the
  meta line. On the phone the scope is a field and the
  filters open from a button, both as sheets.
- **2026-10-18:** A title always sits under its cover, never on the art,
  decided by the maintainer after a run of screens on the Overview's caption
  card. The lists, search and recommendations, the calendar's tiles and the
  Overview's continue row draw the title and its meta line (and the episode
  ticks, where a card has them) beneath the cover; on the art stay only the
  small marks: score, time, the list-state point and one action circle. A
  title on a banner (the detail page, the Overview) is not a cover title and
  keeps its place.
- **2026-10-18:** The profile takes A of three column variants: the full
  banner header stays across the page, and the old tab strip becomes a
  column beneath it beside the content, with an icon and the follower and
  following counts per section (over B, a profile card at the top of the
  column, and C, a small name in the column with the header as a card over
  the content). On the phone the column is a field under the header that
  opens the sections in a sheet.
- **2026-10-18:** Every cover is one width across the app, at the
  maintainer's word after the search page's score and add button crowded
  each other: the covers-per-row setting now says how many covers fill a
  full-width page, and a grid beside a column draws fewer covers of that
  same width rather than the same count squeezed. The one corner control
  sits bottom right on a narrow cover and moves top right only where the
  score and it fit side by side.
- **2026-10-18:** Activity and Forum take A of three column variants (over
  B, the composer or the search and New thread inside the column, and C, a
  filter-only column beside a two-column feed). Activity's column holds the
  feed (Following, Everyone, Just mine) and its kind (everything, status
  updates, anime entries, manga entries), the composer and the feed beside
  it; Forum's holds Browse, Search and Subscribed, then the categories as a
  list, with New thread as a small icon by the title. On the phone each
  column is a field that opens it as a sheet.
- **2026-10-18:** Three more pages take the column. Notifications take B:
  Mark all read at the top of the column, then the source (All, Karasu,
  AniList) and a new filter by kind (new episodes, likes, replies, new
  followers, forum, Karasu's notices) over what is already loaded. The local
  library takes B: the folder card with Rescan and Change, then the sections
  as jump marks with their counts, every section still drawn beneath each
  other. The person page takes A: picture, name, favourite and facts as a
  standing card in the column, as on the detail page, with the description,
  the roles and the voices beside it. On the phone each column sits above
  the content.
- **2026-10-18:** Settings keep their column and take the other pages'
  shape: the same width and pill rows, the title with 設定 at the top in
  place of a small label, no dividing line, and the pane's name and one-line
  summary over its cards, which start beside the column instead of centred.
  The phone's pane list becomes tonal cards. A restyle that moves no
  setting, so a before/after board rather than three mockups.
- **2026-10-18:** Wrapped takes C of three frames (over A, Save at the foot
  of the column, and B, a strip of export choices over the poster): the
  column holds Save at the top, then the period (year or season and its
  pick), the template, the format and the size, and the poster stands on a
  lightly tinted stage beside it. The poster itself is the exported picture
  and does not change. On the phone the column sits above the stage.
- **2026-10-18:** After a critique of every surface (28 of 40, the seams
  between pages the main finding), the column pages share one frame:
  `PageColumn`'s `ColumnPage` (a 15rem column inset 20 px, the content 8 px
  beside it, on the page's own scroller or on `<main>`'s) and `PageTitle`,
  the title in `text-page` with its Japanese line under it on every column
  page and on the phone, and the page's one action (export, New thread,
  Mark all read, the phone's list buttons) at the end of that line. 22 px is
  the size at which "Benachrichtigungen" holds one line in the column. Mark
  all read left the rows for that spot, since a row there reads as a
  filter. The tonal cards that had no edge in high contrast carry
  `surface-outline`. Profile and Wrapped lose their pills and native
  selects: the profile's type is `Segmented` and its status the lists' own
  picker, Wrapped steps its year with the season page's arrows and sets
  format and size with `Segmented`, the pixel size written under them.
  AniList's average loses the star that marks the user's own score. The
  season page's two show filters are switches. The activity cover moves to
  the trailing edge so every row's text starts at one line. On the phone
  Wrapped folds its choices into a field that opens them as a sheet, under
  the title and over Save, so the poster is on the first screen; this
  replaces the column above the stage of the entry before, at the
  maintainer's word after the critique.
- **2026-10-18:** A second critique (30 of 40) and its findings, taken
  together with the maintainer. The calendar's week runs seven days from
  today, as the Overview's does, so "the whole calendar" opens on what the
  strip promised; the arrows still step seven days. Statistics draws the
  status split once, as the sunburst's inner ring, and the status bar only
  where there is no sunburst. Stepping an episode is "+1" in figures on
  every button that does it (`PlusOne`), so the plus glyph means adding a
  title and nothing else. AniList's average carries no star anywhere,
  the detail hero and the Top 100 included. Progress under a cover is one
  component, `ProgressMarks`, on the lists and the profile's lists, and the
  line inside the cover is gone; the profile's favourites stand on the
  app's cover grid. A spoiler in a quote is the feed's chip, inert there
  (`SpoilerMarks`). Staff roles, occupations and languages read in the
  user's language where AniList's English is known. Column pages that
  load show their frame as skeletons instead of a spinner or a blank page.
  The Wrapped poster takes the dark palette's accent in every theme, since
  the poster is dark in every theme and the light theme's darker shades
  vanished on it, the exported file included.
- **2026-10-18:** A final polish of the column pages, refinement only. A
  column's groups part by space alone (`ColumnLabel`, space above every
  label but the first); a line stands only before the last group when that
  group's links leave the page (Activity's profile, Statistics' Wrapped and
  AniList). The lines between statuses and custom lists, scopes and
  filters, formats and switches, and the calendar's two groups went. Every
  column row is `columnRow`, every phone field `PickerField`, so the six
  hand-built copies of each can no longer drift apart.
- **2026-10-18:** The phone Overview's pages fill the phone's width and
  each scrolls on its own. The next page no longer peeks in at the edge,
  which read on the phone as an Overview that did not fit the screen
  (maintainer's report, with a screenshot); swiping stays, and the dots
  still say there is a second page. Each page keeps its own place, so
  reading the activity never moves the lists. One's own activity, on the
  phone and beside the desktop page alike, shows five entries and five more
  per press of Load more, and is never a box of its own to scroll through.
- **2026-10-19:** The Overview gains a Catch up section (#79), the
  maintainer's pick of three (a section of its own, the titles marked
  inside Continue watching, a list in the right column). It sits right
  above Continue watching and reading and shows every airing anime on
  Watching or Rewatching with aired episodes not yet watched, by AniList's
  own schedule, as continue cards: "N new" on the cover, the next episode
  under the title, +1. The continue row then leaves those titles out, so
  none shows twice, and the section is gone while nothing is owed. An
  aired episode not yet watched is a third tick state, an accent outline
  between the filled ticks and the grey ones, so it reads in every look
  without a new colour.
- **2026-10-20:** A voice actor's page gains a Roles section (#81), the
  maintainer's pick of three (cards under each year, rows under each year,
  a ledger with the year beside). Every voice role AniList lists, grouped
  by the year its title started, newest first, with Upcoming ahead for a
  title that has no date yet, as cover cards: the character's face over
  the cover's corner with a ring in the page's surface, the title, the
  character's name, then the format and the role's weight in one line, a
  main role in the accent. The cover opens the title, the face and the
  name the character. Twenty-five roles a request and the rest behind a
  Load more button, so a prolific actor's few hundred roles never cost a
  burst; the count stands in the header only once every page is in.
  Appears in and Characters stay above it as the quick summary. The same
  day, at the maintainer's word, the character page lists its appearances
  and the studio page its productions in the same cards, the Japanese voice
  actor's face on a character's, the main-studio mark in the accent on a
  studio's; their popularity strips went, since the year list holds every
  title the strip sampled. The undated group reads "No date yet" rather
  than "Upcoming", because a cancelled title has no date either.
- **2026-10-22:** Statistics takes more charts and less air, at the
  maintainer's word after a look at a plot catalog (anyplot.ai): all three
  sets of three mockups (A, the scatter of every scored title against the
  community, harsher and kinder per genre, what gets finished per genre;
  B, taste over time, the weekday and month rhythm, the days to finish per
  format; C, rewatches and the remaining time as figures, where the watch
  time went, series length with its mean score), then in a second round D
  of three arrangements: the cards pack at their own height in two columns,
  three from 2xl (over E, three compact columns at every desktop width, and
  F, the stretched two-column grid). A measurement shown once: the radar,
  the tag treemap and the formats card went, since the ranked lists and the
  sunburst's outer ring carry the same numbers. The key figures are one
  compact tile row, four across, eight on a wide window.
- **2026-10-25:** A profile names its mutuals and the viewer can remove a
  follower, both from AniList's change of that day. Three mockups each (A, a
  Mutuals tab in the column with its count beside Followers and Following
  and a quiet person-with-a-cross button on each of the viewer's own
  followers; B, an All · Mutual switch over the follower list and the removal
  behind a "…" menu; C, a strip of mutual faces over the follower list and a
  text button). A was picked by the agent while the maintainer slept, and
  stays open to the maintainer's change: the tab keeps the column's one pattern, its
  count rides on the request that already counts the followers, and C's
  strip would have cost the follower tab a second request. Removal always
  asks first, names the person and offers no Undo, since only they can
  follow again.
- **2026-10-25:** The own profile moves to the titlebar, at the maintainer's
  word: the avatar and the account's name sit right of the bell on every
  desktop screen and open the profile (B of three: the avatar alone, the
  avatar with the name, and the avatar opening a small account menu). Every
  other way there went with it: the avatar and name at the foot of the
  sidebar, where the sync line now stands alone, and the Overview rail's
  "Profile" link. The phone, which has no titlebar, gets the same row at the
  head of the More sheet, and the palette a "My profile" entry.
- **2026-10-31:** One week, in the calendar. The Overview drew this week as a
  timetable (the hour downwards, a now line) while the calendar drew the same
  seven days as columns of stacked cards, two shapes for one thing (C of
  three: the timetable in both, the calendar's columns in both, and the week
  in the calendar alone). The Overview's week plan went; "Coming up" now
  lists the next episodes of what is watched or planned from now on, this
  week's included, and carries the "Full calendar" link the plan had. The
  banner's 48-hour strip stays as the glance.
- **2026-11-04:** An activity's author who supports AniList carries the
  profile's gold donator chip beside the name in every feed, as the website
  shows it again since that day's changelog (A of three: the chip with its
  heart and label, the label alone in gold, and a gold heart with the label
  as a tooltip). The chip is the one the profile already draws, so the mark
  reads the same everywhere, and it needs no tooltip, which the phone does
  not have. `donatorLabel` decides, by tier and never by the badge text,
  and the two fields ride on the feed request that was already made.
- **2026-11-08:** The Overview rail's "Playing now" card draws the cover twice:
  blurred as a band behind the heading, and sharp over its lower edge beside
  the title and the episode, with the format line and the status beneath (B
  of three: today's layout with its padding fixed, this cover band, and a
  smaller cover over a progress bar). The heading and the player's name sit
  on the band in the banner's `on-cover` colours over its scrim, after the
  mockup's accent text on the bare blur read poorly, and the band fades into
  the card at its foot so the light theme has no hard edge. The card no longer
  shrinks: in the rail's height-capped column its `overflow-hidden` let it be
  squeezed to a sliver, which is why it looked cut off.
- **2026-11-09:** A tag can carry one of eight colours (`--color-tag-*`, a light
  twin each), picked in Settings → Appearance under "Tags", which lists every
  tag on both lists with its count (C of three: a long press on the list
  filter's tag pill, a click on the tag in the entry editor, and this list).
  The colour sits on the chip's dot and border only, so the text keeps the
  ink it was measured against and the dot alone needs 3:1, which a test holds
  in every theme. It is kept per device, not in the notes, since a colour
  belongs to the tag and would otherwise be rewritten on every entry carrying
  it (#110).
- **2026-11-09:** A status tab can be grouped into sections by tag or by
  custom list, each one folding away under its head, with a bar above them
  that jumps to a section and folds them all (B of three: heads alone over
  the grid, and Overview-style shelves). Grouping is a view like the grid or
  the rows, so it lives in the URL and in presets; an entry with two tags sits
  in both sections, and the untagged ones gather last (#110, step 2).
- **2026-11-09:** Several entries of one status can be stacked by hand,
  through Select → Stack, and a stack draws as one cover with the others
  layered behind it and a count on it. A press opens a sheet listing the
  members with their progress and a +1, where they are reordered or the stack
  dissolved (B of three: a band unfolding under the row, and a chain of full
  covers marked 1/3, 2/3). Stacks are kept per device, as the tag colours
  are, since AniList has no field for them (#110, step 3).
- **2026-11-09:** Karasu speaks 40 languages: English and German written and
  kept whole by hand, and 38 machine translations (the European ones, the
  major Asian ones, and pt-BR, es-419 and fr-CA for the Americas) in which a
  missing text shows in English. The language picker lists each by its own
  name and says, under it, which ones are machine-translated. Right-to-left
  languages (Arabic, Hebrew, Persian, Urdu) wait for a step of their own,
  since every screen would have to mirror.
- **2026-11-10:** A player Karasu does not know is added from its own window.
  The list of players whose window titles are read was compiled in, so
  another player needed a release. Three boards were shown for a "More
  players" card in the detection settings: two fields typed by hand, one row
  of chips, and a choice from the windows that are open. The maintainer chose
  the windows: play an episode, press the button, pick the window, and Karasu
  keeps the program and what it appends to the title, with nothing to type
  and nothing to mistype. The card sits above "Media sessions" and is
  Windows only, since window titles are read nowhere else.
- **2026-11-13:** The Android home-screen widgets are reworked, chosen from
  three boards (cover rows, a cover shelf, focus). Airing today and the
  two continue widgets take the focus arrangement: one title large with its
  cover beside the text, never under it, and up to three more as small rows
  below. The week keeps a shelf, seven day columns of covers with the hour
  under each, because focus would show the other days as counts alone. Statistics
  arrive as three widgets, the figures, the status ring and the year's
  completions by month, all read from the list cache with no request. Each
  placed widget is configured by itself on a sheet inside Karasu that the
  launcher's reconfigure opens: content, density, accent and opacity. Below
  full opacity the muted text rises to ink-300, since ink-600 falls under
  4.5 : 1 over a light wallpaper.
- **2026-11-14:** About names Suzora, who makes Karasu: a 20 px Suzora mark and
  "An app by Suzora" under the version line, in the header where it is seen
  without scrolling (A of three: a card of its own under Contact, and a footer
  at the page's end). The mark is drawn inline so its cream nest takes a theme
  colour, `brand-nest`, which the light theme darkens to show on paper.
- **2026-11-14:** The website names Suzora too: its mark at 40 px with "An app
  by Suzora" under it, centred in a block of its own between the language list
  and the closing line of the footer (C of three: a small line under the
  Karasu block as in the app's About, and the mark inside the closing line).
- **2026-11-14:** The website's download row pairs Android with F-Droid as two
  joined buttons, so both read as the one platform (B of three: a fourth
  button of its own, and a link in the note line under the buttons).
- **2026-11-21:** A grid card ends level with its row (#126): the title
  keeps two lines whether it wraps or not, and while the list holds any tag
  every card carries one tag row under its progress, empty or not, one line
  high and cut rather than wrapped. A coloured tag is filled with its colour
  (`tag-fill`, a 24 % tint and a strong rim; high contrast keeps the rim
  alone) instead of a dot on a neutral chip, everywhere a tag chip appears
  (B of three: the tags as filled chips on the cover's foot, which the
  reporter asked for, and a bare colour strip on the cover with the names in
  a tooltip).
- **2026-12-14:** A run of AniList requests shows itself (A of three, with
  the phone's pill from B and C): on the desktop a hairline along the top
  edge of the window below the titlebar fills with each answer and dims
  while the run waits on the budget, and the sidebar's sync line says the
  run in words ("Lädt · 3 von 7", "Wartet auf Budget · 12 s"); on the phone,
  which has no sync line, a small pill at the top carries the words and a
  bar. A lone request that answers inside 0.8 s shows nothing, and the run
  ends on a short "Aktuell". Rejected: the words and a bar in the sync line
  alone (gone with the sidebar collapsed) and the pill on both shells (it
  lies over the page head on the desktop). Everything is read from the
  limiter's local snapshot and costs no request (`lib/syncProgress`).
- **2026-12-14:** Corners, motion and type are made one scale each (A in
  all three questions; corners and type from before/after boards, motion
  from a list of values and then a clip):
  - **Corners.** `rounded-control` goes from 6 to 10 px, so the roles rise
    without a step back (mark 2, inner 8, control 10, cover 12, panel 16,
    sheet and hero 28), and a segment sits concentric in its track (10 less
    2 of padding is 8). Rejected: inner back to 4 px, which took back part
    of the larger corners of 2026-10-17, and leaving the inversion.
    `corner-shape: squircle` was not offered, since WebKitGTK does not
    draw it.
  - **Motion.** Twelve durations become the five tokens of the Motion
    section; each outlier rounds to its nearest step and no rule spells out
    a curve the tokens hold. Rejected: tokens at today's twelve values, and
    no change.
  - **Type.** The detail heading takes `text-heading` (26 px), the
    thread's and the franchise's titles and the phone's detail and profile
    heads `text-page` (22 px), and key figures the new `text-figure`
    (24 px) in the brand face. The weights are written down. Rejected:
    the figures in the system face at 650, and no change.
  - **Two corrections after the first answers.** The page change's new
    screen grows from 220 to 280 ms, which the motion question had
    understated; shown in a clip and kept. The statistics tiles keep
    20 px in the brand face (`text-xl`), because 24 px cut their figures
    on a 320 px phone.
- **2026-12-15:** The research behind the scales of the day before goes
  into the style, and what that entry left open is closed (A in every
  question, from boards and a clip):
  - **Concentric corners**, as Apple's of 2025: a nested element takes
    its container's radius less the gap, within 3 px, written under
    Radius. The menus keep their 5 px of padding. Rejected: 8 px of
    padding so a menu row is exact, which made every menu 6 px larger.
  - **Springs move, effects do not overshoot**, as Material 3 Expressive
    splits them: `rise-in`, `pop-in` and `spring-in` fade in linear over
    `--duration-exit` beside the spring that moves them. Rejected: no
    change.
  - **The statistics tiles** take four to a row below 2000 px and eight
    from there (A of three, over B, the figures shrinking to 16 px, and C,
    a figure breaking onto two lines; both kept the labels cut), because
    eight at 1536 px cut a figure and four labels.
  - **The widget preview's small covers** take `rounded-mark`, since
    10 px made a 16 px cover a pill. Rejected: no change.
  - `text-lg` and `text-2xl` get rows in the Type table, and the offline
    detail's title takes `text-page`.
  - View Transitions stay as they are: their 2025 additions (types,
    `view-transition-class`) serve direction and grouping Karasu does not
    use, and nested groups reach no engine but Chromium.
- **2026-12-15:** Two findings of a review of the current screens, each from
  three mockups:
  - **The phone's loading words move to a row above the bottom bar** (B),
    28 px high and in the layout's flow, with the bar along its upper edge.
    The pill of 2026-12-14 lay over the page title ("Einstellungen" lost its
    end). Toasts and the detection window rise by the row's height
    (`--sync-row`). Rejected: A, the desktop's hairline alone, which says
    nowhere what is being waited for, and C, the pill floating at the
    bottom, which lies over covers.
  - **The chosen row in a column takes a soft accent** (C, `column-pill`),
    because up to three equal pills stood side by side and the sidebar's
    said no more than a filter's. It holds wherever `columnRow` is used,
    the phone's sheets included. The season page's four seasons keep
    `nav-pill`: they sit on a panel, where the soft fill is too faint in
    dark. High contrast keeps its 2 px outline. Rejected: A, a neutral fill, and
    B, accent text with a bar at the left and no fill.
- **2026-12-15:** The detail page's four folds become one card with a switch
  (C of three mockups, in the maintainer's own order): episodes, reviews,
  cast, interest, the first one open on arrival. The same card holds all
  four on the phone, where the episodes leave the place after the tags they
  had since 2026-10-17. It costs one request more per visit, the first
  part's, which the folds were there to avoid; the episodes are cached for a
  week. A manga or an unaired title has no episodes and opens on its
  reviews. Rejected: A, the four as rows of one card, and B, two by two
  tiles, which wrapped their titles on a phone.
- **2026-12-16:** The episodes become lines (A of three mockups): number,
  name and where they open, six at first and the rest behind "Show all". An
  airing title lists its newest first; any other keeps AniList's order. A
  watched episode is quieter and says so in words, but only where the
  numbers are surely this title's, because AniList often lists another
  season's. The tiles they replace were empty frames, since the CSP keeps
  their pictures out, and on a phone each took the full width. Rejected: B,
  small cards in a row to swipe, and C, the numbers alone.
- **2026-12-16:** A motion language of its own, chosen by the maintainer from
  a gallery of moving prototypes over three rounds; it replaces every earlier
  decision about motion, the plain View Transitions of 2026-12-14 included.
  - **The answers that shaped it:** calm overall, the crow only in special
    moments (the first start, and a recognised playback once a day), sparing
    on the phone, and the tempo of the third round.
  - **Chosen:** the scenes in the Motion section's table. The flock and its
    wedge became one loader, the wing and the parts gliding in one page
    change, and dealt cards and ink one arrival of a list.
  - **The crow** is a side-view silhouette with soft outlines. Rejected: a
    folded and a brushed one.
  - **Rejected:** a ring of ink as the loader ("everyone has a ring"), covers
    sharpening or arriving as feathers, a page turning out of the cover's
    edge, a menu drawn out of its button, the line of a switch without its
    ground, and the crow pulling the ring.
  - A switch carries its accent line at rest as well, which is the one thing
    the scenes change on a still screen.
- **2026-12-16:** The website takes the scenes over, chosen by the maintainer
  from a list of five and approved on the running page.
  - **The detection scene** stands over the big screenshot: the ring draws the
    window, the crow lands on it and the progress steps on by one, once per
    page load. A phone gets the ring without the crow.
  - **The small ones:** the gallery's pictures soak in like ink, its
    Desktop/Android switch is the app's `Segmented` with the ink line, a
    screenshot travels to the middle and opens like a book's lid (it only
    travels on a phone), and an FAQ answer folds open.
  - **Gold feathers** rise from a pressed download button and fall with the
    violet ones.
  - Without motion every part stands there finished, and without JavaScript
    nothing is held back.
  - **Not taken:** a section of its own with loops (the page stays short), the
    wing (one page has nothing to change to), the loading flock and the
    greeting.
- **2026-12-17:** Typed letters in the search field, chosen by the maintainer
  from a page of variants over three rounds: a quill stroke twice as fast as
  first shown, with the afterglow of another variant (G).
  - **How it is drawn:** a copy of the query stands over the field only while
    a letter still moves, then the field shows its own text again. It steps
    aside for an input method, a selection, a query wider than the field and
    any script whose letters join or reorder.
  - **Rejected:** a line under the field growing with the query, results
    rising in one by one, and four other letter motions (sinking in, an ink
    drop, an afterglow alone, the slower quill).
- **2026-12-18:** A post's reaction row does two more things, as agreed in the
  maintainer's plan of that day and without mockups.
  - The number beside a heart is a button of its own that names who liked the
    post, in a dropdown on the desktop and a sheet on the phone; at zero it is
    plain text. On touch the heart and the number each take the height of a
    finger and never reach over one another.
  - A bell after the replies subscribes to an activity, in the accent while
    on. A row of one's own entries on the Overview leaves it out.
- **2026-12-19:** The title page gains four things, chosen by the maintainer
  from three mockups each.
  - Friends are a fifth part of the switch (A, over B, a card in the side
    column, and C, a strip of faces under the description), so they cost a
    request only when opened. The part is absent without an account.
  - Links stand in three labelled groups: streaming, official pages, social
    media (A, over B, streaming as rows with the rest small beneath, and C,
    the rest behind a button). A manga's first group says where to read it.
  - The voices' language is a quiet line beside "Characters" (C, over A, a
    framed select, and B, every language as a pill). The device remembers it.
  - "Interest" became "Trends": the score by episode above the interest (A,
    over B, a switch between curves, and C, score and viewers in one chart).
    The score's range does not start at zero, so it is a line without a fill.
- **2026-12-19:** An own thread, comment, status update, reply or review
  carries a pencil and a bin at its top right (C, over A, a menu behind three
  dots, and B, worded actions beside Reply). On a finger they stand 44 px
  apart, so their targets never overlap. The bin always asks first. Editing
  happens where the text stands (A, over B, a dialog, and C, the composer at
  the page's foot); a review keeps its own dialog, which its length needs.
- **2026-12-19:** The search's filters grew to thirteen and take B of three
  mockups: the column, and the phone's sheet, hold the ones picked most
  (genre, format, service, score, year, season, not on the list) and fold
  the rest under "More filters", whose badge counts what is on inside it
  (over A, all of them in three groups, which ran past a normal window, and
  C, chips over the results with a filter window). A tag's strength appears
  once a tag is picked, since it says nothing without one.
- **2026-12-19:** The list gains four things, each chosen by the maintainer
  from mockups. A franchise shows its titles in order of release beside the
  map (B, over A, a switch between map and list, and C, a list alone); the
  chosen row unfolds "Open details" and "Edit entry", which the old detail
  rail held. It is called "Release order" and never the right order, since
  AniList knows none. The comparison opens with one suggestion out of what
  both plan (B, over A, a plain row of covers, and C, a dialog). Tidying the
  list is a page of its own under "Upkeep" in the column (A, over B, a card
  above the list, and C, a dialog). Restoring a backup is an assistant of
  three steps (C, over A, two buttons per backup, and B, a card with a
  picker); in its comparison nothing starts chosen, because most of what
  differs is what was watched since.
- **2026-12-19:** The Android widgets and the new-episode notification write
  progress. Airing today and the two continue widgets carry a button at every
  title (B, over A, a button at the large title only, and C, one wide worded
  button), so the titles below the large one stand under each other instead
  of side by side, and a widget two cells high shows fewer of them. The
  button writes the episode it stands beside, never "one more", and is absent
  while that episode has not aired. The notification offers "Watched" and
  "Later" (C, over A, which vanished on the press, and B, without "Later").
  Both say for a moment what was written, with Undo in the button's place,
  and an edit waiting for a connection says that instead.
- **2026-12-19:** A link inside running text is underlined at rest and loses
  the line under the pointer, since its colour alone does not tell it from
  the words around it (WCAG 1.4.1). Links that stand alone, in a header, a
  row or a card's foot, keep the line for the pointer.
- **2026-12-19:** The search's start page gains two sections. "On 19
  December" draws the titles that started on this day as a line of years from
  the oldest to the newest (C, over A, two rows of covers, and B, two short
  lists); the phone scrolls it sideways. Hidden gems, 80% and up on at most
  15,000 lists, is a row of covers like the others and leaves sequels out,
  since a third season is no place to start. Its "Show all" is AniList's own
  grid, which cannot leave them out, and its heading says so.
- **2026-12-19:** The year filter is a slider with two thumbs, from 1960 to
  next year (C, over A, two fields with the decades under them, and B, a
  list). A thumb at an end leaves that side open, two on one year are that
  year, and nothing is asked before the thumb is let go.
- **2026-12-19:** A title's page gains its forum and its recommendations. The
  forum is a sixth part of the switch, ordered by episode (B, over A, every
  thread as a row with its long title, and C, a section of its own that every
  visit would load): what the viewer has not seen is folded into one line, the
  rest are short lines of episode, last reply and replies, and threads about
  no episode stand below under "General". Six names do not fit a narrow phone,
  so the switch scrolls sideways there and fades at the edge. There is no
  search field, because AniList's finds nothing for a word as common as
  "episode". Recommendations are a list of small covers with format, year,
  score and votes (B, over A, a row of covers, and C, one switch shared with
  the relations), two columns on the desktop. A thread started from a title
  carries it in a row of the dialog, where it can be taken out.
- **2026-12-19:** What the statistics count can be opened, and three more
  choices around the list. A genre, tag, score, format, year or country opens
  the titles behind it as a page of its own (C, over A, a window, and B, a
  fold-out under the row): the same part of the statistics stays chosen, a
  button names the way back, and Back returns to the old place. People and
  studios open their own page instead, narrowed to the user's list. That page
  gains a switch "All / My list" in the section's header (A, over B, a switch
  in the person's card, and C, a row of its own). The list's sort menu has
  nine entries in two groups, "Your entry" and "The title" (B, over A, one
  long list, and C, the direction inside each row). The year charts show at
  most 12 years on a phone, so every year stays wide enough to press.
- **2026-12-20:** What friends are on is a row on the search start page (A,
  over B, a ranked part of Activity that asks AniList only when opened, and C,
  a strip above the feed). It stands after "Trending", and the extra request
  at the first visit of an hour was accepted for being seen without a click.
  The faces and their number stand under the title, never on the cover, only
  titles with at least two friends count, and "Show all" opens the ranking
  with each friend's progress.
- **2026-12-20:** Reviews across titles are a part of the search (C, over A, a
  row on the start page, and B, a part of Activity beside the friends' feed):
  newest or most helpful, for both mediums or one, two columns of cards on the
  desktop. The search field gives way to these two choices there, because
  AniList searches no reviews. A card shows the summary alone and asks for the
  text when it is opened, which keeps spoilers folded and a page small. A
  profile gains a "Reviews" part with the same card without the name.
- **2026-12-24:** The two dates in the entry editor stay side by side, and
  "Clear" stands small and grey in the line of each date's label (B, over A,
  one field under the other, and C, the label to the left of its field). With
  "Clear" beside the field, a set date had 65 px of the desktop's 135 and lost
  its month and year; WebKitGTK needs 109 for it.
- **2026-12-24:** Someone else's post can be reported, and the person
  blocked, from three dots at its top right (A, over B, a flag beside the
  link that opens one window for both, and C, the word "Report" in the
  footer with blocking on the profile alone). The dots stand where the link
  to AniList stood, which moves into the menu, so a post carries as many
  symbols as before; a menu on the desktop, a sheet on the phone, and beside
  Follow on a profile. The viewer's own posts keep the pencil, the bin and the
  link, as decided on 2026-12-19. Reporting opens the post on AniList after a
  short window that says who decides, because only its moderators can act.
  Blocking is a list on this device with Undo in the toast and its own card
  under the content filter. A blocked person's posts leave the feeds; in a
  conversation one line stays with "Show", since others may have answered
  beneath it.
- **2026-12-24:** The posting rules are asked for in one dialog, at the first
  text an account sends from a device (A, over B, the rules standing in the
  place of the field until they are agreed to, and C, asked once at sign-in):
  it comes at the moment the rules are about, and whoever only tracks never
  meets it. The dialog names six things that are not allowed in plain words and
  links to AniList's own guidelines, which are long and in English. Cancel
  has the focus and keeps the text; the other button names what follows, "Agree
  and post" or "Agree and save". About holds a card to read them again, with
  the date of the agreement.
- **2026-12-24:** Translating a description starts in the section's header (B
  of three mockups, over A, a text button under the text, and C, a switch
  "Original / German" above it): a button beside "View franchise", with its
  word on the desktop and as an icon alone on the phone, where both labels do
  not fit. The first press asks before the language pack is fetched, in a
  dropdown on the desktop and a sheet on the phone, which also show the
  progress; closed, the icon keeps turning, on every title opened meanwhile.
  Where the WebView cannot run the engine there is no button. A translated
  text says "Machine translated" under it, and the same button brings the
  original back. Removing a pack belongs to the settings, since one pack
  serves every title.
- **2026-12-24:** A language pack is removed in Settings › Appearance, in the
  card "Language & motion" right under the app's language (A of three mockups,
  over B, a card of its own after the backups, and C, a row with a "Manage"
  button that opens a dialog to load and remove packs): one row per pack with
  its language, its size and "Remove". Without a pack there is no row.
  Removing asks nothing, since a pack can be fetched again at any time.
- **2026-12-26:** A picture in what a stranger wrote arrives blurred while the
  content filter stands at Moderate or Strict (C of three mockups, over A, one
  line per post that shows all of its pictures at once, and B, a chip in the
  place of each): under a cover's veil with a cover's "Show", one picture at a
  time, so a post keeps its shape. AniList marks no such picture as explicit,
  so harmless ones are blurred too. Pictures by the viewer and by the people
  they follow show at once, and so do those in a spoiler once it is opened.
  A picture too narrow for the word shows an eye.
- **2027-01-01:** A festive day shows on the whole Overview, not in the banner
  alone (the maintainer's own direction over three mockups: pieces through the
  banner, along its edges, or one large motif on its right). The pieces lie
  over the page with their opacity set by the text beneath: at 16 % while they
  move, which keeps muted text at 4.77 : 1, and at 8 % once they rest, which
  keeps the faintest text at 4.5 : 1. They move for one minute a day, counted
  only while the window is seen, and under reduced motion not at all. High
  contrast shows none. The occasion's sign sits in gold on the last letter of
  the wordmark (2 of three, over a sign behind it and a pill with the name);
  the phone has no titlebar and so no sign. One switch in Settings, Appearance
  takes both away; the greetings stay. The scene ends by itself, so it takes
  nothing from the ambient budget, and the crow stays out of it.
