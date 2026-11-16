# Sincerely Yours: a map for agents

Read this first, then open only the files the task names. It says where
things live so the whole app doesn't have to be read again. Keep it current:
when a file's job changes, change its line here in the same commit.

## What it is

A private journal and card keeper. Plain HTML, CSS and JavaScript (ES
modules) on Vite, shipped as a PWA. No framework, no TypeScript. Notes live
in IndexedDB on the device, with an optional backup to the user's Google
Drive. `api/` holds a few Vercel functions (reading pages, AI summaries).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 8080 (pinned: Google sign-in needs that origin) |
| `npm test` | Serial Node tests: models, APIs, IndexedDB integration and MVC boundary checks |
| `npm run test:e2e` | Checked production build and desktop/phone Playwright flows (install Chromium first) |
| `npm run test:performance` | Isolated model timing checks, separate from functional workers |
| `npm run test:browser-performance` | Production synthetic fixture, 20 alternating searches per viewport; writes `work/` measurements |
| `npm run lint` | ESLint over the repo |
| `npm run build` | Build, then `check-precache` and `check-budget` |

The build fails when the first-load script passes **340 KB gzip** or the
style passes 70 KB (`scripts/check-budget.js`). It sits close to the limit:
anything that is not needed to open the app should be a dynamic `import()`
(Surprise Me, the music player, home backgrounds are loaded this way).

## Working here (Windows)

- Preserve each file's existing line endings. Windows checkouts often use
  **CRLF**; normalize matching text in scripts and restore its original style.
- No Python. Use Node for scripts. Bash heredocs mangle backslashes and
  backticks: write a script with the Write tool, then run it.
- Port 8080 is often taken by the user's own dev server. Use the
  `dev-8081` entry in `.claude/launch.json` to preview.
- A fresh preview origin has no notes. Seed some from the page:
  `const { state } = await import('/src/models/state.js')`, set
  `state.notes`, then call `renderThread()` from
  `/src/views/thread/thread.js`.
- Comments in this codebase are plain sentences that say why. Match them.

## Layout

```
index.html          every screen's markup, and the SVG icon sprite (#i-…)
src/main.js         imports the CSS, calls every init…() in order, then boot()
src/config/         fixed lists: emotions, questions, help text, tools
src/models/         data and rules, no DOM (this is what the tests cover)
src/views/          builds and updates DOM, no storage or network
src/controllers/    listens for events, ties models to views
src/services/       network and heavy work: Drive, link reading, AI workers
src/utils/          small pure helpers (dates, markdown, motion, format)
src/styles/         one CSS file per area, all imported by styles/index.css
api/                Vercel functions
extension/          browser extension that sends pages to the app
tests/              node:test files
```

Rule of thumb: a model never imports a view; a view never imports a
controller. Views reach controllers by dispatching DOM events
(`music:play`, `music:queue`, `sy-network`).

## State

`src/models/state.js` exports one `state` object: `notes`, `boxes`, `query`,
settings, sync flags. A changed note is always a **new object** and
`state.notes` a new array; many caches are keyed on that identity
(`WeakMap`), so never mutate a note in place. `src/models/db.js` is the
IndexedDB wrapper (`commit`, `getSetting`, `setSetting`). Note controllers use
`models/note-commands.js: saveNoteChange` with the immutable edit base; it
publishes state only after commit. Multi-store operations use `db.commit`.
`models/persistence.js` tracks writes for the update/exit guard;
`models/note-mutation.js` reconciles stale edits inside the transaction.
`controllers/cross-tab.js` refreshes committed state through BroadcastChannel.

A note: `{ id, title, body (markdown), createdAt, updatedAt, dayKey, tags,
attachments?, article?, pinnedAt?, doneAt? }`. `article` makes it a link
card: `{ kind, type, source, title, url, image, hook, music?, … }`, checked
by `models/note-schema.js: normalizeArticle`.

## Home

Home is one scroller (`#thread`) with three parts, top to bottom.

