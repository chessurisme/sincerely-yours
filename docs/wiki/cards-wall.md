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

A phone shows one column, or two when Settings > Display > Phone columns says so (`state.phoneColumns`, synced; Cards, Trash and an Index's Masonry). With two there, no card is big: it would fill the screen again. The row shows only where one column is all that fits by itself (`.only-phone`, `styles/pages/rows.css`).

## Found in your cards

Rows of themes (`views/thread/themes.js`, `models/door.js: findThemes`) go in after every 50 cards, inside `appendCards`. A tap searches for the group; the bar over the results offers "Make it an Index".

It is meant to stand out from the cards around it: a big sheet of glass with one line of big tiles that scrolls sideways, on every screen (Kyle's choice, over two rows). The next tile always peeks in. A finger swipes; with a mouse two arrows show beside the title, dimmed at each end and gone when every tile fits. Sizes follow the sheet's own width (a container query), so a split pane counts as narrow.

- Behind the tiles, colored lights and clear glass shapes drift (`.themes__glass`). They are painted once and only moved by `transform`. Don't add a blur or a size change to them: they sit in the longest scroll in the app.
- Motion stops by itself: a row out of sight is `content-visibility: auto`, another view or an open page pauses it (`animation-play-state`), an open card holds `#thread` (`utils/motion.js: holdEndless`), and reduced motion leaves the shapes still. Less see-through or more contrast takes them away.
- `styles/home/themes.css` loads with the first row, to spare the opening style. A row stays hidden until it is there. The bar over the results is in `styles/home/door.css`, since a search can come first.

## Few results

While searching, `.thread__inner` loses its `margin-top: auto`, so a few results sit at the top (`styles/home/door.css`).

## Arriving cards

`views/thread/arrivals.js`: a note shared into the app or brought in by a sync shows first as a faux card, then gives way to the real one. Call `markArriving(ids)` before `renderThread()`.

## Packing the columns (`views/thread/pack.js`)

Where each card goes in a masonry, worked out from heights alone (no DOM), so it can be tested on its own.

Most cards are one column wide and go under whichever column is shortest. A big card (a link with a cover picture, or a wide photo) is two columns wide, like the articles in a magazine feed: it goes where two columns side by side end highest. If those two columns end at different heights, the space under the shorter one would stay empty, so:

1. a small card from just after it is moved up to fill that space first, when it fits better than the space left as it is;
2. what is still empty is kept as a hole, and a small card that comes a little later and fits in it goes there instead of at the bottom.

Holes nothing fits in are left for the masonry to draw a little shelf in.

## Why cards are parked (`views/thread/virtual.js`)

Virtual scrolling for the home thread.

Every card is placed by the masonry with `translate` inside a day box of a set height, so a card can leave the page without anything else moving. Cards far from the screen are taken out ("parked") and put back as they come near again. With a thousand cards the page then holds only the few dozen around the screen: scrolling, a resize report or a style change has far fewer elements to work through, and far-off pictures are let go.

Each day box keeps its full list of tiles here, in order, so the masonry and the thread still see every card (`tilesOf`). A layout that must measure cards again puts the box's parked cards back first (`unparkAll`); one that reuses sizes, or only adds cards at the end, never needs them in the page.
