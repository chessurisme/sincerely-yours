# Private cards

Cards kept out of sight until searched for.

## Private cards

- Private cards, like mymind's: a card tagged `private`, `nsfw` or `hidden` is left out of Cards, every search, the side panel, pins, Surprise Me, Same Space and On this day (`models/private-cards.js: withoutPrivate`, used by `search.js: searchNotes`/`notesMatching`), until the search names one of those words, its tag or `is:private` (`asksForPrivate`, tested).
- Taking the tag off brings the card back.
- Found, it is black like an incognito window with a `private` chip (hat-glasses icon): on its card (`card.js: fillCard`), in the reader (`views/reader/tags.js: fillTags`, so adding or removing the tag turns it at once) and in the Notepad (`composer.js: openEditor`), all through `views/private-chip.js` and the `.incognito` tokens in `styles/components/private.css`.
- In the search box, `private`, `nsfw`, `hidden`, `#private` or `is:private` become a `private` chip (`controllers/search.js: PRIVATE_RE`, `views/thread/search.js: setSearchPrivate`, searched as `is:private`), and a search with it or a private tag turns Cards black (`#app.search-incognito`).
- The three tags are reserved: the AI is told never to write them and they are taken out of its tags (`withoutPrivateTags`, in `api/summarize.js` and `services/link-cards/summarize.js`); the MCP server's instructions and tag fields say to add them only when the person asks

Files: `models/private-cards.js`, `models/search.js`, `views/private-chip.js`, `styles/components/private.css`
