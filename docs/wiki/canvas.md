# Canvas

The board: code, folding, layout, drawing, presenting and versions.

## The page

Canvas (`#/canvas`: a tab until Orbit is turned on, which takes its place; always in the Notepad's Canvas button, the search box and a canvas card; its "…" menu is the shared pop-up menu, `menu.js: menuItems`, `toggleMenu`; the board's styles are `styles/pages/canvas-board.css`, loaded with `canvas.js`; `styles/pages/canvas.css` keeps only the view, card faces and the reader's viewer, and hides the board until the rest arrives)

Files: `controllers/canvas/index.js` loads controllers on first entry; `controllers/canvas/`, `views/canvas/`, and the models below

| File in `controllers/canvas/` | Its one job |
| --- | --- |
| `index.js` | Loads the rest on first entry |
| `canvas.js` | Starts the parts and ties them to the board |
| `core.js` | The board: drawing, what is picked, undo, saving |
| `pointer.js` | Hears the finger, pen or mouse, and says which gesture it is |
| `aim.js` | What is under a point |
| `move.js`, `make.js` | Moving and resizing; new shapes, lines and strokes |
| `overlay.js` | The marks over the board: handles, nodes, guides |
| `typing.js` | Typing in place |
| `hand.js` | What the hand is doing now (`hand`), the last look used, and `pointerHooks` |
| `toolbar.js`, `tools.js`, `keys.js` | The bar for what is picked; the tools and view buttons; the keys |
| `open.js`, `pages.js`, `menu.js` | Opening and saving a canvas; its pages; its "…" |
| `place.js`, `clipboard.js` | Putting things on the board; copy, paste, drop |
| `drawer.js`, `components.js`, `comments.js`, `code.js` | One panel each |
| `late.js` | Loads `fold.js` and `present.js` when first wanted |
| `crop.js`, `versions.js`, `io.js` | Cropping, versions, export; each loaded when wanted |
| `panels.js` | What the panels share |

A part never imports `canvas.js`. When a lower part needs a higher one (a tap opens a comment), it calls a hook in `hand.js: pointerHooks` or `core.js: hooks`, which `canvas.js` fills in.

| Model | Its one job |
| --- | --- |
| `models/canvas.js` | The kinds of things, their colors and styles, how a new one starts |
| `models/canvas-lines.js` | How a line runs: its ends, elbows, arcs, curves |
| `models/canvas-boxes.js` | What a thing covers, what touches it, moving and fitting it |
| `models/canvas-folding.js` | What a collapsed thing hides |
| `models/canvas-groups.js` | Groups, and copies of what is picked |
| `models/canvas-spot.js` | Where a card added with a tap goes, and how far a duplicate does |
| `models/canvas-check.js` | A canvas from outside, made well-formed |
| `models/canvas-code.js` | The canvas as code, and back |

## A canvas card in the reader

A canvas card in the reader (fills the reader's whole side, edge to edge, beside the notes or over the phone's notes drawer; `.reader--canvas`, set in `views/reader/content.js`; its pages, Show in Canvas and zoom float over its foot; the title and details wait under it; it fits again when its size changes, until moved by hand). The board starts at the very top (`--doc-pad-t: 0px`: a gap there showed the page's colors as a strip) and has no scrollbar on a phone. `fit` keeps the picture clear of the X and the bar with the stage's `scroll-padding`, read as pixels; a custom property holding a `calc()` reads back as words.

Files: `views/canvas/viewer.js`, `styles/pages/canvas.css`

## Code and folding

- The Code panel speaks four languages (`#cv-code-lang`): the canvas's own code (`models/canvas-code.js: docCode`, `parseCode`; every page) and Mermaid (flowchart, mindmap), D2 and JSON Canvas (`models/canvas-langs.js: pageCode`, `readCode`; one page, loaded on first use, as are the guide `views/canvas/code-guide.js` and `controllers/canvas/fold.js`).
- `readCode` lays code over the page: a thing whose id is still there keeps its place and look, a new one is placed by a layout (`layered`, `tree`) beside what it joins, and what those languages can't say (drawings, pictures, icons, comments) stays. Mermaid and JSON Canvas pasted on the board are drawn.
- Lines have a `label` (double-tap a line; on the live board it is drawn in a group over every element, `render.js: createBoard` `paintMark`, so nothing covers it, and it hides and fades with its line when folded) and a fourth route, `curve`.
- A thing that lines leave can be `collapsed`: `models/canvas-folding.js: foldInfo` says what is hidden (the one place for that rule; a group folds as one: its parts with no lines go with the part a line reaches, and stay if another part is still held by a line in view. A group can sit inside another: `group` is the outer id (pick, move, copy) and `sub` the inner one, which is the unit that folds; `groupInto` and `peelGroup` in `models/canvas-groups.js` keep it, and Ungroup takes off one level).
- A frame can fold too: it shrinks to a bar (`BAR` high), keeps its open height in `fullH` and what it hides in `holds` (`models/canvas-folding.js: frameFold`; the sizes and the layout maths are `models/canvas-layout.js`), and the things under it in its column slide up, or back down (`fold.js: toggleFrame`).
- A frame with `layout` (row, column, grid; the bar's Auto layout button; its Gap button sets `gap`, 8 to 48) keeps what it holds in order and takes the size that fits: `fold.js: reflow`, run after a move or resize ends (`pointer.js` calls the `reflow` hook) and after any fold.
- What is folded away takes no room but keeps its place in the order (`canvas-layout.js`), so opening it puts it back.
- A mind map's close-up (`fold.js: closeUp`, `place`) moves a grouped thing's group with it, and leaves what a layout frame holds to the frame, `core.js` keeps it out of view and out of picking (`folded()`, `visibleEls()`), `fold.js` does the toggle and its motion (collapsing a thing also collapses the branches under it, so it opens one step at a time; in a mind map the other branches close up, y only, root fixed) and Organize branches (the bar's first button on a thing that lines leave: columns to the right, lines set right to left).
- The mind map rules are `models/canvas-mind.js` (`foldUnder`, `mindLayout`, `organize`), loaded with `fold.js`, not with the app. Opening a thing brings it and what it let out into view (`core.js: showBox`, called from `fold.js: closeUpView`; not while presenting; grabbing or scrolling the board stops it).
- `core.js` works folding out again only on a "full" touch, not while things are dragged ("move", "line"), and `render.js: foldMarks` draws the round button (in the overlay on the board; in `picture()` for card faces and the reader, where a tap folds for that look only, `views/canvas/viewer.js`).

## Colors, text and lines

- Canvas colors are a name from `COLORS` or any `#rrggbb` picked by hand (the picker at the end of each swatch row, `toolbar.js: picker`, `colorize`); `models/canvas.js: colorHex` turns either into hex (`render.js: paint` is it), so exports and `canvas-langs.js` read both.
- Texts and shape labels carry `bold`, `italic`, `underline`, `strike` for all their words (the bar's Text style panel; Ctrl/Cmd+B, I, U, Shift+X while typing or picked: `typing.js: toggleTextStyle`, `TEXT_KEYS`); `textWidth`/`wrapText` take the element so bold widths measure right.
- While typing, `typing.js: markEditing` runs after each board drawing (`core.js` `hooks.drawn`) so a redrawn node never shows its words under the text box. An elbow shows a bar on each straight piece (`overlay.js: paintOverlay`, `data-seg`).
- The first slide shapes it by hand: `models/canvas-lines.js: shapeElbow` keeps it as drawn in `runs`/`runsFrom` (sliding a piece through an end puts two new turns there), `elbowRuns` draws from them (its end pieces follow the boxes; a short piece goes in where an end needs it), `tidyRuns` takes out pieces slid flat when let go. `lineSides(el)` is what routing reads.
- A line always has at least two points, even with both ends on one spot (just begun): its arrowheads are drawn from them.
- Choosing Elbow again, or taking an end to another box or side, starts it afresh.

## Drawer, menus and moving things

- Canvas's Picture tool uses `P`. `appearance` is kept through backups and canvas code. With Arrow or Line in hand, the picked element shows its round nodes instead of square size handles (`canvas/overlay.js: paintOverlay`).
- Element right-clicks use the existing selection tools and More actions (`canvas/toolbar.js`). A long press does the same on a phone (`canvas/pointer.js`, `held`), and the click from lifting the finger is skipped so it can't pick a row.
- Right-click or a long press on an empty spot offers Paste (`toolbar.js: openPlaceMenu`): the newest of the canvas's own copy and a card copied elsewhere (`models/copied.js`, set by the card's long-press Copy). Both menus have a grab bar on top (`toolbar.js: dragPop`) that moves them inside the board.
- Home previews use the original faces too (`canvas/card-face.js`, a shell that loads the drawing in `card-face-draw.js` with the first canvas card; `canvas/real.js`); recursive canvas references fall back to a compact drawing. Cropped image elements and original faces keep rounded corners.
- Dragging near an edge of the board carries it along (`pointer.js: edgePan`). Moving things snaps, only to what is on screen, to edges and middles (`move.js: smartSnap`) and to the whitespace between things: the same gap to a neighbor that two others have, or the middle of a space (`models/canvas-gaps.js`, read on the first drag, tested).
- Ctrl+D on the copies again repeats the step you moved them by (`toolbar.js: duplicate`), if the new copy would be in view (at least half of it, clear of the drawer). Otherwise it goes right beside the one it was copied from, so it is never lost off screen (`models/canvas-spot.js: copyStep`, tested). When the original itself is out of view, the board goes to the copy.

## Add a card

- The cards drawer (the card button in the tools, Alt+C, or Add a card… in the "…") looks like the reader's Same Day tab: the cards with their own faces in two columns, last changed first, so a card is found by its look: the same edge, small words and height as on Cards, and a cut one fades out. The search box stays on top and follows the same rules as Cards (an ID and `on:<day>` too).
- A tap (or Enter) adds the card to a row in the middle of the board, clear of the drawer. The next ones go beside it, left to right, as many as fit across (one on a phone), and a full row goes on below its tallest card (`models/canvas-spot.js: freeSpot`, tested; frames and lines don't count). The board slides up or down when the new card is out of view (`core.js: slideTo`). A mouse can drag a card to any spot. On a phone the drawer closes after a tap. The faces are `inert`: nothing in them can be tapped.
- 24 cards are drawn at a time, more as the list nears its end. Each goes under the shorter column, by sizes a `ResizeObserver` gives before paint: asking for them one by one would freeze a big collection. A picture not read yet counts as an upright photo.
- Design says how the card will look on the board. Compact shows the drawer as a plain list of names too, 80 at a time with Show more.

Files: `controllers/canvas/drawer.js`, `views/canvas/card-wall.js` (Orbit's chat uses it too), `styles/components/card-wall.css`, `styles/pages/canvas-board.css`; test `tests/e2e/canvas-cards.spec.js`

## Presenting

- Presenting (Alt+P in, Alt+E out; the menu has it too) is `controllers/canvas/present.js`, read on first use with `styles/pages/canvas-present.css`: the editing tools step aside and a left rail stays (See all, Previous/Next over the frames or groups, Zoom to what you tap, Spotlight, Hide arrows, Auto layout when folding, Collapse/Expand all, Fullscreen).
- A tap on a thing that lines touch starts a journey (J): the thing, every card its lines reach and only those lines (a `<style>` hides the rest), centered; tap a card to go on, Backspace to step back. A tap on an arrow shows it and its two cards. Tapping again widens: the card, its group, each frame around it, then everything.
- Shift+tap keeps a card in view through the steps (K lets go). Fold buttons show on pointing and work there too. Build (B, on at first; `present.js: buildPlan`, `applyBuild`, `reveal`): the board starts with one card and each Next, Space or tap shows one more, with its arrow and frame.
- The order follows the arrows from the leftmost cards nothing points at, nearest first; what no arrow reaches comes last. What is not shown yet is faded and skipped by taps and pulls (`gone`); Home shows it all. Nothing is saved (`cv.present`), and what folding or dragging moved is put back on leaving.
- What lies across the lines shown fades away (`present.js: hideAcross`: a card whole, a frame with all it holds, never a frame an end of a line sits in; the geometry is `models/canvas-room.js`, tested).
- When one arrow is shown, its far end also glides up close to the near one (`planArrow`), stopping short of anything else in view; all of it goes back when the view moves on (`makeRoom`). Boxes and keys are measured where things began (`atHome`), so moved things never confuse the next tap.
- A card, or a frame by its name strip (with all it holds, never what is faded), can be pulled by hand; a lock does not stop it, and it ends wherever the hand is let go. Turning Spotlight on zooms to what is shown (`spotNow`). `cv.layoutOnFold` turns off the close-up and re-flow in `fold.js`. Copying or saving a picture uses the canvas's own theme (`io.js: svgOf`).

## Folding rules, copies and cropping

- Folding hides whole cards (a group's lines leaving any part count as the card's), a frame folded away takes what is inside it, and the mind-map close-up only runs when the branches already sit where it would put them (`fold.js: mindOrdered`, `closeUp`'s `mustSit`), so a hand-placed diagram never moves.
- A frame with a layout keeps its own `kids` (`canvas-layout.js: kidsOf`, `joinFrames`): only what is dragged in or out by hand joins or leaves. Copying or duplicating a frame takes what it holds (`withHeld`).
- A cropped picture keeps `iw`, `ih`, `fx`, `fy`, `zoom`; double-click crops it: the size handles move the window while the picture stays put, a drag inside moves the picture (`controllers/canvas/crop.js`, its own CSS).

## Versions

- Canvas versions (the clock in its bar) are kept in the canvas (`doc.versions`, `models/canvas-versions.js`; a picture the same as in the next newer version is `SAME`): `core.js: takeVersion` keeps the board as it was when a session starts changing it, then every ten minutes; 20 are kept besides starred milestones.
- The list, preview and Restore are `controllers/canvas/versions.js` (loaded on first tap, its own CSS).

## Icon finders and Lucide

- The icon finders (the Canvas's and the editor's) search names and Lucide's tags: `models/icon-search.js`, tags in `config/lucide-tags.txt` (only the tag words, one line per icon, read when a finder opens; made by `scripts/make-icon-tags.mjs` from `lucide-static`'s tags.json, to run after updating `lucide`).
- **Updating Lucide: follow `docs/lucide-updates.md`** (save drawings first, `scripts/check-lucide.mjs --save`/`--update`/`--fix-copies`): notes keep icons by name, so a name an update drops keeps its old drawing in `config/lucide-retired.json`, `config/lucide-names.txt` is every name ever offered, and `tests/lucide.test.js` fails if one no longer draws.

## The presenting rail and journeys (`controllers/canvas/present.js`)

Presenting the Canvas: Alt+P hides the editing tools and leaves a slim rail on the left; Alt+E goes back to editing. While presenting, a tap on a thing zooms to it; tapping it again widens to its group, then the frame around it, then everything. Build (B, on at first): the board starts with one card and each Next (or tap) shows one more, in the way the arrows read, with its arrows and frame. The rail: See all, Previous / Next (the frames in reading order, else the groups), Zoom to what you tap, Spotlight, Hide arrows, Auto layout when folding, Collapse / Expand all, Fullscreen. Nothing here edits: the board is only looked at, and what folding moved is put back on leaving.

A journey (J, on at first): a tap on a thing that lines touch shows it with every card its lines reach, centered, and only those lines; tap one of those cards to go on from there, Backspace to step back. A tap on an arrow shows it and the two cards it joins. Shift+tap keeps a card in view through the steps (K lets them all go). Fold buttons work here too. Loaded on first use (`controllers/canvas/late.js`), with its own small stylesheet.

## Mermaid, D2 and JSON Canvas (`models/canvas-langs.js`)

A page of the Canvas in other people's languages: Mermaid (flowcharts and mind maps), D2 and JSON Canvas. No DOM here, so the app, the tests and the API all read and write them the same way.

Files: `models/canvas-langs.js` is the front door (the list of languages, `pageCode`, `readCode`, `sniffLang`). In `models/canvas-langs/`: `graph.js` (a page as a graph), `mermaid.js`, `d2.js` and `json-canvas.js` (each language, out and in), `colors.js`, `layout.js` (where new things go), `build.js` (the graph laid over the page). A new language is one file that turns the graph to text and back, and a row in `LANG`.

Out: the page's things that these languages can say (shapes, texts, cards, boxes, frames, and the lines held between them) become a small graph, and the graph becomes text. Drawings, pictures, icons and comments have no word there and are left out.

In: text becomes a graph, and the graph is laid over the page as it is (readCode). A thing whose name is already on the page keeps its place, size and look; a new one is put down by a layout (Mermaid and D2 say nothing of where things are), near what it is joined to. What the languages can't say stays as it was; what they can say and no longer do is taken away.
