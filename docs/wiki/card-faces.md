# Card faces

What each kind of card looks like, and where its face is drawn.

## How a card is built

`views/cards/card.js: tileEl(note)` builds every card; `fillFace` picks the face by kind. One file per face in `views/cards/`, one CSS file per face in `styles/cards/`.

## A card's kind

A card's kind is `cardType(n)` in `models/note.js` (link cards: `noteType` in `models/card-types.js`). Labels, icons and `type:` aliases are in `models/card-types.js`; plurals in `views/thread/search-suggest.js`.

## Article

(`article-card.js`, `styles/cards/article.css`): the cover at its own shape, the title panel under it.

## Wikipedia

Wikipedia is its own kind (`type:wikipedia`), worked out from `article.kind === "wikipedia"`; the stored `article.type` stays `"article"` so old backups still read. No line under its title.

## TED

TED is its own kind (`type:ted`, a `tv` icon; `type:video` finds it too): a talk's link (`link-kinds.js: TED_RE`, `go.ted.com` short links as well) is read from TED's oEmbed (`files.js: fetchTed`) and plays from `embed.ted.com`. Its `article.kind` stays `"video"` so older copies of the app show a video. A TED page that is no talk is read as a webpage.

## HTML from outside

(card and reader markdown, comments, quotes, the dictionary) is cleaned by `utils/purify.js: purify`, never `DOMPurify.sanitize` directly: it also drops every form part (a password box could send to another site), keeping only a checklist's tick box (`isFormPart`, tested). Styles go as well, since they reach past the card and could hide or cover the app: `<style>`, `style=""` and every class but the ones the Markdown itself writes before the cleaning (`ownClasses`, tested). A new class of that kind is added to `OWN_CLASS`; what is drawn after the cleaning (callouts, tables, picture widths) is not touched by it.

## A link being read

While a link card is fetched (`models/link-fetches.js: articleInFlight`) its card, and its row in a reader's Cards tab, wear the turning rainbow ring and take no taps (`.tile[data-fetching]`, `.child-cards__row[data-fetching]`; `link-cards.js: markFetching`). A card written in the Cards tab is read the same way.

## README badges

A paragraph of only badge pictures (shields and the like) is one wrapping row (`utils/markdown.js: isBadgeRow`, `.badge-row` in `styles/content/blocks.css`).

## Pictures on cards

- Pictures on cards go through `views/cards/media.js: imageEl`. A big picture kept in the note's text (a data: link) is shown from a 1000 px copy, made once while idle and kept in Cache Storage (`services/card-thumbs.js`; the making is `card-thumbs-make.js`, loaded late), using `card-thumbs-v2`.
- Image attachments on cards, carousel covers and social cards use it too, keyed by file id and byte size. The copy's size is in its name, so the card has its shape before it loads. The reader shows the original, and a download saves it as a PNG (see Downloading a picture in the picture viewer page). Animation is never flattened.
- While a card picture loads its card wears a turning rainbow ring; one that fails shows Retry (`data-pic` set in `card-thumbs.js`, which also puts `pic-failed` on its holder: never a bare `:has()` rule, checked against every element; the button is `views/cards/pic-retry.js`, loaded on the first failure; `styles/cards/image.css`).
- `controllers/resources.js` lets go of picture copies only when no card, parked ones included (`virtual.js: allTiles`), still shows them.

## Long pictures

- `models/picture-shape.js: longShape` (tested) is the one limit: past 9:16 a picture is `tall`, past 16:9 `wide`, set as `data-long` by `views/long-picture.js`. On a card it is cut there and fades out where it goes on (`styles/cards/image.css`).
- In the reader a picture inside the limit shows whole in the very middle with nothing to scroll (`--media-gap`, `--screen-fit` in `styles/reader/reader.css`); a tall one takes the column's width and scrolls down, a wide one scrolls sideways in a 16:9 window (`styles/reader/long-pictures.css`, loaded with the reader).

