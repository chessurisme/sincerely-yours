# Same Orbit and Orbits

Giving every card a home by asking one thing, "does it belong with these?", and seeing Indexes as shapes with their cards circling them.

## The idea (Kyle, Dec 30, 2026)

"Every card is a star in disguise. The cards is the Space. The index is the galaxy." A card in no Index is a rogue: not lost, only without a galaxy yet. The app never says what belongs together or what a shape is called; the person does, when they know. These words stay out of the screen, which only shows shapes and cards.

## Same Orbit (`#/orbit`)

- One of the main places, in the side panel and a phone's tabs, where Canvas was. Loaded when first opened (`router.js`), with `styles/pages/orbits.css` and `styles/pages/same-orbit.css`.
- A round is up to 10 cards that are in no Index (`models/orbit-round.js: rogues`; no private cards, no notes on cards). `pickRound` starts at the newest and follows Same Space's rows, so shapes get company; with no rows yet, the next newest. `ROUND_SIZE` is small on purpose, so it can be a daily habit.
- One card shows, with its face from Cards. A tap opens it whole (Back returns to the round). A tap on a shape, or dragging the card onto it, puts it there. No, new shape offers the shapes nobody wears. The first four shapes are the Indexes the round is closest to (`likelyIndexes`), chosen once, so nothing moves under a finger.
- Not sure yet puts it off: it comes back in a later round, after the others (`localStorage` `sy-orbit-later`). Delete goes to the Trash with Undo, like everywhere. Undo steps back one card at a time.
- At the end: a name for each new shape (or none), Start over, and Save. `models/indexes.js: saveRound` writes it all at once: a new shape becomes an Index that keeps its `shape`, called "Unnamed leaf" until renamed; the rest join the Index they were put with. The toast's Undo takes it back (`undoRound`).
- The round is kept on the device as ids (`sy-orbit-round`), so leaving loses nothing. `cleanRound` drops cards deleted or given a home elsewhere since.

## Orbits, a third view of an Index

- On an Index's page beside List and Masonry (`view: "orbits"` on the Index), and on the list of Indexes beside List (kept on the device, `sy-index-view`). An Index's own page has its shape in the middle, cards on rings around it, and sections on rings outside the cards, like satellites.
- The list of Indexes is a sky with no middle. Each floats where the person dragged it (`spot`, synced; the newest move wins in `index-merge.js`), or on its own slot, oldest first (`models/orbit-map.js: skyPlaces`), so moving one never moves the others. A mouse drags a galaxy at once; a finger holds it first, since a finger moves the sky.
- Zooming is one long way in, not pages: shapes with points of light, then the cards themselves, then a card's words. `orbits.js: see` draws faces only for what is near enough to read (`FACE_FROM`), and lets them go again.
- At most `MOST` cards circle one shape; a line says List has the rest. Private cards are left out.
- An Index made another way always wears the same shape, worked out from its id (`config/orbit-shapes.js: shapeOf`). Shape ids are saved: never rename one.

## Keeping it light

- Glass is drawn (gradients, a rim, a highlight) and never blurs what is behind it: a blur on something moving is slow on phones.
- Rings turn with CSS alone, and each card turns back the other way to stay upright. They stop under a mouse, while the keyboard is on one, and off screen. With less motion asked for, nothing turns and nothing flies.
- Every shape and card is a real button. One reached with Tab is brought into view, and + and − do what a pinch does.

Files: `models/orbit-round.js`, `models/orbit-map.js` (both tested in `tests/orbit.test.js`), `config/orbit-shapes.js`, `controllers/same-orbit.js`, `controllers/index-orbits.js`, and in `views/orbit/`: `glass.js` (shapes, sky, small cards), `same-orbit.js`, `orbits.js`, `orbit-camera.js`. In a browser: `tests/e2e/same-orbit.spec.js`.
