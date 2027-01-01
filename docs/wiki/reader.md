# The reader

An open card: its panel, tabs, summary, lyrics and PDF text. Its notes are in child-cards.md.

## Reader

- Reader.
- The panel has Details (first, open when a card opens), Lyrics on music, Cards, Same Day, Comment (the old Note tab is hidden: `#tab-notes` stays in the page for its code, a card left on it opens on Cards, and an old note shows at the top of Cards to Turn into a card, `child-cards.js: oldNoteToCard`); its tabs are drawn like the app's tabs, words only (`styles/reader/notes-tabs.css`).
- With room for the panel (900px and up, not a narrow pane) Details also holds the card's date, title, summary, CTA buttons and all the quick buttons in one bar (Contents, Bookmarks, read as text, page numbers, checked last, Edit, More, Same Space; the reader's X is hidden there: Escape or the tab's × closes the card), moved there by `views/reader/content.js: placeReaderHead` (class `reader--details-panel`; a note or article to read (`BIG_TITLE`) also shows its source and title, not the date, over its words, `#reader-doc-head`, copied by `content.js: syncDocHead`; the head shows only the date, source and title, its description, reading time and facts hidden in CSS; the versions list opens from the date's left edge in Details, `.details-top .versions`; there the title is typed into in place, no Edit mode: `content.js: syncTitleEdit` makes it `contenteditable="plaintext-only"`, `controllers/reader/title-edit.js` saves on Enter or leaving through `card-actions.js: setTitle`, Escape puts it back) and put back where they began on a phone or in a narrow pane.
- In that mode the bar at the foot has no height (it only anchors the Contents and Bookmarks lists), the panel is open unless hidden with its X, and a floating chevron at the bottom right (`#reader-notes-reveal`) brings it back.
- Details holds Tags with the card's Feelings under them (each added with a round "+" alone, `.tag__plus`, its name in `aria-label`), then About this card (Added, Edited only when it differs, Length as words and reading time, or only the playing time for music, recordings and videos (see A video's length), and none for pictures, `metadata.js: lengthRow`, no colons; the words read off pictures, `pictureText`, are for search only and not shown); the card's other actions are the bar's "…" (`#reader-more`, `controllers/reader/more-menu.js`: Pin, Add to Index, Copy ▸, Share ▸, Download, Delete; a cover where one can change), which replaced the row of buttons under the metadata.
- The Note tab's More has Copy as Markdown or plain text, Word count, Duplicate or Delete this page, Earlier copies, Make a separate note. Comments with web links or `[[wikilinks]]` show them as clickable text between edits. Quick controls sit under the card's scroller, Same Space first and the rest at the end (in Details too).
- On a phone nothing of the drawer peeks out when folded (no Details, Note and Comment tabs at the foot: `views/reader/notes-pane.js: syncNotesAccess`, `styles/reader/notes-pane.css`): the info button (`#reader-show-details`) in the quick buttons opens and folds it, and its X only folds it (the computer's `readerNotesHidden` is left alone, `notesTucked`).
- The round X at the top right (`#reader-close`) steps off the words as you scroll down a card, and is back on a scroll up, at the top, or when a key reaches it (`reader--reading`, `views/reader/progress.js`).
- The X always closes the card. Two things used to stop it. Chrome on a phone sends no click for a tap made while the page still glides from a swipe (a canvas's too), so `reader.js` listens for the finger lifting (`touchend`) and skips the click that may follow. And a plain step back could land on the same card: see `goBack` in [tabs-and-panes](tabs-and-panes.md). A card opened from another card still steps back to that one.
- Narrow split panes keep Details reachable the same way; on a phone the quick buttons ride on top of the open drawer (`reader--notes-up`, set in `views/reader/notes-pane.js: setNotesOpen`, `styles/reader/notes-pane.css`). The reader loads on first use, initializes in `reader/all.js`, and clears its body when it closes.

Files: `controllers/reader/`, `views/reader/`, `styles/reader/`

## A video's length

- About this card shows how long a video plays, for YouTube, Vimeo, TED, Dailymotion, TikTok and video files (`metadata.js: videoSeconds`), from `article.media.duration` or the kept file's own `duration`. No row when it isn't known.
- It is found when the link is saved or refreshed: in the site's oEmbed answer, or else on the video's page (`services/link-cards/video-length.js`; Dailymotion's comes from its API). A site may turn our server away, and then the card has none yet.
- A card with none learns it the first time it plays here, from YouTube's player or the video file (`controllers/reader/video-length.js`), and keeps it. Opening a card still never reaches YouTube. A kept file's is only shown, not saved: opening a card isn't an edit. A live stream's is left out.

## Same Day

Same Day, a tab of the reader's panel after Cards (hidden when the day has no other card): the other cards saved that day as card faces, nearest in time first, 24 at most, drawn only while the tab is open; See in Cards searches `on:<day>` there. Private cards and the card's own notes stay out

Files: `models/same-day.js` (tested), `views/reader/same-day.js`, `controllers/reader/same-day.js`, `styles/reader/same-day.css`

## Feelings

- Feelings, chips in the Tags panel of Details, between Tags (`#reader-feelings`): chips with a dot in the mood meter color; a tap searches `mood:<word>`, × removes, Add feeling picks from `config/emotions.js`.
- Kept on the card as `feelings` (`note-schema.js`, tested): they win over the AI's (`models/feelings.js: cardEmotions`) and the card is not sent for feelings again (`services/feelings.js: cardsToFeel`)

Files: `views/reader/feelings.js`, `controllers/reader/feelings-edit.js`

## What a summary holds

One short sentence that opens with what the card is ("This recipe…", "This video…": `models/summary.js: openWithKind`, put there when the AI leaves it out), then, when there is more worth keeping, a small heading made for that card and its points: bullets, numbers or checkboxes. It is one string of light Markdown in the card's `summary`, so older one-paragraph summaries still show, and nothing else had to change to keep it. `api/summarize.js` asks the AI for the sentence and the points apart (`summaryRules`) and `models/summary.js: buildSummary` puts them together. A point's "Label:" is drawn bold (`views/reader/tags.js: boldLabel`), and the box has a clear border, so it can be scanned. It is drawn in a template with everything that loads taken out, since its words can come from a web page. What reads a summary as plain text (Same Space, feelings, Surprise Me, the MCP card) uses `summaryWords`, which leaves a one-line summary exactly as it was: a changed text would send every old card to be read again.

- A box is ticked right in the summary. That marks it `summaryByHand`, so the AI can't take the ticks away unasked.
- Generate Summary Again, in the card's "…" (`controllers/reader/more-menu.js`), asks the AI for a new one (as Regenerate does: tags and feelings too). One the person wrote or ticked opens the Regenerate sheet first. Hidden on a card locked from the AI.

Files: `models/summary.js` (tested, used by the server too), `views/reader/tags.js: fillSummary`, `controllers/reader/summary-edit.js`, `styles/reader/summary.css`

The key moments of an uploaded recording or video begin with their time, drawn as a button that plays the file from there (`views/reader/tags.js: timeButton`, `views/attachments.js: playFrom`). A time past the file's end is left as plain words. How they are made: [ai](ai.md).

## Editing a card's summary

The box to write in has Bullets, Numbered list and Checkboxes buttons, and Enter starts the next item (on an empty one it ends the list).

Editing a card's summary (a link card's `article.summary`, or a note's own `summary`): the pencil beside Summary in Details writes over the AI's words; saved, `article.summaryByHand` keeps the AI from writing it again unasked (`services/fill-card.js`); cleared, the card goes back to the AI

Files: `controllers/reader/summary-edit.js`, `views/reader/tags.js: fillSummary`

## Album songs

Album songs: plain names with Lyrics and Play buttons at the side (Play starts a YouTube album at that song in the player, `music:toggle` with `video`, followed in `nowPlaying.video`; lyrics kept in `article.music.tracks[i].lyrics`, loaded when an album opens)

Files: `views/reader/tracks.js` (the song list, loaded when a music card opens; a list it can't read offers Refresh, `data-card-refresh` in `controllers/link-cards.js`, which may use Firecrawl past its two tries for a songless album or playlist and says why when it still finds none, `songsWhy`), `views/reader/track-lyrics.js`, `controllers/reader/track-lyrics.js`

## Music player

Music player (links and recordings; plays everything or one Index; loaded on first use from `main.js`)

Files: `controllers/music-player.js`, `models/now-playing.js`, `views/reader/music.js: isPlayable`

## YouTube album song lists

YouTube album song lists from Firecrawl Markdown (song names only, never PLAY ALL/Shuffle/times)

Files: `models/music-markdown.js` (loaded late), `models/music-tracks.js: isTrackJunk`

## PDFs

PDF document lifetime, OCR and rendering

Files: `services/pdf-document.js`, lazy `services/pdf-text.js`, pure `models/pdf-text.js`, `views/reader/pdf*.js`, `controllers/reader/plain-text.js`

## PDF text and Contents

OCR PDF text is in `views/reader/pdf-text.js`. Contents tracking in `views/reader/toc.js` does no measurements while closed; when open it searches the ordered page boxes before measuring the visible page's headings.

## The music bar and its queue

The music player: a small bar in the corner that plays a saved song, album or playlist in its service's own player and goes on to the next saved one. It stays while you read and browse other cards.

Each service's player says (by postMessage) when it has finished, where it can: YouTube, SoundCloud and Spotify go on by themselves. Apple Music and Deezer don't say, so there Next is a tap.

The bar can be dragged by its handle anywhere on the screen, and it stays there. It can be tucked away off the side of the screen while the music goes on: then a small disc floats in its place. Drag the disc anywhere (it rests against the nearer side, on the left above Orbit's face); tap it to bring the bar back.

A recording or song kept in a note (an "audio" card) plays here too, in the browser's own player, in the same queue as the links.

What plays next is the queue: every song, album, playlist and recording saved, or only the ones in one Index, its sections' too, in the order its page shows them (the Index's Play button). A song started from an Index's page, or from a card opened there, keeps to that Index as well. Playing a card from anywhere else goes back to all.

The reader asks for a song with a "music:play" or "music:toggle" event (its views can't reach this controller), with the note's id, and for one song of a YouTube album or playlist, its `video` to start from. An Index's page asks for its music with "music:queue" ({ index: id }).

## Joining PDF pages (`utils/page-joins.js`)

A PDF is read page by page, so a paragraph (or a bullet) that runs on past the foot of a page comes back cut in two: half at the end of one page, the rest at the top of the next. This puts them back together: the rest is moved up to the end of the page it started on, so it reads whole.

What's joined, at each page break, is the last block of the page before (a paragraph, or a list's last item) and the first block of the page after:

- a word broken by a hyphen ("impor-" / "tant") is made whole again;
- a paragraph that hasn't ended (no full stop, question mark…) goes on;
- text that starts in lowercase goes on what came before, whatever that was;
- a bullet goes on when it ends on a comma or a word like "and", or when the list's other bullets end with a full stop and this one doesn't.

A new bullet, a heading, a table, a quote or code at the top of a page is never joined: it starts something of its own. A lone page number left at the foot or head of a page is set aside when the two halves are joined.
