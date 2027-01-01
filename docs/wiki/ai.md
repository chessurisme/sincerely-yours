# What goes to the AI

Send to AI, Block AI and music summaries. The age and sign-in rule is in agent.md, Laws the app follows.

## Send to AI

- Send to AI, a quick button (with Edit; in Details on a computer): `bot-plus` counts down 5 (a tap cancels) then sends, `bot-check` once sent opens a sheet with Regenerate (asks again as if never sent, `ai-fill.js: asIfNeverSent`, `feelings.js: forgetFeelings`) and Never send to AI, `bot-off` when locked; off offline or with no AI key on the server.
- Its toast says "The AI added …". A note the person wrote (no link), a canvas or a kept PDF gets a summary, tags and feelings from its own words (`fill-card.js` part `note`, `summarize.js: summarizeNoteStatus`, `api/summarize.js` type `note` or `canvas`), kept as the card's top-level `summary` (`summaryByHand` once written over), only from this button and only past `picturesMayGo`.
- The asking and saving are `controllers/ai-fill.js: fillCard`; what goes unasked is decided in one place, `models/ai-auto.js: autoParts` (tested): a new link card (after its Gemini summary in `link-cards.js: resolveArticle`), a shared post and a card that is only its pictures (dropped, uploaded, pasted, shared, from the extension or the API; `fill-card.js` part `look`: a title, summary, tags, feelings and OCR from one look) go through `autoFill` quietly; of a written note only its pictures go, for OCR, never its words; private and locked cards never.
- One that didn't get through (busy, offline, signed out) is sent again by `catchUp` (the past week's cards, 10 a round, 3 tries each in `localStorage` `sy-ai-tries`), run from `link-cards.js: resolvePendingArticles`. Pictures go on white (a see-through PNG would turn black), 6 at most, a long screenshot in up to 3 pieces (`summarize.js: sendable`).
- Locked (`aiLocked`), its sheet sends an editable card to the Notepad's AI choice

Files: `views/reader/ai-quick.js`, `controllers/reader/extras.js: sendToAi`, `controllers/ai-fill.js`

- What goes is `models/words-for-ai.js: wordsForAi` (tested), up to 12,000 characters. A canvas sends the words on its board, what its lines join (`Abraham -> Isaac`) and up to 6 pictures put on the board; a card placed on the board is never sent with it, since it may be private or locked. A PDF sends the text already read from it. Feelings asked for on their own still read only the first 1,500 characters (`space.js: feelingText`).
- With no AI key on the server the button says so, for every kind of card, rather than "busy".

## A recording or video the person uploaded

Send to AI on a card with an audio or video file on it (`models/hearing.js: mediaFile`: the first one; never a link card's or a private card's) gives a summary, and key moments whose times play the file from there. Kyle's rule: the file itself never goes to Google.

1. **Signed in first** (`picturesMayGo`), then a yes to Whisper's one-time download (`HEAR_MB`, asked in `controllers/reader/extras.js: askForWhisper`), so nobody waits for something that can't be sent.
2. **Words:** `services/hear/index.js` opens the sound (one channel, 16,000 samples a second) and cuts it at quiet moments into pieces of up to 30 seconds, leaving silence out, since Whisper makes words up for it. `whisper-worker.js` writes each down with times (`HEAR_MODEL`, in Transformers.js on the device). It finds the language from the first piece, because the library would take everything for English. About 3 times faster than the recording on a computer.
3. **Pictures, for a video:** `services/hear/frames.js` looks at up to 60 moments, keeps up to 20 where the scene changes, and puts four on a sheet with their times: 5 sheets, since one call takes 6 pictures.
4. **Gemini:** words with a time every 15 seconds or so (up to 40,000 characters), the sheets and the card's own words go as type `media`.

- Just before sending, the card is looked at again: locked, made private or deleted meanwhile, nothing goes (`fill-card.js: sumUpMedia`).
- What Whisper heard is kept in the note's `transcript` (`from: "device"`, `file`), even when Gemini couldn't be asked, so Regenerate doesn't listen again.
- At most 30 minutes (`MAX_SECONDS`): a phone runs out of memory opening a longer sound. A recording with no talking isn't sent; a video with none goes with its pictures alone.
- Settings > AI has Whisper's own box: download it ahead of time (it heeds Download on Wi-Fi only), see its size, delete it. Deleting keeps the words already on cards; the next recording asks for the download again.
- The button shows how far it is ("Listening on this device, 40%"). Leaving the app stops it.
- Whisper's files are in Cache Storage (`HEAR_CACHE`), apart from Same Space's, so deleting one leaves the other (each keeps its own copy of the engine). Both workers share `services/ai-engine.js`, and neither is precached (`scripts/check-precache.js`).

Files: `models/hearing.js` (tested), `services/hear/`, `services/ai-engine.js`, `services/fill-card.js`, `api/summarize.js`, `controllers/settings/whisper.js`, `views/settings/whisper.js`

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

## How a surprise is shown (`controllers/surprise.js`)

Surprise Me: a series of surprises, one at a time, with a way back.

Most are a card of yours and a line on why it was picked. Between them come other things (`models/door.js`): something about how your cards feel, something noticed in what you've saved, or a question to sit with. "Next" brings a new one; the arrow goes back through the ones already seen, and the left and right keys do the same. Opening a card from here and coming back returns to the series where it was left.

Everything is worked out on this device. Only for a link card (what it shows came from a public page) is the server's AI asked to say the reason in one warmer line (`api/surprise.js`), and that call shows in "Sent to AI". A card you wrote yourself, and everything about your feelings, never leaves the device.

The wait is part of it: the star turns for a moment before a new surprise lands, long enough to wonder what's coming, never so long it drags. Going back to one already seen has no wait.

## What Send to AI fills in (`services/fill-card.js`)

"Send to AI" for one card (the button in its metadata): the AI fills in whatever the card is still missing, with the tools the app already has.

- A link card with no summary: Gemini's summary, plot, tags and feelings (`services/link-cards/summarize.js`), as a new link gets.
- A note the person wrote, a canvas or a kept PDF, with no summary yet: a summary, tags and feelings from its words (summarizeNoteStatus). Only from this button.
- A card with an uploaded recording or video: see above.
- A card that is only its pictures: a title, a summary, tags and feelings for what they show, all from one look.
- Any card with pictures (kept, pasted in its text, or a picture card): every word written in them, handwriting too (pictureText), so the search finds the card by them.
- Any card with no feelings yet (or new words since): its feelings (`services/feelings.js`).

Never a card locked from the AI. Every call shows in "Sent to AI", and so does every question for [Orbit](orbit.md). This only asks; `controllers/reader/extras.js` puts what came back on the card.
