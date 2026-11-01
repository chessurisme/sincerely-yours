# Same Space — plan

Like mymind's "Same Vibes": open any card, tap the **galaxy** icon, and the
cards that feel closest to it come floating in. It works for every kind of
card: notes, checklists, links, pictures, songs, PDFs, palettes.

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
3. **Opening Same Space just reads the pool.** No waiting. The neighbors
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
or out of a box, the pools of the cards in that box are worked out again.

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
- **Sync:** cards that arrive from Drive are queued like new ones. Positions
  are *not* backed up; each device builds its own (they can always be rebuilt,
  and it keeps the backup file small).

### Where it's kept

A new IndexedDB store, `space` (bump `DB_VERSION`):

```
{ id, v, hash,
  text:  Int8Array(384),   // meaning
  image: Int8Array(512),   // look (phase 2, pictures only)
  colors: [...],           // a few Lab colors
  pool:  [{ id, score, why: ["meaning","color"] }, ...24],
  imagePool: [{ id, score, why }, ...24] }   // picture cards only
```

**Two pools for picture cards.** A picture's 24 nearest cards might be
mostly notes, so a picture card also keeps a second pool of its 24 nearest
*picture* cards (`imagePool`). That way the "Only images" toggle (below)
always has a full 24 to show.

Numbers are squeezed to 1 byte each, so 5,000 cards take about 5 MB.

### Keeping the pools fresh

- A new card is compared to **every** card (plain math, a few milliseconds
  even for 10,000 cards, so no fancy search index is needed).
- It takes its own top 24, **and** it joins any other card's pool where it
  beats that pool's weakest neighbor. So old cards learn about new ones.
- A deleted card is removed from every pool, and those pools refill from the
  next-best cards.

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
- On: the thread uses `imagePool`. Off: it uses the normal `pool`.
- It's only there for picture cards. Other cards show everything, always.
- The query says it too, `space:3f2a9c1d+images`, so Back and hop keep the
  toggle as it was.

Under the hood the query is `space:3f2a9c1d` (the card's short ID from
`shortId`). It works just like `type:` and `#tag` do today
(`controllers/search.js`, `views/thread/search.js`):

- `SPACE_RE` is pulled out of the box into the chip, like `TYPE_RE`.
- `fullQuery()` puts `space:…` first, then the type, then the tags.
- `parseQuery()` in `models/search.js` returns `space: "3f2a9c1d"`; the
  thread then keeps only the card and its pool, in pool order.
- Only one Same Space chip at a time. A new one takes the old one's place.
- **It mixes with the other chips.** Same Space + `type:image` = the closest
  pictures. Same Space + typed words = neighbors that also have those words.
  Same Space + `#travel` = neighbors with that tag.
- Tap the chip (or Backspace at the start of the box) to take it off, and
  the thread goes back to normal. The phone's Back button does the same,
  since the search is already in the history (`controllers/router.js`).
- **Hop:** open a neighbor, tap its rainbow button, and the chip now points
  to that card. Back goes to the card before.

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
config/constants.js            model names, version, pool size, weights
models/space.js                scoring, pool insert/remove, "why" chips (pure, testable)
models/db.js                   new `space` store
services/space/worker.js       Transformers.js: text and picture embeddings
services/space/index.js        queue, hashing, batches, talks to the worker
controllers/same-space.js      initSameSpace(): rainbow button + menu item -> search, hop, trail, dial
controllers/space-indexer.js   initSpaceIndexer(): listens for save, edit, delete, sync
controllers/search.js          + SPACE_RE, the space: part of fullQuery() / showSearch()
controllers/lift-menu.js       + data-action="space"
controllers/settings/ai.js     the AI page: download, Cancel, bars, toggles, Rebuild, Delete
views/settings/ai.js           draws the AI page and its two progress bars
models/search.js               + parseQuery() reads space:, thread keeps the pool in order
views/thread/search.js         + the rainbow "Same Space" chip, first in line
views/reader/extras.js         + the rainbow button under the CTA (#reader-space)
views/same-space/why.js        the small "why" chips on each neighbor
views/same-space/constellation.js  the star map (canvas)
styles/same-space.css          imported from styles/index.css
api/summarize.js               + `vibe` field (link cards only)
tests/space.test.js            scoring and pools
```

## Steps

0. **Spike (1–2 days).** Load the text model in a worker on a real phone.
   Measure download size, time per card, memory. Go / no-go on models.
1. **Settings > AI.** Download with the progress bar, Cancel and resume,
   Wi-Fi only, Delete the model.
2. **Store + indexer.** `space` store, queue, hash, background backfill,
   the "placing your cards" bar.
3. **Scoring + pools.** `models/space.js` with tests: blend, box pull, top 24,
   the picture pool, incremental updates, deletes.
4. **Button, menu and chip.** Rainbow button under the CTA, **Same Space**
   in more options, the `space:` search with its rainbow chip, closest-first
   masonry, "why" chips, hop, the "Only images" toggle.
5. **Vibe words** in `/api/summarize`.
6. **Pictures (phase 2).** CLIP image side; "Looks alike" thread.
7. **Surprises,** in this order: hop trail → vibe dial → constellation →
   describe a vibe → lost star → nebulas.

## How we'll know it's good

- Opening Same Space feels instant (under 100 ms; it only reads the pool).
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
- **Done cards:** still shown.
