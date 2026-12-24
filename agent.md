# Sincerely Yours: a map for agents

Read this first, then open only the files the task names. It says where
things live so the whole app doesn't have to be read again. Keep it current:
when a file's job changes, change its line here in the same commit.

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

The app has three views, states of `#app` set by `controllers/router.js:
showView` (`.app--door`, `.app--cards`, `.app--canvas`), not
pages. Views not in front stay hidden, not taken out, so going back finds them
as they were. Settings and Index pages appear over the current view.

| Part | Files |
| --- | --- |
| Home (`#/`, the doorway) shows a phrase, Quick Note, pinned Indexes and cards, the menu at top left, and the background preview eye. Quick Note and the pins share a column up to 760px wide. Cards, Index and Search sit at the foot of the composer with Surprise Me when the library has at least 50 cards (until then "Surprise Me: 12 of 50 cards" on the same row, `views/pins.js: paintToGo`). With words in Quick Note, its Search looks for them in Cards, in a new tab on a computer (`models/door.js: quickNoteQuery`, tested), and the words stay as the draft; with none it opens the Search pop-up. | `views/door.js`, `controllers/door.js`, `models/door.js`, `styles/home/door.css` |
| Pinned cards: up to 100 (`models/board.js: BOARD_SIZE`, also in `api-ops.js`). Home draws up to 12 pinned Indexes and 12 pinned cards as small framed faces with names (`.home-pin`, never `.pin`: the reader uses that); "See all" searches `is:pinned` on Cards. Their names are in the side panel too, under the pinned Indexes; the Pinned label folds the group (`pins.js: setSideFold`, kept in `localStorage`). Grabbing a pinned Index or card (a held finger on a phone) moves it among its kind: it takes a `pinnedAt` between its new neighbors (`board.js: pinPlaces`, tested; the pins in the way step down a millisecond when the gap runs out; `controllers/pin-order.js`), so Home and the Index list follow. Pinned Indexes lead Home's row (`pins.js: indexPinEl`, a list icon and "N cards", `cardsUnder`). Redrawn only when a pinned card or Index changes | `views/pins.js`, `controllers/side.js`, `styles/home/side.css` |
| Cards (`#/cards`): the thread, cards grouped by day. Drawn the first time Cards opens (`thread.js: wakeCards`; before that `renderThread` only updates the pins, tabs and an open box) | `views/thread/thread.js`, `controllers/thread.js` |
| The side panel: Search (`#side-search`) and close/fold (`#side-close`) in `.side__head` beside the app name, then New Card (`#tab-notepad`, changes to Continue with a glow while a draft waits), Home, Cards, Index, Canvas (last), then one scroll (`.side__scroll`) of the pinned cards and every card, latest first, each row led by a small gray icon of its kind (`side-cards.js: cardRow`, `.side__kind`, `typeIcon`), under Today, Yesterday, Previous 7 days, Previous 30 days and months (`views/side-cards.js: groupOf`, by `activityAt`), then profile and Settings. Search opens a centered pop-up (`controllers/palette.js`, `views/palette.js`, loaded on the first tap with its CSS: the cursor is in it at once; All, Cards, Indexes and Actions; Recents, arrows, Enter, Tab to search in Cards). The list draws 60 rows and 60 more as it nears its end, only while the panel shows (`sideShown`) and the notes changed. On a computer (1024px and up) it stays at the left and folds away (kept in `localStorage`); on a phone it is a drawer opened by any `[data-side-open]` button, closed by a move to another place (`router.js: drawnPath`) | `views/side.js`, `views/side-cards.js`, `controllers/side.js`, `styles/home/side.css` |
| Tabs and panes (a computer only), like a notebook app: up to 8 panes side by side in equal columns (`MAX_PANES`), each with its own row of tabs (12 at most). A tab holds a route (Home, Cards, an Index, a canvas, a card, or the Settings pages: they share one tab of their own, `models/tabs.js: isSettingsPath`, `followRoute`). Back and Forward lead the first row (chevrons; Alt+Left and Alt+Right anywhere but a text box; each off when the Navigation API says there is nowhere to go; `controllers/history-nav.js`, drawn by `strip.js: historyEls`). One pane is in focus: its tab is the route, and `#app` and `#reader` are placed over its column (`--pane-n`, `--pane-i`, `--col-w`). The others are copies of what the pane last showed, at the same scroll, left there when the one live reader, picture viewer, Cards or Index moves away (`views/pane-copies.js`, `pane-workspace.js: copyWorkspace`, for Cards and for each Index; a click on one only puts its pane in focus; the pane coming into focus keeps its copy on top until the reader's pictures can be drawn, `holdPane`, `releaseHeld`, and `router.js: renderNow` draws the route in the same frame as the tabs), or, never opened yet, records drawn to read (`views/panes.js`, `views/pane-card.js`: a card's face and words, its date and title placed and sized exactly as the reader places them, so focus moves nothing; a Settings page is a copy of the page itself, at its scroll, `pane-workspace.js: settingsPreview`; another place only one pane can show says so), redrawn only when their card changes; a click puts one in focus (`strip.js: focusPane`, which sets `panes-focusing` so the reader takes over without its slide). Routes change only the pane in focus. A tab's right-click (`views/components/pop-menu.js`): Pin (a pinned tab is only its icon, kept at the row's start, safe from Close others), Mute (the music player is silent while that tab is in front: `music:mute`, `music-player.js: mute`), Refresh, Add to group (like Edge: a named, colored chip before its tabs, `tabs.groups`; a tab dropped on the middle of another makes a group or joins its, `groupWith`; a tab dropped inside a group joins it and one dragged out leaves it, `moveTab`; a group's tabs always sit together, `gather`; a click on the chip folds its tabs to the chip with a count, `toggleCollapse`, `collapseAll`; a right-click opens its panel, `views/group-editor.js`: name, color dots, New tab in group, Fold, Ungroup, Move group to new pane, Close group; dragging the chip carries the whole group along its row, into another pane or to a pane of its own, `moveGroup`, `splitGroupTo`), Split right, Duplicate, Close, Close others, Close tabs to the right, Close this pane. Ctrl/Cmd+click opens a new tab, middle click closes. Dragging a tab (`controllers/tab-drag.js`, pointer events, not the browser's drag): a tilted copy follows the pointer, the row makes room, and over a pane a tinted area shows the drop: its left or right 30% splits it there (`models/tabs.js: splitTo`), its middle moves the tab in; release places the tab immediately, Escape restores its original spot. Every size is read once, when the drag begins. Each pane has a share of the room (`w`; `paneSpans` gives fractions, set as `--live-x`/`--live-f` and `--pane-x`/`--pane-f`): a split takes half its pane, a closed pane gives its share to its left neighbor, and the line between two panes (`.pane-gap`, a separator; at rest only the panes' own 1px inset lines show, a 2px line shows on pointing or dragging; z-index 26, just over the reader) drags: it follows the pointer and the panes take the new widths on release (`resizeAt`, 200px at least each), arrow keys move it, a double-click or Home makes them equal (`evenPanes`). A pane narrower than 900px sets `.panes-narrow`: the reader panel opens over the card through Details. Cards fit columns to their measured width, up to the Display setting. Kept in `localStorage` (an old single row reads as one pane) | `models/tabs.js` (tested), `views/strip.js`, `views/panes.js`, `controllers/strip.js` |

- **Room beside the panel.** On a computer `#app` is `position: fixed` inside the
  room the panel and tabs leave (`--side-w`, `--strip-h`) with `contain: layout`,
  so every fixed thing inside it (pages, editor, views) is placed there. `#reader`,
  outside `#app`, is moved there too. `views/focus.js: trapFocus` leaves
  `[data-beside]` (the panel and tabs) in reach while a card is open. It never makes
  `#app` inert (that restyled every element in it on each open and close): `aria-modal`
  keeps screen readers in the card and a `focusin` guard brings stray focus back. Folding is
  instant: a sliding width would lay the cards out again on every frame.
- **The installed app's title bar.** The manifest asks for `window-controls-overlay`
  (`vite.config.js: display_override`), so in Chrome or Edge, once installed, the
  window's title bar can be the app's: the tabs and the panel's head move up into it,
  `env(titlebar-area-*)` keeps the window's buttons clear, and empty parts drag the
  window (`app-region`). Only in `@media (display-mode: window-controls-overlay)`
  (`styles/home/side.css`); a browser tab never changes. The person turns it on and
  off with the small arrow in the title bar.
- **Search box.** There is one `<input id="search">` in `.topbar`. On Cards the row
  heads the cards and sticks at the top (`styles/home/door.css`), with the menu
  button at its start and New Card (a plus) at its end on a phone (`#btn-new`). On Home it is hidden. The doorway's Search shortcut
  (`#door-search`) and the panel's Search both open the Search pop-up
  (`controllers/palette.js: openPalette`); its Tab or "Search in Cards" calls
  `router.js: openCardsSearch`, which shows Cards within the tap so the cursor
  (and a phone's keyboard) can go in.
  `syncDoor()` moves the row between Cards and the shared header; it reads no sizes.
  A search is Cards' own: `showSearch` goes to `#/cards`, and its history steps live there.
- **A new note's title.** Saved with no title, a note takes its first H1 as the title
  (`models/note-title.js: titleFromHeading`, tested; used by `composer.js: persistNewNote` and the
  API's `create` op); an opening H1 leaves the words. With no H1 the first line stands in
  wherever a name shows (`on-this-day.js: shortName`), and Rename writes a shorter one over it.
- **A quote with no name.** A new note that is only a quote (`utils/markdown.js: parseQuoteNote`) with no `— who` line: `composer.js: persistNewNote` loads `controllers/quote-author.js`, which asks the AI who said it (`summarize.js: quoteAuthor`, `api/summarize.js` type `quote`, a name only when the AI is sure) and adds `— Name` under it unless the words changed meanwhile. Signed in and past the age check only (`picturesMayGo`), never a locked card.
- **Quick Note.** Home's box writes to the current local draft: a textarea at first, then
  rich text (the body editor, `views/editor/rich-box.js: richBox`, shared with the reader's Cards tab; `views/door.js: useRichQuickNote`)
  once its code comes in on the first point, focus or idle moment (it then takes the
  saved draft if that came in later, `door.js: useRichQuickNote`, and is `aria-readonly`
  while a Notepad in another tab holds the draft, `body-editor.js: setEditable`). The focus
  button opens it in Notepad, as does typing beyond the textarea's maximum
  height. The square-plus saves the draft via the same note command as Notepad.
- **Doorway words.** The initial phrase is “Sincerely Yours” until the background
  decodes (1.5 s at most), then a random phrase for the time of day: a new one each
  open and after 10 minutes away, never the last one shown or the placeholder.
- **Drawing the thread.** `renderThread()` draws the first cards at once
  and admits small later segments within 1000px of the viewport. Segments
  park at measured heights when out of range (`views/thread/windows.js`).
  Shared grouping is in `views/thread/day-groups.js`.
  `{ searching: true }` reuses tiles, `{ keepScroll: true }` stays in place.
- **Reading sizes.** Never read a size right after changing the page: each read lays the page out again. `views/door.js: syncDoor` takes the scroll from its caller (`top`) or the last seen (`remembered`, a change of tab); `windowTiles` and `windows.js` measure every day first, then park; `masonry.js: dayWidth` takes a day's width from a ResizeObserver on its host. Parking waits while Canvas is in front.
- **Virtual scrolling.** `views/thread/virtual.js`: once placed, cards more
  than a screen and a half from view leave the page ("parked") and come back
  as they near it. Each day box keeps its full list (`tilesOf`, `allTiles`,
  `findTile`); use those, not `querySelectorAll(".tile")`, to reach every
  thread card. A layout that measures again brings parked cards back first
  (`masonry.js: bringBack`). A returning card gets its selection, sync edge
  and loading word again (hooks set in `thread.js`).
- **Masonry.** `views/thread/masonry.js` places tiles with `translate`;
  `views/thread/pack.js` is the pure packing (tested). Square or wide
  photos and covers are two columns wide (`isBig`). A full layout measures
  every day in one pass (`layoutDays`): never read a card's height one day
  at a time, since each read in an off-screen day forces its own reflow.
- **Found in your cards.** Rows of themes (`views/thread/themes.js`,
  `models/door.js: findThemes`) go in after every 50 cards, inside
  `appendCards`. A tap searches for the group; the bar over the results
  offers "Make it an Index".
- **Few results.** While searching, `.thread__inner` loses its `margin-top: auto`, so a few results sit at the top (`styles/home/door.css`).
- **Home's picture.** `.door__bg` sits just after `.door`, under it and outside its scroll, so it stays put while Home scrolls. `.door` has `overflow-anchor: none`: words wrapping again when a pane changes width made the browser move Home's scroll. A light picture (`views/door.js: isLightPicture`) sets `.door--light`: black words, no shadow.
- **Arriving cards.** `views/thread/arrivals.js`: a note shared into the
  app or brought in by a sync shows first as a faux card, then gives way
  to the real one. Call `markArriving(ids)` before `renderThread()`.
- **Cards on their way.** Every minute while the app shows, `controllers/sync.js: watchDrive` asks Drive if anything moved
  (`drive-sync.js: driveMoved`: the backup's version or a waiting API op) and syncs if so. Before the
  download, `pullRemote`'s `onIncoming` gets the ids it will bring (`sync-plan.js: incomingIds`, tested)
  and `views/incoming.js` shows "Fetching N new cards" (its CSS, `styles/home/incoming.css`, loads with it).
- **Live sync, like mymind.** A card saved on one device shows on the others at once
  (`controllers/live-sync.js`, loaded after boot by `sync.js: startLiveSync`). `markDirty` pings
  "coming" with the new ids (Fetching shows at once over there), a finished upload pings "ready"
  (they sync). Pings hold ids only (`models/live-sync.js`, tested). The line is Ably with no
  library: a pass from `api/share.js` action `live` (`api/_live.js`: one channel per person, a
  keyed hash, `ABLY_API_KEY`), `EventSource` to listen, a `fetch` to publish
  (`services/live.js`), open only while the app is in front. API writes ping too
  (`_api-core.js: pingDevices`). While it is open `watchDrive` looks every 5 minutes, not every one.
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
- **TED** is its own kind (`type:ted`, a `tv` icon; `type:video` finds it too): a talk's link (`link-kinds.js: TED_RE`,
  `go.ted.com` short links as well) is read from TED's oEmbed (`files.js: fetchTed`) and plays from `embed.ted.com`. Its
  `article.kind` stays `"video"` so older copies of the app show a video. A TED page that is no talk is read as a webpage.
- **HTML from outside** (card and reader markdown, comments, quotes, the dictionary) is cleaned by
  `utils/purify.js: purify`, never `DOMPurify.sanitize` directly: it also drops every form part
  (a password box could send to another site), keeping only a checklist's tick box (`isFormPart`, tested).
- **A link being read.** While a link card is fetched (`models/link-fetches.js: articleInFlight`) its card, and its row
  in a reader's Cards tab, wear the turning rainbow ring and take no taps (`.tile[data-fetching]`,
  `.child-cards__row[data-fetching]`; `link-cards.js: markFetching`). A card written in the Cards tab is read the same way.
- **README badges.** A paragraph of only badge pictures (shields and the like) is one wrapping row
  (`utils/markdown.js: isBadgeRow`, `.badge-row` in `styles/content/blocks.css`).
- **Pictures on cards** go through `views/cards/media.js: imageEl`. A big
  picture kept in the note's text (a data: link) is shown from a 1000 px
  copy, made once while idle and kept in Cache Storage
  (`services/card-thumbs.js`; the making is `card-thumbs-make.js`, loaded
  late), using `card-thumbs-v2`. Image attachments on cards, carousel covers
  and social cards use it too, keyed by file id and byte size. The copy's
  size is in its name, so the card has its shape before it loads. The reader
  and downloads show the original. Animation is never flattened.
  While a card picture loads its card wears a turning rainbow ring; one that
  fails shows Retry (`data-pic` set in `card-thumbs.js`, which also puts `pic-failed` on its holder: never a bare `:has()` rule, checked against every element; the button is
  `views/cards/pic-retry.js`, loaded on the first failure; `styles/cards/image.css`).
  `controllers/resources.js` lets go of picture copies only when no card,
  parked ones included (`virtual.js: allTiles`), still shows them.
- **Long pictures.** `models/picture-shape.js: longShape` (tested) is the one limit: past 9:16 a picture is `tall`, past 16:9 `wide`, set as `data-long` by `views/long-picture.js`. On a card it is cut there and fades out where it goes on (`styles/cards/image.css`). In the reader a picture inside the limit shows whole in the very middle with nothing to scroll (`--media-gap`, `--screen-fit` in `styles/reader/reader.css`); a tall one takes the column's width and scrolls down, a wide one scrolls sideways in a 16:9 window (`styles/reader/long-pictures.css`, loaded with the reader).
- **Image imports.** `config/images.js` defines separate card, note, Canvas
  and API sharing budgets. `utils/image-compress.js` loads the encoder late
  (`image-encode.js`; the drawing and encoding are `image-shrink.js`, run in
  `image-encode-worker.js` on an OffscreenCanvas, on the page where there is none); headers in `image-info.js` avoid decoding at full size
  and detect animation first. Static Canvas pastes resize/compress until their
  data URL fits the model's 3 MiB character limit. PNG stays lossless when it
  fits; oversized photos use high-quality WebP, preserving transparency.
  Animation that exceeds the limit reports it instead of becoming a still.
- **Posts** (`type:post`, a Substack Note or a social post; `substack-note-card.js`, `styles/cards/substack-note.css`): words cut at ten lines (six beside pictures), at most four pictures (4:3 when two or more), the card cut at 5:3 (`styles/home/thread.css`), and never grown to fill a gap (`masonry.js: RIGID`).
- **Carousels** span two columns where there is room. The next slides peek
  beside the cover; slide controls are in the reader (`views/cards/carousel.js`).
  Slides with `kind: "video"` keep their native motion; GIFs remain image files.
  Same Space's Only images excludes carousel cards, including old cached results.
- **Masonry heights.** Each tile's own height is kept when measured
  (`masonry.js: measured`); the gap-filling pass once every card is in
  (`scheduleLayout({ measured: true })`) reuses them instead of reading
  every card again. Anything else measures fresh.
- **Files the app can't show** (a ZIP, a document, an app): `views/attachments.js: fileCard`, a page icon in its family's color (`models/attachments.js: fileKind`, tested; colors by `data-family` in `styles/components/attachments.css`), the name, "ZIP archive · 46 MB" and a chevron. On an old canvas's box a card of only files shows its first file large (`views/canvas/box-face.js: fileFace`). The file viewer opens beside the side panel on a computer (`styles/components/file-viewer.css`). Details shows "Files" instead of words for a card with no words; `wordCount` skips file names.
- **App** (`isAppCard`, an app with an icon; `fact-card.js: appCardEl`, `styles/cards/kinds.css`): the icon large on a card of its own, a teal strip on top and a slot like a hang tag's, the name under the card; rigid in the masonry.
- Adding a kind: `TYPE_LABEL` and `PATHS` in `card-types.js`, a branch in
  `fillFace`, the class in the `classList.remove(...)` list there, a
  plural if it needs one.

## Search

| Job | File |
| --- | --- |
| Matching and the query language (`type:`, `#tag`, `mood:`, `on:`, `is:`, `has:`, `from:`, `in:`, `color:`) | `models/search.js`, `models/search-when.js` |
| Skipping embedded picture data when building search text | `utils/data-images.js` |
| The box, its chips, history steps. Finer filters (`is:read`, `mood:nostalgic`, `has:comment`, `on:last-week`, `from:`, `in:`, `color:`…) become chips with an icon or a mood dot and plain words, like Same Space and private, once the search knows them (`models/search-filters.js: filterChip`, tested); the rest stay words. Chips are white with a thin line (dark in dark mode); only the `private` chip is the other way round (`styles/home/home.css`) | `controllers/search.js`, `views/thread/search.js`, `models/search-filters.js` |
| Suggestions under the box (rich chips: icon and word, never raw `type:article`) | `controllers/search-suggestions.js`, `views/thread/search-suggest.js` |
| Same Space (cards near a card, on-device model) | `models/space*.js`, `services/space/`, `views/thread/space.js` |

## Other features

| Feature | Files |
| --- | --- |
| Reader. The panel has Details (first, open when a card opens), Lyrics on music, Cards, Same Day, Comment (the old Note tab is hidden: `#tab-notes` stays in the page for its code, a card left on it opens on Cards, and an old note shows at the top of Cards to Turn into a card, `child-cards.js: oldNoteToCard`); its tabs are drawn like the app's tabs, words only (`styles/reader/notes-tabs.css`). With room for the panel (900px and up, not a narrow pane) Details also holds the card's date, title, summary, CTA buttons and all the quick buttons in one bar (Contents, Bookmarks, read as text, page numbers, checked last, Edit, More, Same Space; the reader's X is hidden there: Escape or the tab's × closes the card), moved there by `views/reader/content.js: placeReaderHead` (class `reader--details-panel`; a note or article to read (`BIG_TITLE`) also shows its source and title, not the date, over its words, `#reader-doc-head`, copied by `content.js: syncDocHead`; the head shows only the date, source and title, its description, reading time and facts hidden in CSS; the versions list opens from the date's left edge in Details, `.details-top .versions`; there the title is typed into in place, no Edit mode: `content.js: syncTitleEdit` makes it `contenteditable="plaintext-only"`, `controllers/reader/title-edit.js` saves on Enter or leaving through `card-actions.js: setTitle`, Escape puts it back) and put back where they began on a phone or in a narrow pane. In that mode the bar at the foot has no height (it only anchors the Contents and Bookmarks lists), the panel is open unless hidden with its X, and a floating chevron at the bottom right (`#reader-notes-reveal`) brings it back. Details holds Tags with the card's Feelings under them (each added with a round "+" alone, `.tag__plus`, its name in `aria-label`), then About this card (Added, Edited only when it differs, Length as words and reading time, no colons; the words read off pictures, `pictureText`, are for search only and not shown); the card's other actions are the bar's "…" (`#reader-more`, `controllers/reader/more-menu.js`: Pin, Add to Index, Copy ▸, Share ▸, Download, Delete; a cover where one can change), which replaced the row of buttons under the metadata. The Note tab's More has Copy as Markdown or plain text, Word count, Duplicate or Delete this page, Earlier copies, Make a separate note. Comments with web links or `[[wikilinks]]` show them as clickable text between edits. Quick controls sit under the card's scroller, Same Space first and the rest at the end (in Details too). On a phone nothing of the drawer peeks out when folded (no Details, Note and Comment tabs at the foot: `views/reader/notes-pane.js: syncNotesAccess`, `styles/reader/notes-pane.css`): the info button (`#reader-show-details`) in the quick buttons opens and folds it, and its X only folds it (the computer's `readerNotesHidden` is left alone, `notesTucked`). Narrow split panes keep Details reachable the same way; on a phone the quick buttons ride on top of the open drawer (`reader--notes-up`, set in `views/reader/notes-pane.js: setNotesOpen`, `styles/reader/notes-pane.css`). The reader loads on first use, initializes in `reader/all.js`, and clears its body when it closes. | `controllers/reader/`, `views/reader/`, `styles/reader/` |
| Picture viewer (a tap on a picture in an open card; on a computer in the room beside the side panel and under the tabs, like the reader). The picture grows out of the one tapped and rests between the top buttons and the foot, whose height is kept in `--foot-h` by a ResizeObserver; zoomed, it runs on under the glass. The room behind is tinted with its colors (`--tint-1` to `--tint-3`). The dropper is the app's own glass loupe, the same on every device (`controllers/color-picker.js`, `views/color-loupe.js`, `models/color-loupe.js`, tested; read on its first tap): a finger or the mouse moves it, arrows step it one square, the check or a mouse's click picks; the browser's dropper is only for a picture whose site won't share its pixels. Dots in the bar at the foot open the picture's colors (closed each time the viewer opens, so the picture shows whole and large first), 6 at most (`utils/palette.js: imageColors`; a picture from another site is asked for again in a copy it agrees to share, and with none readable the dots stay hidden): a tap copies one and says its name, Copy all, Save as card makes a palette card. Its CSS loads with the reader. Left open, it opens again with its tab (`viewerPlace`, `reopenViewer`). Under the picture is its caption, never its file name (`models/captions.js: realWords`, tested): one sentence a photojournalist would write, naming only what the picture shows (`api/summarize.js: CAPTION_RULES`), kept on the card as `captions` by picture (`captionKey`). It comes with the look a new picture gets (`pieces` says which of the pictures sent are one long one), or the first time an older picture is opened (`type: "caption"`), saved 1 ms newer so the card isn't "Edited" that day. A tap writes it over (`byHand`: the AI leaves it, an empty one too); with none, or on a private or locked card, the pill says "Add caption". A page's own caption or description shows before the AI's. The search and the reader's `alt` use it; it shows nowhere else | `views/image-viewer.js`, `controllers/image-viewer.js`, `controllers/reader/viewer-colors.js`, `controllers/reader/caption.js`, `models/captions.js`, `styles/components/image-viewer.css` |
| Editor (ProseMirror; it opens at once, no sliding; math opens the equation pop-up and a link the link pop-up, `views/editor/math-popup.js` with the symbols and structures of `config/equation-palette.js` (tested; currency signs go in as text, `symbolTex`; the row of kinds shows a chevron where it runs on), `views/editor/link-popup.js`, both loaded on first use with `styles/editor/popups.css`; its toolbar on a computer or tablet is one bar of glass over the note, as wide as its buttons, in groups with a line between (`menus.js: dockRow`), scrolling sideways and fading at the edge when it doesn't fit, Attach files and the AI choice at its end; on a phone (`media-queries.js: phone`) the row sits at the bottom over the keyboard and its chevron swaps the keyboard for a panel of every tool laid out like Word's, tabs Home and Insert (`views/editor/dock-panel.js`, tools in `menus.js: panelTools`; the note keeps its cursor through `inputmode="none"`; `followKeyboard` fits the Notepad over an iPhone's keyboard; only the Notepad has it, `phoneBar`), a new tool goes in both; what the cursor's line is comes from `models/editor-block.js` (tested); its CSS is `styles/editor/dock.css`, loaded with the editor. Emphasis with a space inside its marks (`*words *`, `** bold**`) reads as emphasis and is saved tight, in the editor, cards and while typing (`utils/tight-emphasis.js`, tested; `markRule(…, { loose: true })`). Typing `> ` starts an inline quote, and typing `[` first changes it to a callout; a picture's layout, full width or left or right with words beside it, is set in the picture bar, and its width (a percent of its column) by dragging its corner, `.pm-figure__grip` in `body-editor.js: ImageView` (arrow keys change it by 5, a double-click resets it); both are kept as `{: .left width=40%}` after `![…](…)`, `models/picture-layout.js` (tested), read by `markdown-schema.js` and by `utils/markdown.js` for cards and the reader, styled in `styles/content/blocks.css` (20px between a side picture and its words, 12px under it), full width on a phone; Markdown saved or copied for other apps (the card's and the notes' Download, Copy as Markdown) writes such a picture as `<img align width>`, `picture-layout.js: portablePictures`, while the note keeps its mark; a picture drags to another place in the note (`controllers/image-viewer.js` stops pictures dragging out of the page everywhere but `.ProseMirror`); plain text drops the mark with the picture, `utils/data-images.js`, `note.js: DATA_IMAGE_RE`; a callout or quote holds lists, checkboxes and pictures like the note does: the "/" menu keeps a list, heading or picture inside it, `block-switch.js: plainLine`, and a picture goes right under its line, `body-editor.js: insertImages`; a tick on a card finds its box in `> - [ ]` lines too and skips code blocks, `utils/markdown.js: setCheckboxInMarkdown`) | `controllers/composer/`, `views/editor/`, `views/composer/` |
| Editing a card: always in the Notepad, never in the reader. The reader's pencil (`#reader-edit`, `controllers/reader/edit-mode.js`) opens `openEditor(note)`, the writing alone (to read a card beside it, split its tab); saving or closing goes back to the originating tab's page. While the Notepad is open in the tab in focus, opening a card puts it in a new tab beside it (`router.js: go`; `composer.leaving` keeps the Notepad's own way back in its tab); on a phone, or any route that leaves the Notepad, a changed card is saved first (`composer.js: leaveEditor`), never dropped. A card being edited autosaves 1.5 s after typing stops, when its tab is put aside and when the page goes out of sight (`composer.js: autosaveNow`; only the first autosave of an edit keeps an earlier copy, `composer.autosaved`; a new note's words go to its draft, `drafts.js: flushDraftSave`). Switching app tabs sets aside an existing card's editor state, title, date and files in `models/composer-session.js`, then restores them when that tab returns. One card edited in two tabs follows its newest save (`composer.js: refreshParked`), unless the other tab has words of its own. A second new card starts empty: the first one's words wait in Drafts until its tab returns (`freeDraft`, `models/drafts.js: setDraftAside`). The tab holding the Notepad shows the notebook-pen icon ("New card" for a new one, `strip.js: tabPlace`) and New Card lights in the side panel (`router.js: markSide`). The reader only reads, though a checklist's boxes tick in place (`controllers/reader/checklist.js`, `data-checkbox-index` set in `views/reader/content.js`) | `controllers/reader/edit-mode.js`, `controllers/composer/composer.js` |
| A card's menus: one list, `controllers/card-actions.js: cardMenuItems` (only what is done most is in the first list, Hick's law: Edit, Pin, Add to Index, Share ▸ share or a 24-hour link, More ▸ with all the rest, Delete; a new action goes in More; a letter in More works from the first list too). The "…" or right-click on a card in the side panel, and a mouse's right-click on a card anywhere (`controllers/card-menu.js: openCardMenu`), show it as the small menu with a key letter per row (`plainItems` drops the icons; Open in ▸ New tab / Split right on a computer). A finger's long press opens the phone's menu sheet; on a larger touch screen it lifts the card (`controllers/lift-menu.js: held`, which tells a finger from a mouse by the last `pointerType`) and draws the same list under it, quiet icons at the end, Share and More opening in place with a way back. All run the same actions (`runCardAction`), Rename (in the row itself in the panel, in a sheet from the cards; `setTitle` sends `sy-card-renamed` first, so the reader and its Cards tab show the name at once) and Copy ID (`note-links.js: shortId`) among them. The small menu is `views/components/pop-menu.js` (arrows, Enter, a row's letter, Escape) | `controllers/card-actions.js`, `controllers/card-menu.js`, `views/components/pop-menu.js`, `styles/components/pop-menu.css` |
| The phone's menu sheet: on a phone every menu opened with `openPopMenu`, and a Canvas thing's More or long press (`canvas/toolbar.js: openElementSheet`), is a sheet from the bottom: a grab bar (up makes it taller, down closes it), its name and an X, a row of icons, then all the rows in groups. An item says where it goes: `quick` (its short name among the icons), `spread` (a ▸ row's rows shown straight away, as More's are), `svg` (a drawing that is not in the sprite); a menu with bare rows on a computer gives its icons and passes through `card-actions.js: plainItems`, which keeps them on a phone. A phone is `views/media-queries.js: phone`: a small screen and a finger, so a computer's narrow window or split pane never counts. A finger's long press on a card opens it too, as do a table's row, column and cell menus in the Notepad (`table-controls.js: openSheet`) and Paste on an empty spot of the Canvas; a ▸ row's `search` puts a search box over a long list. Loaded on first use with its CSS | `views/components/menu-sheet.js`, `models/menu-sheet.js` (tested), `views/components/pop-menu.js`, `styles/components/menu-sheet.css` |
| Smart tables (a right-click on a table, or its cell menu: Turn into smart table; types guessed from the words). Each column has a type: text, number (right, Roboto Mono `--f-num`; plain, commas, percent or any currency, 1 to 5 decimal places; money lines up like a ledger, its sign at the cell's left edge, `smart-table.js: moneyParts`), file (pictures as data: images, other files kept with the note through `sy-cell-files`, handled in `controllers/composer/attachments.js`, linked as `#file-<id>`), select and multi-select (chips, options with colors), date (a calendar pop-up), checkbox, URL, email, phone. A Calculate row under it (a menu of None, Count ›, Percent ›, More options ›, `smart-table.js: calcGroups`, also in the column menu; pointing at an option or its "?" shows a dark card with an example, "COUNT 4", and what it does), and Sort in the column menu (any table). Kept on the table's `{: …}` line as `smart=<code>` (base64 in letters, digits, `-`, `.`), each column's setup on its header cell's `col`; cells keep plain words. The rules are pure and tested (`models/smart-table.js`, `tests/smart-table.test.js`); cards and the reader draw it with `views/smart-cells.js: drawSmartTable`; the editor draws chips as widgets made only when a cell changes, its `TableView` adds the Calculate `<tfoot>` sized by a ResizeObserver. Every table: drag a column's edge to size it (prosemirror-tables `columnResizing` for a mouse; a finger on a phone grabs the line within 14px, `views/editor/table-touch-resize.js`, listened to on the touched cell since a redraw takes it off the page; kept as `.w-C-180` on the `{: …}` line, `utils/table-layout.js`, drawn in cards by `utils/markdown.js: applyWidths`); in the Notepad its scroll box (`.tableWrapper`, `smart-table.js: TableView`) reaches across the note's margins, so a wide table scrolls sideways through them, and read mode does the same (`.reader__body .table-wrap` in `styles/reader/article.css`, measured from `.reader__doc` plus `--doc-pad-x`, columns 120px at least); in both the sideways scrollbar is hidden (a swipe, a finger or Shift + the wheel still scrolls); Full width (`.full`, the column menu) makes the table fill it. A new row (Insert below, or the + under the table) follows the rows above it, per column: the same words, or the next number or date (`models/row-pattern.js: nextCellText`, tested), with their bold or italic, color and alignment (`table-controls.js: fillNewRow`); a blank line between paragraphs in a cell is kept as `<br />` (`markdown-schema.js`). A new column copies each row's cell color from its left (`table-controls.js: addColumnAt`). A table with merged cells can be turned smart anyway after a caution sheet: a merged cell takes its leftmost column's type and counts once (`smart-table.js: startsAt`, `smart-cells.js: gridCells`). A date can be typed (`smart-table.js: readTypedDate`). The Number format list offers the two currencies picked last first (`models/recent-currencies.js`, kept in `localStorage`). A tap that opens a table menu has its own click ignored (`table-controls.js: swallowNextClick`): on a phone the long menu opens over the finger. Column icons and Full width are in the column menu; the cell menu ends with every delete under one line: Delete row, Delete column, Delete table (the row and column menus end with their Delete too). A mouse drag from a cell picks words in it, then the whole column once it goes straight down or up into another cell, and the whole table once it also goes sideways (`models/table-drag.js: dragPick`, tested; `views/editor/table-drag-select.js`, after `tableEditing`); Shift+click still picks a box of cells, and a finger holds and slides (`table-touch-select.js`). A column can have its own icon (Icon in the column menu, the editor's icon picker without the callout presets, `openIconPicker(…, { presets: false })`; a Lucide name or an emoji kept as `icon` in its setup, `smart-table.js: cleanIcon`, drawn through `[data-lucide]`). Align is in the row, column and cell menus: a column's is the Markdown's `:---:`, a row's `.alrow-R-center` and a cell's `.al-R-C-right` on the `{: …}` line (`table-layout.js: layoutAlign`, a cell over its column over its row). Picked rows, columns or cells take the toolbar's styles in every cell (`menus.js: syncDockFormat`, `clearFormatting`). A narrow column's Calculate shows the name's initials ("S 10"), by a container query on `.sm-calc`. A picked cell (select, date, checkbox, file) is selected as a cell (`smart-table.js: cellPicked`), never a cursor in its hidden words; a press in the note while a picker or table menu is open gives the editor its focus first, or it would put its old selection back over the press. While typing in a table its handles hide (`table-controls.js: changed`), and smart cells redraw only where a change reached (`smart-table.js: nextDecorations`) | `models/smart-table.js`, `views/smart-cells.js`, `views/editor/smart-table.js`, `views/editor/table-controls.js`, `styles/content/smart-table.css`, `styles/editor/smart-table.css` |
| Canvas in a note (the "/" menu's Canvas: a small board kept in the note as a ```` ```mermaid ```` fence, `canvas_block` in `models/markdown-schema.js`; laid out from the code each time, and a change on the board (Add, Link, Delete, Turn, a box's words) written back as Mermaid; Code shows it to write by hand; the drawing loads with the first one, and the reader draws each fence in place of its code) | `views/editor/canvas-block.js`, `models/inline-canvas.js` (tested), `views/canvas/inline-canvas.js`, `styles/content/canvas-block.css` |
| Putting a card in an Index by dragging: a card on Cards or in the side panel's list (a mouse only: `draggable` is set on pointerdown, so a held finger still opens the card's menu) dropped on a pinned Index in the side panel or an open Index's page, which lights (`.index-drop--over`). A pinned card's own drag (`pin-order.js`) drops into a pinned Index too | `controllers/drop-to-index.js`, `controllers/pin-order.js` |
| Index (`#/index`, `#/index/<id>`; in the side panel after Canvas and on Home's quick buttons): lists that point to cards, never hold them. An entry is `{ kind: note|index, id, addedAt, by }`, so a card is in any number of Indexes; Indexes nest (no loops, `wouldLoop`; past 3 levels only a warning, `tooDeep`, with an X that closes it: on the Index page it stays closed until the Index gets deeper, `indexes.js: closeWarning`, `localStorage` `sy-index-warn-closed`). A tag on 8+ cards is only suggested (`suggestIndexes`), never before the person's first Index, only when it shares a card with one, and never when an Index or section already has its name, follows it or lists 70% of its cards. Suggestions are one quiet line under the list ("3 ideas for new Indexes", `indexes.js: ideasLineEl`), never a card or a dot; it opens a sheet with Make, Edit (the creation sheet: untick cards, Smart Indexer on/off) and an X for never (`indexDismissed`, a synced setting). The Smart Indexer (`smartIndex`; in the Index's "…", `controllers/indexes.js: openSmart`) follows a tag or a regular expression over tags (`about: { pattern }`, `index-rules.js: readAbout`, `tagPattern`, never the private tags) and adds new cards that fit `about` only to an Index a person made (`approvedAt`) with `follow` on; one tap takes an entry off and puts it in `skip`. Sort ▸ in the Index's "…" and in each section's "···" (`indexes.js: sortItems`, `applySort`) picks My order, Date added (the default, newest first), Date modified, Name or Type, either way (`sort: { by, dir }` on the Index, `index-rules.js: SORTS`, `orderedEntries` with `indexes.js: entryFacts`, tested); in My order a held row moves (its grip is hidden, shown only to the keyboard for arrow keys). Holding a card or section (450 ms) drags it anywhere: a copy follows the pointer, dropped on another entry of its list it takes that place (a sorted list turns to My order first, keeping what it showed: `setSort` puts sections first, as `treeEntries` shows them), dropped on the middle of a section's row it moves into that section (`indexes.js: dropAt`, `moveInto`; `drop-to-index.js` leaves `.index-tree` alone). Pin puts an Index at the top of the Index list, or a section at the top of the Index it is in (`treeEntries`), and lists it under Pinned in the side panel (`views/pins.js: indexRow`, with the Index's own "…" on its button or a right-click, `side.js`; dragged among the pinned Indexes it takes a pin time between its neighbors, `pin-order.js: placeIndex`); nothing else. A right-click on an Index in the list or on its page's column opens its "…" (`indexMenu`); a nested card or section has Move out to (the Index above it, `index-tree.js: outTo`), and dragging one onto another list's rows moves it there (`relocate`). Ctrl/Cmd+Z undoes the last sort or move (`indexes.js: rememberIndexes`, `undoIndexes`). The list's count is every card reached, sections too (`cardsUnder`). Deleting an Index made from a box marks the box so the merge never makes it again. In Masonry a card's right-click opens its row's menu. An older pin with no `sort` is read as My order. The Index's own card has two icons in its top right corner, Pin and a "…" (Play music, Rename, Description, Sort, Delete), a trail over its name saying where it sits (`crumbsEl`); one Add menu: Add cards (`openPicker`: cards only), New section, and Put an Index inside… (`openInside`, only Indexes in no other one, `insideChoices`). A section's ··· has the same three. An Index in a list to pick from says where it sits (`index-rules.js: placesOf`). Its music (`models/indexes.js: indexNotes`, sections too, in the page's order) plays with Play music in its "…", there only when it has a song or recording (`hasMusic`), and each song's row has its own button; Next and Previous stay in that Index (`nowPlaying.scope`, `music:queue` with `index`; `paintPlaying` follows `music:changed`). A card row's ID is a button that copies it (`data-copy-id`). On a computer the detail page has no back arrow (the tab's chevrons do it). One Index is what it is on top, then its entries right on the page, on a computer and a phone alike: its own cards are glass rows, and only a section is a box, its cards plain rows inside with a line under the chevron's middle. Kept in settings `indexes`, in the backup beside the boxes and merged entry by entry (`models/index-merge.js: mergeIndexLists`, tested: each entry has its own time and a taken-off one leaves a mark in `gone`, the name and note go by `metaAt`, an Index made twice from one box or shelf name is folded into one, deletes in `state.deleted`). A card's menu has Add to Index. `#/index` is a plain list of the Indexes no other points to (`rootIndexes`), one row each with its count and "…", and from 8 Indexes a box that finds one by name at any level; an Index's page holds its entries as an accordion, its sections (Indexes inside it) folding open, before its cards (`treeEntries`, both tested); a card row is its kind's icon, name, short ID and a ··· (the card's own menu with Remove in Index just over Delete, `index-tree.js: withRemove`); a section's ··· has Add cards, New section inside, Rename, Sort ▸, Pin, Details, Delete (an empty Index goes on one tap; one with entries asks for its name typed). Open branches are kept by path in `localStorage` (`sy-index-open`). Entries show as List (the default) or Masonry (`view: "masonry"` on the Index, `indexes.js: viewSwitch`): every card it reaches, its sections' too, each once, on one wall placed like Cards (`index-rules.js: wallEntries`, tested, in the Index's own sort; `index-tree.js: wallEl`, `placeWall`, `thread/masonry.js: layoutDay`), with no sections, no parent names and no dragging: those are the List's. A note on a card reads "⤷ Trip to Hawaii - Card #1: Beach day" and a private card, while private cards are hidden, "Private card" (`index-tree.js: entryName`). About this card lists a card's Indexes under In Index. Sharing one with another account: Share as a file… in its "…" saves `<name>.sy-index.zip` (`index.json` and `files/<id>`): the Index, its sections and their cards, each card with its notes and a note listed alone with its card, so none comes loose; private cards stay out unless the person adds them; pins and boxes stay home (`models/index-share.js: packIndex`, tested). Import on `#/index` (or Settings > Data's Import, by the file's name or a missing `backup.json`) adds it as new cards: new ids for cards, Indexes and files, `[[ID]]` links and `#file-` links follow (`unpackIndex`), never writing over anything (`services/index-share.js`, `controllers/index-share.js`) | `models/index-rules.js` (tested), `models/indexes.js`, `controllers/indexes.js` (loaded on first open, with `styles/pages/indexes.css`), `controllers/index-tree.js`, `controllers/index-watch.js`, `models/index-share.js`, `services/index-share.js`, `controllers/index-share.js` |
| Searching inside one Index: the box in its page's head (shown once it has a card; the row reads Search, as wide as there is room, then List/Masonry, then Add at the far right) looks only through its cards, its sections' and the notes on them, by the Cards search's rules (`models/index-search.js`, tested; an ID is found however it was copied; private cards only when the words ask). While the search is in use (`index-find.js: leave`) chips show the kinds and tags this Index has, each with how many cards it leaves: one kind at a time, tags add up. Out of it they go, and Search all cards with them; only the picked chips stay. What is found shows in the Index's own view and sort, as one plain list ("in Portugal" names a section) or one wall (`index-tree.js: foundEl`), with no dragging; with nothing found, Search all cards takes the same search to Cards. Each Index keeps its search until the Index list is opened (`index-find.js: closeFinds`) | `models/index-search.js`, `controllers/index-find.js`, `controllers/index-tree.js`, `styles/pages/indexes.css` |
| Picking a card or an Index from a list (Add cards, Add to Index, Add a card, Move to, Copy into): the sheet never outgrows the window, only its list scrolls (`showSheet`'s `className: "sheet--pick"`); a card is found by name, tag or ID, however the ID was copied (`pickMatches`, tested). Its styles load with whichever controller opens it, never with the Index pages' own | `models/card-pick.js`, `styles/components/index-pick.css`, `controllers/child-cards.js: pickCard`, `controllers/indexes.js: openPicker`, `chooseIndexes` |
| Child cards (notes on a card, one level deep): a card with `parentId` (and `childOrder`, its place, and `placedAt`, when either last changed) sits on that card. A sync, import or restore keeps the place set last, whichever copy wins the rest (`child-cards.js: keepPlace`, in `merge.js` and `restore.js`, tested), so a newer copy from a device that never saw the move can't take a note off its card. It stays out of Cards with nothing typed, the side panel, On this day, Surprise Me and the Same Space map (`private-cards.js: shownCards`, `child-cards.js: withoutChildren`; the map's `onMap`), and a search finds it with "⤷ X" under it, a tap opening X (`card.js: tileEl`, `.tile__on`, `data-open-parent` in `controllers/thread.js`). A child whose card is gone shows as its own card. The rules (`canMoveInto`: a note can't hold notes; a card with notes can't go in, "This card has notes. Move them out first."), ordering and copies are `models/child-cards.js` (tested), used by the app and `api-ops.js` (`move` op; `create` with `parentId`). The reader's Cards tab (`#pane-cards`, `views/reader/child-cards.js` with its CSS, `controllers/reader/child-cards.js`): a Quick Note box on top, rich text like Home's (`views/editor/rich-box.js`) (Save writes a card on this one, `child-cards.js: writeCardOn`; Focus carries the words to the Notepad as the draft, putting a Home draft aside first, `openEditor(null, { intoCard })`, `composer.js: putOnCard`), its focus button grows the box to fill the tab with the Notepad's toolbar over it (the body editor's `dock`, `.child-compose__dock`, passed through `richBox`'s `editor`), the rest hidden (`setChildFocus`, `.notes-pane--focus`; Escape or the button again goes back), and there its `move-diagonal` button carries the words full screen to the Notepad, still saved on this card; words not saved yet wait for their card to be opened again (`childDrafts` holds an app update off meanwhile); its notes as "#1 name ID ···" (a tap on the ID copies it), dragged by a grip or moved with arrow keys, then Add a card. A nested card's tab instead shows Card of (its card, with its place) and Mentioned in (`backlinks`) as chips, and at the very foot a quiet line whose "make it a main card" asks, then takes it out. A card's own card or note opens beside it on a computer, in a split (the default) or a new tab as Settings > Display's "Open nested cards in" says (`models/nested-open.js`, kept in `localStorage` `sy-nested-open`; `strip.js: openCardBeside`, a new tab once every pane is taken; from this tab, Details and the search line). Move into a card…, Copy into a card… and Take out of its card are in every card's menu (`card-actions.js: cardMenuItems`, `controllers/child-cards.js`). A note is private when its card is (`private-cards.js: isPrivate` reads its card through `readCardsFrom`, set in `state.js`). Deleting a card with notes asks: keep them as cards (first) or delete them too (`child-cards.js: askAboutNotes`; picking many cards and deleting them asks the same, `select-cards.js: deleteMany`, `releaseCards`). About this card says "Card #2 on X". A card's Download (.md, .txt) carries its notes under "Cards on this card" | `models/child-cards.js`, `controllers/child-cards.js`, `views/reader/child-cards.js`, `controllers/reader/child-cards.js` |
| Boxes from before (the Shelf is gone; every box became an Index): `#/shelf` and `#/shelf/<id>` open `#/index` or the Index the box became (`router.js: drawRoute`). Each box becomes an Index once (`index-rules.js: shelvesToIndexes`, tested; id `box-<boxId>`, stamped with the box's own time so a late device never wins, `from` lists merged boxes) or joins an Index of the same name; a pinned box hands its pin over. Run by `models/indexes.js: mergeShelves` from `index-watch.js` and on opening the Index. Boxes stay in storage and the backup, since the API still writes them and older backups hold them: never drop `models/shelf.js` or this step. A box drawn on an old canvas still shows (`views/canvas/box-face.js`) | `models/shelf.js`, `models/index-rules.js`, `models/indexes.js` |
| Canvas (its "…" menu is the shared pop-up menu, `canvas.js: menuItems`, `toggleMenu`; the board's styles are `styles/pages/canvas-board.css`, loaded with `canvas.js`; `styles/pages/canvas.css` keeps only the view, card faces and the reader's viewer, and hides the board until the rest arrives) | `controllers/canvas/index.js` loads controllers on first entry; `controllers/canvas/`, `views/canvas/`, `models/canvas.js` |
| A canvas card in the reader (fills the reader's whole side, edge to edge, beside the notes or over the phone's notes drawer; `.reader--canvas`, set in `views/reader/content.js`; its pages, Show in Canvas and zoom float over its foot; the title and details wait under it; it fits again when its size changes, until moved by hand) | `views/canvas/viewer.js`, `styles/pages/canvas.css` |
| Deleting a card: at once, with Undo in the toast (`note-actions.js: trashWithUndo`, used by one card and many; `sheet.js: toast(msg, ms, { label, onClick })` is a toast with a button, 9 s and held while pointed at or focused). Only a card with notes on it asks first, and picking many does; Undo puts kept notes back on their card (`child-cards.js: putBack`) | `controllers/note-actions.js`, `controllers/select-cards.js`, `views/components/sheet.js` |
| Bring back on…: a card's menu (More) sets a day on the card, `backOn` ("2026-12-26", a local day; checked by `note-schema.js`). From that day it waits on Home under "Back for you" (`#come-back`, over the pins, `views/pins.js: renderBack`; redrawn on coming back on a new day) until Put away takes the day off; no notification. The sheet and Undo load on first use; the date picker's `future` mode picks the day (`datepicker.js`). Copies and shared Indexes leave it out | `models/come-back.js` (tested), `controllers/come-back.js`, `views/pins.js` |
| Same Day, a tab of the reader's panel after Cards (hidden when the day has no other card): the other cards saved that day as card faces, nearest in time first, 24 at most, drawn only while the tab is open; See in Cards searches `on:<day>` there. Private cards and the card's own notes stay out | `models/same-day.js` (tested), `views/reader/same-day.js`, `controllers/reader/same-day.js`, `styles/reader/same-day.css` |
| Why a link was saved: after a new link or post is saved (Quick Note, the Notepad, a share once "Good find!" closes) the toast asks "Why this one?" with Say why; leaving it alone skips. The answer is a child card titled "Why I saved this" (`models/save-why.js: whyOf`, tested) | `controllers/save-why.js` (loaded on such a save), `models/save-why.js`, `controllers/kept.js` |
| Surprise Me (up to 3 of a day's 8 are cards come round a week, a month or a year after they were saved, `models/surprise.js: dueCards`, tested; the day each card was last shown is kept in `localStorage`, `sy-surprise-shown`; the person's own reason for saving is said with it and never goes to the AI. 8 new a day; today's are kept in `localStorage`, `sy-surprise-today`, so they open again to look back through; after the eighth a ninth slide thanks the person by name (`surprise.js: thanks`), and a press then opens it; on 760px and up the card is on the left and its words and buttons on the right (`.surprise__side`); while one is picked a skeleton card with drifting colors shows (`.surprise__skeleton`, colors from `shuffleSkeleton`); the Home button glows until opened on a day, then is gray till the next: `door__surprise--opened`, the day kept in `localStorage` by `controllers/door.js`) | `controllers/surprise.js`, `models/surprise.js`, `api/surprise.js` |
| Music player (links and recordings; plays everything or one Index; loaded on first use from `main.js`) | `controllers/music-player.js`, `models/now-playing.js`, `views/reader/music.js: isPlayable` |
| Feelings, chips in the Tags panel of Details, between Tags (`#reader-feelings`): chips with a dot in the mood meter color; a tap searches `mood:<word>`, × removes, Add feeling picks from `config/emotions.js`. Kept on the card as `feelings` (`note-schema.js`, tested): they win over the AI's (`models/feelings.js: cardEmotions`) and the card is not sent for feelings again (`services/feelings.js: cardsToFeel`) | `views/reader/feelings.js`, `controllers/reader/feelings-edit.js` |
| Send to AI, a quick button (with Edit; in Details on a computer): `bot-plus` counts down 5 (a tap cancels) then sends, `bot-check` once sent opens a sheet with Regenerate (asks again as if never sent, `ai-fill.js: asIfNeverSent`, `feelings.js: forgetFeelings`) and Never send to AI, `bot-off` when locked; off offline or with no AI key on the server. Its toast says "The AI added …". A note the person wrote (no link) gets a summary, tags and feelings from its own words (`fill-card.js` part `note`, `summarize.js: summarizeNoteStatus`, `api/summarize.js` type `note`), kept as the note's top-level `summary` (`summaryByHand` once written over), only from this button and only past `picturesMayGo`. The asking and saving are `controllers/ai-fill.js: fillCard`; what goes unasked is decided in one place, `models/ai-auto.js: autoParts` (tested): a new link card (after its Gemini summary in `link-cards.js: resolveArticle`), a shared post and a card that is only its pictures (dropped, uploaded, pasted, shared, from the extension or the API; `fill-card.js` part `look`: a title, summary, tags, feelings and OCR from one look) go through `autoFill` quietly; of a written note only its pictures go, for OCR, never its words; private and locked cards never. One that didn't get through (busy, offline, signed out) is sent again by `catchUp` (the past week's cards, 10 a round, 3 tries each in `localStorage` `sy-ai-tries`), run from `link-cards.js: resolvePendingArticles`. Pictures go on white (a see-through PNG would turn black), 6 at most, a long screenshot in up to 3 pieces (`summarize.js: sendable`). Locked (`aiLocked`), its sheet sends an editable card to the Notepad's AI choice | `views/reader/ai-quick.js`, `controllers/reader/extras.js: sendToAi`, `controllers/ai-fill.js` |
| The Notepad's AI choice, beside Attach files at the end of its toolbar (`#editor-tools`, the dock's `dockEnd`; in the phone's panel under Insert): Manual (the default: Send to AI stays for later) or Block AI (saved as `aiLocked`, so it is never sent, nor asked for a quote's author), a pop-up menu with a "What does this do?" row; kept in `composer.aiLocked` while writing and parked with a tab's edit | `controllers/composer/ai-mode.js`, `controllers/composer/composer.js` |
| Private cards, like mymind's: a card tagged `private`, `nsfw` or `hidden` is left out of Cards, every search, the side panel, pins, Surprise Me and On this day (`models/private-cards.js: withoutPrivate`, used by `search.js: searchNotes`/`notesMatching`), until the search names one of those words, its tag or `is:private` (`asksForPrivate`, tested). Taking the tag off brings the card back. Found, it is black like an incognito window with a `private` chip (hat-glasses icon): on its card (`card.js: fillCard`), in the reader (`views/reader/tags.js: fillTags`, so adding or removing the tag turns it at once) and in the Notepad (`composer.js: openEditor`), all through `views/private-chip.js` and the `.incognito` tokens in `styles/components/private.css`. In the search box, `private`, `nsfw`, `hidden`, `#private` or `is:private` become a `private` chip (`controllers/search.js: PRIVATE_RE`, `views/thread/search.js: setSearchPrivate`, searched as `is:private`), and a search with it or a private tag turns Cards black (`#app.search-incognito`). The three tags are reserved: the AI is told never to write them and they are taken out of its tags (`withoutPrivateTags`, in `api/summarize.js` and `services/link-cards/summarize.js`); the MCP server's instructions and tag fields say to add them only when the person asks | `models/private-cards.js`, `models/search.js`, `views/private-chip.js`, `styles/components/private.css` |
| Editing a card's summary (a link card's `article.summary`, or a note's own `summary`): the pencil beside Summary in Details writes over the AI's words; saved, `article.summaryByHand` keeps the AI from writing it again unasked (`services/fill-card.js`); cleared, the card goes back to the AI | `controllers/reader/summary-edit.js`, `views/reader/tags.js: fillSummary` |
| Album songs: plain names with Lyrics and Play buttons at the side (Play starts a YouTube album at that song in the player, `music:toggle` with `video`, followed in `nowPlaying.video`; lyrics kept in `article.music.tracks[i].lyrics`, loaded when an album opens) | `views/reader/tracks.js` (the song list, loaded when a music card opens; a list it can't read offers Refresh, `data-card-refresh` in `controllers/link-cards.js`, which may use Firecrawl past its two tries for a songless album or playlist and says why when it still finds none, `songsWhy`), `views/reader/track-lyrics.js`, `controllers/reader/track-lyrics.js` |
| A music card's summary from its lyrics: LRCLIB's lyrics (never the person's own) go with the summary request (`models/lyrics-for-ai.js: lyricsForAi`, a song's or an album's songs', timing taken off, 6,000 characters), and `api/summarize.js` asks for what the music is about and the feeling it carries, never quoting them; the vibe and emotions come from them too. A summary written before the lyrics came is written again once they arrive (`controllers/lyrics-summary.js`, called where LRCLIB lyrics are saved; `article.lyricsRead` keeps it to once) | `models/lyrics-for-ai.js`, `controllers/lyrics-summary.js`, `services/fill-card.js`, `api/summarize.js` |
| YouTube album song lists from Firecrawl Markdown (song names only, never PLAY ALL/Shuffle/times) | `models/music-markdown.js` (loaded late), `models/music-tracks.js: isTrackJunk` |
| Links between notes (`[[ID]]`, older ones `[[Title]]`): the `[[` picker writes the card's short ID and the link shows its title, so a rename never breaks it (`note-links.js: linkTarget`). `linkView` says what one shows: the card, "Private card" (dark, no way in) while private cards are hidden (`privateModeFrom`: the open card is private, or the search asks), or "Deleted card" (faded, struck, never its old title) when the ID is in `state.deleted` or the Trash. About this card lists every card linking here under Linked From (`backlinks`). Crossed out when the linked card is done (`doneAt`), struck (`~~[[x]]~~`) or on a ticked line (`.wikilink--done`, `styles/content/wikilinks.css`); in the editor a capsule, Ctrl + Click (⌘ on a Mac) opens the note in a new tab (`views/editor/wikilinks.js` sends `sy-wikilink-open`, `controllers/note-links.js: openWhileWriting`); in read mode a click opens it (`wikilinkClick`, `followFromReader`: on a computer a card on the open card, or its own card, opens beside it as "Open nested cards in" says, a split by default; any other card in a new tab). `models/note-links.js: linkedNote` looks notes up in an index made once per `state.notes`; the `[[` picker's list is worked out once per `state.notes` (`note-links.js: linkableNotes`) and placed only when it opens or its rows change | `views/editor/wikilinks.js`, `controllers/note-links.js`, `models/note-links.js` |
| Link cards (a lone link becomes a card) | `controllers/link-cards.js`, `services/link-cards/` |
| Share target and the extension's sends | `controllers/share-target.js`, `api/share-target.js`, `src/sw.js` |
| How the backup is doing: one status, worked out by `models/backup-status.js` (tested) from `state` (`syncing`, `syncWaits`, `syncStuck`, `pendingBackup`…) and painted on Security & Data and Recovery together (`[data-backup-short]`, `[data-backup-status]`, `[data-backup-health]`), so the two pages never disagree. Every row on Recovery, and each data row, has its own ⓘ (`config/help.js`) | `models/backup-status.js`, `controllers/settings/backup-status.js` |
| Drive sync and merge. `markDirty` counts changes (`models/sync-plan.js: dirtyTracker`): one made mid-sync runs it again, except a `lazy` one (`LAZY_KEYS`: a PDF's place), which waits for the next sync or 5 minutes. A synced setting saved with its same value is no change (`db.js: commit` keeps its stamp). An upload only the merge asks for is checked first (`driveDiffers`, ids and times as the merge sees them); a merge with nothing new writes nothing and keeps `state.notes`. Downloaded volumes are parsed, summed and cleaned up once, in a worker (`services/volume-read.js`, `volume-read-worker.js`, `volume-read-core.js`, on the page where there is none); digests give the page a turn between cards (`volume-digest.js: breathe`) | `controllers/sync.js`, `models/merge.js`, `models/sync-plan.js`, `services/drive-sync.js` |
| Developer page (shown after five taps on the About logo): the volumes, AI refresh, and Tools (Bring back deleted cards, `bring-back.js`; Debug, new phrase, forget recent searches, copy device details, hide) | `controllers/developer.js`, `controllers/developer-gate.js` |
| Recovery (Settings > Recovery, always shown, `#/recovery`; was the Developer page's first group): Restart the app (an `sy-restart` event, `app.js` reloads once nothing is unsaved, never over the editor), Sync now, Download what's on Google Drive (`services/drive-download.js` reads Drive only, never this device, and saves a recovery ZIP with every volume's cards and their pictures, built by `backup-archive.js: buildArchive`), Trash, Upload every volume again, Lay the cards out again. (Bring back deleted cards moved to the Developer page: `bring-back.js`; `drive-download.js: rescueDriveArchive` reads every volume file still on Drive, listed or not, gives the cards a fresh `updatedAt` so delete markers don't take them again, and `restoreBackup` brings them back; needs only a Google sign-in.) Loaded on first open (`developer-gate.js: openRecoveryPage`) | `controllers/recovery.js`, `controllers/developer-gate.js` |
| When the app can't open (boot fails, `main.js` → `app.js: showBootError`): a sheet says why in plain words (`models/storage-rescue.js: bootErrorKind`, tested: out of room, newer version, a part that didn't load after an update, storage blocked, storage broken), the error itself folded under "What went wrong", and Try again, Download what's here (`services/storage-rescue.js`, loaded on tap: reads the database straight, store by store, never through `db.js`, into a recovery ZIP that Import takes, plus `README.txt` and `rescue/` with the safety and daily copies; keys and tokens never go in) and Reset the app (`services/app-reset.js`, in the first load: erases the database, `localStorage`, caches and the service worker; Drive untouched; unlocked by typing "reset this app", the download offered first) | `controllers/storage-error.js`, `models/storage-rescue.js`, `services/storage-rescue.js`, `services/app-reset.js` |
| Recovery ZIP archives and non-destructive restore | `services/backup-archive.js`, `models/restore.js`, `controllers/settings/import-export.js` |
| Attachment metadata / bytes / DOM | `models/attachments.js`, `services/attachments.js`, `views/attachments.js`; cache trimming in `controllers/resources.js` |
| PDF document lifetime, OCR and rendering | `services/pdf-document.js`, lazy `services/pdf-text.js`, pure `models/pdf-text.js`, `views/reader/pdf*.js`, `controllers/reader/plain-text.js` |
| Reminders | `models/reminders.js` data; `services/reminders.js` platform I/O; `controllers/reminder-clock.js` clock and visibility |
| Pasting: Markdown pasted as plain text is read as Markdown (`utils/markdown-paste.js: looksLikeMarkdown`, unless the HTML has its own formatting, `richHtml`), each line its own paragraph (`body-editor.js: linesApart`). The serializer's own writers are replaced in `markdown-schema.js` (`SerializerState`, keeping `tail`): reading the end of a long text made saving a note the square of its length. The cell menu has Paste (`table-controls.js: pasteClipboard`). The Change Date sheet takes a typed date and time (`models/typed-date.js`). The word count shows "2 of 5 done" for a checklist (`getTasks`) | `views/editor/body-editor.js`, `views/composer/composer.js` |
| Settings pages (its rows are in four small groups, `#settings-rows`; appear in place; no back arrow on a computer, the tab's chevrons do it, `styles/pages/pages.css`) | `controllers/settings/`, `views/settings/`, markup in `index.html` |
| Quick settings: any avatar (`[data-open-profile]`) opens a small menu (name, Profile, Settings, Theme ▸, Display, Usage, Security & Data, Trash, Extensions, About, Log out when signed in), `views/components/pop-menu.js` with `icon` rows and a `head` line | `controllers/quick-settings.js` |
| Trash page (`#/trash`): Restore all and Empty Trash sit under the count, two even halves on a phone; Bring back older stays in the bar; empty, a drop of glass and two lines in the middle (`.trash__none`) | `controllers/trash.js`, `models/trash.js`, `styles/pages/trash-debug.css` |
| Delete All Cards (Data page; type-to-confirm sheet, loaded on first tap; moves every card to the Trash, never away for good, downloads a recovery ZIP first, offers Undo) | `controllers/settings/delete-cards.js` |
| Bring back deleted cards (Settings > Data, and the Trash's Bring back older, both shown only while Developer settings are on, `developer-gate.js: paintDeveloperRow`; Developer): this device's daily copies (`models/daily-copies.js`, the `copies` store, one a day, the newest 7 plus the fullest older one for 30 days, taken after boot and on a new day in `main.js`; their pictures are kept by `copyFiles` in `db.js: collectFiles`) and Google Drive (`rescueFromDrive`). Brought-back cards are stamped `merge-guard.js: afterMarks`, later than every delete marker (a broken clock is held to a day ahead) | `controllers/bring-back.js` |
| Clock guard: deletes are stamped by the server's time (`models/clock.js: trustedISO`; `services/clock.js: readServerTime` reads the Date header of a `HEAD /api/share`, before each merge, at most every 10 minutes), and `mergeRemote` pulls any delete marker later than that (plus a minute) back to it, with its Trash entry (`merge-guard.js: capMarks`, tested), so a clock at 2099 can't make a delete no edit beats | `models/clock.js`, `services/clock.js`, `models/merge-guard.js`, `models/merge.js` |
| Big-delete guard: a sync that would take many cards off this device for good asks first (`models/merge-guard.js: lossOf`, `isBigLoss`, 20 cards, or 5 that are a quarter; Trash arrivals and expired Trash don't count). `mergeRemote(remote, { confirmLoss })` answers keep (`keepLoss`: newer than the delete, sent back up), delete, or later (`LOSS_PAUSED`, nothing written, nothing sent up; asked again after 10 minutes, with a toast saying syncing waits; closed by the app instead, `onDismiss({ silent })`, it is asked again on the next sync) | `models/merge-guard.js`, `controllers/loss-guard.js`, `controllers/sync.js`, `controllers/account.js` |
| Extensions API and MCP (see below) | `api/v1.js`, `api/mcp.js`, `api/_api-*.js`, `models/api-ops.js`, `controllers/api-inbox.js`, `controllers/settings/extensions.js`, `docs/api.md` |
| 24-hour share links (a card's face; a note you wrote, with no link behind it, also sends its words, up to 100,000 characters, `models/share.js: shareText`; comments, tags and boxes never go; 10 live links per Google account, counted on the server; managed from Settings > Shared links and Security & Data > Sharing, with Stop all) | App: `controllers/share-entry.js` (tiny, in the first load; loads the rest on first tap, reached from `card-actions.js` as `share-link`), `controllers/share.js` (the sheets and Settings > Security & Data > Shared by you), `services/share.js`, `models/share.js`. Server: `api/share.js` (one function: POST is create, update, list and stop, GET is the public `/s/:id` page; Vercel's Hobby plan allows 12 functions, so this stays one), `api/_share-page.js` (draws the page, its picture and countdown script), `api/_share-text.js` (a note's markdown as safe HTML: no raw HTML, no pictures, only web and mail links), `api/_share-store.js` (Upstash Redis, a 24 h expiry), `api/_share-face.js` (what a face may hold). `vercel.json` rewrites `/s/…`; `sw.js` keeps `/s/` out of the app shell |
| Debug and telemetry (type `/debug` in search; the copied report says where the page's elements are, `debug-page.js: elementsWhere`) | `controllers/debug.js` keeps watching from startup; `controllers/debug-page.js` loads its UI and reports on demand; `models/telemetry.js` stores the readings |

At card 50 a toast says Same Space is open, once no dialog or other toast shows
(`controllers/same-space.js: sayOpened`). Same Space's inline bar stays hidden; its See Connections control floats above
the cards (`controllers/same-space.js`). Lens controls live in the map. The
map and GSAP load on demand (`views/same-space/constellation.js`, its own CSS).
Its spring/repulsion model is `models/constellation.js`, and stops when settled.
Its motion copies a recorded graph view (evidence in `.reanimate/stars/`, not committed):
the stars burst out from a third of their spread to 120% in 0.13 s and ease back by 0.5 s;
a held star stays exactly under the pointer, zoom included (stars never take the press sink),
its neighbours trail it like a comet and stop where it is let go (no fling); the rest fade to
0.28 over 0.3 s; the wheel glides around the cursor; names fade in from zoom 2.
A card with feelings in two or more mood colors is a star filled with all of them, a turning mesh gradient (`feelingsOf`). The constellation's stars fill one circle evenly out to its edge, the closest card nearest the middle (`layoutStars`: a star's ring is the square root of its rank, tested), and stay inside it (`STAR_EDGE`, not while one is held); the map has no focus outline (it drew two teal lines across the sky), its circle brightens instead; the whole space has one circle per mood color, the biggest in the middle (`spaceGroups`, `node.home` in `stepSpace`).
Kept fast with a thousand stars or more: threads are drawn as a few paths, one per kind and strength (`bundles`, faded with `stroke-opacity`), never one each; settled stars rest, so moving or zooming the sky places none again (`resting`, `stir`); a star is placed again only once it moved a fifth of a pixel; zoomed in, only stars on screen lay out their names (`nameOnScreen`, `.is-named`); the name size `--k` and fades are written in steps; blends hold still past 300 stars.
Its rail on the left (like the Canvas's) switches to the whole space (`openSpace`): every placed
card, joined to its two closest (`models/constellation.js: spaceLinks`), arriving oldest first at
6.5 a second (40 s at most) beside a star it joins (`arrivalSpot`), on a grid-based step
(`stepSpace`) that grows a disc of `spaceRadius`; Replay plays it again. Stars are small and glow
in their card's mood-meter color (`feelingOf`). The map has no lens or type controls: it follows
Same Space's.
Connect to selects card types through the search's `type:` chip; photos start
in Only photos (`+images`). The worker filters kinds before taking its shortlist.
`models/space-mood.js` compares saved atmosphere cues; the math worker searches
the whole index for each lens. Eight-signal connection entries still accept
old seven-signal backups (`models/space-score.js`). The applied case study and
its limits are in `docs/same-space-connections.md`.

**Canvas code and folding.** The Code panel speaks four languages
(`#cv-code-lang`): the canvas's own code (`models/canvas.js: docCode`,
`parseCode`; every page) and Mermaid (flowchart, mindmap), D2 and JSON Canvas
(`models/canvas-langs.js: pageCode`, `readCode`; one page, loaded on first
use, as are the guide `views/canvas/code-guide.js` and
`controllers/canvas/fold.js`). `readCode` lays code over the page: a thing
whose id is still there keeps its place and look, a new one is placed by a
layout (`layered`, `tree`) beside what it joins, and what those languages
can't say (drawings, pictures, icons, comments) stays. Mermaid and JSON
Canvas pasted on the board are drawn. Lines have a `label` (double-tap a
line; on the live board it is drawn in a group over every element,
`render.js: createBoard` `paintMark`, so nothing covers it, and it hides and
fades with its line when folded) and a fourth route, `curve`. A thing that lines leave can be
`collapsed`: `models/canvas.js: foldInfo` says what is hidden (the one place
for that rule; a group folds as one: its parts with no lines go with the part
a line reaches, and stay if another part is still held by a line in view. A
group can sit inside another: `group` is the outer id (pick, move, copy) and `sub`
the inner one, which is the unit that folds; `groupInto` and `peelGroup` in
`models/canvas.js` keep it, and Ungroup takes off one level). A frame can fold too:
it shrinks to a bar (`BAR` high), keeps its open height in `fullH` and what it hides
in `holds` (`models/canvas.js: frameFold`; the sizes and the layout maths are
`models/canvas-layout.js`), and the things under it in its column slide up, or back
down (`fold.js: toggleFrame`). A frame with `layout` (row, column, grid; the bar's
Auto layout button; its Gap button sets `gap`, 8 to 48) keeps what it holds in
order and takes the size that fits: `fold.js: reflow`, run after a move or resize
ends (`pointer.js` calls the `reflow` hook) and after any fold. What is folded away
takes no room but keeps its place in the order (`canvas-layout.js`), so opening it puts
it back. A mind map's close-up (`fold.js: closeUp`, `place`) moves a grouped thing's
group with it, and leaves what a layout frame holds to the frame,
`core.js` keeps it out of view and out of picking
(`folded()`, `visibleEls()`), `fold.js` does the toggle and its motion (collapsing a thing also
collapses the branches under it, so it opens one step at a time; in a mind map the other
branches close up, y only, root fixed) and Organize branches (the bar's
first button on a thing that lines leave: columns to the right, lines set
right to left). The mind map rules are `models/canvas-mind.js`
(`foldUnder`, `mindLayout`, `organize`), loaded with `fold.js`, not with
the app. Opening a thing brings it and what it let out into view (`core.js: showBox`, called
from `fold.js: closeUpView`; not while presenting; grabbing or scrolling the board stops it).
`core.js` works folding out again only on a "full" touch, not
while things are dragged ("move", "line"),
and `render.js: foldMarks` draws the round button (in the overlay on the
board; in `picture()` for card faces and the reader, where a tap folds for
that look only, `views/canvas/viewer.js`).

Canvas colors are a name from `COLORS` or any `#rrggbb` picked by hand (the picker at the
end of each swatch row, `toolbar.js: picker`, `colorize`); `models/canvas.js: colorHex` turns
either into hex (`render.js: paint` is it), so exports and `canvas-langs.js` read both. Texts and
shape labels carry `bold`, `italic`, `underline`, `strike` for all their words (the bar's Text
style panel; Ctrl/Cmd+B, I, U, Shift+X while typing or picked: `pointer.js: toggleTextStyle`,
`TEXT_KEYS`); `textWidth`/`wrapText` take the element so bold widths measure right. While typing,
`pointer.js: markEditing` runs after each board drawing (`core.js` `hooks.drawn`) so a redrawn
node never shows its words under the text box. An elbow shows a bar on each straight piece
(`pointer.js: paintOverlay`, `data-seg`). The first slide shapes it by hand: `models/canvas.js:
shapeElbow` keeps it as drawn in `runs`/`runsFrom` (sliding a piece through an end puts two new
turns there), `elbowRuns` draws from them (its end pieces follow the boxes; a short piece goes in
where an end needs it), `tidyRuns` takes out pieces slid flat when let go. `lineSides(el)` is what
routing reads. Choosing Elbow again, or taking an end to another box or side, starts it afresh.
Canvas's Picture tool uses `P`. Its cards drawer uses the same search
rules as Cards and offers Original/Compact designs; `appearance` is
kept through backups and canvas code. With Arrow or Line in hand, the picked element shows its round nodes instead
of square size handles (`canvas/pointer.js: paintOverlay`). Element right-clicks use the existing
selection tools and More actions (`canvas/toolbar.js`). A long press does the same on
a phone (`canvas/pointer.js`, `held`), and the click from lifting the finger
is skipped so it can't pick a row. Right-click or a long press on an empty
spot offers Paste (`toolbar.js: openPlaceMenu`): the newest of the canvas's
own copy and a card copied elsewhere (`models/copied.js`, set by the
card's long-press Copy). Both menus have a grab bar on top
(`toolbar.js: dragPop`) that moves them inside the board. Home previews use
the original faces too (`canvas/card-face.js`, a shell that loads the drawing in `card-face-draw.js` with the first canvas card; `canvas/real.js`); recursive
canvas references fall back to a compact drawing.
The drawer's Show more button loads another 80 matches so older cards are
reachable. Cropped image elements and original faces keep rounded corners.
Dragging near an edge of the board carries it along (`pointer.js: edgePan`). Moving
things snaps, only to what is on screen, to edges and middles (`pointer.js: smartSnap`) and to the
whitespace between things: the same gap to a neighbor that two others have, or
the middle of a space (`models/canvas-gaps.js`, read on the first drag, tested).
Ctrl+D on the copies again repeats the step you moved them by (`toolbar.js: duplicate`).
Presenting (Alt+P in, Alt+E out; the menu has it too) is `controllers/canvas/present.js`,
read on first use with `styles/pages/canvas-present.css`: the editing tools step aside
and a left rail stays (See all, Previous/Next over the frames or groups, Zoom to what you
tap, Spotlight, Hide arrows, Auto layout when folding, Collapse/Expand all, Fullscreen).
A tap on a thing that lines touch starts a journey (J): the thing, every card its lines
reach and only those lines (a `<style>` hides the rest), centered; tap a card to go on,
Backspace to step back. A tap on an arrow shows it and its two cards. Tapping again widens:
the card, its group, each frame around it, then everything. Shift+tap keeps a card in view
through the steps (K lets go). Fold buttons show on pointing and work there too.
Build (B, on at first; `present.js: buildPlan`, `applyBuild`, `reveal`): the board starts with
one card and each Next, Space or tap shows one more, with its arrow and frame. The order follows
the arrows from the leftmost cards nothing points at, nearest first; what no arrow reaches comes
last. What is not shown yet is faded and skipped by taps and pulls (`gone`); Home shows it all.
Nothing is saved (`cv.present`), and what folding or dragging moved is put back on leaving.
What lies across the lines shown fades away (`present.js: hideAcross`: a card whole, a frame
with all it holds, never a frame an end of a line sits in; the geometry is `models/canvas-room.js`,
tested). When one arrow is shown, its far end also glides up close to the near one (`planArrow`),
stopping short of anything else in view; all of it goes back when the view moves on
(`makeRoom`). Boxes and keys are measured where things began (`atHome`), so moved
things never confuse the next tap. A card, or a frame by its name strip (with all it
holds, never what is faded), can be pulled by hand; a lock does not stop it, and it
ends wherever the hand is let go. Turning Spotlight on zooms to what is shown (`spotNow`). `cv.layoutOnFold`
turns off the close-up and re-flow in `fold.js`. Copying or saving a picture uses the
canvas's own theme (`io.js: svgOf`).
Folding hides whole cards (a group's lines leaving any part count as the card's), a
frame folded away takes what is inside it, and the mind-map close-up only runs when the
branches already sit where it would put them (`fold.js: mindOrdered`, `closeUp`'s
`mustSit`), so a hand-placed diagram never moves. A frame with a layout keeps its own
`kids` (`canvas-layout.js: kidsOf`, `joinFrames`): only what is dragged in or out by
hand joins or leaves. Copying or duplicating a frame takes what it holds (`withHeld`).
A cropped picture keeps `iw`, `ih`, `fx`, `fy`, `zoom`; double-click crops it: the size handles move the window while the
picture stays put, a drag inside moves the picture (`controllers/canvas/crop.js`, its own CSS).
Canvas versions (the clock in its bar) are kept in the canvas (`doc.versions`,
`models/canvas-versions.js`; a picture the same as in the next newer version is `SAME`):
`core.js: takeVersion` keeps the board as it was when a session starts changing it, then
every ten minutes; 20 are kept besides starred milestones. The list, preview and Restore are
`controllers/canvas/versions.js` (loaded on first tap, its own CSS).
The icon finders (the Canvas's and the editor's) search names and Lucide's tags:
`models/icon-search.js`, tags in `config/lucide-tags.txt` (only the tag words, one line
per icon, read when a finder opens; made by `scripts/make-icon-tags.mjs` from
`lucide-static`'s tags.json, to run after updating `lucide`). **Updating Lucide: follow `docs/lucide-updates.md`** (save drawings first, `scripts/check-lucide.mjs --save`/`--update`/`--fix-copies`): notes keep icons by name, so a name an update drops keeps its old drawing in `config/lucide-retired.json`, `config/lucide-names.txt` is every name ever offered, and `tests/lucide.test.js` fails if one no longer draws.

OCR PDF text is in `views/reader/pdf-text.js`. Contents tracking in
`views/reader/toc.js` does no measurements while closed; when open it searches
the ordered page boxes before measuring the visible page's headings.

Instagram carousel imports keep native GIF/video files (`extension/sites.js`,
`extension/send.js`). Saving an older poster-only post again upgrades its
media in place (`controllers/share-target.js`), keeping the card's notes.

`controllers/search.js` opens utility commands without redrawing Cards
underneath. A pending reset is drawn when returning home.

## Extensions API and MCP

Other apps and AI agents reach the cards through `api/v1.js` (REST, at
`/api/v1/…`) and `api/mcp.js` (MCP at `/mcp`, with its OAuth sign-in). The
reference is `docs/api.md`, shown at `/api` by `api-docs.html` and
`src/api-docs/` (a page of its own, like `privacy.html`). Change the API and
that file together. `vercel.json` maps the addresses; `vite.config.js` does
the same in dev. The API is named SY in its docs and MCP server ("sy").
New routes go in `api/v1.js` or `api/mcp.js`, not as new files in `api/`.

- **No database.** The server reads the caller's Drive backup
  (`api/_api-drive.js`) with a Google refresh token sealed inside the key or
  the agent's token (`api/_api-auth.js`, AES-GCM under `API_SECRET` with each kind's prefix sealed in, and a grant's `from` checked against its list entry's `kind`; or one
  made from `GOOGLE_CLIENT_SECRET`). A locked backup can't be read (403).
  A changed volume goes up as a new file under the same name while the old one
  stays a while, so `loadMind` reads each volume by the list's `fileId` (by
  name only for an old list, then the newest file of that number).
- **Writes are ops.** The server never rewrites the backup. Each change is a
  small Drive file, `sy-api-op-…`. `models/api-ops.js: applyOps` is the one
  place that says what an op does: the server lays waiting ops over what it
  reads, and the app takes them in during a sync (`controllers/api-inbox.js`,
  loaded by `controllers/sync.js` when a sync runs, and saved in one durable commit), then removes the files once the backup
  is up. A new kind of write is a new op there, with a test in `tests/api.test.js`.
- **Keys.** `sy-api-keys.json` on Drive lists the live keys and agents; only
  the app writes it (`controllers/settings/extensions.js`, loaded on demand
  with its CSS). The server checks it on every request, so deleting an
  entry turns the key off. The server writes last-used times to
  `sy-api-seen.json` and nothing else.
- **Agent sign-in.** `/oauth/authorize` is the app itself: `router.js` puts
  the request aside and opens `#/extensions/connect`, where the person
  allows it. Client ids, codes and tokens are sealed notes, not stored rows.
- **Twelve tools at most.** `api/mcp.js: TOOLS` is what an agent is shown (it throws past `MAX_TOOLS`); one tool does each kind of job, by its arguments (`save_card` takes a note, link, file, canvas or copy; `list` takes `what`). The tools from before are `OLD_TOOLS`: answered by name, never listed, each answer naming its replacement (`oldToolNotice`, `REPLACED_BY`) until `OLD_TOOLS_END` (2027-03-08), then only an error that says so; delete them after that. Notes on cards (`order`, `copy`, `delete` `withNotes` ops) and Indexes (`index.*` ops, `_api-core.js: indexesOf`, which shows unmerged shelves as their Indexes, and `editIndex`) follow the app's rules in `models/child-cards.js` and `models/index-rules.js`; `api-inbox.js` saves `indexes` when they change.
- **Smart tables through the API.** `get_card` and REST `content` show a note's pasted pictures as `![name](#picture-N)` and keep a smart table's `{: smart=…}` line; `tables` lists each smart table's columns by name (`models/smart-table-text.js: smartTablesOf`, `withPicturePlaces`; `_api-objects.js: editable`). `_api-core.js: replaceContent` puts pictures back (`withPicturesBack`), keeps tables smart by column name when an AI drops the line or moves columns (`keepSmartTables`, tested), takes `tables` to set columns, and places `files` written as `[name](#new-file-N)`: pictures as small data: links (`optimizedImage(…, "card")`), PDFs and sounds as attachments linked `#file-<id>` (`placeFiles`).
- **Card IDs in MCP.** Every MCP tool that takes a card runs its id through
  `_api-core.js: resolveCardId` (full id, or a start of 6+ characters such as
  the app's 8-character short id; trash counts; more than one match is a 409
  "Ambiguous ID"). The REST routes still take the full id. `[[links]]` are
  saved unescaped (`markdown-schema.js: esc`), and older escaped ones are read
  back plain (`_api-objects.js: unescapeWikilinks`).
- `api/_api-core.js` holds what both servers can do; `api/_api-objects.js`
  is how a card looks from outside and the API's own small search;
  `api/_api-files.js` checks uploads by their bytes (`sniff`) and reads
  multipart forms. Pictures and sounds go to Drive as `sy-file-<id>`, and the
  app reads their size when it takes the card in (`controllers/api-inbox.js`).
  The app sends its own up as `sy-file-<id>~plain` (`~<lock>` when locked) and
  names each in the backup's `fileRefs`; `_api-drive.js: fileIdsOf` finds them
  by that list first, then by name, and never a locked copy.
- `api/_api-images.js` makes compact image copies with Sharp for
  `GET /cards/:id/files/:fileId?optimized=1`, MCP `get_file` with `optimized`
  and `show_card` automatically. Source attachments stay untouched. Copies
  are bounded by `config/images.js` (2 MiB/2560 px), cached briefly in memory;
  originals are capped at 32 MiB/64 MP. GIF/APNG/animated WebP retain frames.
- Same Space: `loadMind` reads `sincerely-yours-space.json` (the app's
  connection lists) and `connectionsOf` in `_api-objects.js` gives a card's
  nearest cards. The API only reads it; the app works the lists out.
- **Diagrams.** `POST /cards` with `canvas: { format, code }` makes a canvas
  card, `PUT /cards/:id/canvas` draws on one, `GET …/canvas?format=` gives
  it back as code; MCP has `draw_canvas`. All go through
  `_api-core.js: drawCanvas` and `models/canvas-langs.js`, the same reader
  the Code panel uses. The ops are `create` with a `canvas`, and `canvas.set`.
- **Runs without a page.** The server reads cards with the app's own rules
  (`cardType`), so anything those reach must work with no `document`
  (`utils/palette.js: plainText`). `_api-objects.js: kindOf` calls a card a
  note if a rule still throws; after a write, `_api-core.js: shownAfterSave`
  answers with the id even if the card can't be shown. Unknown errors are
  logged (`console.error`), and a failed write never says "safe to try again".
- Limits are sent as they are: `GET /usage` (`core.usage`) reports credits,
  waiting changes, Drive space and warnings. Changes get strictly increasing
  times (`nextAt` in `_api-drive.js`), so a card and its box keep their order.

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
