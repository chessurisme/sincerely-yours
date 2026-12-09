# Sincerely Yours

A simple, private journal. Plain HTML, CSS and JavaScript on Vite, built as a
PWA. No server of its own: notes live on the device (IndexedDB), with an
optional backup to a hidden folder in the user's Google Drive.

Design: Figma file `Sincerely-Yours` (22 screens). Plan: the "Sincerely Yours —
Planning Document" in Claude.

## Run it locally

Use Node.js 22 (the CI version) or a compatible newer version. Then, in this folder:

```
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run dev
```

Open http://localhost:8080. The dev server is pinned to port 8080 because that
exact origin is on the Google OAuth client's "Authorized JavaScript origins",
so Drive backup works locally. If 8080 is busy, Vite stops instead of picking
another port; close whatever is using it.

The install flag skips the unused native Node ONNX binary download; the
browser AI runtime is still installed. In PowerShell set
`$env:ONNXRUNTIME_NODE_INSTALL = "skip"` before `npm ci`. CI and Vercel set
the same documented dependency option. Native Node inference is not used here.

Other commands:

```
npm run build      # production build into dist/
npm run preview    # serve dist/ on port 8080 to test the built app
npm run analyze    # build, plus a map of what's in each bundle at dist/stats.html
npm run lint       # source checks
npm test           # deterministic model, API and IndexedDB integration tests
npm run test:performance # isolated, hardware-sensitive model timing checks
npx playwright install chromium # install browser once
npm run test:e2e   # checked production build, desktop/phone browser regressions
```

## Deploy to Vercel

1. Push this folder to GitHub.
2. In Vercel: New Project → import the repo. Vercel detects Vite on its own
   (build `npm run build`, output `dist`). Deploy.
3. Copy the site URL (e.g. `https://sincerely-yours.vercel.app`).
4. Google Cloud console → Google Auth Platform → Clients → your web client →
   add that URL under **Authorized JavaScript origins** (no path, no trailing
   slash) → Save. Sign-in works after a minute or two.
5. While the OAuth app is in **Testing** mode, only accounts listed under
   Audience → Test users can sign in. Publish the app when you want anyone
   to use Drive backup.

`vercel.json` keeps `sw.js` uncached so updates reach users quickly.

`npm run build` ends with `scripts/check-precache.js`, which stops the build if
the service worker lists a file that isn't in `dist/`: one missing entry fails
the whole install, silently, and the app loses offline. `vite preview` can't
show this, because it answers unknown paths with `index.html`.

It then runs `scripts/check-budget.js`, a performance budget: the build fails
if the code and styles every visit downloads first grow past their limits
(gzip sizes, set at the top of the script). If it fails, `npm run analyze`
shows what grew; a big library usually belongs in a chunk that loads when it's
needed, the way the editor (`views/editor/lazy-editor.js`) and KaTeX
(`utils/tex.js`) do. Debug → Vitals shows this visit's LCP, INP, CLS, TTFB and FCP.

## What's where

```
index.html            all screens, overlays and sheets (one page)
vite.config.js        dev server on 8080, PWA plugin (manifest + service worker)
api/                  Vercel functions: Google sign-in, link cards, shares
extension/            Chrome extension that saves social posts and web pages into the app (its own README)
public/assets/        logo.svg, star.svg, app icons (served as-is at /assets/...)
src/
  main.js             entry point: runs every init in order, then boots
  sw.js               offline precache and card pictures (Workbox), shares, background reminder check, notification click
  config/             public Client ID, scopes, backup file name; the 365 questions
  models/             the notes and settings, and the rules about them (no DOM)
  views/              what's on screen: elements, and the functions that draw them
  controllers/        what a tap, a key or a sync does
  services/           the outside world: Google Drive, link cards, the dictionary
  utils/              small helpers: markdown, colors, dates, formats, files
  styles/             one stylesheet per part; index.css imports them in order
```

The app is split the model–view–controller way, one job per file:

- **Models** hold the data and the rules: `state.js` (notes and settings),
  `db.js` (IndexedDB), what kind of card a note is (`note.js`), checking
  notes from a backup (`note-schema.js`), merging (`merge.js`). The card
  open in the reader and the note being written keep their state in
  `reader-session.js` and `composer-session.js`.
- **Views** build and paint the page: the cards (`views/cards/`), the
  thread (`views/thread/`), the reader (`views/reader/`), the editor
  (`views/editor/`, ProseMirror), the settings pages (`views/settings/`) and
  shared pieces like sheets and pickers (`views/components/`).
- **Controllers** handle what happens: each wires its events in an
  `init…()` function, and `main.js` calls them in a fixed order (listeners
  on the same element run in the order they were added).
