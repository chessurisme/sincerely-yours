# Build and tests

The size limits, what loads late, what the browser tests cover, and what makes the page freeze.

## Size limits

The build fails when the first-load script passes **340 KB gzip** or the style passes 72 KB (`scripts/check-budget.js`). It sits close to the limit: anything that is not needed to open the app should be a dynamic `import()` (Surprise Me, the music player, home backgrounds, the link readers behind `services/link-cards/fetch-card.js` and the saved-page reader are loaded this way; so are the Canvas board's styles, `styles/pages/canvas-board.css` with `controllers/canvas/canvas.js`, the board hidden until they arrive, and Debug's, `styles/pages/debug.css` with `controllers/debug-page.js`). Plain-text copies decode `&copy;` and the like with `utils/html-entities.js`, not the `entities` package (23 KB).

## The browser tests

The production browser suite serves exact deployment headers, exercises offline shell/Canvas, storage failures, two tabs, sharing, archives, PDFs, list admission, focus, zoom and automated WCAG checks. Live Google/AI/OCR, native share, real mobile devices and screen readers need separate checks.

## Freezes

Test speed with a real-sized collection: about 1,150 cards with 80 MB of pictures pasted in their text. A handful of small cards hides every one of these.

- A pasted picture is megabytes of letters in `note.body`. Don't run a regex over a whole body on a path that runs often: look for a plain word first (`includes`), remember the answer by note (a `WeakMap`: a changed note is a new object), or set the pixels aside while you work (`utils/held-pictures.js`, used by `markdownToCardHTML`).
- A `Map` keyed by a body keeps that body in memory. See editor.md, "Photos in a card".
- **Memory:** a phone closes a tab that takes too much ("Aw, Snap!"), and then nothing is logged. To find it, open the built app with that collection in a Chromium given a phone's limit (`--js-flags=--max-old-space-size=512`) and watch the tab's process. Dec 2026: the app alone took under 170 MB, 1,150 cards of words 195, with photos about 600, with old whole histories 2,400.
- Don't hold a card's photos twice: read cards a few at a time (`db.js: allNotes`), hash and send them one by one (`volume-digest.js`, `volumes.js: volumeBlob`), and keep no JSON of a heavy card.
- Work over every card goes in slices (`utils/breathe.js`), or in a worker.
- In Debug's log, a freeze's "line" is the letter's place in the built file, so build the same commit and look there. The name beside it is only what started the work.

`tests/freezes.test.js` guards what can be tested without a clock.

## How files may depend on each other

`tests/architecture.test.js` fails when a model imports a view or a service, a view imports a controller, or files import each other in a loop. To undo a loop, put what the two share in a file of its own, or have the higher file hand the lower one what it needs in its `init…()`.

## Longer documents

`docs/audit-and-refactoring-plan.md` records the inspected baseline; `docs/refactoring-validation.md` records implementation and release limits.
