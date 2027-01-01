# Sincerely Yours: a map for agents

A private journal and card keeper: plain HTML, CSS and JavaScript (ES modules)
on Vite, shipped as a PWA. No framework, no TypeScript. Notes live in IndexedDB
on the device, with an optional backup to the user's Google Drive.

Read this, then the wiki page for the part you will change, then only the files
the task names.

## Every change: keep the wiki current

Do these in the same commit, or the change isn't finished:

1. **Before:** read the wiki page's section for what you will touch.
2. **After:** if how it works changed, rewrite that section and take out what is
   no longer true. A new feature gets a section; a new part gets a page and a
   row in the table below.
3. **What goes there:** how it works, why, and which files. Not what the code
   already says.
4. **This file stays short:** only what every task needs. Details go in the wiki.

`tests/wiki.test.js` catches missing pages, files that are gone and a long
`agent.md`. It can't tell when words are out of date: that part is yours.

## The wiki

File names in it are under `src/` unless they start with another folder.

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
| [orbit](docs/wiki/orbit.md) | Orbit, the helper: its look, its moves, its floating face, its chat and what goes to Gemini |
| [private-cards](docs/wiki/private-cards.md) | Cards tagged private, nsfw or hidden |
| [links](docs/wiki/links.md) | `[[links]]` between notes, link cards, the share target, the extension's sends |
| [sync-and-backup](docs/wiki/sync-and-backup.md) | Google Drive, live sync, delete guards, Trash, recovery. Read before touching anything that writes or deletes cards |
| [settings](docs/wiki/settings.md) | Settings pages, reminders, Developer, Debug |
| [sharing](docs/wiki/sharing.md) | 24-hour share links |
| [data-formats](docs/wiki/data-formats.md) | The fields of a canvas, an Index, a link card, a smart table, a note's Markdown, an API op |
| [server-functions](docs/wiki/server-functions.md) | What each function in `api/` takes, answers and never keeps |
| [extensions-api](docs/wiki/extensions-api.md) | The REST API, the MCP server, keys, agent sign-in |
| [design-laws](docs/wiki/design-laws.md) | The 34 design laws. Read its checklist before making or changing a menu, a list or a screen |
| [styles](docs/wiki/styles.md) | Liquid glass, icons, haptics, motion, fonts |
| [build-and-tests](docs/wiki/build-and-tests.md) | Size limits, what loads late, what the browser tests cover, what freezes the page |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 8080 (Google sign-in needs that port) |
| `npm test` | Node tests |
| `npm run test:e2e` | Build, then Playwright at desktop and phone size |
| `npm run lint` | ESLint |
| `npm run build` | Build, then check offline files and size limits |

The build fails past **340 KB** of first-load script or **72 KB** of style
(gzip), and style is close to its limit. Anything not needed to open the app is a
dynamic `import()`, with its CSS.

**Before finishing:** run lint, `npm test` and the build, and look at the change
at phone width (375) and a computer's width.

## Working here

- Keep each file's line endings; some are CRLF.
- No Python: use Node. Write a script to a file first, since Bash heredocs
  mangle backslashes and backticks.
- Port 8080 is often taken by the user's own dev server: preview with
  `dev-8081` in `.claude/launch.json`.
- A fresh preview has no notes. From the page, set `state.notes`
  (`/src/models/state.js`), then call `renderThread()`
  (`/src/views/thread/thread.js`).
- **A `catch` is never silent:** call `models/problems.js: report` in plain words,
  with no card text (wiki: settings).
- **Comments** say why, in a line or two, beside the line they protect: a browser
  bug, a rule about someone's data, an order that matters. Never repeat the code.
  A longer story goes in the wiki.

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

The three views are states of `#app` (`controllers/router.js: showView`):
`.app--door` (Home), `.app--cards` and `.app--canvas`. The ones not in front stay
hidden, not taken out. Settings and Index pages open over the current view.

## State

- `models/state.js` exports one `state`. **Never mutate a note:** a changed note is
  a new object and `state.notes` a new array, since caches are keyed on them.
- Save a note with `models/note-commands.js: saveNoteChange`; it publishes state
  only after the commit. Changes across stores use `db.commit` (`models/db.js`).
- `models/persistence.js` guards updates and exits while a write is open,
  `models/note-mutation.js` settles stale edits, and `controllers/cross-tab.js`
  refreshes other tabs.
- A note: `{ id, title, body (markdown), createdAt, updatedAt, dayKey, tags,
  attachments?, article?, pinnedAt?, doneAt? }`. `article` makes it a link card,
  checked by `models/note-schema.js: normalizeArticle`.

## Styles

- Tokens are in `styles/base/tokens.css` and `theme.css`; dark mode is
  `:root[data-theme="dark"]`. `<html>` carries `data-theme`, so never match a click
  with a bare `closest("[data-theme]")`.
- Icons are Lucide, from the sprite in `index.html` or `src/views/icons/`.
- Never blur a box whose menus open inside it as `position: fixed`.
- Respect `prefers-reduced-motion` (`views/media-queries.js: reduceMotion`). Buzz only
  through `utils/haptics.js`.
- Never read a size right after changing the page.

## Laws the app follows

Each has a test that fails when it is broken. Details: `docs/laws.md`.

- **ADA (screen readers).** Every picture has `alt`, every button a name, every
  field a label; a `role="tablist"` holds only tabs. New screens join the axe
  checks in `tests/e2e/app.spec.js`.
- **TCPA (texts).** No text message goes out without a saved yes from the person.
  Build that before any texting.
- **COPPA (under 13).** Anything new that collects something about a person goes
  behind `controllers/age-check.js`. Their own writing and pictures go to the AI
  only when signed in and past it (`services/ai-gate.js: picturesMayGo`).