| Part | Files |
| --- | --- |
| The doorway (first screen): phrase, search box, shortcuts, Settings and profile in the top right corner, background picture and its preview eye | `views/door.js`, `controllers/door.js`, `models/door.js`, `styles/home/door.css` |
| The board: up to 10 pinned cards in a plain row | `views/thread/board.js`, `models/board.js` |
| The thread: cards grouped by day | `views/thread/thread.js`, `controllers/thread.js` |

- **Search box.** There is one `<input id="search">` in `.topbar`. At the
  doorway (`.app--door`) it sits in the doorway's slot and scrolls away with
  it; past the doorway it is the bar over the cards. The two do not glide
  into each other: `syncDoor()` swaps with `.topbar--still` and a fade.
- **Tabs.** Home, Shelf and Canvas are states of `#app` (`.app--shelf`,
  `.app--canvas`), not pages. `controllers/router.js` owns the hash routes;
  settings and the reader are pages that slide over home.
- **Drawing the thread.** `renderThread()` draws the first cards at once
  and admits small later segments within 1000px of the viewport. Segments
  park at measured heights when out of range (`views/thread/windows.js`).
  Shared grouping is in `views/thread/day-groups.js`, independent of Shelf.
  `{ searching: true }` reuses tiles, `{ keepScroll: true }` stays in place.
- **Masonry.** `views/thread/masonry.js` places tiles with `translate`;
  `views/thread/pack.js` is the pure packing (tested). Square or wide
  photos and covers are two columns wide (`isBig`). A full layout measures
  every day in one pass (`layoutDays`): never read a card's height one day
  at a time, since each read in an off-screen day forces its own reflow.
- **Found in your cards.** Rows of themes (`views/thread/themes.js`,
  `models/door.js: findThemes`) go in after every 50 cards, inside
  `appendCards`. A tap searches for the group; the bar over the results
  offers "Make it a box".
- **Arriving cards.** `views/thread/arrivals.js`: a note shared into the
  app or brought in by a sync shows first as a faux card, then gives way
  to the real one. Call `markArriving(ids)` before `renderThread()`.
- **Sync star.** `controllers/pull-to-sync.js`. While a sync runs the page
  is not pushed down; the star turns in the top left corner.

## Cards

`views/cards/card.js: tileEl(note)` builds every card; `fillFace` picks the
face by kind. One file per face in `views/cards/`, one CSS file per face in
`styles/cards/`.

- A card's kind is `cardType(n)` in `models/note.js` (link cards:
  `noteType` in `models/card-types.js`). Labels, icons and `type:` aliases
  are in `models/card-types.js`; plurals in `views/thread/search-suggest.js`.
- **Article** (`article-card.js`, `styles/cards/article.css`): the cover at
  its own shape, the title panel under it.
- **Wikipedia** is its own kind (`type:wikipedia`), worked out from
  `article.kind === "wikipedia"`; the stored `article.type` stays
  `"article"` so old backups still read. No line under its title.
- **Pictures on cards** go through `views/cards/media.js: imageEl`. A big
  picture kept in the note's text (a data: link) is shown from an 800 px
  copy, made once while idle and kept in Cache Storage
  (`services/card-thumbs.js`; the making is `card-thumbs-make.js`, loaded
  late). The copy's size is in its name, so the card has its shape before
  it loads. The reader shows the picture itself.
- **Masonry heights.** Each tile's own height is kept when measured
  (`masonry.js: measured`); the gap-filling pass once every card is in
  (`scheduleLayout({ measured: true })`) reuses them instead of reading
  every card again. Anything else measures fresh.
- Adding a kind: `TYPE_LABEL` and `PATHS` in `card-types.js`, a branch in
  `fillFace`, the class in the `classList.remove(...)` list there, a
  plural if it needs one.

## Search

