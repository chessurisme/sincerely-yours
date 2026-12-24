# Same Space — plan

Like mymind's "Same Vibes": open any card, tap the **galaxy** icon, and the
cards that feel closest to it come floating in. It works for every kind of
card: notes, checklists, links, pictures, songs, PDFs, palettes.

> **Built** (branch `ccr-bf06fd1c-q0x503`). What changed on the way, and what
> still needs a real phone:
>
> - The text model is `Xenova/all-MiniLM-L6-v2` (quantized). It reads
>   English best; a multilingual one was over 100 MB. The picture model is
>   `Xenova/mobileclip_s0`. Both are in `config/constants.js`.
> - The AI runs on WebAssembly (one thread), not WebGPU: the small quantized
>   models are quick there and the download stays small. The engine is 14 MB.
> - Downloads: about 37 MB for text (engine included). The picture model
>   (estimated 55 MB) comes only once there are picture cards.
> - The meaning thread was measured on real embeddings: same-topic notes are
>   usually 0.12-0.37 apart, different topics under 0.24.
> - Tested in a browser end to end with the text model: download with its bar,
>   63 cards placed in about 4 seconds, Same Space, describe a vibe, Only
>   images, hops, Keep this trail, the map, lost star, nebulas, the 50-card
>   lock. Not tested here: the picture model (Hugging Face was out of reach),
>   Drive sync of `sincerely-yours-space.json` and Gemini's vibe words
>   (both need a signed-in account).

## The one big rule: your writing stays on your phone

`api/summarize.js` already promises that a note's own writing is never sent
anywhere. Same Space keeps that promise. **The AI that reads your cards runs
inside the app, on your device.** No server sees your notes, and it works
offline once it's set up.

The only thing that may still go to Gemini is what already goes today: a link
card's public page, when it is first saved (see "Vibe words" below).

## How it works, in plain words

1. **Every card gets a "star position".** A small AI model reads the card and
   turns it into a list of numbers (an *embedding*). Cards about similar
   things get similar numbers, so they sit near each other in "space".
2. **Every card keeps a pool of its nearest neighbors.** We save the 24
   closest cards for each card, with *why* they are close. That pool is the
   card's set of "threads".
3. **Opening Same Space just reads the saved list.** No waiting. The neighbors
   drift in, closest first.

## What makes two cards "close" (the threads)

One number alone feels flat. We blend six signals, and each one can explain
itself in a small chip under a card:

| Thread | What it checks | Chip says |
| --- | --- | --- |
| Meaning | Text embedding of title, text, summary, tags | "Same idea" |
| Look | Picture embedding (phase 2) | "Looks alike" |
| Color | The picture colors the app already finds (`controllers/reader/picture-colors.js`), palette cards too | "Same colors" |
| Tags | Shared tags, rare tags count more | "#rainy-days" |
| Links | `[[wikilinks]]` both ways | "Linked" |
| Box | In the same box (more shared boxes, more pull) | "Same box" |
| Time | Saved the same week, or same day another year | "Same week" |

Score = a weighted mix (starting weights: meaning 0.4, look 0.2, color 0.1,
tags 0.1, box 0.1, links 0.05, time 0.05).

**Cards in the same box pull closer.** Putting cards in a box is you saying
"these go together", so it counts as its own thread. When a card goes into
or out of a box, the lists of the cards in that box are worked out again.

**Done cards stay in.** A card you've marked read, watched or bought still
shows in Same Space like any other card. Weights live in `config/constants.js` so we
can tune them by feel.

## The AI part (indexing)

**Library:** Transformers.js (`@huggingface/transformers`), run in a Web
Worker so the page never freezes. It uses WebGPU when the browser has it, and
WebAssembly when it doesn't.

**Models (all small, all on device):**

- **Phase 1, text:** `multilingual-e5-small` (384 numbers per card, works in
  many languages like the summaries do). Quantized to keep the download small.
- **Phase 2, pictures:** MobileCLIP (or CLIP ViT-B/32 if MobileCLIP falls
  short). CLIP puts pictures *and* words in the same space, so a sunset photo
  can sit next to a note that says "golden hour".

