# Styles, motion and haptics

The look, the tokens, and what keeps motion from costing speed.

## Liquid glass

`styles/base/glass.css`, read last, makes the look: a soft colored world (`--glass-world`) behind see-through panels (`--glass-rgb`, `--glass-a`, a blur, a lit edge `--glass-bevel`). Bars, the side panel, tabs, menus, sheets, the Search pop-up and toasts are blurred glass; cards and settings groups are glass without the blur (a wall of blurs scrolls slowly). Never blur a box whose pickers or menus open inside it as `position: fixed`: the blur holds them in. Styles loaded later (Index, Search) use the same tokens, or `:root` in front to win. `prefers-reduced-transparency` and `prefers-contrast: more` turn it solid. Delete sheets (`.sheet--danger`) stay solid red with white words in both themes, and dark sheets one fixed dark color: glass under them made their words unreadable. The Delete Account page is red the same way.

In dark mode `--ink`, `--black` and `--white` trade places. A thing that is dark (or red) in both themes, or a dim over the page, needs fixed colors, or its words vanish and its dim turns white. `btn--white` and `btn--ghost` are for red and dark sheets; on a plain sheet they turn quiet by themselves (`styles/components/sheet.css`). A sheet's words fold anywhere, so a long link stays inside it.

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
- Two serifs (`styles/base/tokens.css`, files in `fonts.css`). Titles (a saved article's too), quotes and names are Instrument Serif, `--f-serif`: it has one weight, so always ask for 400, or the browser smears a fake bold. Its small letters are low, so `size-adjust` in `fonts.css` makes it bigger everywhere. Long reads and tiny serif text (a saved article's words, headings and quotes, transcripts, lyrics, an AI chat's answers, comment quotes) and file names are Noto Serif, `--f-book`, which has every weight. The Canvas names its serif itself (`views/canvas/render.js: FONT_STACK`), and so do the share page (`api/_share-page.js`), `privacy.html` and the API docs.
- Fonts are loaded at start (`main.js`, JetBrains Mono; Roboto Mono, for smart table numbers, downloads only when one shows): one arriving later made the browser measure every word on the page again. Long background loops pause for a drawn frame (`requestAnimationFrame` then `setTimeout`), never `scheduler.yield()`, which skips it.
- A setting that only matters on a wide screen takes the class `only-computer` (hidden where the computer's layout is off, below).

## The computer's layout and the phone's

The computer's layout (tabs, panes, the panel at the side) shows from 1024px on any screen, and down to 700px in a window worked by a mouse, so a small window on a PC keeps its tabs. A phone on its side or a small tablet is that wide too, but has no mouse and keeps the drawer. JS asks `views/media-queries.js: computer`; CSS writes the same query out, and the phone's side of it, since a media query can't be shared. `tests/layout-switch.test.js` fails when one of them differs. Between 700 and 899px an open card's Details is the drawer at its foot; in a split it covers its pane.

## A toast or a sheet

- **A toast is one short line**, 70 letters at most (`utils/long-message.js: TOAST_MAX`), for something that worked or a small slip. It may have one button (Undo, Sign in).
- **Longer, or it asks for something: a sheet** with `views/components/sheet.js: tell`. A short title, a line or two, one main button that says what it does ("Try again now", not "OK"), and a quiet way out.
- A long message that still reaches `toast()` (an error's own words) turns into a sheet by itself, its first sentence as the title. `tests/toast-length.test.js` stops the app's own words from getting there.
- `tell` waits for an open sheet to close. Never bring one up over what someone is doing: a note that nobody asked for (Same Space opened) stays a toast.

## No pinch zoom

A pinch never zooms the app (Kyle, December 2026): `touch-action` on `<html>` stops a finger's (`styles/base/elements.css`), `controllers/no-zoom.js` a touchpad's. The canvas, the star map and the picture viewer have their own pinch. For eyes that need it bigger there are Text Size in Settings and the browser's own Ctrl with + or the wheel. The page's viewport tag doesn't forbid zoom: a screen reader check (axe) fails on that.