## Image imports

- `config/images.js` defines separate card, note, Canvas and API sharing budgets. `utils/image-compress.js` loads the encoder late (`image-encode.js`; the drawing and encoding are `image-shrink.js`, run in `image-encode-worker.js` on an OffscreenCanvas, on the page where there is none); headers in `image-info.js` avoid decoding at full size and detect animation first.
- Static Canvas pastes resize/compress until their data URL fits the model's 3 MiB character limit. PNG stays lossless when it fits; oversized photos use high-quality WebP, preserving transparency. Animation that exceeds the limit reports it instead of becoming a still.

## Posts

(`type:post`, a Substack Note or a social post; `substack-note-card.js`, `styles/cards/substack-note.css`): words cut at ten lines (six beside pictures), at most four pictures (4:3 when two or more), the card cut at 5:3 (`styles/home/thread.css`), and never grown to fill a gap (`masonry.js: RIGID`).

## Carousels

Carousels span two columns where there is room. The next slides peek beside the cover; slide controls are in the reader (`views/cards/carousel.js`). Slides with `kind: "video"` keep their native motion; GIFs remain image files. Same Space's Only images excludes carousel cards, including old cached results.

## Masonry heights

Each tile's own height is kept when measured (`masonry.js: measured`); the gap-filling pass once every card is in (`scheduleLayout({ measured: true })`) reuses them instead of reading every card again. Anything else measures fresh.

## Files the app can't show

- (a ZIP, a document, an app): `views/attachments.js: fileCard`, a page icon in its family's color (`models/attachments.js: fileKind`, tested; colors by `data-family` in `styles/components/attachments.css`), the name, "ZIP archive · 46 MB" and a chevron. On an old canvas's box a card of only files shows its first file large (`views/canvas/box-face.js: fileFace`).
- The file viewer opens beside the side panel on a computer (`styles/components/file-viewer.css`). Details shows "Files" instead of words for a card with no words; `wordCount` skips file names.

## Saved web pages

An `.html` file on a card is kept and downloaded byte for byte. The file viewer shows a safe preview, with its code a tap away; anyone who wants the whole page working downloads it and opens it in a browser.

- `utils/safe-page.js: safePage` makes the copy to show: no scripts, frames or refreshes, no links (a `#jump` would open the app itself in the frame), and a CSP that blocks the web (only pictures and fonts kept inside the file show).
- `views/html-preview.js` (loaded on first use, with its CSS) puts it in a frame with an empty `sandbox`. **Never give that frame `allow-scripts` or `allow-same-origin`:** the page could come from anyone, and the app's notes and Google sign-in are on this address.
- A page that is empty until its code runs (many React pages) shows its code and says why. So does one over 8 MB, with no note.
- `tests/e2e/saved-html.spec.js` checks all of it.

## App

(`isAppCard`, an app with an icon; `fact-card.js: appCardEl`, `styles/cards/kinds.css`): the icon large on a card of its own, a teal strip on top and a slot like a hang tag's, the name under the card; rigid in the masonry.

## Adding a kind

Adding a kind: `TYPE_LABEL` and `PATHS` in `card-types.js`, a branch in `fillFace`, the class in the `classList.remove(...)` list there, a plural if it needs one.

## Why cards show a small copy (`services/card-thumbs.js`)

Small copies of the big pictures kept inside cards' own text.

A pasted or added picture is kept in the note as a data: link, up to 2560 px (and an older one can be larger, several MB). A card shows it a few hundred px wide, but the browser still unpacked the whole picture to draw it: with a hundred and more of them that was gigabytes to unpack while scrolling, and seconds of drawing. So a card shows a copy WIDTH px wide, made once while the browser is idle and kept in the Cache Storage for the next visits. The reader still shows the picture itself.

Until its copy is made, a card shows the picture as it is. A GIF keeps moving and an SVG stays sharp: they're always shown as they are.