- **Services** talk to other systems: Google sign-in and Drive
  (`services/google/`), link cards (`services/link-cards/`, one file per
  source), the dictionary and biometrics.

Imports only go one way. A file may import from its own layer and the
layers to its right, never to its left:

```
controllers  ->  views  ->  services  ->  models  ->  utils, config
```

So views never import controllers, and models never import views,
services or controllers. A view that needs a tap handled marks the element
(a `data-` attribute) and its controller listens for it.

Adding a feature usually means: the data and its rules in `models/`, the
markup in `views/`, the events in a new `controllers/…js` with an
`init…()` that `main.js` calls, and its styles in a new file under
`styles/` imported from `styles/index.css`.

The web manifest is generated from `vite.config.js` at build time; the app
icons and name live there.

## How it behaves

- **Thread order:** newest at the top, oldest at the bottom; the stack sits just
  above the editor when short; scroll down for older days; the star + "Nothing
  is here anymore!" marks the end.
- **Layout:** Cards and the Shelf fit columns to their available width, up to
  the Display setting. Each day's cards form a masonry, newest first. Cards
  switch columns immediately and settle vertically as their positions change.
  **Display > Show dates** off hides the date labels and lines and puts every
  card in one continuous masonry, newest first. The settings pages and the lock
  screen span the full width too; sheets, the long-press view and the editor
  keep the phone-sized column.
- **Editor:** tap the box at the bottom to open it. Save is pale until there is
  text. Shuffle puts a random question in the title. Editing a note keeps its
  original date. An unsaved draft is kept until you save or replace it.
- **Callouts:** `> ` starts a callout with a pencil icon; tap the icon for
  any Lucide icon (lab/beta ones too) or an emoji, a color (ten named ones or
  any color from the color wheel), and presets like Info, Tip, Alert and
  Danger. "Save this look as a preset" keeps your own icon and color under a
  name, to use again (removed with its ×). Typing `/info`, `/tip`, `/alert` or
  `/danger` makes one straight away. Saved as `> [!icon]`, or `> [!icon|color]`
  with a color (`> [!star|#8a2be2]` for your own). GitHub's and Obsidian's
  callouts (`> [!WARNING]`, `> [!tip] Title`) become the matching preset.
- **Markdown files** shared in from another app (or dropped on the app)
  become notes, not file cards: the front matter's `title:` or a first
  `# Heading` is the title, else the file's name.
- **Debug > Freezes** (type `/debug` in the search) lists each moment the
  page got stuck for 200ms or more, with its likely cause in plain words
  (slow code, forced layout, drawing a big page…), what was tapped just
  before, the code that ran (Chrome and Edge say which), the jobs running and
  the log lines just before. A visit that ended while stuck is reported on
  the next open.
- **Checklists** read `- [ ]`, `-[]`, `[x]`, `☐`, `☑` and the like, typed or pasted.
- **Tables** start plain. The table bar's Headers panel adds a header row or
  column and pins them; saved as an empty GFM header row and a
  `{: .header-col .pin-row .pin-col}` line under the table.
- **Saving something twice** (same link, or same text and files) bumps the
  card that's there to the top, and the app leaves a comment saying when.
- **Long-press a note** (or right-click on desktop): Edit, Copy, Share (Web
  Share API, plain text), Delete. Long notes are clipped with a fade so the
  menu never leaves the screen.
- **Search** looks through note text, titles and date labels.
- **Shelf:** the box button next to the menu opens the shelf, which comes
  down from the top (and goes back up). It has home's bar, with a cards
  button (playing cards) in place of the box one to go back; its search finds
  boxes by name. Boxes sit in as many columns as the thread (Display >
  Columns). **New box** makes a named box. Long-press a card and choose
  **Add to Box**, or use **Boxes** at the end of a card's metadata in the
  reader, to put it in (or take it out of) any number of boxes; the reader
  lists the boxes it's in. A box shows its newest cards (up to four) standing
  in it, drawn as on home. Tapping a box shows its cards exactly as home does
  (by day, ticking and links work); the pencil renames it, and the bin
  deletes it once you type its name (the cards stay in your notes). Boxes
  back up and sync with the notes.
