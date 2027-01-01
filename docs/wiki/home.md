# Home and the side panel

The doorway, its Quick Note and pins, and the panel at the left.

## Home

- Home (`#/`, the doorway) shows a phrase, Quick Note, pinned Indexes and cards, the menu at top left, and the background preview eye. Quick Note and the pins share a column up to 760px wide.
- Cards, Index and Search sit at the foot of the composer with Surprise Me when the library has at least 50 cards (until then "Surprise Me: 12 of 50 cards" on the same row, `views/pins.js: paintToGo`).
- With words in Quick Note, its Search looks for them in Cards, in a new tab on a computer (`models/door.js: quickNoteQuery`, tested), and Quick Note is empty again after (`controllers/door.js: emptyAfterSearch`): a plain line goes, while a note (several lines, marks, a title, or longer than a search holds) moves to Drafts so a slip on Search never loses it. It stays only when Drafts can't take it (files, or full) or the Notepad has it open; with no words it opens the Search pop-up.

Files: `views/door.js`, `controllers/door.js`, `models/door.js`, `styles/home/door.css`

## Quick Note

- Home's box writes to the current local draft: a textarea at first, then rich text (the body editor, `views/editor/rich-box.js: richBox`, shared with the reader's Cards tab; `views/door.js: useRichQuickNote`) once its code comes in on the first point, focus or idle moment (it then takes the saved draft if that came in later, `door.js: useRichQuickNote`, and is `aria-readonly` while a Notepad in another tab holds the draft, `body-editor.js: setEditable`).
- The focus button opens it in Notepad, as does typing beyond the textarea's maximum height. The square-plus saves the draft via the same note command as Notepad.

## Doorway words

The initial phrase is “Sincerely Yours” until the background decodes (1.5 s at most), then a random phrase for the time of day: a new one each open and after 10 minutes away, never the last one shown or the placeholder.

## Home's picture

`.door__bg` sits just after `.door`, under it and outside its scroll, so it stays put while Home scrolls. `.door` has `overflow-anchor: none`: words wrapping again when a pane changes width made the browser move Home's scroll. A light picture (`views/door.js: isLightPicture`) sets `.door--light`: black words, no shadow.

## Pinned cards and Indexes

- Pinned cards: up to 100 (`models/board.js: BOARD_SIZE`, also in `api-ops.js`). Home draws up to 12 pinned Indexes and 12 pinned cards as small framed faces with names (`.home-pin`, never `.pin`: the reader uses that); "See all" searches `is:pinned` on Cards.
- Their names are in the side panel too, under the pinned Indexes; the Pinned label folds the group (`pins.js: setSideFold`, kept in `localStorage`).
- Grabbing a pinned Index or card (a held finger on a phone) moves it among its kind: it takes a `pinnedAt` between its new neighbors (`board.js: pinPlaces`, tested; the pins in the way step down a millisecond when the gap runs out; `controllers/pin-order.js`), so Home and the Index list follow.
- Pinned Indexes lead Home's row (`pins.js: indexPinEl`, a list icon and "N cards", `cardsUnder`). Redrawn only when a pinned card or Index changes

Files: `views/pins.js`, `controllers/side.js`, `styles/home/side.css`

## The side panel

- The side panel: Search (`#side-search`) and close/fold (`#side-close`) in `.side__head` beside the app name, then New Card (`#tab-notepad`, changes to Continue with a glow while a draft waits), Home, Cards, Index, and last Canvas, or Orbit's chat while Orbit is on, then one scroll (`.side__scroll`) of the pinned cards and every card, latest first, each row led by a small gray icon of its kind (`side-cards.js: cardRow`, `.side__kind`, `typeIcon`), under Today, Yesterday, Previous 7 days, Previous 30 days and months (`views/side-cards.js: groupOf`, by `activityAt`), then profile and Settings.
- Search opens a centered pop-up (`controllers/palette.js`, `views/palette.js`, loaded on the first tap with its CSS: the cursor is in it at once; All, Cards, Indexes and Actions; Recents, arrows, Enter, Tab to search in Cards). The list draws 60 rows and 60 more as it nears its end, only while the panel shows (`sideShown`) and the notes changed.
- On a computer (from 1024px, or 700px in a window with a mouse: `styles.md`) it stays at the left and folds away (kept in `localStorage`); on a phone it is a drawer opened by any `[data-side-open]` button, closed by a move to another place (`router.js: drawnPath`), a tap outside, Escape or a push to the left (below)

Files: `views/side.js`, `views/side-cards.js`, `controllers/side.js`, `styles/home/side.css`

## The panel's width

- On a computer the line at the panel's right edge drags (`#side-gap`, a pane's line in looks, `.pane-gap`): 200 to 480px, and never over 40% of the window, so a small window narrows the panel and a bigger one gives the width back. The arrow keys move it 16px; a double-click or Home brings back 260px. Kept in `localStorage` (`sy-side-width`), on this device only.
- Only the panel follows the drag (`--side-live`); the page takes the new width (`--side-width`, which `--side-w` reads) on release, since every step would lay the cards out again.
- Ask `views/side.js: sideWidth` for the width in code (`strip.js: roomLeft` does), never 260.

Files: `views/side.js`, `controllers/side-resize.js`, `styles/home/side.css`