Exact download sizes get measured in the first spike (step 0) before we
commit; the goal is under ~60 MB for phase 1 + 2 together.

**What text a card gives the model:** title + `notePlainText` (from
`models/note-text.js`) + summary + tags, cut to the first ~500 words. Long
articles and PDFs use the summary first so the point of the page leads.

**Vibe words (a small free boost):** `/api/summarize` already asks Gemini for
a link card's summary and tags. We add one more field to that same call:
3–5 *mood* words ("cozy", "minimal", "melancholy"). No extra call, no extra
cost, and only for public link pages. They are added to the card's text
before it's embedded.

### When indexing runs

- **New or edited card:** placed a few seconds after save, when the app is
  idle (`requestIdleCallback`).
- **First time:** all old cards are placed in the background, newest first,
  a small batch at a time. A quiet line in Settings shows progress.
- **Unchanged cards are skipped:** each card stores a short hash of its
  input. Same hash, no work.
- **Model updated:** a version number on each entry. New version → cards are
  placed again in the background.
- **Sync:** cards that arrive from Drive are queued like new ones. The AI's
  numbers (vectors) are *not* backed up; each device makes its own. But each
  card's **connections** are backed up (see "Connections saved in each card").

### Connections saved in each card (the cache)

Every card keeps its own list of connections, saved and ready. Same Space
never has to "think" when you tap it: it just **pulls the list**.

There are two kinds of data, kept apart on purpose:

| | **Vectors** (the AI's numbers) | **Connections** (the cache) |
| --- | --- | --- |
| What | 384 + 512 numbers per card | The card's 24 nearest cards, with scores and reasons |
| Used for | Working out new connections | Showing Same Space |
| Where | IndexedDB store `space-vectors` | IndexedDB store `space` + in memory |
| Size | ~1 KB a card | ~0.4 KB a card |
| Backed up to Drive | No (each device makes its own) | **Yes** |
| Needs the model | Yes | **No** |

**One card's connections:**

```
space store, one row per card:
{ id: "3f2a9c1d-…",          // the card
  at: "2026-11-01T09:12:00Z", // when this list was last worked out
  v: 1,                      // model version that made it
  all: [                     // 24 nearest cards of any kind, closest first
    { to: "8b1e44a0", s: 92, why: ["meaning", "box"],
      parts: [88, 0, 40, 30, 100, 0, 0] },  // each thread's own score, 0–100
    …
  ],
  images: [ … ],              // 24 nearest pictures (picture cards only)
  stale: false }              // true when it needs to be worked out again
```

- `to` is the other card's short ID (8 letters), to keep it small.
- `s` is the blended score, 0–100.
- `parts` holds each thread's own score (meaning, look, color, tags, box,
  links, time). That lets the **vibe dial** re-sort the 24 right away,
  without the AI.

**Pulling (what a tap does):**

1. On start, the app reads the whole `space` store **once** into memory, a
   `Map` from card ID to its lists (`models/space-cache.js`). 5,000 cards
   take about 2 MB.
2. A tap on Same Space: `spaceCache.get(id)` → its `all` (or `images`) list
   → those cards, in that order. It's a lookup, not a search, so it's
   instant.
3. Cards in the list that were deleted since are skipped on the way out.

**Keeping it fresh:**

| What happened | What changes in the cache |
| --- | --- |
| New card saved | It gets its own list. It's added to any other card's list where it beats the weakest one there. |
| Card edited | Same as new, but only if its text, tags or pictures changed (the hash). A new title alone is enough; a ticked checkbox is not. |
| Card deleted | Taken out of every list. Those lists are marked `stale` and refilled from the next-best cards in the background. |
| Card put in a box (or taken out) | The lists of the cards in that box are marked `stale`, then worked out again. This is only math on the saved vectors, so the AI model isn't needed. |
| Model updated | Every list is marked `stale` and rebuilt in the background. The old lists keep working until then. |

- A `stale` list still shows when you tap. Then it's quietly worked out
  again, and the thread updates if anything moved.
