# Sincerely Yours: a map for agents

Read this first, then the wiki page for the part you will change (the table
under "The wiki"), then only the files the task names. This map holds what every
task needs; the wiki (`docs/wiki/`) holds how each part works and why.

## Every change: keep the wiki current

A change isn't finished until these are done, in the same commit:

1. **Before:** open the wiki page for the part and read the section you will
   touch. It names the traps other changes fell into.
2. **After:** if how it works changed, change that section: take out what is no
   longer true, don't add a second version under it. A new feature gets a
   section; a new part of the app gets a page and a row in the table.
3. **What goes there:** how it works, why it is that way, and which files. Not
   what the code already says, and not the story of the pull request.
4. **This file stays short.** Details go in the wiki, never here.

`tests/wiki.test.js` fails when a page is missing from the table, a file a page
names is gone, or this file grows past its limit. It can't tell when words are
out of date: that part is yours.

## What it is

A private journal and card keeper. Plain HTML, CSS and JavaScript (ES
modules) on Vite, shipped as a PWA. No framework, no TypeScript. Notes live
in IndexedDB on the device, with an optional backup to the user's Google
Drive. `api/` holds a few Vercel functions (reading pages, AI summaries,
and the Extensions API and MCP server for reaching cards from outside).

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
style passes 72 KB (`scripts/check-budget.js`). It sits close to the limit:
anything that is not needed to open the app should be a dynamic `import()`
(Surprise Me, the music player, home backgrounds, the link readers behind
`services/link-cards/fetch-card.js` and the saved-page reader are loaded this way;
so are the Canvas board's styles, `styles/pages/canvas-board.css` with
`controllers/canvas/canvas.js`, the board hidden until they arrive, and Debug's,
`styles/pages/debug.css` with `controllers/debug-page.js`).
Plain-text copies decode `&copy;` and the like with `utils/html-entities.js`, not
the `entities` package (23 KB).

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
- Comments are plain sentences that say why, a line or two, beside the line they
  protect: a browser bug, a rule about someone's data, an order that matters.
  Never repeat what the code says. A longer story goes in the wiki.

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

## The three views

The app has three views, states of `#app` set by `controllers/router.js:
showView` (`.app--door` is Home, `.app--cards`, `.app--canvas`), not
pages. Views not in front stay hidden, not taken out, so going back finds them
as they were. Settings and Index pages appear over the current view.

## The wiki

Pages are in `docs/wiki/`. File names in them are under `src/` unless they
start with another folder.

| Page | Read it for |
| --- | --- |
| [home](docs/wiki/home.md) | Home, Quick Note, pins, the side panel, the search box, new note titles, Bring back on, quick settings |
| [tabs-and-panes](docs/wiki/tabs-and-panes.md) | Tabs, split panes, tab groups, room beside the panel, the installed title bar |
| [cards-wall](docs/wiki/cards-wall.md) | The Cards page: drawing, parking and placing cards, and never reading sizes one by one |
| [card-faces](docs/wiki/card-faces.md) | What each kind of card looks like, its pictures, adding a kind, cleaning HTML from outside |
| [search](docs/wiki/search.md) | The query language, chips, suggestions |
| [reader](docs/wiki/reader.md) | An open card: Details, Same Day, feelings, summary, songs and lyrics, the music player, PDFs |
| [picture-viewer](docs/wiki/picture-viewer.md) | A picture full size: colors, captions, the dropper |
| [editor](docs/wiki/editor.md) | The Notepad and its toolbar, editing a card, pasting, a Canvas in a note |
| [smart-tables](docs/wiki/smart-tables.md) | Column types, Calculate, sizing, picking cells |
| [menus](docs/wiki/menus.md) | A card's menus, the phone's menu sheet, deleting with Undo |
| [index-pages](docs/wiki/index-pages.md) | Indexes: lists, sections, sorting, the Smart Indexer, search inside, sharing as a file, old boxes |
| [child-cards](docs/wiki/child-cards.md) | Notes that sit on a card |
| [canvas](docs/wiki/canvas.md) | The board: code, folding, layout, presenting, versions, and the icon finders (updating Lucide) |
| [same-space](docs/wiki/same-space.md) | Connections, the constellation map and its speed |
| [ai](docs/wiki/ai.md) | Send to AI, Block AI, music summaries, Surprise Me |
| [private-cards](docs/wiki/private-cards.md) | Cards tagged private, nsfw or hidden |
| [links](docs/wiki/links.md) | `[[links]]` between notes, link cards, the share target, the extension's sends |
| [sync-and-backup](docs/wiki/sync-and-backup.md) | Google Drive, live sync, delete guards, Trash, recovery. Read before touching anything that writes or deletes cards |
| [settings](docs/wiki/settings.md) | Settings pages, reminders, Developer, Debug |
| [sharing](docs/wiki/sharing.md) | 24-hour share links |
| [extensions-api](docs/wiki/extensions-api.md) | The REST API, the MCP server, keys, agent sign-in |

## Styles

- Use Lucide for UI icons whenever a suitable icon exists. Reuse the SVG sprite
  in `index.html` or the existing helpers in `src/views/icons/`. Draw a custom
  icon only when Lucide has no suitable match.

