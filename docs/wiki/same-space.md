# Same Space

Connections between cards, the constellation map and its speed.

## Opening and the map

- At card 50 a toast says Same Space is open, once no dialog or other toast shows (`controllers/same-space.js: sayOpened`). Same Space's inline bar stays hidden; its See Connections control floats above the cards (`controllers/same-space.js`). Lens controls live in the map. The map and GSAP load on demand (`views/same-space/constellation.js`, its own CSS), in a quiet moment once See Connections shows, so the tap only has to open it.
- With Orbit on, Ask Orbit has the button's place and Same Space is a small round one beside Send to AI (`#reader-space-small`), in the same moving colors; a card Orbit may not read keeps the full button.
- The rainbow button on an open card (`views/reader/extras.js: fillSpace`, `styles/components/same-space.css`) has a soft light (white at 22%) that passes over it every few seconds, under its words so they stay readable. Locked (under 50 cards) or with reduced motion there is none.
- Its spring/repulsion model is `models/constellation.js`, and stops when settled.

The map is `views/same-space/constellation.js` (opens, closes, wires the buttons and keys) and one file for each part:

| File | Its job |
| --- | --- |
| `map-data.js` | Which stars, threads and words show |
| `map-dialog.js` | The dialog's markup: heading, rail, a star's card |
| `map-drawing.js` | The canvas: the circle, threads, stars, names (`drawMap`), and the hidden buttons for the stars |
| `map-camera.js` | Where the map looks: fit, glide, follow, zoom, names fading in |
| `map-motion.js` | Each frame: springs, opening burst, timelapse, sleeping when still |
| `map-choice.js` | A star pointed at or chosen, and why it is there |
| `map-hands.js` | Dragging, panning, pinching, the wheel |

## How it moves

- Its motion copies a recorded graph view (evidence in `.reanimate/stars/`, not committed): the stars burst out from a third of their spread to 120% in 0.13 s and ease back by 0.5 s; a held star stays exactly under the pointer, zoom included, its neighbours trail it like a comet and stop where it is let go (no fling); the rest fade to 0.28 over 0.3 s; the wheel glides around the cursor; names fade in from zoom 2.
- A card with feelings in two or more mood colors is a star filled with all of them, a turning mesh gradient (`feelingsOf`).
- The constellation's stars fill one circle evenly out to its edge, the closest card nearest the middle (`layoutStars`: a star's ring is the square root of its rank, tested), and stay inside it (`STAR_EDGE`, not while one is held); the map has no focus outline (it drew two teal lines across the sky), its circle brightens instead.

## Keeping it fast

The map is drawn on one 2D canvas (`map-drawing.js: paint`), and each frame draws it all again from the camera and the stars' places. It was SVG until Dec 2026: four elements a star, which the browser styled, laid out and painted again on every frame of a zoom.

Measured in headless Chrome with no graphics chip, 786 cards: zooming went from 33-39 frames a second, with stalls of 80-105 ms, to a steady 60. The springs and all other script are 1 to 3 ms of a frame, so WASM would not help: the time was in drawing. WebGL would only be worth it if a canvas stops being enough.

- Threads of one kind and strength share a path, and dots of one color share a fill. What is off the screen is skipped.
- Settled stars rest, so moving or zooming the sky doesn't step them (`map-motion.js: stir`), and the clock sleeps when all is still. A blended star that turns keeps it awake; past 300 stars blends hold still.
- The canvas's size is read only when the window changes (`camera.resize`), never in a frame.
- Names keep one size on screen. One that would lie on another waits until there is room, further in; the star with more threads goes first.

## The keyboard and screen readers

A canvas has nothing for Tab to land on, so each star is also a real button in a `.sr-only` group beside it (`starButtons`). Focus on one lights its star and glides to it if it is off the screen; Enter chooses it. They are never touched in a frame.

## The whole space

