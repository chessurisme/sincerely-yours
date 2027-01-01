# Server functions

The Vercel functions in `api/`: what goes in, what comes back, and what is never kept. The Extensions API and MCP are in extensions-api.md.

## POST /api/summarize

Vercel serverless function: POST /api/summarize

~~~text
{ type, title, text, details, lyrics, pictures: ["data:image/jpeg;base64,..."], lang }
  `lyrics`: a song's, album's or playlist's lyrics from LRCLIB (public text),
  read so the summary, vibe and emotions say what the music is about and
  how it feels, in the AI's own words, never quoted back.
  `type`: the card's kind; `note` and `canvas` are the person's own, a canvas's
  text being its words and what its lines join ("A -> B"). `media` is an uploaded
  recording or video (`kind`: audio or video): `text` holds what Whisper heard on
  the device, with times, and `pictures` are sheets of a video's frames. Each
  point of its summary begins with its time ("2:15 Garlic goes in").
  Asks the AI (api/_ai.js: Gemini unless AI_PROVIDER says otherwise) for a card's summary and tags (and a
  book's or film's plot) and a clean title, in English, or in the card's
  own language when its text is clearly in another one (tags stay English),
  the facts its text gives (author, date, price…) as "Label: value" lines, and
  a few mood words for Same Space, and the card's top emotions from the
  mood meter's list (src/config/emotions.js), for the search.
  And, when pictures are sent, every word written in them (printed or
  handwritten), so the card can be found by those words in the search.
  For an article, a webpage or a recipe, also a "hook": one line under the
  title that says why it's worth opening. For a book, whether it is fiction
  (its "plot" is then the story; for non-fiction, the book's details).
  The summary is one sentence, then a "### Heading" and a list when there are
  details worth keeping, as light Markdown (src/models/summary.js).
  Answers { title, summary, plot, hook, fiction, tags, vibe, emotions, metadata, words, provider }.

  With `pieces` ([1, 3]: how many of the pictures sent belong to each of the
  person's pictures, a long one goes in pieces), also { captions: ["…", "…"] },
  one sentence for each, as a photojournalist writes it.

{ type: "caption", pictures, pieces }
  Only that sentence, for one picture opened with no caption yet
  (src/controllers/reader/caption.js). Answers { captions: ["…"], provider }.

{ type: "quote", text }
  Who said or wrote a quotation saved without a name (src/controllers/quote-author.js).
  Answers { author, provider }: "" when the AI isn't sure.

{ type: "chat", question, about, cards: [{ title, kind, text }], pictures, pictureCards, notes, turns, today, name }
  with Authorization: Bearer <Google access token>      (api/_chat.js)
  Orbit's answer about the cards a person picked. `turns`: the last messages,
  { who: "me" | "orbit", text }; `about`: the answer the question replies to;
  `pictureCards`: the number of the card each picture is from. Answers { answer, actions, replies, notes,
  provider }; `notes` is the whole list, to replace the one sent. `actions`:
  { do, cards (their numbers), title, text, words }, which the app offers as buttons.
  401 needs_sign_in, 451 not_here (only paid Gemini is allowed there),
  429 used_up (100 every two hours for each Google account; or everyone's 350 of the
  day; `retryAfter` is the seconds until it starts again) or slow_down.
~~~

The key never leaves the server, and the question is written here, so the app can only ask for a card's summary, never a prompt of its own. Only what a link card already fetched from a public page is sent, or the pictures a person saved (to name them, sum them up and read the words in them), or (type "note" or "media") a note's own writing, or what was said in its recording, only when its owner pressed that button on it. Stores nothing, logs nothing.

## POST /api/share and the public page

Vercel serverless function: POST /api/share, and GET for the public page (/s/:id: vercel.json sends it here, `api/_share-page.js` draws it). Both live in one function because the Hobby plan allows 12 and the app already uses 11.

24-hour links to one card's face (`api/_share-face.js`). The person must be signed in with Google: the cap of 10 live links is counted here, on the server, against their Google account, so clearing the app's data or using another device doesn't get round it.

~~~text
Authorization: Bearer <Google access token>
{ action: "create", face, noteId, rev }  -> { id, url, expiresAt, used, limit }
{ action: "update", id, face, rev }      -> { id, expiresAt }   (keeps the first expiry)
{ action: "list" }                       -> { shares: [...], limit }
{ action: "stop", id }                   -> { ok: true }
{ action: "live" }                       -> { token, expires, channel }  (a pass for the
                                            person's live channel, api/_live.js; no Redis needed)
~~~

The token is only asked about at Google and never kept. Redis holds a link for exactly 24 hours (EX), and a person's list of live links as a set sorted by when each ends. The person is stored as a keyed hash of their Google ID, never the ID itself. The key is a secret this server already has (the Redis token), so no new setting is needed.

## /api/firecrawl

Vercel serverless function: /api/firecrawl

~~~text
POST { url, formats: ["html" | "rawHtml" | "markdown"], json: "<schema name>" }
  Reads a page with Firecrawl (https://firecrawl.dev) for a link card:
  its main content (html), the whole page as the site sent it (rawHtml,
  for the app to find the article in with Defuddle), and with `json` a
  summary, tags and the fields of one of the schemas in
  _firecrawl-schemas.js. Answers
  { url, html, rawHtml, markdown, json, metadata, creditsUsed, remaining }.
GET
  The account's credits: { remaining, plan, periodStart, periodEnd,
  reserve, off }, for the Usage page.
~~~

The key (FIRECRAWL_API_KEY) never leaves the server. Credits are shared by everyone using the app, so this guards them: it stops below a reserve, and limits how fast and how much it spends. Firecrawl is asked not to keep a copy of the page (storeInCache: false). Stores nothing, logs nothing.

## POST /api/transcript

Vercel serverless function: POST /api/transcript { videoId, lang, auto, own }

A YouTube video's transcript, for the box under the reader's video: YouTube doesn't let a browser read its captions from another site, so the app asks here. Answers { lang, name, auto, cues: [{ start, end, text }], tracks: [{ lang, name, auto }], via }, the track picked by `lang` (a language code, and `auto` for YouTube's automatic captions in it) or else `own` (the reader's language). 404 { error: "none" } when the video has no captions; 502 { error: "blocked", detail } when YouTube turned this server away. It stores nothing and logs nothing.

YouTube often turns servers away, or hands them caption links that answer with nothing, so a few ways are tried in turn: its apps' players (Android, iOS, TV, embedded), the video's own page, and last, public Invidious servers, which fetch the captions on their side.

## /api/marker

Vercel serverless function: /api/marker

~~~text
POST (the PDF's bytes, Content-Type: application/pdf)
  Hands the PDF to Datalab's hosted Marker (github.com/datalab-to/marker),
  which reads it, scanned pages too (OCR), and writes it as Markdown, page
  by page. Answers { check }: where to ask whether it's done.
GET ?check=<that address>
  Asks Datalab whether it's done. Answers { done: false } while it works,
  then { done: true, markdown, pages }.
~~~

The app polls rather than waiting here, so no call runs long. The key (DATALAB_API_KEY) never leaves the server, and it's only ever sent to Datalab's own address. Only a PDF the person asked to read as text is sent (`views/reader/pdf-text.js`). Stores nothing, logs nothing.

## POST /api/feelings (off for now)

Vercel serverless function: POST /api/feelings      (FLAGGED: off for now)

~~~text
{ cards: [{ id, text }], lang }
  Asks the AI (api/_ai.js) for each card's top feelings, from the mood
  meter's list (src/config/emotions.js), many cards in one call.
  Answers { cards: [{ id, emotions }], provider }.
~~~

Unlike /api/summarize, this one reads a card's OWN WRITING (a journal note's title and text), so it stays shut until FEELINGS_ENABLED is "1" in Vercel, and the app only calls it when FEELINGS_FOR_ALL is on (`src/config/constants.js`). Before turning it on for anyone but the owner, say so in privacy.html, and use a paid AI plan whose terms keep the text out of training. Stores nothing, logs nothing.

## POST /api/surprise

Vercel serverless function: POST /api/surprise

~~~text
{ type, title, summary, tags, reason }
  "Surprise Me" picked a link card (src/models/door.js) and knows the
  plain reason ("Saved 3 months ago, and still waiting for you."). This
  asks the AI (api/_ai.js) to say it in one warm line that makes the
  person want to open the card. Answers { why, provider }.
~~~

Only what a link card already fetched from a public page is sent (its title, its AI summary and tags), with the reason; never a note's own writing: for a card the person wrote, the app shows its own reason and never calls this. The question is written here, so the app can't send a prompt of its own. Stores nothing, logs nothing.

## Live pings (`api/_live.js`)

Live pings between the person's open devices, through Ably (`src/models/live-sync.js` says what a ping holds: card ids, never their words in the open).

Each person has one private channel. Its name is a keyed hash of their Google ID, made with the Ably key itself, so Ably never learns who they are and nobody can guess it. The app gets a short pass (an Ably token) that can only publish and listen on that one channel: `api/share.js`, action "live". The Extensions API pings the same channel when an agent changes a card (`api/_api-core.js`), so those come in at once too.

An API change to one card or one Index is sent whole as well, locked with the key the person's devices share (`api/_live-change.js`; the key is the oldest file named `LIVE_KEY_FILE` in their Drive, read by `loadMind` only when needed). It names the op's file, so a device that took it doesn't take the op too. A change to several things, or with a new file, only gets the "ready" ping. The key and the card are never logged; the key stays in memory as long as the rest of the person's files do (`_api-drive.js: remembered`).

Needs ABLY_API_KEY in the project's settings. Without it every call here says so (null / false), and the app keeps its once-a-minute look at Drive.