- To find "who has this card in their list" fast (for deletes and edits),
  the cache also keeps a back-index in memory: card → the cards that list it.
- Writes are batched: many list changes from one save go into **one**
  IndexedDB write.

**Backed up and synced:**

- The connections go in their **own small file** in the same hidden Drive
  folder, not in the notes backup (see "Making it fast and light"). They're
  saved **outside** the notes, so working out connections never changes a
  note's `updatedAt` and never makes a card look unsynced (no dashed edge).
- When syncing, each card's list is merged on its own: the newer `at` wins.
- If you lock the backup with a password, this part is locked too.
- **The best part:** a new phone gets Same Space **right away** from the
  backup, even before the AI model is downloaded. Only cards saved on that
  phone wait for the model.

**Picture cards keep two lists.** A picture's 24 nearest cards might be
mostly notes, so a picture card also keeps its 24 nearest *pictures*
(`images`). That way the "Only images" toggle (below) always has a full 24
to show.

**Working out a list:** a card is compared to **every** card (plain math, a
few milliseconds even for 10,000 cards, so no special search index is
needed). This runs in the worker, so the page never slows down.

## The screen

Same Space has no screen of its own. It is a **search**: the home thread
shows the card's neighbors, and a rainbow chip in the search bar says so.

### Where the button is

1. **Reader, under the CTA.** A full-width **rainbow button** with the galaxy
   icon and the words "Same Space", right below `#reader-cta` (Buy on …,
   Listen on …, Already read). It gets its own spot,
   `<div class="reader__space" id="reader-space">`, so **every** card has it,
   even cards with no CTA buttons (then `#reader-cta` stays hidden and the
   rainbow button sits there alone). It's drawn in
   `views/reader/extras.js` next to `fillExtras`, with
   `data-cta="space"`, so the reader's controller already hears the tap.
2. **More options (long-press on phones, right-click on computers).** A new
   **Same Space** item in the lift menu in `index.html`, with
   `data-action="space"` and the galaxy icon, placed after **Add to Box**.
   It's handled in `controllers/lift-menu.js` like the other items.

While the card isn't placed yet (the AI is still working through old cards),
the button still works: that one card is placed first, right away, then the
search runs.

### What a tap does

1. The reader (or menu) closes, and the search opens on home.
2. A **rainbow chip** appears in the search bar, first in line before any
   type or tag chips: galaxy icon + **"Same Space"** + the ×. Its label for
   screen readers: "Cards like *(card name)*. Remove".
3. The thread shows the card's **24 neighbors** as **one masonry, closest
   first** (no day labels, like **Show dates** off). The card you started
   from is **left out**; you only see the cards near it.
4. Each neighbor shows its small "why" chips at the foot ("Same colors",
   "#rainy-days").

### "Only images" toggle (for picture cards)

When you start Same Space from a **picture card** (an image, a gallery, a
carousel, or a link card that is a picture), a small toggle shows next to
the rainbow chip: **Only images**.

- It's **on** by default, so you see pictures near your picture.
- Turn it off to see everything near it: notes, links, PDFs, any card. A
  note about a beach trip can be near a beach photo too.
- On: the thread uses the card's `images` list. Off: it uses its `all` list.
- It's only there for picture cards. Other cards show everything, always.
- The query says it too, `space:3f2a9c1d+images`, so Back and hop keep the
  toggle as it was.

Under the hood the query is `space:3f2a9c1d` (the card's short ID from
`shortId`). It works just like `type:` and `#tag` do today
(`controllers/search.js`, `views/thread/search.js`):

- `SPACE_RE` is pulled out of the box into the chip, like `TYPE_RE`.
- `fullQuery()` puts `space:…` first, then the type, then the tags.
- `parseQuery()` in `models/search.js` returns `space: "3f2a9c1d"`; the
  thread then shows the cards in that card's cached list, in order.
- Only one Same Space chip at a time. A new one takes the old one's place.
- **It mixes with the other chips.** Same Space + `type:image` = the closest
  pictures. Same Space + typed words = neighbors that also have those words.
  Same Space + `#travel` = neighbors with that tag.
