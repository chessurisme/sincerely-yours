# Links and saving from outside

Links between notes, link cards, the share target and the extension.

## Links between notes

- Links between notes (`[[ID]]`, older ones `[[Title]]`): the `[[` picker writes the card's short ID and the link shows its title, so a rename never breaks it (`note-links.js: linkTarget`).
- `linkView` says what one shows: the card, "Private card" (dark, no way in) while private cards are hidden (`privateModeFrom`: the open card is private, or the search asks), or "Deleted card" (faded, struck, never its old title) when the ID is in `state.deleted` or the Trash. About this card lists every card linking here under Linked From (`backlinks`).
- Crossed out when the linked card is done (`doneAt`), struck (`~~[[x]]~~`) or on a ticked line (`.wikilink--done`, `styles/content/wikilinks.css`); in the editor a capsule, Ctrl + Click (⌘ on a Mac) opens the note in a new tab (`views/editor/wikilinks.js` sends `sy-wikilink-open`, `controllers/note-links.js: openWhileWriting`); in read mode a click opens it (`wikilinkClick`, `followFromReader`: on a computer a card on the open card, or its own card, opens beside it as "Open nested cards in" says, a split by default; any other card in a new tab).
- `models/note-links.js: linkedNote` looks notes up in an index made once per `state.notes`; the `[[` picker's list is worked out once per `state.notes` (`note-links.js: linkableNotes`) and placed only when it opens or its rows change

Files: `views/editor/wikilinks.js`, `controllers/note-links.js`, `models/note-links.js`

## Link cards

Link cards (a lone link becomes a card)

Files: `controllers/link-cards.js`, `services/link-cards/`

## Why a link was saved

Why a link was saved: after a new link or post is saved (Quick Note, the Notepad, a share once "Good find!" closes) the toast asks "Why this one?" with Say why; leaving it alone skips. The answer is a child card titled "Why I saved this" (`models/save-why.js: whyOf`, tested)

Files: `controllers/save-why.js` (loaded on such a save), `models/save-why.js`, `controllers/kept.js`

## Share target

Share target and the extension's sends

Files: `controllers/share-target.js`, `api/share-target.js`, `src/sw.js`

## Instagram carousels

Instagram carousel imports keep native GIF/video files (`extension/sites.js`, `extension/send.js`). Saving an older poster-only post again upgrades its media in place (`controllers/share-target.js`), keeping the card's notes.
