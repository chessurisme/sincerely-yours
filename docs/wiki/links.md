# Links and saving from outside

Links between notes, link cards, the share target and the extension.

## Links between notes

- Links between notes (`[[ID]]`, older ones `[[Title]]`): the `[[` picker writes the card's short ID and the link shows its name, so a rename never breaks it (`note-links.js: linkTarget`).
- The name (`note-links.js: linkName`) is the card's title, else the start of its first line, else its first file's name: a card made straight from a file has no title. The ID shows only when there is none of these. A title or file name is never cut: a long one goes on to the next line (`styles/content/wikilinks.css`). A `[[link]]` inside that first line shows as its card's name, and a private one still says only "Private card".
- `linkView` says what one shows: the card, "Private card" (dark, no way in) while private cards are hidden (`privateModeFrom`: the open card is private, or the search asks), or "Deleted card" (faded, struck, never its old title) when the ID is in `state.deleted` or the Trash. About this card lists every card linking here under Linked From (`backlinks`).
- Crossed out when the linked card is done (`doneAt`), struck (`~~[[x]]~~`) or on a ticked line (`.wikilink--done`, `styles/content/wikilinks.css`); in the editor a capsule, Ctrl + Click (⌘ on a Mac) opens the note in a new tab (`views/editor/wikilinks.js` sends `sy-wikilink-open`, `controllers/note-links.js: openWhileWriting`); in read mode a click opens it (`wikilinkClick`, `followFromReader`: on a computer a card on the open card, or its own card, opens beside it as "Open nested cards in" says, a split by default; any other card in a new tab).
- `models/note-links.js: linkedNote` looks notes up (by id, title, or the first letters of the ID) in an index made once per `state.notes`, and `linkTargets` remembers the links in each card's text; the `[[` picker's list is worked out once per `state.notes` (`note-links.js: linkableNotes`) and placed only when it opens or its rows change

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

## What reads each kind of link (`services/link-cards/fetch-card.js`)

Link cards. A note whose whole body is one link becomes a card for what's behind it:

- Wikipedia: the article — text, every picture with its caption, and the description (CC BY-SA, credited). (`wikipedia.js`)
- YouTube: the video — title, channel, thumbnail, length (from its page, `video-length.js`); it plays in the reader. (`youtube.js`)
- GitHub and Bitbucket: the repository — its README, stars, forks, language, licence. (`repos.js`)
- Any other page: read by Firecrawl (`firecrawl.js`) when the link is new enough and credits allow: the article or page, a summary, tags, cover, author and date. Otherwise, for free: the article on it (Defuddle, or Readability), or for a page that isn't an article, its title, description and picture. Medium answers 403 to servers, so its stories come by way of Freedium, or the writer's feed; Freedium is asked by the story's ID (`medium.com/p/<id>`), since it doesn't know a publication's own address such as uxdesign.cc; a feed with only the start of a story is the last resort. `models/medium-mend.js` (tested) puts back Medium's own picture addresses and takes HTML out of captions and "| by … | Medium" out of titles; cards saved before that are mended once on each device (`controllers/link-cards.js: mendMediumCards`). A title that is only the site's stock line ("Pinterest", "Discover…") counts as none, and the AI writes one from what the card shows (`models/stock-titles.js`). (`web.js`, `medium.js`; the HTML to Markdown they share is `article-html.js`)
- And the kinds in their own files: music, fonts, books, films, pictures, PDFs, videos, AI chats, Reddit threads and Substack Notes.

Wikipedia, YouTube and GitHub are asked straight from the browser (they allow it); other pages go through /api/article, since sites don't let a browser read them from another origin. Everything is kept in the note, so the card works offline and syncs like any other note.

## Kinds read from a page's own data (`services/link-cards/structured-readers.js`)

More kinds of card a page can say it is in its schema.org JSON-LD, read for free like recipes and products (`structured.js`): an event, a place, a home for sale or rent, a podcast episode, an app, a game, a course and a job post; and a research paper, from its citation tags. Each reader returns { title, description, image, details } or null when the page doesn't say enough to be that card; the details are kept on the card under the type's own name (article.event, article.place…).

KINDS is the table `web.js` walks: the first row whose JSON-LD types are on the page, and whose reader is satisfied, is the card. No DOM here, so the readers are tested with saved page data (tests/kinds.test.js). Loaded only when a page is read (`web.js`), so it isn't part of the app's first load; what a card shows of its details is in `structured-kinds.js`.
