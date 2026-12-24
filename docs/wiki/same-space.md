# Same Space

Connections between cards, the constellation map and its speed.

## Opening and the map

- At card 50 a toast says Same Space is open, once no dialog or other toast shows (`controllers/same-space.js: sayOpened`). Same Space's inline bar stays hidden; its See Connections control floats above the cards (`controllers/same-space.js`). Lens controls live in the map. The map and GSAP load on demand (`views/same-space/constellation.js`, its own CSS).
- Its spring/repulsion model is `models/constellation.js`, and stops when settled.

## How it moves

- Its motion copies a recorded graph view (evidence in `.reanimate/stars/`, not committed): the stars burst out from a third of their spread to 120% in 0.13 s and ease back by 0.5 s; a held star stays exactly under the pointer, zoom included (stars never take the press sink), its neighbours trail it like a comet and stop where it is let go (no fling); the rest fade to 0.28 over 0.3 s; the wheel glides around the cursor; names fade in from zoom 2.
- A card with feelings in two or more mood colors is a star filled with all of them, a turning mesh gradient (`feelingsOf`).
- The constellation's stars fill one circle evenly out to its edge, the closest card nearest the middle (`layoutStars`: a star's ring is the square root of its rank, tested), and stay inside it (`STAR_EDGE`, not while one is held); the map has no focus outline (it drew two teal lines across the sky), its circle brightens instead; the whole space has one circle per mood color, the biggest in the middle (`spaceGroups`, `node.home` in `stepSpace`).

## Keeping it fast

Kept fast with a thousand stars or more: threads are drawn as a few paths, one per kind and strength (`bundles`, faded with `stroke-opacity`), never one each; settled stars rest, so moving or zooming the sky places none again (`resting`, `stir`); a star is placed again only once it moved a fifth of a pixel; zoomed in, only stars on screen lay out their names (`nameOnScreen`, `.is-named`); the name size `--k` and fades are written in steps; blends hold still past 300 stars.

## The whole space

- Its rail on the left (like the Canvas's) switches to the whole space (`openSpace`): every placed card, joined to its two closest (`models/constellation.js: spaceLinks`), arriving oldest first at 6.5 a second (40 s at most) beside a star it joins (`arrivalSpot`), on a grid-based step (`stepSpace`) that grows a disc of `spaceRadius`; Replay plays it again.
- Stars are small and glow in their card's mood-meter color (`feelingOf`). The map has no lens or type controls: it follows Same Space's.

## Choosing connections

- Connect to selects card types through the search's `type:` chip; photos start in Only photos (`+images`). The worker filters kinds before taking its shortlist. `models/space-mood.js` compares saved atmosphere cues; the math worker searches the whole index for each lens. Eight-signal connection entries still accept old seven-signal backups (`models/space-score.js`).
- The applied case study and its limits are in `docs/same-space-connections.md`.