- Tap the chip (or Backspace at the start of the box) to take it off, and
  the thread goes back to normal. The phone's Back button does the same,
  since the search is already in the history (`controllers/router.js`).
- **Hop:** open a neighbor, tap its rainbow button, and the chip now points
  to that card. Back goes to the card before.

### Needs 50 cards

Same Space turns on once you have **at least 50 cards**. With fewer, there
isn't enough in your space for the nearest cards to feel close; most would
just be "the other cards you have".

- **What counts:** every card you have, of any kind (notes, links,
  pictures, checklists…). Deleted cards don't count. Cards that came from
  your backup do.
- **Under 50:** the rainbow button and the menu item still show, but faded
  (no shimmer). A tap opens a small sheet:

  > **Same Space opens at 50 cards**
  > You have 32. Save 18 more and your cards start finding each other.
  > ████████████░░░░░░░  32 of 50
  > [OK]

- **The rule lives in one place:** `SPACE_MIN_CARDS = 50` in
  `config/constants.js`, and `spaceReady()` in `models/space.js` (the count
  is `state.notes.length`).
- **The AI can still get ready early.** You can download the model and the
  cards are placed in the background before 50. So when card 50 is saved,
  Same Space works right away.
- **At card 50:** the button gets its rainbow back with one shimmer, and a
  small one-time toast, once nothing else is open, says: "Same Space is open. Your cards can find each
  other now."
- **If you drop below 50** (by deleting cards), it goes back to faded. The
  saved lists are kept, so it works again the moment you're back at 50.
- **A `space:` search** typed by hand under 50 shows the same sheet.
- **Settings > AI** shows it too: "Same Space opens at 50 cards (you have
  32)". The download is allowed anyway.
- **Only images:** at 50 cards you might still have only a few pictures.
  The toggle then shows the pictures there are, even if that's fewer than 24.

### Before the AI is downloaded

The rainbow button and the menu item are always there. If the AI model isn't
downloaded yet, a tap opens a small sheet:

> **Same Space needs its AI**
> A one-time download of about 60 MB. It runs on your device, and your
> notes never leave it.
> **[Go to AI settings]**  [Not now]

### The rainbow

One rainbow, used by both the button and the chip, kept in
`styles/same-space.css`:

```css
--space-rainbow: linear-gradient(90deg,
  #ff6b6b, #ffb86b, #ffe66b, #6bff95, #6bd5ff, #9b6bff, #ff6bd5);
```

- **Button:** the rainbow as a soft fill with dark text in light mode, and a
  rainbow edge on a dark fill in dark mode, so the words always read clearly.
- **Chip:** a thin rainbow edge (a 1.5px gradient border) and the galaxy icon
  in rainbow, so it stands out from the plain type and tag chips.
- A slow shimmer moves the colors across once when the chip shows up, and
  none at all with `prefers-reduced-motion`.

The icon: Lucide's `galaxy`, added as `<symbol id="i-galaxy">` in the sprite in
`index.html`. Motion uses the app's panel curve
(`cubic-bezier(0.16, 1, 0.3, 1)`, 0.7s): the neighbors drift into the
masonry closest first.

## Making it fast and light

Same Space must never make the app feel slower. Here's the budget, and the
tricks that keep it there.

### The budget