- **Liquid glass.** `styles/base/glass.css`, read last, makes the look: a soft colored
  world (`--glass-world`) behind see-through panels (`--glass-rgb`, `--glass-a`, a blur,
  a lit edge `--glass-bevel`). Bars, the side panel, tabs, menus, sheets, the Search pop-up
  and toasts are blurred glass; cards and settings groups are glass without the blur (a
  wall of blurs scrolls slowly). Never blur a box whose pickers or menus open inside it as
  `position: fixed`: the blur holds them in. Styles loaded later (Index, Search) use the
  same tokens, or `:root` in front to win. `prefers-reduced-transparency` and
  `prefers-contrast: more` turn it solid. Delete sheets (`.sheet--danger`) stay solid red with white words in both
  themes, and dark sheets solid ink: glass under them made their words unreadable.
- Tokens (colors, spacing, radii, easing) are in `styles/base/tokens.css`
  and `theme.css`. Dark mode is `:root[data-theme="dark"]`.
- Because `<html>` carries `data-theme`, never match a click with a bare
  `closest("[data-theme]")`: it matches the page. Scope it with a class.
- **Haptics.** A buzz under the finger goes through `utils/haptics.js: haptic(kind)`, never
  `navigator.vibrate` directly: `press` (a held finger lifts a card, a pin or a canvas thing; a pull
  that syncs), `tap` (a tick, Send to AI going), `success` (a note saved), `warning` (to the Trash).
  Touch screens only, and off when `localStorage["sy-haptics"]` is `"off"`. The Vibration API
  works on Android; iPhones and computers stay still. A new moment that deserves one picks the
  nearest kind rather than a new pattern.
- Motion helpers are in `utils/motion.js`. Respect
  `prefers-reduced-motion` (`views/media-queries.js: reduceMotion`).
- Endless motion is held where it can't be seen (`utils/motion.js: holdEndless`): on home,
  the doorway behind an open card (`controllers/reader/reader.js`), and on
  every closed page (`controllers/router.js`). Only endless animations are held, and only
  those are let go again. Running there, it kept a tab busy nearly all the time. The hold
  waits for the next drawn frame: asked at once, `getAnimations` styled the whole thread.
- Hidden is skipped, not only invisible: closed pages and the closed reader are
  `content-visibility: hidden` (`styles/pages/pages.css`, `styles/reader/reader.css`);
  theme rows on Cards are `content-visibility: auto`, and a
  taken-down day box is plain (static, not skipped) so hit tests don't walk hundreds of layers.
- `views/icons/lucide-set.js: initLucideIcons` fills `[data-lucide]` elements only in what was added to the page, never by searching the whole page on each change.
- Fonts are loaded at start (`main.js`, JetBrains Mono; Roboto Mono, for smart table numbers, downloads only when one shows): one arriving later made the browser
  measure every word on the page again. Long background loops pause for a drawn frame
  (`requestAnimationFrame` then `setTimeout`), never `scheduler.yield()`, which skips it.
- A setting that only matters on a wide screen takes the class
  `only-computer` (hidden under 1024px).

## Laws the app follows

Three US laws; each rule has a test that fails when it is broken. Details,
and the screen reader check by hand, are in `docs/laws.md`.

- **ADA (screen readers).** Every picture has `alt` (`alt=""` when it only
  decorates), every button a name (words, or `aria-label` for an icon), every
  form field a label. A `role="tablist"` holds only tabs. Among the cards a card
  is one item: one name on the card (`views/cards/card.js: asOneItem`, `models/card-label.js`:
  "Groceries, a checklist, 2 of 5 done"), its insides hidden from screen readers and out of
  the Tab order (they still work with a tap; a tick updates the name, `relabelCard`).
  Opened in the reader, its checkboxes and links are reached one by one. New screens join the
  axe checks in `tests/e2e/app.spec.js`; markup is checked by
  `tests/accessible-names.test.js`.
- **TCPA (texts).** No text message goes out without a saved yes from the
  person. The app sends none; `tests/no-texting.test.js` fails if a texting
  service appears. Build the saved yes before any texting.
- **COPPA (under 13).** Google sign-in is the sign-up: `controllers/age-check.js`
  asks the birth month and year first (`models/age.js`) and stops anyone under
  13. Only `"ok"`/`"under"` is kept, on the device, never the date. Anything new
  that collects something about a person goes behind this check. A person's own
  writing and pictures (Send to AI, a saved picture on its own, a picture card's summary, feelings) go to the AI only
  when signed in and past it (`services/ai-gate.js: picturesMayGo`, `models/age.js: mayShareWithAi`).

## Before finishing

Run `npx eslint .`, `npm test` and `npm run build`, and look at the change
in the preview at phone width (375) and at a computer's width.

The production browser suite serves exact deployment headers, exercises
offline shell/Canvas, storage failures, two tabs, sharing, archives, PDFs,
list admission, focus, zoom and automated WCAG checks. Live Google/AI/OCR,
native share, real mobile devices and screen readers need separate checks.
`docs/design-laws.md` explains the 34 design laws the app follows and what is left to do;
`docs/audit-and-refactoring-plan.md` records the inspected baseline;
`docs/refactoring-validation.md` records implementation and release limits.
Drive writers use immutable volumes and exact attachment ids plus conditional
manifest writes. A write that drops cards (deleted, or deleted from the Trash) puts their old
volume files and pictures in the backup's `keep` ({ fileId: until }, `KEEP_DAYS` 30,
`drive-sync.js: keepAfterDrop`, `backup.js: normalizeKeep`), writes Trash-only cards to a
volume file of their own (number 0, never listed), and every device's orphan clean-up leaves
kept files alone until then. Each volume in the list carries `sum` (`services/volume-digest.js:
fileDigest`, over the JSON as written), which proves the file whole; `digest` goes
through `normalizeNotes`, differs between app versions, and only skips downloads. Do not deploy a protocol change or roll back to an older
writer without the compatibility/recovery checks in that release document.
