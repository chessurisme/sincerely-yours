# The Cards page

The thread of cards grouped by day: drawing it, placing it, and keeping it fast.

## Cards

Cards (`#/cards`): the thread, cards grouped by day. Drawn the first time Cards opens (`thread.js: wakeCards`; before that `renderThread` only updates the pins, tabs and an open box)

Files: `views/thread/thread.js`, `controllers/thread.js`

## Drawing the thread

`renderThread()` draws the first cards at once and admits small later segments within 1000px of the viewport. Segments park at measured heights when out of range (`views/thread/windows.js`). Shared grouping is in `views/thread/day-groups.js`. `{ searching: true }` reuses tiles, `{ keepScroll: true }` stays in place.

## Reading sizes

- Never read a size right after changing the page: each read lays the page out again. `views/door.js: syncDoor` takes the scroll from its caller (`top`) or the last seen (`remembered`, a change of tab); `windowTiles` and `windows.js` measure every day first, then park; `masonry.js: dayWidth` takes a day's width from a ResizeObserver on its host.
- Parking waits while Canvas is in front.

## Virtual scrolling

- `views/thread/virtual.js`: once placed, cards more than a screen and a half from view leave the page ("parked") and come back as they near it. Each day box keeps its full list (`tilesOf`, `allTiles`, `findTile`); use those, not `querySelectorAll(".tile")`, to reach every thread card. A layout that measures again brings parked cards back first (`masonry.js: bringBack`).
- A returning card gets its selection, sync edge and loading word again (hooks set in `thread.js`).

## Masonry

`views/thread/masonry.js` places tiles with `translate`; `views/thread/pack.js` is the pure packing (tested). Square or wide photos and covers are two columns wide (`isBig`). A full layout measures every day in one pass (`layoutDays`): never read a card's height one day at a time, since each read in an off-screen day forces its own reflow.

## Found in your cards

Rows of themes (`views/thread/themes.js`, `models/door.js: findThemes`) go in after every 50 cards, inside `appendCards`. A tap searches for the group; the bar over the results offers "Make it an Index".

## Few results

While searching, `.thread__inner` loses its `margin-top: auto`, so a few results sit at the top (`styles/home/door.css`).

## Arriving cards

`views/thread/arrivals.js`: a note shared into the app or brought in by a sync shows first as a faux card, then gives way to the real one. Call `markArriving(ids)` before `renderThread()`.