- It is one circle holding every star, whatever its feelings (`spaceRadius`). It was split into a circle per mood color for a while in Dec 2026, and Kyle did not want that: color alone shows the mood.
- Its rail on the left (like the Canvas's) switches to the whole space (`openSpace`): every placed card, joined to its two closest (`models/constellation.js: spaceLinks`), arriving oldest first at 6.5 a second (40 s at most) beside a star it joins (`arrivalSpot`), on a grid-based step (`stepSpace`) that grows a disc of `spaceRadius`; Replay plays it again.
- Stars are small and glow in their card's mood-meter color (`feelingOf`). The map has no lens or type controls: it follows Same Space's.

## Choosing connections

- Connect to selects card types through the search's `type:` chip; photos start in Only photos (`+images`). The worker filters kinds before taking its shortlist. `models/space-mood.js` compares saved atmosphere cues; the math worker searches the whole index for each lens. The closest cards show from the saved list at once, then the worker's answer takes over (`views/thread/space.js`). When cards change, the old answer stays up until the new one comes: falling back to the saved list in between shuffled the cards twice, and a words search went blank. Eight-signal connection entries still accept old seven-signal backups (`models/space-score.js`).
- The applied case study and its limits are in `docs/same-space-connections.md`.

## Why, surprises and lost cards

- **Why.** Under each card: the one or two strongest reasons it is near, with the tag's or Index's name when there is one ("Both tagged tea"). The map's star card says the same (`models/space-why.js: whyWords`). It never names a private tag. The words belong to one drawing: a kept tile loses them in the next search (`views/thread/day-groups.js: sayWhy`).
- **Surprises.** Up to three cards close in idea but saved 180 days or more apart, or of another kind, that no tag, Index or link joins (`models/space-score.js: surprisesOf`). The closest cards crowd these out of any list, so the worker looks for them past it (`math-worker.js: around`). They sit after the 3rd, 8th and 13th card (`views/thread/space.js`), marked ✦ Surprise. None when the search has a type, words or Only photos. The map leaves them out.
- **Lost cards.** `is:lost` finds cards that are placed but have no card alike on their list (`models/lost-cards.js`, by the same measure as Nebulas), are in no Index, have no link either way, no notes, and no pin. A card not placed yet is not lost. It is in the search guide, after `is:`, and in Settings > AI with its count. The list follows the connections as they change, so its search never narrows from the last one.
- **Private cards** stay out of Same Space's cards, its map, Nebulas and the lost star, unless the search asks for them or it starts from a private card.

Files: `models/space-why.js`, `models/lost-cards.js`, `models/space-groups.js`, `views/thread/space.js`

## How close two cards are (`models/space-score.js`)

Same Space: how close two cards are, and the lists of nearest cards. Pure math, no DOM and no app state, so the math worker (`services/space/math-worker.js`) and the tests can use it as it is.

Two cards are close along eight threads, each a number from 0 to 1:

~~~text
meaning  what they're about (the text model's numbers)
look     what they look like (the picture model; a picture beside a
         picture, or beside a note's words)
color    the colors in their pictures (or a palette card's colors)
tags     tags they share, rare tags counting more
box      boxes they're both in
links    a [[link]] from one to the other
time     saved the same week, or the same day another year
mood     atmosphere cues already kept with the card
~~~

A card's score for another is those threads mixed by SPACE_WEIGHTS, over the threads both cards have (two notes with no pictures aren't marked down for having no look or color).

## Working in the background (`controllers/space-indexer.js`)

Same Space, in the background: places cards with the AI and keeps every card's list of nearest cards fresh (`models/space-cache.js`), without ever making the app feel slower.

- Nothing runs until the thread is on screen and the app is idle.
- It notices changes itself: every few seconds it checks whether the notes or the Indexes changed (a change makes a new list), so no save has to tell it.
- A changed card is placed SPACE_SAVE_WAIT_MS after its last save, and only when what it gives the AI changed (`models/space.js`).
- Cards are placed newest first, a batch at a time, while the app is open and idle: not while typing, scrolling or with the editor open, and not on a low battery that isn't charging.
- A deleted card leaves every list (its spares fill in); an Index change works the lists of its cards out again (math only, no AI).

Looking through every card happens on every batch, so it has to be cheap (Dec 2026: with 1,148 cards and 80 MB of pasted pictures it froze the page 0.3 to 0.7 s every few seconds):

- `services/space/facts.js: factsFor` (which card links to which, their tags, Indexes, kind and mood) is worked out once per set of cards, not once per batch.
- After opening, `readCards` reads the cards a few milliseconds at a time (`utils/breathe.js`), so the look that follows finds it all remembered.
- One look at a time: a batch waits for the one before it.

The math worker closes after 5 minutes with nothing to do (`SPACE_MATH_CLOSE_MS`; the AI worker after 30 seconds, since it is big). A new one reads the cards' numbers itself but not the facts, so every question goes through `services/space/index.js: ask`, which tells it the facts first when this worker hasn't heard them. Until Jan 2027 it didn't: after 30 quiet seconds, answers left out tags, links, Indexes and dates.

A changed card's new score goes to every list it is already on, lower ones too, and it comes off a list it is no longer close to (`models/space-cache.js: holdersOf`, `offerEntry`).

## The on-device AI (`services/space/ai-worker.js`)

Same Space's AI, in its own worker so the page never waits for it. Two small models from Hugging Face, run here on the device with `Transformers.js`:

~~~text
text:    what a card is about (SPACE_TEXT_MODEL, 384 numbers)
picture: what a picture looks like, and a few words in the same space
         (SPACE_IMAGE_MODEL, 512 numbers)
~~~

Nothing a card says leaves the device: the models come down once and are kept in Cache Storage (SPACE_MODEL_CACHE), with the AI engine the app serves itself (SPACE_ENGINE_PATH, vite.config.js; loaded by `services/ai-engine.js`, shared with Whisper), since this app's security rules only run scripts from its own site.

Messages in: { id, op, ... }. Out: { id, ok, result } or { id, ok: false, error }, and { op: "progress", file, loaded, total } while a model downloads.