| What | Goal |
| --- | --- |
| App start | **No slower** than today. Nothing from Same Space runs before the first cards show. |
| Tap Same Space | Under **100 ms** to show the 24 cards |
| Save a card | **No slower.** Placing it waits for idle time. |
| Place one card (text) | Under ~150 ms on a mid-range phone (measured in the spike) |
| Memory while idle | Model **not** in memory; just the cache (~2 MB for 5,000 cards) |
| Normal sync | **No bigger** than today (connections go in their own file) |
| Install / offline update | **No bigger** (the model and its code aren't precached) |

### 1. Smaller download

- **Squeeze the model more.** Try 4-bit (`q4`) versions of the text model in
  the spike. Keep them if the nearest cards still feel right; that can take
  the download down by about half. Use `q8` if `q4` feels off.
- **The picture model comes only when needed.** It downloads only if you
  have picture cards. Text-only users never get it.
- **Not in the service worker's precache.** Transformers.js and its model
  files load as their own chunk on first use (like `lucide-set.js` does
  today), and are kept out of `globPatterns` in `vite.config.js`. Otherwise
  every app update would make every user download 60 MB again.
  `scripts/check-precache.js` gets a check that no model file sneaks in.
- **Kept in Cache Storage** under its own name (`sy-space-models`), so
  clearing the app's other caches doesn't throw it away.

### 2. Light on the phone (CPU, memory, battery)

- **One worker, loaded only when there's work.** The model loads when cards
  need placing, and the worker **closes itself after 30 seconds of nothing**,
  so the memory comes back.
- **WebGPU first,** WebAssembly (with SIMD and threads where allowed) when
  there's no WebGPU.
- **Batches of 8 cards** at a time. It's much faster per card than one by one.
- **Pictures are shrunk before the AI sees them,** to 224 px (what the model
  uses anyway), with `createImageBitmap` in the worker. It reuses the small
  pictures the app already keeps for offline cards when it can.
- **Colors aren't worked out twice.** They come from what
  `picture-colors.js` already finds.
- **Backfill is polite:**
  - It runs only while the app is open and idle (`requestIdleCallback`),
    newest cards first.
  - It pauses while you type, scroll or the editor is open, and between
    batches.
  - It pauses when the battery is low and not charging (where the browser
    says).
  - It saves its place, so closing the app never loses work.

### 3. Fewer cards to place again

- **Hash check:** a card is placed again only if its words, tags or pictures
  changed. A ticked checkbox, a new comment or a date change doesn't count.
- **Pictures by ID:** a picture is only read again if the picture itself
  changed (its file ID or link), not when the card's text did.
- **Debounced saves:** typing and saving 5 times in a minute places the card
  once, 3 seconds after the last save.

### 4. Faster math

- **Vectors are stored normalized,** so "how close" is a plain dot product.
- **Int8 numbers** (1 byte each), in one `Int8Array` for all cards, so the
  worker runs one tight loop. 10,000 cards × 384 numbers is a few
  milliseconds.
- **For very big libraries (over 20,000 cards):** a quick first pass with
  1-bit versions of the vectors (48 bytes a card) picks the best 200, then
  only those are checked exactly. It's not needed before then.
- **Tag rarity** (rare tags count more) is counted once and updated when
  tags change, not on every compare.

### 5. Smarter cache

- **Keep 8 spares.** Each card saves its 24 closest **plus 8 next-best**
  (32 in all, only 24 shown). When a card is deleted, the list fills the gap
  from its spares right away, with no AI and no compare. It's only worked
  out again when the spares run out.
- **Box changes are only math.** The box score is changed for the cards in
  that box, and their lists are re-sorted using the saved `parts`. Nothing
  is compared again.
- **The vibe dial re-sorts the saved 32** with its own weights, using the
  saved `parts`. Instant, no AI.
- **Loaded after the first paint.** The cache is read from IndexedDB once
  the thread is on screen and the app is idle, not at start. If you tap
  Same Space before then, just that one card's list is read first.
- **The back-index is built only when needed** (the first delete or edit),
  not at start.
- **Packed small.** Each connection is saved as one short string,
  `"8b1e44a0:92:mb"` (card, score, reasons as letters: m = meaning,
  b = box…), with `parts` as a tiny `Uint8Array`. About 0.3 KB per card.
- **Writes are grouped:** all list changes from 2 seconds go into one
  IndexedDB write.

### 6. Light sync

- **Its own file on Drive** (`space.json` in the hidden folder, next to the
  notes backup), so a normal note sync stays the same size as today.
- **Sent less often:** at most once every 30 minutes, and when the app goes
  to the background. Never after every save.
- **Only when something changed** since the last upload (a changed flag).
- **Gzipped** with the browser's `CompressionStream` before upload. Lists of
  short IDs squeeze very well.
- Locked with the same password as the backup, when the backup is locked.

### 7. Smooth screen

- **Only 24 cards to draw,** in the masonry the app already has.
- **Pre-warm on open:** when you open a card in the reader, its list (and
  the first pictures in it) are read in the background, so the tap is
  instant.
- **The rainbow shimmer moves `background-position` once,** then stops.
  Nothing animates forever, and nothing at all with reduced motion.
- **The faded button under 50 cards** is just CSS (no extra work).

## The surprises

1. **Constellation view.** While the Same Space chip is on, a small toggle by
   the search bar swaps the masonry for a map: the card is
   a bright star, its neighbors are smaller stars at their real distance, and
   thin lines show the threads between them (also neighbor-to-neighbor). Pinch
   to zoom, drag to travel.
2. **Hop trail.** Every hop leaves a tiny star inside the rainbow chip (up to five).
   Tap one to go back. **"Keep this trail"** saves the cards you visited as a
   new Box, named after the first card.
3. **Pull of the stars (vibe dial).** One small dial leans the mix toward
   *Meaning*, *Look* or *Color*. Same card, a totally different set of
   neighbors.
4. **Describe a vibe.** Type `space:` and then words ("space: rainy window,
   warm light"). The rainbow chip then reads **Same Space · rainy window…**,
   and the CLIP text side finds pictures that match, even pictures with no
   words at all. All on device.
5. **Lost star.** Once a day, the home board can show one *old* card that
   sits close to what you saved today: "From your space, 2 years ago".
   A setting in **Settings > AI**, **off** by default.
6. **Nebulas.** Settings can show tight groups of cards that aren't in a box
   yet and offer: "These 9 cards feel alike. Make a box?"

## Settings > AI (new page)

A new **AI** page in Settings, between Display and Security & Data. It's
where the model is downloaded and where Same Space is turned on.

```
AI
──────────────────────────────────────────────
Same Space model                        ~60 MB
Runs on this device. Your notes never leave it.

[ Download ]

  Downloading…  ████████████░░░░░░  38 of 60 MB
  About 1 minute left                  [Cancel]

Placing your cards
  ██████████████████░░  1,203 of 1,240 cards

──────────────────────────────────────────────
Download on Wi-Fi only                     (●)
Lost star on home                          ( )
──────────────────────────────────────────────
Rebuild Same Space
Delete the model                (frees 60 MB)
```

**The download bar**

- One bar for the whole download, in MB, even though the model is a few
  files. Transformers.js tells us how much of each file has come in
  (`progress_callback`); we add them up into one number.
- It shows "38 of 60 MB" and a time left, worked out from the speed so far.
- **Cancel** stops it. Files that already finished are kept, so the next
  **Download** starts where it stopped, not from zero.
- If the connection drops, the bar says "Waiting for a connection…" and
  goes on when it's back (`state.offline`, `controllers/network.js`).
- When it's done, the bar turns into a check: "Downloaded · 60 MB".
- The download keeps going if you leave the page. A small bar at the top of
  the Settings list (and on the AI row) shows it's still going.

**The second bar: placing your cards.** Right after the download, the AI
reads your old cards. A second bar counts them: "1,203 of 1,240 cards".
Same Space works for a card as soon as that card is placed.

**Other settings on the page**

- **Download on Wi-Fi only:** on by default. Where the browser can't tell
  Wi-Fi from mobile data (`navigator.connection` isn't everywhere), it asks
  once before it starts.
- **Lost star on home:** off by default.
- **Rebuild Same Space:** places every card again (after a model update or
  if results feel off).
- **Delete the model:** frees the space. Same Space goes back to asking for
  the download.

**Also**

- **Settings search** gets an "AI" row (`controllers/settings/search.js`),
  found by words like "ai model download same space galaxy".
- **Usage page:** shows the space the model and the `space` store take.
- Phones with little memory: the picture model is off by default; text
  still works.
- Locked app (biometric lock): nothing changes; the store is local like the
  notes.

## Where the code goes (following the README's layers)

```
config/constants.js            model names, version, pool size (24 + 8 spares), weights, SPACE_MIN_CARDS = 50,
                               batch size, idle close time, sync interval
models/space.js                scoring, list insert/remove, "why" chips (pure, testable)
models/space-cache.js          the connections in memory: load once, get(id), back-index, batched writes
models/db.js                   new `space` (connections) and `space-vectors` stores
services/space/sync.js         space.json on Drive: gzip, lock, upload at most every 30 min, merge per card
services/space/worker.js       Transformers.js: text and picture embeddings
services/space/index.js        queue, hashing, batches, talks to the worker
controllers/same-space.js      initSameSpace(): rainbow button + menu item -> search, hop, trail, dial
controllers/space-indexer.js   initSpaceIndexer(): listens for save, edit, delete, sync
controllers/search.js          + SPACE_RE, the space: part of fullQuery() / showSearch()
controllers/lift-menu.js       + data-action="space"
controllers/settings/ai.js     the AI page: download, Cancel, bars, toggles, Rebuild, Delete
views/settings/ai.js           draws the AI page and its two progress bars
models/search.js               + parseQuery() reads space:, thread shows the cached list in order
views/thread/search.js         + the rainbow "Same Space" chip, first in line
views/reader/extras.js         + the rainbow button under the CTA (#reader-space)
views/same-space/why.js        the small "why" chips on each neighbor
views/same-space/constellation.js  the star map (canvas)
styles/same-space.css          imported from styles/index.css
api/summarize.js               + `vibe` field (link cards only)
tests/space.test.js            scoring, lists, spares, cache updates, packing, sync merge
scripts/check-precache.js      + no model files in the precache
```

## Steps

0. **Spike (1–2 days).** Load the text model in a worker on a real phone.
   Measure download size, time per card, memory. Go / no-go on models.
1. **Settings > AI.** Download with the progress bar, Cancel and resume,
   Wi-Fi only, Delete the model.
2. **Stores, cache + indexer.** `space` and `space-vectors` stores, the
   in-memory cache, queue, hash, background backfill, the "placing your
   cards" bar.
3. **Scoring + pools.** `models/space.js` with tests: blend, box pull, top 24,
   the picture list, updates on save, edit, delete and box changes, stale
   lists.
   Then `space.json` on Drive and its merge.
4. **Button, menu and chip.** Rainbow button under the CTA, **Same Space**
   in more options, the `space:` search with its rainbow chip, closest-first
   masonry, "why" chips, hop, the "Only images" toggle.
5. **Vibe words** in `/api/summarize`.
6. **Pictures (phase 2).** CLIP image side; "Looks alike" thread.
7. **Surprises,** in this order: hop trail → vibe dial → constellation →
   describe a vibe → lost star → nebulas.

## How we'll know it's good

- With 49 cards the button is faded and says how many to go; saving card 50
  opens Same Space right away.
- Every line of the budget in "Making it fast and light" holds on a
  mid-range phone.
- Opening Same Space feels instant (under 100 ms; it only reads the cache).
- A new device with a backup shows Same Space before the model is
  downloaded.
- Working out connections never makes a card look unsynced.
- Saving a card never feels slower (indexing waits for idle time).
- The rainbow button is on every kind of card, and the menu item is there on
  long-press and right-click.
- Hand check on a real library: of the top 6 neighbors, most should feel
  "yes, that fits". Tune the weights until they do.
- The download bar moves smoothly and its MB matches the real size.
- Cancel, then Download again, picks up where it stopped.
- Deleting the model frees all the space it used.

## Decisions

- **Lost star:** a setting, off by default.
- **Download:** one-time download is fine. It lives in a new **Settings >
  AI** page with a progress bar.
- **Boxes:** cards in the same box pull closer. Picture cards get an **Only
  images** toggle, on by default.
- **The starting card:** left out of the results.
- **How many:** 24 neighbors for now.
- **Starts at 50 cards.** Under 50, the button is faded and shows how many to go.
- **Done cards:** still shown.
- **Cache:** every card keeps its connections saved, loaded into memory on
  start, so Same Space just pulls the list. Connections are backed up;
  the AI's numbers are not.
- **Optimised:** model and code never precached, worker closes when idle,
  8 spare connections per card, connections in their own small gzipped
  Drive file.