## A phone's tabs

Wherever the computer's layout is off, the places are four tabs at the foot, as in Claude's app (Kyle, Dec 26, 2026): Home, Cards, Index, and Canvas or, while Orbit is on, its chat (`views/side.js: markOrbit`) (`#tabbar`, icons with a name for screen readers, the one you're on in a pill). They left the drawer, which keeps the cards, Search, Settings and New Card. A computer keeps them in the side panel.

- The tabs sit in `#app`, over the views and under everything that covers them (Settings, the Notepad, a card), so nothing is laid out again as a card opens. Index is itself a page over the view: `.tabbar--over` lifts the tabs over it.
- `views/side.js: markSide` lights them. Covered, they are `inert`, and keep what they lit.
- `--tabbar-h` (60px on a phone, 0 on a computer) is the room they take: Home, Cards, Canvas, the Index pages and the toasts read it. A canvas in full screen has none.
- With the keyboard up they go (`controllers/side.js: watchKeyboard`), or they would ride on top of it. It is told by the window's height, since the back gesture shuts the keyboard and leaves the cursor.
- The Index list has the menu button at its top left there, as the other three have, not a back arrow.

Files: `views/side.js`, `controllers/side.js`, `styles/home/side.css`

## The phone's drawer

Wherever the computer's layout is off (`styles.md`). Its look and motion copy a video Kyle sent (Dec 24, 2026), measured frame by frame; keep these numbers together.

- Four things move as one, from shut (0) to open (1): the drawer slides in from the left to 81% of the width; the page (`#app`) shrinks around its middle to 93%; its corners round to 24px in the first third of the way; the dim over it goes to 20% black (30% in dark mode). The page's own color, darker, shows around it.
- A tap takes 180ms: `--ease-out` on the way in, a softer curve on the way out (`--drawer-t`). With reduced motion it is instant.
- A finger pushing left on the drawer or the dimmed page drags all four with it (`controllers/side-drag.js`, `views/side.js: placeDrawer`); let go, a quick push decides, else the half it is in. Up and down still scrolls, and a pin held and lifted is moved instead. A mouse doesn't drag it.
- `side-moving` on `<html>` lasts from the first step until the motion itself has finished (never a timer: on a slow phone that ended first and the page blinked out). Only then is `#app` a fixed, clipped, scaled box: at rest it would hold every `position: fixed` thing inside it. What lives outside `#app` (the reader, the music player) doesn't shrink.
- The drawer is solid, not glass: a blur over a moving page drops frames.
- The panel's own buttons, placed differently by CSS alone (the places are hidden: they are the tabs above): Settings, Search and New Card (orange while a draft waits) float at the foot, with the list fading out above them. The person's picture is left out (Kyle, Dec 24, 2026): Settings leads to the profile. The close button shows only when a keyboard reaches it.

Files: `views/side.js`, `controllers/side-drag.js`, `styles/home/side.css`

## Search box

- There is one `<input id="search">` in `.topbar`. On Cards the row heads the cards and sticks at the top (`styles/home/door.css`), with the menu button at its start and New Card (a plus) at its end on a phone (`#btn-new`). On Home it is hidden.
- The doorway's Search shortcut (`#door-search`) and the panel's Search both open the Search pop-up (`controllers/palette.js: openPalette`); its Tab or "Search in Cards" calls `router.js: openCardsSearch`, which shows Cards within the tap so the cursor (and a phone's keyboard) can go in. `syncDoor()` moves the row between Cards and the shared header; it reads no sizes.
- A search is Cards' own: `showSearch` goes to `#/cards`, and its history steps live there.

## A new note's title

Saved with no title, a note takes its first H1 as the title (`models/note-title.js: titleFromHeading`, tested; used by `composer.js: persistNewNote` and the API's `create` op); an opening H1 leaves the words. With no H1 the first line stands in wherever a name shows (`on-this-day.js: shortName`), and Rename writes a shorter one over it.

## A quote with no name

- A new note that is only a quote (`utils/markdown.js: parseQuoteNote`) with no `— who` line: `composer.js: persistNewNote` loads `controllers/quote-author.js`, which asks the AI who said it (`summarize.js: quoteAuthor`, `api/summarize.js` type `quote`, a name only when the AI is sure) and adds `— Name` under it unless the words changed meanwhile.
- Signed in and past the age check only (`picturesMayGo`), never a locked card.

## Bring back on a day

- Bring back on…: a card's menu (More) sets a day on the card, `backOn` ("2026-12-26", a local day; checked by `note-schema.js`). From that day it waits on Home under "Back for you" (`#come-back`, over the pins, `views/pins.js: renderBack`; redrawn on coming back on a new day) until Put away takes the day off; no notification.
- The sheet and Undo load on first use; the date picker's `future` mode picks the day (`datepicker.js`). Copies and shared Indexes leave it out

Files: `models/come-back.js` (tested), `controllers/come-back.js`, `views/pins.js`

## Quick settings

Quick settings: any avatar (`[data-open-profile]`) opens a small menu (name, Profile, Settings, Theme ▸, Display, Usage, Security & Data, Trash, Extensions, About, Log out when signed in), `views/components/pop-menu.js` with `icon` rows and a `head` line

Files: `controllers/quick-settings.js`
