# Menus and deleting

The card menu, the phone sheet, and deleting with Undo.

## A card's menus

- A card's menus: one list, `controllers/card-actions.js: cardMenuItems` (only what is done most is in the first list, Hick's law: Edit, Pin, Add to Index, Share ▸ share or a 24-hour link, More ▸ with all the rest, Delete; a new action goes in More, as Ask Orbit did (only when Orbit is on, under its own name); a letter in More works from the first list too).
- The "…" or right-click on a card in the side panel, and a mouse's right-click on a card anywhere (`controllers/card-menu.js: openCardMenu`), show it as the small menu with a key letter per row (`plainItems` drops the icons; Open in ▸ New tab / Split right on a computer).
- A finger's long press opens the phone's menu sheet; on a larger touch screen it lifts the card (`controllers/lift-menu.js: held`, which tells a finger from a mouse by the last `pointerType`) and draws the same list under it, quiet icons at the end, Share and More opening in place with a way back.
- All run the same actions (`runCardAction`), Rename (in the row itself in the panel, in a sheet from the cards; `setTitle` sends `sy-card-renamed` first, so the reader and its Cards tab show the name at once) and Copy ID (`note-links.js: shortId`) among them. The small menu is `views/components/pop-menu.js` (arrows, Enter, a row's letter, Escape)

Files: `controllers/card-actions.js`, `controllers/card-menu.js`, `views/components/pop-menu.js`, `styles/components/pop-menu.css`

## The phone's menu sheet

- The phone's menu sheet: on a phone every menu opened with `openPopMenu`, and a Canvas thing's More or long press (`canvas/toolbar.js: openElementSheet`), is a sheet from the bottom: a grab bar (up makes it taller, down closes it), its name and an X, a row of icons, then all the rows in groups.
- An item says where it goes: `quick` (its short name among the icons), `spread` (a ▸ row's rows shown straight away, as More's are), `svg` (a drawing that is not in the sprite); a menu with bare rows on a computer gives its icons and passes through `card-actions.js: plainItems`, which keeps them on a phone.
- A phone is `views/media-queries.js: phone`: a small screen and a finger, so a computer's narrow window or split pane never counts. A finger's long press on a card opens it too, as do a table's row, column and cell menus in the Notepad (`table-controls.js: openSheet`) and Paste on an empty spot of the Canvas; a ▸ row's `search` puts a search box over a long list.
- Loaded on first use with its CSS

Files: `views/components/menu-sheet.js`, `models/menu-sheet.js` (tested), `views/components/pop-menu.js`, `styles/components/menu-sheet.css`

## Deleting a card

Deleting a card: at once, with Undo in the toast (`note-actions.js: trashWithUndo`, used by one card and many; `sheet.js: toast(msg, ms, { label, onClick })` is a toast with a button, 9 s and held while pointed at or focused). Only a card with notes on it asks first, and picking many does; Undo puts kept notes back on their card (`child-cards.js: putBack`)

Files: `controllers/note-actions.js`, `controllers/select-cards.js`, `views/components/sheet.js`
