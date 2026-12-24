# Build and tests

The size limits, what loads late, and what the browser tests cover.

## Size limits

The build fails when the first-load script passes **340 KB gzip** or the style passes 72 KB (`scripts/check-budget.js`). It sits close to the limit: anything that is not needed to open the app should be a dynamic `import()` (Surprise Me, the music player, home backgrounds, the link readers behind `services/link-cards/fetch-card.js` and the saved-page reader are loaded this way; so are the Canvas board's styles, `styles/pages/canvas-board.css` with `controllers/canvas/canvas.js`, the board hidden until they arrive, and Debug's, `styles/pages/debug.css` with `controllers/debug-page.js`). Plain-text copies decode `&copy;` and the like with `utils/html-entities.js`, not the `entities` package (23 KB).

## The browser tests

The production browser suite serves exact deployment headers, exercises offline shell/Canvas, storage failures, two tabs, sharing, archives, PDFs, list admission, focus, zoom and automated WCAG checks. Live Google/AI/OCR, native share, real mobile devices and screen readers need separate checks.

## How files may depend on each other

`tests/architecture.test.js` fails when a model imports a view or a service, a view imports a controller, or files import each other in a loop. To undo a loop, put what the two share in a file of its own, or have the higher file hand the lower one what it needs in its `init…()`.

## Longer documents

`docs/design-laws.md` explains the 34 design laws the app follows and what is left to do; `docs/audit-and-refactoring-plan.md` records the inspected baseline; `docs/refactoring-validation.md` records implementation and release limits.
