# What goes to the AI

Send to AI, Block AI and music summaries. The age and sign-in rule is in agent.md, Laws the app follows.

## Send to AI

- Send to AI, a quick button (with Edit; in Details on a computer): `bot-plus` counts down 5 (a tap cancels) then sends, `bot-check` once sent opens a sheet with Regenerate (asks again as if never sent, `ai-fill.js: asIfNeverSent`, `feelings.js: forgetFeelings`) and Never send to AI, `bot-off` when locked; off offline or with no AI key on the server.
- Its toast says "The AI added …". A note the person wrote (no link) gets a summary, tags and feelings from its own words (`fill-card.js` part `note`, `summarize.js: summarizeNoteStatus`, `api/summarize.js` type `note`), kept as the note's top-level `summary` (`summaryByHand` once written over), only from this button and only past `picturesMayGo`.
- The asking and saving are `controllers/ai-fill.js: fillCard`; what goes unasked is decided in one place, `models/ai-auto.js: autoParts` (tested): a new link card (after its Gemini summary in `link-cards.js: resolveArticle`), a shared post and a card that is only its pictures (dropped, uploaded, pasted, shared, from the extension or the API; `fill-card.js` part `look`: a title, summary, tags, feelings and OCR from one look) go through `autoFill` quietly; of a written note only its pictures go, for OCR, never its words; private and locked cards never.
- One that didn't get through (busy, offline, signed out) is sent again by `catchUp` (the past week's cards, 10 a round, 3 tries each in `localStorage` `sy-ai-tries`), run from `link-cards.js: resolvePendingArticles`. Pictures go on white (a see-through PNG would turn black), 6 at most, a long screenshot in up to 3 pieces (`summarize.js: sendable`).
- Locked (`aiLocked`), its sheet sends an editable card to the Notepad's AI choice

Files: `views/reader/ai-quick.js`, `controllers/reader/extras.js: sendToAi`, `controllers/ai-fill.js`

## The Notepad's AI choice

The Notepad's AI choice, beside Attach files at the end of its toolbar (`#editor-tools`, the dock's `dockEnd`; in the phone's panel under Insert): Manual (the default: Send to AI stays for later) or Block AI (saved as `aiLocked`, so it is never sent, nor asked for a quote's author), a pop-up menu with a "What does this do?" row; kept in `composer.aiLocked` while writing and parked with a tab's edit

Files: `controllers/composer/ai-mode.js`, `controllers/composer/composer.js`

## A music card's summary

- A music card's summary from its lyrics: LRCLIB's lyrics (never the person's own) go with the summary request (`models/lyrics-for-ai.js: lyricsForAi`, a song's or an album's songs', timing taken off, 6,000 characters), and `api/summarize.js` asks for what the music is about and the feeling it carries, never quoting them; the vibe and emotions come from them too.
- A summary written before the lyrics came is written again once they arrive (`controllers/lyrics-summary.js`, called where LRCLIB lyrics are saved; `article.lyricsRead` keeps it to once)

Files: `models/lyrics-for-ai.js`, `controllers/lyrics-summary.js`, `services/fill-card.js`, `api/summarize.js`

## Surprise Me

Surprise Me (up to 3 of a day's 8 are cards come round a week, a month or a year after they were saved, `models/surprise.js: dueCards`, tested; the day each card was last shown is kept in `localStorage`, `sy-surprise-shown`; the person's own reason for saving is said with it and never goes to the AI. 8 new a day; today's are kept in `localStorage`, `sy-surprise-today`, so they open again to look back through; after the eighth a ninth slide thanks the person by name (`surprise.js: thanks`), and a press then opens it; on 760px and up the card is on the left and its words and buttons on the right (`.surprise__side`); while one is picked a skeleton card with drifting colors shows (`.surprise__skeleton`, colors from `shuffleSkeleton`); the Home button glows until opened on a day, then is gray till the next: `door__surprise--opened`, the day kept in `localStorage` by `controllers/door.js`)

Files: `controllers/surprise.js`, `models/surprise.js`, `api/surprise.js`
