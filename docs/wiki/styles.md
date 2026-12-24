# Styles, motion and haptics

The look, the tokens, and what keeps motion from costing speed.

## Liquid glass

`styles/base/glass.css`, read last, makes the look: a soft colored world (`--glass-world`) behind see-through panels (`--glass-rgb`, `--glass-a`, a blur, a lit edge `--glass-bevel`). Bars, the side panel, tabs, menus, sheets, the Search pop-up and toasts are blurred glass; cards and settings groups are glass without the blur (a wall of blurs scrolls slowly). Never blur a box whose pickers or menus open inside it as `position: fixed`: the blur holds them in. Styles loaded later (Index, Search) use the same tokens, or `:root` in front to win. `prefers-reduced-transparency` and `prefers-contrast: more` turn it solid. Delete sheets (`.sheet--danger`) stay solid red with white words in both themes, and dark sheets solid ink: glass under them made their words unreadable.

## Icons

Use Lucide for UI icons whenever a suitable icon exists. Reuse the SVG sprite in `index.html` or the existing helpers in `src/views/icons/`. Draw a custom icon only when Lucide has no suitable match.

## Haptics

A buzz under the finger goes through `utils/haptics.js: haptic(kind)`, never `navigator.vibrate` directly: `press` (a held finger lifts a card, a pin or a canvas thing; a pull that syncs), `tap` (a tick, Send to AI going), `success` (a note saved), `warning` (to the Trash). Touch screens only, and off when `localStorage["sy-haptics"]` is `"off"`. The Vibration API works on Android; iPhones and computers stay still. A new moment that deserves one picks the nearest kind rather than a new pattern.

## Colors, motion and loading

- Tokens (colors, spacing, radii, easing) are in `styles/base/tokens.css` and `theme.css`. Dark mode is `:root[data-theme="dark"]`.
- Because `<html>` carries `data-theme`, never match a click with a bare `closest("[data-theme]")`: it matches the page. Scope it with a class.
- Motion helpers are in `utils/motion.js`. Respect `prefers-reduced-motion` (`views/media-queries.js: reduceMotion`).
- Endless motion is held where it can't be seen (`utils/motion.js: holdEndless`): on home, the doorway behind an open card (`controllers/reader/reader.js`), and on every closed page (`controllers/router.js`). Only endless animations are held, and only those are let go again. Running there, it kept a tab busy nearly all the time. The hold waits for the next drawn frame: asked at once, `getAnimations` styled the whole thread.
- Hidden is skipped, not only invisible: closed pages and the closed reader are `content-visibility: hidden` (`styles/pages/pages.css`, `styles/reader/reader.css`); theme rows on Cards are `content-visibility: auto`, and a taken-down day box is plain (static, not skipped) so hit tests don't walk hundreds of layers.
- `views/icons/lucide-set.js: initLucideIcons` fills `[data-lucide]` elements only in what was added to the page, never by searching the whole page on each change.
- Fonts are loaded at start (`main.js`, JetBrains Mono; Roboto Mono, for smart table numbers, downloads only when one shows): one arriving later made the browser measure every word on the page again. Long background loops pause for a drawn frame (`requestAnimationFrame` then `setTimeout`), never `scheduler.yield()`, which skips it.
- A setting that only matters on a wide screen takes the class `only-computer` (hidden under 1024px).