- **Canvas:** the third tab (grip icon), a dotted board to draw, diagram and
  lay out cards on (`controllers/canvas/`, `views/canvas/`, `models/canvas.js`).
  Home's bar steps aside for the canvas's own: its name, pages (1 2 3 +) and
  menu. Key buttons down the left: Selection `V`, Rectangle `R`, Ellipse `O`,
  Arrow `A`, Line `L`, Draw `D`, Text `T`, Icon `I` (one search over every
  Lucide icon, lab ones too, and Simple Icons brands, in a panel you can drag
  by its grip; a double tap on the grip puts it back), Frame `F` (with
  elements picked, it frames them all), Comment `C` (a numbered pin), then Add cards
  `Alt+C`, Add shelves `Alt+S`, and Snap `Z` (on by default: to the dots, and
  to other elements' edges and middles, with guide lines). `Ctrl+D` duplicate,
  `Ctrl+C` / `Ctrl+V` copy and paste, `Delete`, `Ctrl+K` make a component of
  what's picked (Components in the canvas menu; synced with the settings),
  `Ctrl+G` group and `Ctrl+Shift+G` ungroup (also in the bar's More menu: a
  tap on one element of a group picks the whole group), `Alt+L` lock, `Ctrl+Z` / `Ctrl+Shift+Z` undo and redo.
  Picking something shows its size handles and, at the foot, a bar with the
  options for what it is (a shape's words take a size and font too, and a
  text or a shape's label lines up left, center or right). With
  the Arrow or Line tool, each element shows a node in the middle of each side:
  drag from one to make an arrow held to it. Arrows start as rounded elbows;
  the handle on an elbow's middle run moves where it turns. Zoom with Ctrl +
  wheel, a pinch, or the buttons; re-center brings everything into view;
  Fullscreen hides the tabs. On a phone a finger pans the board; press and
  hold, then slide, to pick many (as with table cells).
  The board saves itself on this device; **Save as a card** (canvas menu)
  makes it a `type:canvas` card that backs up and syncs with the notes. A
  canvas card opens in the reader first: its board to drag around, page by
  page, and **Show in Canvas** to change it. **Code** shows the canvas as
  text, one line per element (its **How to** has a guide and examples to try);
  change it and Apply to redraw. It all works offline; the brand icons
  (4 MB) aren't in every update, but come down once in a quiet moment and are
  kept for offline after.
- **Google Drive backup:** turning the toggle on signs the user in (pop-up),
  merges in the backup if one exists, then syncs after every save while
  online. Offline saves are queued and sent when the connection returns.
  Deleting the backup also turns the toggle off so it is not recreated on the
  next save.
- **Sync between devices:** every sync downloads the Drive copy, merges it
  note by note (the most recent edit or delete wins) and uploads the result
  if Drive is behind. Deletes are remembered as tombstones (`deleted` in the
  backup) so an older copy on another device cannot bring a note back. Sync
  runs on open, after each save, when the app comes back to the foreground,
  and when you **pull down** on the thread (phone).
- **Settings sync too** (`models/synced-settings.js`): callout presets, the
  Canvas's components and the board not yet saved as a card, snap to grid,
  theme, text size, columns, dates, wrapping, what's hidden or shown, shelf
  sort, reminders, feelings found for cards, AI history, where you were in each
  PDF, and the profile picture. Each keeps when it last changed, and the newer
  change wins (a tie takes Drive's). What belongs to one device stays there:
  sign-in, the device id, sync bookkeeping, caches, the backup password, the
  draft being typed, and where the Canvas was last left. A setting over about
  1.5 MB (a huge unsaved board full of pictures) stays on the device; saved as
  a card, a canvas syncs with the notes whatever its size.
- **Conflicts:** when a note changed on both sides since the last sync, the
  newer copy wins, but comments, highlights, bookmarks and notes-pad text from
  both are kept (`models/note-combine.js`).
- **Offline:** everything opens with no connection (`state.offline`, set in
  `controllers/network.js`; a sync that can't get through counts as offline
  too, for Wi-Fi with no internet behind it). The app's fonts ship with it.
  Every card shows; the newest 50 keep their remote pictures and typefaces
  (`controllers/offline-cards.js`), and an older picture that isn't kept is a
  quiet blank with a note to go online. Sign-in and deleting the backup or
  account wait for a connection.
- **Dashed cards:** while changes can't reach Drive, a card that hasn't synced
  has a dashed edge (`models/sync-status.js`), with backup on only. A good sync
  records each note's `updatedAt`, so nothing at the save sites has to report in.
  The first offline save explains it once (`controllers/offline-notice.js`);
  closed within two seconds it doesn't count, and comes back on the next
  offline save. It never opens while something is being typed.
- **Updates** wait for a quiet moment (app hidden, nothing open or unsaved)
  rather than reloading the page mid-sentence (`controllers/app.js`).
- **Download / Import:** a versioned ZIP recovery archive includes notes,
  Trash, boxes, supported settings, drafts and attachment bytes with checksums.
  Import adds/merges data without erasing live cards. An existing current draft
  stays open; the archived current draft is restored into an empty draft only.
  Put-aside drafts merge by id up to the existing ten-draft limit. Legacy JSON
  remains readable but has no attachment bytes. Drive index files must be
  restored through Drive, then exported; they are not complete local backups.
- **Avatar:** an ampersand until the user signs in with Google; then their
  Google profile picture (saved locally so it shows offline too).
- **Log out** and **Delete account** (Profile) and **Delete Google Drive
  backup** (Data) stay disabled until the user has signed in through the
  Drive backup toggle.
- **Log out** forgets the Google session and keeps local notes.
  **Delete account** deletes the Drive backup (if signed in), signs out and
  wipes everything on the device.
- **Reminders** run locally; their times/settings join your optional Drive
  backup. The page checks while open; on Android/desktop
  Chromium the service worker also checks in the background once the app is
  installed. On iPhone, notifications only work after "Add to Home Screen"
  (iOS 16.4+). Nothing fires while the app is fully closed on iOS — that
  would need a push server.

- **Same Space** (the galaxy, `docs/same-space-plan.md`): the cards that feel
  closest to a card. A rainbow **Same Space** button sits under a card's
  calls to action in the reader, and **Same Space** is in a card's menu
  (long-press, right-click). Either opens a search, `space:<card ID>`, shown
  as a rainbow chip in the search bar: the card's 24 nearest cards, closest
  first. A picture card shows only pictures (**Only images**, on by default).
  The button shows in reading mode only, not while a card is edited.
  The bar over the cards has a dial (Mix, Meaning, Look, Color), a
  constellation map (stars float and can be dragged, pulling their threads;
  a layered, parallax sky; names on hover or tap; a tap focuses a star and
  Recenter brings the whole map back), and **Keep this trail** after hopping from card to card
  (each hop leaves a star in the chip; Back goes one hop back).
  `space: rainy window` finds cards that fit some words.
  - It opens at **50 cards** (`SPACE_MIN_CARDS`); before then the button and
    menu item are faded and say how many to go.
  - The AI runs **on the device** (Transformers.js in a worker,
    `services/space/`): a text model and, once there are picture cards, a
    picture model, downloaded once from Hugging Face in **Settings > AI**
    (with a progress bar, Cancel, Wi-Fi only). No note leaves the device.
    The AI engine (`/space/ort/`) is served by the app and never precached.
  - Every card keeps its nearest cards (32: the 24 shown and 8 spares) in
    IndexedDB (`space`, `models/space-cache.js`), so opening Same Space is a
    lookup. Cards are placed in the background when the app is idle
    (`controllers/space-indexer.js`); a deleted card's spares fill its gap.
  - The lists back up to Drive in their own small file
    (`sincerely-yours-space.json`, gzipped, locked with the backup), so a
    new device has Same Space before its model is downloaded.
  - **Lost star** (Settings > AI, off by default): once a day, an old card
    close to what you saved today, at the top of home. **Nebulas**: groups
    of cards that feel alike and aren't in a box. Review one card by card,
    leave out the ones that don't fit, name the box and make it.
  - Deleting the model asks for **Delete this model** to be typed first.

## Motion

Pages and the sidebar appear in place. Horizontal changes such as moving
between columns, tabs, or carousel images take effect immediately. Fades,
vertical transitions, and direct dragging remain. Motion tokens are in
`src/styles/base/tokens.css`.

## Editing content

- Questions: edit `src/config/questions.js` (one string per line).
- App icon: replace the PNGs in `public/assets/app-icons/` (192, 512, 512
  maskable, 180 for iPhone). The current ones are placeholders: the star on
  cream.
- Colours and type: the `:root` block in `src/styles/base/tokens.css`.

## Keep the secret out of the repo

The browser uses the public Google client ID in `src/config/constants.js`.
The token-exchange function requires `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` in the server environment. Never put secrets in `VITE_*`
variables or browser source. `.gitignore` excludes `.env*` and credential JSON.

Hosted shared-key AI/Firecrawl endpoints require `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`, the
names Upstash gets when added from Vercel's Storage tab). They return structured 503 responses if durable
quotas are unavailable, rather than spending unbounded provider credit.
`SHARED_API_DAILY_LIMIT` sets the shared daily request ceiling for all features together (default 1000), split into a pool for each (`api/_per-caller.js: POOL_SHARE`: summaries 35%, moods 20%, link reading, transcripts, Surprise Me and share links 10% each, PDF text 5%), so one used up leaves the others working;
provider billing caps remain a separate operator control. Quota keys contain a
hash of the deployment-provided caller address, not note content. Restrict
direct access to the trusted hosting proxy; do not trust client-supplied
forwarding headers on a different host without adapting this boundary.

Live sync between open devices needs `ABLY_API_KEY` (an Ably app's root key,
`appId.keyId:secret`). The server only hands each signed-in person a short pass
for their own channel (`api/_live.js`); the key never reaches the browser.
Without it the app falls back to looking at Drive once a minute.

See `docs/refactoring-validation.md` for release gates, backup-protocol rollout,
rollback constraints and the exact limits of local verification.
