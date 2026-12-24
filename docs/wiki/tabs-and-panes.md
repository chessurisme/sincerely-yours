# Tabs and panes

A computer only: tabs, up to 8 panes side by side, and how the page sits beside the panel.

## Tabs and panes

- Tabs and panes (a computer only), like a notebook app: up to 8 panes side by side in equal columns (`MAX_PANES`), each with its own row of tabs (12 at most). A tab holds a route (Home, Cards, an Index, a canvas, a card, or the Settings pages: they share one tab of their own, `models/tabs.js: isSettingsPath`, `followRoute`).
- Back and Forward lead the first row (chevrons; Alt+Left and Alt+Right anywhere but a text box; each off when the Navigation API says there is nowhere to go; `controllers/history-nav.js`, drawn by `strip.js: historyEls`). One pane is in focus: its tab is the route, and `#app` and `#reader` are placed over its column (`--pane-n`, `--pane-i`, `--col-w`).
- The others are copies of what the pane last showed, at the same scroll, left there when the one live reader, picture viewer, Cards or Index moves away (`views/pane-copies.js`, `pane-workspace.js: copyWorkspace`, for Cards and for each Index; a click on one only puts its pane in focus; the pane coming into focus keeps its copy on top until the reader's pictures can be drawn, `holdPane`, `releaseHeld`, and `router.js: renderNow` draws the route in the same frame as the tabs), or, never opened yet, records drawn to read (`views/panes.js`, `views/pane-card.js`: a card's face and words, its date and title placed and sized exactly as the reader places them, so focus moves nothing; a Settings page is a copy of the page itself, at its scroll, `pane-workspace.js: settingsPreview`; another place only one pane can show says so), redrawn only when their card changes; a click puts one in focus (`strip.js: focusPane`, which sets `panes-focusing` so the reader takes over without its slide).
- Routes change only the pane in focus.
- A tab's right-click (`views/components/pop-menu.js`): Pin (a pinned tab is only its icon, kept at the row's start, safe from Close others), Mute (the music player is silent while that tab is in front: `music:mute`, `music-player.js: mute`), Refresh, Add to group (like Edge: a named, colored chip before its tabs, `tabs.groups`; a tab dropped on the middle of another makes a group or joins its, `groupWith`; a tab dropped inside a group joins it and one dragged out leaves it, `moveTab`; a group's tabs always sit together, `gather`; a click on the chip folds its tabs to the chip with a count, `toggleCollapse`, `collapseAll`; a right-click opens its panel, `views/group-editor.js`: name, color dots, New tab in group, Fold, Ungroup, Move group to new pane, Close group; dragging the chip carries the whole group along its row, into another pane or to a pane of its own, `moveGroup`, `splitGroupTo`), Split right, Duplicate, Close, Close others, Close tabs to the right, Close this pane.
- Ctrl/Cmd+click opens a new tab, middle click closes.
- Dragging a tab (`controllers/tab-drag.js`, pointer events, not the browser's drag): a tilted copy follows the pointer, the row makes room, and over a pane a tinted area shows the drop: its left or right 30% splits it there (`models/tabs.js: splitTo`), its middle moves the tab in; release places the tab immediately, Escape restores its original spot.
- Every size is read once, when the drag begins.
- Each pane has a share of the room (`w`; `paneSpans` gives fractions, set as `--live-x`/`--live-f` and `--pane-x`/`--pane-f`): a split takes half its pane, a closed pane gives its share to its left neighbor, and the line between two panes (`.pane-gap`, a separator; at rest only the panes' own 1px inset lines show, a 2px line shows on pointing or dragging; z-index 26, just over the reader) drags: it follows the pointer and the panes take the new widths on release (`resizeAt`, 200px at least each), arrow keys move it, a double-click or Home makes them equal (`evenPanes`).
- A pane narrower than 900px sets `.panes-narrow`: the reader panel opens over the card through Details. Cards fit columns to their measured width, up to the Display setting. Kept in `localStorage` (an old single row reads as one pane)

Files: `models/tabs.js` (tested), `views/strip.js`, `views/panes.js`, `controllers/strip.js`

## Room beside the panel

- On a computer `#app` is `position: fixed` inside the room the panel and tabs leave (`--side-w`, `--strip-h`) with `contain: layout`, so every fixed thing inside it (pages, editor, views) is placed there. `#reader`, outside `#app`, is moved there too. `views/focus.js: trapFocus` leaves `[data-beside]` (the panel and tabs) in reach while a card is open.
- It never makes `#app` inert (that restyled every element in it on each open and close): `aria-modal` keeps screen readers in the card and a `focusin` guard brings stray focus back. Folding is instant: a sliding width would lay the cards out again on every frame.

## The installed app's title bar

- The manifest asks for `window-controls-overlay` (`vite.config.js: display_override`), so in Chrome or Edge, once installed, the window's title bar can be the app's: the tabs and the panel's head move up into it, `env(titlebar-area-*)` keeps the window's buttons clear, and empty parts drag the window (`app-region`).
- Only in `@media (display-mode: window-controls-overlay)` (`styles/home/side.css`); a browser tab never changes. The person turns it on and off with the small arrow in the title bar.
