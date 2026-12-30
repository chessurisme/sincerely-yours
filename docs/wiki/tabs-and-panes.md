# Tabs and panes

A computer only (a window down to 700px wide, `styles.md`): tabs, up to 8 panes side by side, and how the page sits beside the panel.

## Tabs and panes

- Tabs and panes (a computer only), like a notebook app: up to 8 panes side by side in equal columns (`MAX_PANES`), each with its own row of tabs (12 at most). A tab holds a route (Home, Cards, an Index, Same Orbit, a canvas, a card, or the Settings pages: they share one tab of their own, `models/tabs.js: isSettingsPath`, `followRoute`).
- Back and Forward lead the first row (chevrons; Alt+Left and Alt+Right anywhere but a text box; each off when the Navigation API says there is nowhere to go; `controllers/history-nav.js`, drawn by `strip.js: historyEls`). One pane is in focus: its tab is the route, and `#app` and `#reader` are placed over its column (`--pane-n`, `--pane-i`, `--col-w`).
- The others are copies of what the pane last showed, at the same scroll, left there when the one live reader, picture viewer, Cards or Index moves away (`views/pane-copies.js`, `pane-workspace.js: copyWorkspace`, for Cards and for each Index; a click on one only puts its pane in focus; the pane coming into focus keeps its copy on top until the reader's pictures can be drawn, `holdPane`, `releaseHeld`, and `route.js: renderNow` draws the route in the same frame as the tabs), or, never opened yet, records drawn to read (`views/panes.js`, `views/pane-card.js`: a card's face and words, its date and title placed and sized exactly as the reader places them, so focus moves nothing; a Settings page is a copy of the page itself, at its scroll, `pane-workspace.js: settingsPreview`; another place only one pane can show says so), redrawn only when their card changes; a click puts one in focus (`strip.js: focusPane`, which sets `panes-focusing` so the reader takes over without its slide).
- Routes change only the pane in focus.
- A tab's right-click (`views/components/pop-menu.js`): Pin (a pinned tab is only its icon, kept at the row's start, safe from Close others), Mute (the music player is silent while that tab is in front: `music:mute`, `music-player.js: mute`), Refresh, Add to group (like Edge: a named, colored chip before its tabs, `tabs.groups`; a tab dropped on the middle of another makes a group or joins its, `groupWith`; a tab dropped inside a group joins it and one dragged out leaves it, `moveTab`; a group's tabs always sit together, `gather`; a click on the chip folds its tabs to the chip with a count, `toggleCollapse`, `collapseAll`; a right-click opens its panel, `views/group-editor.js`: name, color dots, New tab in group, Fold, Ungroup, Move group to new pane, Close group; dragging the chip carries the whole group along its row, into another pane or to a pane of its own, `moveGroup`, `splitGroupTo`), Split right, Duplicate, Close, Close others, Close tabs to the right, Close this pane.
- Ctrl/Cmd+click opens a new tab, middle click closes.
- Dragging a tab (`controllers/tab-drag.js`, pointer events, not the browser's drag): a tilted copy follows the pointer, the row makes room, and over a pane a tinted area shows the drop: its left or right 30% splits it there (`models/tabs.js: splitTo`), its middle moves the tab in; release places the tab immediately, Escape restores its original spot.
- Every size is read once, when the drag begins.
- Each pane has a share of the room (`w`; `paneSpans` gives fractions, set as `--live-x`/`--live-f` and `--pane-x`/`--pane-f`): a split takes half its pane, a closed pane gives its share to its left neighbor, and the line between two panes (`.pane-gap`, a separator; at rest only the panes' own 1px inset lines show, a 2px line shows on pointing or dragging; z-index 26, just over the reader) drags: it follows the pointer and the panes take the new widths on release (`resizeAt`, 200px at least each), arrow keys move it, a double-click or Home makes them equal (`evenPanes`).
- A pane narrower than 900px sets `.panes-narrow`: the reader panel opens over the card through Details. Cards fit columns to their measured width, up to the Display setting. Kept in `localStorage` (an old single row reads as one pane)

Files: `models/tabs.js` (tested), `models/open-tabs.js`, `views/strip.js`, `views/panes.js`, `controllers/strip.js`

## The address, the router and the tabs

Each needs the others, so what they share sits below them and nothing imports back up:

- `controllers/route.js` is the address: `parseHash`, `go`, `renderRoute`, `renderNow`. Import these from here. `goBack` (the reader's X, a page's back arrow) leaves for the last place that is neither this one nor the Notepad, and goes Home (or to the page's parent) when there is none: `history.back()` alone did nothing at the app's first place, and after an edit (card, Notepad, card) it showed the same card again.
- `controllers/router.js` is what each route shows. It hands its drawing to `route.js: initRoute`.
- `models/open-tabs.js` holds the tabs open now, so `go` and the Notepad can ask for `focusedTab`.
- `controllers/strip.js` moves the tabs. Its one say in `go` (a card opens beside an open Notepad) is given to `route.js: setDetour`. The Notepad brings a tab forward with the `sy-focus-tab` event.

## Room beside the panel

- On a computer `#app` is `position: fixed` inside the room the panel and tabs leave (`--side-w`, `--strip-h`) with `contain: layout`, so every fixed thing inside it (pages, editor, views) is placed there. `#reader`, outside `#app`, is moved there too. `views/focus.js: trapFocus` leaves `[data-beside]` (the panel and tabs) in reach while a card is open.
- It never makes `#app` inert (that restyled every element in it on each open and close): `aria-modal` keeps screen readers in the card and a `focusin` guard brings stray focus back. Folding is instant: a sliding width would lay the cards out again on every frame.

## The installed app's title bar

- The manifest asks for `window-controls-overlay` (`vite.config.js: display_override`), so in Chrome or Edge, once installed, the window's title bar can be the app's: the tabs and the panel's head move up into it, `env(titlebar-area-*)` keeps the window's buttons clear, and empty parts drag the window (`app-region`).
- Only in `@media (display-mode: window-controls-overlay)` (`styles/home/side.css`); a browser tab never changes. The person turns it on and off with the small arrow in the title bar.

## What a tap, click or drag does (`controllers/strip.js`)

The tabs across the top on a computer, in panes side by side (the rules are `models/tabs.js`; the drawing `views/strip.js` and `views/panes.js`). They follow the route (`controllers/router.js` calls followTabs). A tap brings a tab to the front of its pane and puts that pane in focus; a click on a pane does the same for its tab. × or a middle click closes a tab, + opens a new one, Ctrl or Cmd with a click opens a card or place in a new tab, and a tab can be dragged along its row, into another pane, or to a pane's side to split it (`controllers/tab-drag.js`). A right-click offers Pin, Mute, Refresh, Add to group, Split right, Duplicate and closing; a pinned tab is only its icon and keeps to the start of its row. Tab groups work like Edge's: a tab dropped on another makes one, a click on its chip folds its tabs away or opens them, a right-click opens its panel (name, color, new tab in group, ungroup, move to a new pane, close), and the chip drags the whole group (`controllers/tab-drag.js`). A muted tab silences the music player while it is in front. The line between two panes drags to share the room differently. Kept on this device only.

## Dragging a tab (`controllers/tab-drag.js`)

Dragging a tab, or a tab group by its chip (`controllers/strip.js` hands it the tabs). The tab lifts off its row and follows the pointer, tilted a little, while the row closes up behind it. Over a row of tabs, the tabs make room where it would land; held over the middle of another tab, that tab lights and a drop puts the two in a group (`models/tabs.js: groupWith`). A tab dragged out of its group's tabs leaves the group; one dropped inside a group joins it. A chip carries its whole group, tabs and all. Over a pane, a tinted area shows what a drop does: its left or right side splits the pane there (`models/tabs.js: splitTo`, splitGroupTo), its middle moves the tab or group into that pane. On release it takes its new place; Escape, or a drop on nothing, sends it back. Every size is read once, when the drag begins, so moving the pointer never lays the page out again.