| Job | File |
| --- | --- |
| Matching and the query language (`type:`, `#tag`, `mood:`, `on:`, `is:`, `has:`, `from:`, `in:`, `color:`) | `models/search.js`, `models/search-when.js` |
| Skipping embedded picture data when building search text | `utils/data-images.js` |
| The box, its chips, history steps | `controllers/search.js`, `views/thread/search.js` |
| Suggestions under the box (rich chips: icon and word, never raw `type:article`) | `controllers/search-suggestions.js`, `views/thread/search-suggest.js` |
| Same Space (cards near a card, on-device model) | `models/space*.js`, `services/space/`, `views/thread/space.js` |

## Other features

| Feature | Files |
| --- | --- |
| Reader (an open card) | `controllers/reader/`, `views/reader/`, `styles/reader/` |
| Editor (ProseMirror) | `controllers/composer/`, `views/editor/`, `views/composer/` |
| Shelf and boxes | `models/shelf.js`, `views/shelf.js`, `controllers/shelf.js` |
| Canvas | `controllers/canvas/index.js` loads controllers on first entry; `controllers/canvas/`, `views/canvas/`, `models/canvas.js` |
| Surprise Me (8 a day, kept in `localStorage`) | `controllers/surprise.js`, `models/surprise.js`, `api/surprise.js` |
| Music player (links and recordings; plays everything or one box; loaded on first use from `main.js`) | `controllers/music-player.js`, `models/now-playing.js`, `views/reader/music.js: isPlayable` |
| Link cards (a lone link becomes a card) | `controllers/link-cards.js`, `services/link-cards/` |
| Share target and the extension's sends | `controllers/share-target.js`, `api/share-target.js`, `src/sw.js` |
| Drive sync and merge | `controllers/sync.js`, `models/merge.js`, `services/drive-sync.js` |
| Recovery ZIP archives and non-destructive restore | `services/backup-archive.js`, `models/restore.js`, `controllers/settings/import-export.js` |
| Attachment metadata / bytes / DOM | `models/attachments.js`, `services/attachments.js`, `views/attachments.js`; cache trimming in `controllers/resources.js` |
| PDF document lifetime, OCR and rendering | `services/pdf-document.js`, lazy `services/pdf-text.js`, pure `models/pdf-text.js`, `views/reader/pdf*.js`, `controllers/reader/plain-text.js` |
| Reminders | `models/reminders.js` data; `services/reminders.js` platform I/O; `controllers/reminder-clock.js` clock and visibility |
| Settings pages | `controllers/settings/`, `views/settings/`, markup in `index.html` |
| Debug and telemetry (type `/debug` in search) | `controllers/debug.js` keeps watching from startup; `controllers/debug-page.js` loads its UI and reports on demand; `models/telemetry.js` stores the readings |

## Styles

- Tokens (colors, spacing, radii, easing) are in `styles/base/tokens.css`
  and `theme.css`. Dark mode is `:root[data-theme="dark"]`.
- Because `<html>` carries `data-theme`, never match a click with a bare
  `closest("[data-theme]")`: it matches the page. Scope it with a class.
- Motion helpers are in `utils/motion.js`. Respect
  `prefers-reduced-motion` (`views/media-queries.js: reduceMotion`).
- A setting that only matters on a wide screen takes the class
  `only-computer` (hidden under 1024px).

## Before finishing

Run `npx eslint .`, `npm test` and `npm run build`, and look at the change
in the preview at phone width (375) and at a computer's width.

The production browser suite serves exact deployment headers, exercises
offline shell/Canvas, storage failures, two tabs, sharing, archives, PDFs,
list admission, focus, zoom and automated WCAG checks. Live Google/AI/OCR,
native share, real mobile devices and screen readers need separate checks.
`docs/audit-and-refactoring-plan.md` records the inspected baseline;
`docs/refactoring-validation.md` records implementation and release limits.
Drive writers use immutable volumes and exact attachment ids plus conditional
manifest writes. Do not deploy a protocol change or roll back to an older
writer without the compatibility/recovery checks in that release document.
