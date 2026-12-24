# Child cards

Notes that sit on a card, one level deep.

## Child cards

- Child cards (notes on a card, one level deep): a card with `parentId` (and `childOrder`, its place, and `placedAt`, when either last changed) sits on that card.
- A sync, import or restore keeps the place set last, whichever copy wins the rest (`child-cards.js: keepPlace`, in `merge.js` and `restore.js`, tested), so a newer copy from a device that never saw the move can't take a note off its card.
- It stays out of Cards with nothing typed, the side panel, On this day, Surprise Me and the Same Space map (`private-cards.js: shownCards`, `child-cards.js: withoutChildren`; the map's `onMap`), and a search finds it with "⤷ X" under it, a tap opening X (`card.js: tileEl`, `.tile__on`, `data-open-parent` in `controllers/thread.js`).
- A child whose card is gone shows as its own card. The rules (`canMoveInto`: a note can't hold notes; a card with notes can't go in, "This card has notes. Move them out first."), ordering and copies are `models/child-cards.js` (tested), used by the app and `api-ops.js` (`move` op; `create` with `parentId`).
- The reader's Cards tab (`#pane-cards`, `views/reader/child-cards.js` with its CSS, `controllers/reader/child-cards.js`): a Quick Note box on top, rich text like Home's (`views/editor/rich-box.js`) (Save writes a card on this one, `child-cards.js: writeCardOn`; Focus carries the words to the Notepad as the draft, putting a Home draft aside first, `openEditor(null, { intoCard })`, `composer.js: putOnCard`), its focus button grows the box to fill the tab with the Notepad's toolbar over it (the body editor's `dock`, `.child-compose__dock`, passed through `richBox`'s `editor`), the rest hidden (`setChildFocus`, `.notes-pane--focus`; Escape or the button again goes back), and there its `move-diagonal` button carries the words full screen to the Notepad, still saved on this card; words not saved yet wait for their card to be opened again (`childDrafts` holds an app update off meanwhile); its notes as "#1 name ID ···" (a tap on the ID copies it), dragged by a grip or moved with arrow keys, then Add a card.
- A nested card's tab instead shows Card of (its card, with its place) and Mentioned in (`backlinks`) as chips, and at the very foot a quiet line whose "make it a main card" asks, then takes it out.
- A card's own card or note opens beside it on a computer, in a split (the default) or a new tab as Settings > Display's "Open nested cards in" says (`models/nested-open.js`, kept in `localStorage` `sy-nested-open`; `strip.js: openCardBeside`, a new tab once every pane is taken; from this tab, Details and the search line).
- Move into a card…, Copy into a card… and Take out of its card are in every card's menu (`card-actions.js: cardMenuItems`, `controllers/child-cards.js`). A note is private when its card is (`private-cards.js: isPrivate` reads its card through `readCardsFrom`, set in `state.js`).
- Deleting a card with notes asks: keep them as cards (first) or delete them too (`child-cards.js: askAboutNotes`; picking many cards and deleting them asks the same, `select-cards.js: deleteMany`, `releaseCards`). About this card says "Card #2 on X". A card's Download (.md, .txt) carries its notes under "Cards on this card"

Files: `models/child-cards.js`, `controllers/child-cards.js`, `views/reader/child-cards.js`, `controllers/reader/child-cards.js`

## The rules (`models/child-cards.js`)

Child cards: a card can hold other cards as its notes, one level deep. A child is a whole card of its own (its words, tags, links, Index entries) with `parentId`, the card it sits on, `childOrder`, its place among that card's notes, and `placedAt`, when either last changed (keepPlace). Children stay out of Cards, the side panel, the pins, Same Space and Surprise Me; the search finds them ("Note on Trip to Hawaii") and the reader lists them in its Cards tab.

The rules, in one place (the app and the API both follow them):

- one level only: a card that is a note can't hold notes, and a card that holds notes can't go inside another ("This card has notes. Move them out first.");
- a child whose card is gone (deleted, not synced yet) shows as a card of its own;
- a child is private when its card is (`models/private-cards.js`).

Pure rules, no storage or DOM.
