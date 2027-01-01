# Introduction

The SY API lets you reach your cards from outside the app. SY is Sincerely Yours. Write a small script for your own use, or connect the AI agent you already talk to (Claude, ChatGPT, and others) through MCP.

> **Beta.** The API is new. It is good enough to build on, but names and shapes may still change.

## The words SY uses

| Word | What it is |
| --- | --- |
| **Card** | Anything you saved: a note you wrote, a link, a picture, a PDF, a sound, or a canvas board. |
| **Note on a card** | A whole card that sits on another card, one level deep. See [Notes on cards](#notes-on-cards). |
| **Index** | A named list that points to cards, like a book's table of contents. A card can be in many. Agents read and change Indexes through [MCP](#mcp). |
| **Box** | The older kind of group, from before Indexes. The app turns each box into an Index. See [Boxes](#boxes). |
| **Tag** | A free word on a card, like `reading`. |
| **Pin** | Keeping a card first on Home. Up to 100 cards can be pinned. |
| **File** | A picture, PDF or sound a card keeps. |
| **Same Space** | SY's feature that finds cards close to a card. |
| **Canvas** | A board of shapes, lines and pictures. You can read one, make one from diagram code, and draw on it again. |

## Where your cards live

This matters, because it is different from most APIs.

SY keeps your cards **on your device**, with a backup in **your own Google Drive**. There is no SY database with your cards in it. So the API works like this:

- **Reading.** The server reads your Google Drive backup, using a Google sign-in sealed inside your key. It keeps no copy. (A busy server may hold what it just read in memory for a few minutes, never on disk.)
- **Writing.** The server never rewrites your backup. It leaves each change as a small waiting file on your Drive. The API shows the change to you right away. Your app takes it in the next time it syncs, as if you had made it there.
- **Files.** A picture, PDF or sound you send is stored on your Drive, beside the backup.

What this means for you:

- **Google Drive backup must be on** in the app (Settings, Security & Data).
- **The backup lock must be off.** A backup locked with a password can only be read by your own devices. The API answers `403` for a locked backup.
- **Changes show in the app after its next sync.** Opening the app is enough.
- **A saved link becomes a full card when the app opens.** Until then it is a note holding the address.

## Base URL

```
{{origin}}/api/v1
```

## A first request

```bash
curl "{{origin}}/api/v1/cards?limit=5" \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIs..." \
  -H "User-Agent: my-script/1.0"
```

## Requests

Every request must send a `User-Agent` header naming your app; without one the answer is `400`. Requests with a JSON body must set `Content-Type: application/json`. Requests that send a file use `multipart/form-data`. All times are ISO 8601 in UTC.

---

# Authentication

Each request carries a short-lived token (a JWT) that you sign with an **access key**. The token goes in the `Authorization` header as a bearer token.

## Access keys

Make a key in the app: **Settings, Extensions (API), Create new key**. A key has two parts:

| Part | What it is |
| --- | --- |
| `kid` | The key ID. A long text starting with `sy_`. |
| `secret` | A 256-bit secret, in base64. |

## Keep your key private

The secret is shown **only once**, when the key is made. If you lose it, delete the key and make a new one.

Treat it like a password. Do not put it in a chat message, an email, a public repository, or code that runs in a web page. Anyone who has it can read your cards.

If you think a key has leaked, delete it on the Extensions page. It stops working at once.

## Signing a request

Make a fresh token for each request. The token names the method and path it is for, so a stolen token cannot be used for a different request.

### Header

| Field | Description |
| --- | --- |
| `alg` | Must be `HS256`. |
| `kid` | Your key ID. |

### Claims

| Field | Description |
| --- | --- |
| `path` | The request path, without the query: `/api/v1/cards`. |
| `method` | The HTTP method in capitals: `GET`, `POST`. |
| `iat` | When the token was made, in Unix seconds. |
| `exp` | When it runs out, in Unix seconds. Use `iat + 300` (5 minutes). A token good for more than an hour is refused. |

Each part is base64url without padding. Sign `header.payload` with HMAC-SHA256, using the secret **decoded from base64** as the key.

### Signing in JavaScript

```js
import crypto from "node:crypto";

function sign(kid, secret, method, path) {
  const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  const data = b64url({ alg: "HS256", kid }) + "." + b64url({ method, path, iat, exp: iat + 300 });
  const sig = crypto.createHmac("sha256", Buffer.from(secret, "base64")).update(data).digest("base64url");
  return data + "." + sig;
}

const token = sign(KID, SECRET, "GET", "/api/v1/cards");
const res = await fetch("{{origin}}/api/v1/cards", {
  headers: { Authorization: "Bearer " + token, "User-Agent": "my-script/1.0" },
});
```

## Failed authentication

A token that is missing, wrong, run out, or signed for another method or path gets `401 Unauthorized`. So does a key that was deleted. A read-only key that tries to write gets `403 Forbidden`.

---

# Access Control

## Access level

| Level | What it can do |
| --- | --- |
| Read only | List, read, search, and check usage. It cannot change anything. |
| Read & write | Everything above, plus add, change, delete, and upload files. |

**Important:** a Read & write key can move your cards to the trash. Give that level only to something that truly needs to write.

## Content scope

There is one scope today: **everything**. A key sees every card in your backup, private notes too. Finer scopes may come later.

Private cards (tagged `private`, `nsfw` or `hidden`) come back in lists and searches like any other, marked `private: true`. If your script shows cards to someone, leave those out yourself.

## How turning a key off works

The list of your keys is kept in **your** Google Drive, next to your backup. The server checks that list on every request. Deleting a key on the Extensions page takes it off the list, so it stops working at once, everywhere.

Signing out of Google on one device does not turn keys off. Removing SY at [myaccount.google.com/permissions](https://myaccount.google.com/permissions) turns off every key and every device.

---

# Limits and usage

The limits are there so that nothing surprises you. Check them with [Usage](#usage) before a big job, and watch the `warnings` in its answer.

## Credits

Every call costs credits. Each key gets **600 credits every 5 minutes**. When they run out, the API answers `429 Too Many Requests` until the window ends.

| Kind of call | Cost |
| --- | --- |
| Usage check | 0 (free) |
| Read: list, get, read a file, read a canvas, tags, boxes, session | 1 |
| Search (`/search`, or `/cards` with `q`), and Same Space connections | 3 |
| Write: create, change, delete, tags, boxes, pins, drawing on a canvas | 5 |
| Upload a picture, PDF or sound | 10 |

> **Honest note.** The count is kept in the server's memory. It is a brake against a runaway script, not an exact meter: after a quiet spell the count starts fresh. Google Drive has its own limits behind it, and the API passes those on as `503`.

## Size limits

| Limit | Amount |
| --- | --- |
| A whole request (any call) | 4.5 MB. This is Vercel's limit for every request. |
| One picture, PDF or sound, sent through the API | 4 MB |
| One file, sent through MCP as text (base64) | 3 MB |
| One file read back through the API | 4 MB (4,000,000 bytes) |
| Original image used to make an optimized sharing copy | 32 MiB (64 megapixels) |
| Static optimized image copy | At most 2 MiB, longest edge 2560 px |
| Files a card keeps | 10 |
| A card's text, pasted pictures included | 2,000,000 characters |
| A title | 300 characters |
| Tags on a card | 30, each up to 40 letters |
| Diagram code | 200,000 characters |
| Changes waiting for the app to take in | 200 |

A file bigger than the upload limits is added in the app, or compressed by the caller before sending. To read a large picture, request its optimized copy below. Upload limits apply before the server can process an image.

## Usage

`GET /usage`

Shows what is used and what is close to a limit. It is free to call.

```json
{
  "key": { "id": "…", "name": "My script", "access": "full" },
  "credits": {
    "limit": 600,
    "used": 42,
    "remaining": 558,
    "resetsIn": 214,
    "window_seconds": 300,
    "cost": { "free": 0, "read": 1, "search": 3, "write": 5, "upload": 10 }
  },
  "waiting_changes": { "count": 0, "limit": 200 },
  "drive": { "account_used_bytes": 2147483648, "account_limit_bytes": 16106127360, "sy_bytes": 52428800 },
  "limits": { "request_bytes": 4500000, "file_bytes": 4194304, "files_per_card": 10, "file_types": ["image/jpeg", "…"] },
  "warnings": []
}
```

| Field | Meaning |
| --- | --- |
| `credits` | Credits used and left in this 5-minute window, and when they come back. |
| `waiting_changes` | Changes not yet taken in by the app. Open the app to clear them. |
| `drive.account_used_bytes` | Your whole Google account's space in use. `account_limit_bytes` is `null` when Google gives no limit. |
| `drive.sy_bytes` | How much of that SY keeps (backup, pictures and sounds). |
| `warnings` | One sentence for each limit that is close. Empty when all is well. |

The warnings say:

- credits are at 20% or less
- 80% or more of the waiting changes are used
- Google Drive is 85% full or more

## RateLimit headers

Every response carries these headers:

```
RateLimit-Policy: "burst";q=600;w=300
RateLimit:        "burst";r=595;t=212
RateLimit-Cost:   5
```

| Part | Meaning |
| --- | --- |
| `q` | Credits given for the window. |
| `w` | Window length in seconds. |
| `r` | Credits left. `0` means none. |
| `t` | Seconds until the window resets. After a `429`, wait this long. |

---

# Error Handling

Errors use normal HTTP status codes and a small JSON body (RFC 9457). The `Content-Type` is `application/problem+json`.

```json
{
  "type": "NotFound",
  "status": 404,
  "detail": "No card with that ID exists."
}
```

Branch on `type`. The `detail` text is for people and may change.

| Status | Type | Meaning |
| --- | --- | --- |
| 200 | | It worked. |
| 201 | | Created. |
| 204 | | It worked, and there is nothing to send back. |
| 400 | BadRequest | The request is malformed or missing something, such as the `User-Agent` header. |
| 401 | Unauthorized | The token is missing or wrong, or the key was deleted. |
| 403 | Forbidden | The key is read only, or the backup is locked with a password. |
| 404 | NotFound | Nothing with that ID. |
| 406 | NotAcceptable | Content was asked for in a format the API can't give. |
| 409 | Conflict | A box with that name exists already. |
| 409 | Ambiguous | A short ID sent as `parent` fits more than one card. Send more of it. |
| 413 | PayloadTooLarge | A file is over 4 MB, or diagram code is over 200,000 characters. |
| 415 | UnsupportedMediaType | The file isn't a picture, PDF or sound the API takes, or the content type isn't supported. |
| 422 | Unprocessable | Well formed, but it can't be done (100 cards are pinned already, the card is a link card, the note is empty, there is no Drive backup yet). |
| 429 | RateLimited | Out of credits. See the `RateLimit` header. |
| 500 | InternalServerError | Our mistake. A read is safe to try again; after a write, check whether the change was saved before trying again. |
| 503 | Unavailable | Google Drive can't be reached, or too many changes are waiting. Try later. |

---

# Cards

A card is anything you saved in SY.

## The card model

| Property | Type | Description |
| --- | --- | --- |
| `id` | string | The card's full ID. The app shows its first 8 characters, the **short ID**. Addresses here (`/cards/:id`) need the full one; `parent` and the [MCP tools](#card-ids) take either. |
| `type` | string | The kind of card. See [Card types](#card-types). |
| `title` | string | The title. For a note without one, its first line. |
| `summary?` | string | A link card's summary, when it has one: a sentence, then sometimes a heading and a list, in Markdown. |
| `excerpt` | string | The first 280 letters of the text. |
| `content?` | Content | The whole text as Markdown: `{ "type": "text/markdown", "body": "…" }`. Always there for one card. In a list, only with `include=content`. A picture pasted into a note reads as `![name](#picture-N)` (N counts from 1); send that back to keep it. A smart table keeps its `{: smart=…}` line. |
| `tables?` | array | A note's smart tables, with `content`: `[{ "table": 1, "columns": [{ "name": "Paid", "type": "checkbox" }] }]`. `table` counts every table in the note from 1. See [Smart tables](#smart-tables). |
| `source?` | object | `{ "url": "…" }`, where a link card came from. |
| `tags` | array | `[{ "name": "reading" }]` |
| `boxes` | array | `[{ "id": "…" }]`, the [boxes](#boxes) it is in. Indexes don't show here. |
| `files?` | array | The pictures, PDFs and sounds the card keeps (see [Files](#files)). |
| `completed` | boolean | Marked done (read, watched, bought). |
| `pinned?` | Timestamp | When it was pinned to the board. Missing when it isn't pinned. |
| `created` | Timestamp | When it was saved. |
| `modified` | Timestamp | When it last changed. |
| `deleted?` | Timestamp | Only on a card in the trash: when it was put there. |
| `parent?` | object | On a note that sits on another card: `{ "id", "title", "number" }`, its card and its place there (1 is first). See [Notes on cards](#notes-on-cards). |
| `notes?` | array | On a card that holds notes: `[{ "id", "title", "number" }]`, in their order. |
| `private?` | boolean | `true` when the card, or the card it sits on, has a private tag (`private`, `nsfw`, `hidden`). |

```json
{
  "id": "0b9f6c1e-7c1d-4a55-9d2e-3f6a1b2c4d5e",
  "type": "article",
  "title": "The Art of Plain Text",
  "summary": "Why plain text outlasts every format.",
  "excerpt": "Plain text is the most portable, future-proof format…",
  "source": { "url": "https://example.com/plain-text" },
  "tags": [{ "name": "writing" }, { "name": "tools" }],
  "boxes": [{ "id": "5d0c1a52-0f6e-4f0a-8a59-0f0d7f0e4b11" }],
  "completed": false,
  "created": "2026-03-01T12:00:00.000Z",
  "modified": "2026-03-01T12:00:00.000Z"
}
```

## List cards

`GET /cards`

Returns your cards, the newest first. Cards in the trash are left out. Notes on cards are in the list too, each with its `parent`, and so are private cards.

| Parameter | Default | Description |
| --- | --- | --- |
| `q` | | A search query. See [Search](#search). Results come best match first. |
| `id` | | Only these IDs. Repeat it: `?id=…&id=…`. |
| `boxId` | | Only cards in this box. |
| `include` | | `content` adds each card's whole text. |
| `limit` | `1000` | The most to return. Up to `10000`, or `1000` with `q`. |

Send `Accept: application/jsonl` to get every match as one JSON object per line, with no limit.

```
GET /api/v1/cards?limit=100
GET /api/v1/cards?q=tag%3Areading%20completed%3Afalse
GET /api/v1/cards?boxId=5d0c1a52-0f6e-4f0a-8a59-0f0d7f0e4b11&include=content
```

## Create a card

`POST /cards`

Saves a link, a written note, or a picture, PDF or sound. It answers `201 Created` with the new card.

**From JSON** (a link, a note or a diagram). Send **exactly one** of `url`, `content` or `canvas`:

| Property | Type | Description |
| --- | --- | --- |
| `url` | string | A web address to save. |
| `content` | string or Content | A note. A plain string is read as Markdown. |
| `canvas` | object | A diagram as code: `{ "format", "code" }`. See [Canvas](#canvas). |
| `tables` | array | With `content`: its tables' column types. See [Smart tables](#smart-tables). Optional. |
| `title` | string | A title. Optional. A note without one takes its first `#` heading as its title. |
| `tags` | array | `[{ "name": "work" }]`. Plain strings work too. |
| `boxes` | array | `[{ "id": "…" }]`, boxes to put it in. |
| `parent` | string | A card's ID, full or short: the new card is saved inside it, as its last note. Optional. |

```json
{
  "content": "# Meeting notes\n\n- Kickoff with Sam\n- Follow up Thursday",
  "tags": [{ "name": "work" }]
}
```

```json
{
  "url": "https://example.com/article",
  "tags": [{ "name": "reading" }]
}
```

If you save a link that is already one of your cards, you get **that card** back with `200 OK`, and nothing new is made.

**From a form** (a picture, PDF or sound, with optional text). Send `multipart/form-data`:

| Field | Description |
| --- | --- |
| `file` | The file itself. Up to 4 MB. Its bytes decide its type, not its name. |
| `content` | Optional text for the card. |
| `title` | Optional title. |
| `tags` | Optional JSON list: `["photos","trip"]`. |
| `boxes` | Optional JSON list: `[{"id":"…"}]`. |

```bash
curl -X POST "{{origin}}/api/v1/cards" \
  -H "Authorization: Bearer $TOKEN" -H "User-Agent: my-script/1.0" \
  -F "file=@sunset.jpg" -F "content=Our last evening" -F 'tags=["travel"]'
```

A link becomes a full card (with its title, picture and text) the next time the app opens. You choose the link, not its type: see [Card types](#card-types).

## Get a card

`GET /cards/:id`

Returns one card with its `content`. A card in the trash can still be read by its ID; it has a `deleted` time.

## Get card content

`GET /cards/:id/content`

Returns only the text, as `text/markdown`.

## Update a card

`PATCH /cards/:id`

Send only what should change.

| Property | Type | Description |
| --- | --- | --- |
| `title` | string | A new title. |
| `completed` | boolean | Mark it done, or `false` to clear that. |
| `parent` | string or null | A card's ID, full or short: move the card inside it, as its last note. `null` or `""` makes it a card of its own again. |

## Notes on cards

A card can hold other cards as its notes, one level deep. A note is a whole card (its own text, tags and files), shown under its card and not among the cards. The rules are the app's own:

- A note can't hold notes.
- A card that has notes can't go inside another card. Move its notes out first (`422`, "This card has notes. Move them out first.").
- A note is private when its card is.
- `DELETE /cards/:id` leaves its notes as cards of their own. An agent on [MCP](#tools) can choose to delete them too.

To link to any card in Markdown, write `[[its short ID]]`, such as `[[3f2a9c1d]]`. The app shows the card's title, "Deleted card" once it is deleted, and "Private card" while private cards are hidden.

## Replace a note's text

`PUT /cards/:id/content`

Replaces the whole text of a **written note** (one with files too). Send the new Markdown as the body, with `Content-Type: text/markdown`. Answers `422` for a link card or a canvas, or for a `#picture-N` the note doesn't have.

### Smart tables

A smart table is a Markdown table whose columns each have a type: `text`, `number`, `file`, `select`, `multi`, `date`, `checkbox`, `url`, `email` or `phone`. The types are kept on a `{: smart=…}` line after the table, with a blank line between. Keep that line as it is. A table sent back without it, or with columns added, dropped or moved, keeps each column's type by its name; a new column takes a type from its cells. Checkbox cells are `[x]` or `[ ]`, dates `YYYY-MM-DD`, a multi-select's picks are split by commas, and a File cell holds `![name](#picture-N)` pictures or `[name](#file-<id>)` links to the card's files.

To make a table smart, change its columns, or make it plain, send `tables` with `POST /cards` (JSON, with `content`), or `tables` with MCP's `save_card` and `update_card`: `[{ "table": 1, "columns": ["text", "checkbox", { "type": "select", "options": [{ "name": "Done", "color": "green" }] }] }]`, one entry per column in order, or `{ "table": 1, "smart": false }`.

The app keeps earlier copies of a note's writing, so a replaced text can be found again on the device.

## Tags

`POST /cards/:id/tags` adds tags, and `DELETE /cards/:id/tags` removes them. The body is a list:

```json
[{ "name": "design" }, { "name": "inspiration" }]
```

Tags are kept in small letters. Adding a tag that is already there does nothing. Removing a tag that isn't there does nothing either.

`private`, `nsfw` and `hidden` are reserved tags. A card with one of them is private: the app keeps it out of the person's cards and searches, shows it black with a **private** chip when it is found, and the app's AI never adds them. Add or remove them only when the person asks.

## Boxes on a card

`POST /cards/:id/boxes` puts the card in the boxes listed in the body: `[{ "id": "…" }]`. Read [Boxes and Indexes](#boxes-and-indexes) first: this may not change the Index in the app.

## Pin and unpin

`POST /cards/:id/pin` pins a card to Home, where pinned cards show first. Up to 100 cards can be pinned; one more answers `422`.

`DELETE /cards/:id/pin` takes it off. Doing either twice is the same as once.

## Delete a card

`DELETE /cards/:id`

Moves the card to the trash. Answers `204`. It can be restored for 30 days, here or in the app (type `trash` in the search).

## Restore a card

`POST /cards/:id/restore`

Brings a card back from the trash. Answers `200` with the card.

---

# Card types

Each card gets a type. Some types you choose by what you save. Others, a link's type, the app decides when it reads the page.

## What you want, and how to save it

| I want a card that is… | Save it like this | Type it gets |
| --- | --- | --- |
| A note I wrote | `content` as plain text or Markdown | `note` |
| A to-do list | `content` where most lines are `- [ ] item` | `checklist` |
| A quotation | `content` set in quote marks (“…”), with the author after a dash | `quote` |
| A code snippet | `content` in a fenced block, like ` ```js … ``` ` | `code` |
| A table | `content` as a Markdown table with a header row and a `\|---\|` line | `table` |
| A contact | `content` of 2 to 8 short lines, the name on the first | `contact` |
| A countdown | `content` with one line: a name and a date | `countdown` |
| Colors | `content` made only of colors, like `#e4570f` | `palette` |
| A picture | `file` with a JPEG, PNG, GIF, WebP, AVIF or HEIC | `image` |
| Several pictures | `file` sent once per picture, to the same card | `gallery` |
| A PDF | `file` with a PDF | `pdf` (Document) |
| A sound | `file` with an MP3, M4A, AAC, WAV, FLAC, OGG or AIFF | `audio` |
| Another file, added in the app (a zip, a Word file) | Not through the API | `file` |
| A diagram or drawing board | `canvas`: `{ "format": "mermaid", "code": "…" }`. See [Canvas](#canvas). | `canvas` |
| A link to a web page | `url` | Decided by the app (see below) |

A note's type follows what is in it, so a note that fits two types gets the first one in the list above.

## Links

The app decides the type of a link card when it reads the page. These are the common ones:

| The link is… | Type |
| --- | --- |
| A YouTube video | `video` |
| A Wikipedia article | `wikipedia` |
| A GitHub repository | `repo` |
| A book, film, song, album, recipe, product or place | `book`, `movies`, `music`, `album`, `recipe`, `product`, `place` |
| A post on X, Instagram, Reddit, Bluesky, Mastodon, Threads, LinkedIn, TikTok or Substack | `x-post`, `instagram-post`, `reddit`, `bluesky-post`, `mastodon-post`, `threads-post`, `linkedin-post`, `tiktok-post`, `substack-note` |
| Any other web page | `article` |

Until the app reads a link, it is a note holding the address, with no type yet.

## Other types

Every type's name is listed by the search: `type:<name>`, such as `type:recipe`. The full list is `ai-chat`, `article`, `image`, `video`, `ted`, `pdf`, `reddit`, `substack-note`, `instagram-post`, `facebook-post`, `mastodon-post`, `bluesky-post`, `x-post`, `threads-post`, `linkedin-post`, `tiktok-post`, `tumblr-post`, `product`, `music`, `album`, `playlist`, `font`, `carousel`, `recipe`, `book`, `movies`, `repo`, `webpage`, `event`, `place`, `listing`, `podcast`, `tv`, `app`, `game`, `course`, `job`, `paper`, `design`, `hn`, `stack`, `note`, `checklist`, `quote`, `gallery`, `audio`, `palette`, `canvas`, `code`, `contact`, `table`, `countdown`, `wikipedia`, `file`.

---

# Files

A file is a picture, PDF or sound a card keeps. The API takes these:

| Kind | Types | Stored as |
| --- | --- | --- |
| Picture | JPEG, PNG, GIF, WebP, AVIF, HEIC | `image` |
| PDF | PDF | `file` (a Document card) |
| Sound | MP3, M4A, AAC, WAV, FLAC, OGG, AIFF | `audio` |

The file's own bytes decide its type. A file named `photo.png` that is really a text file is refused with `415`. SVG, video and other types are not taken by the API.

## Add a file to a card

`POST /cards/:id/files`

Send `multipart/form-data` with one `file` part. A card can keep up to 10 files. A link card and a canvas can't take files. It answers `201` with the card.

## Read a file

`GET /cards/:id/files/:fileId`

Returns the file's bytes, with its own type (`Content-Type`). A file over 4 MB (4,000,000 bytes) answers `422`; open it in the app.

For a smaller image to share, use `GET /cards/:id/files/:fileId?optimized=1` (or `optimized=true`). Static pictures are resized only when needed, to at most 2560 px on the longest edge and 2 MiB. Screenshots keep lossless PNG when it fits; larger photos use high-quality WebP with transparency retained. The response's `Content-Type` and filename describe the copy. `X-Original-Size` gives the original byte count; `X-Image-Optimized` says whether a new copy was made. The Drive attachment stays unchanged.

Optimized reads accept image originals up to 32 MiB and 64 megapixels. GIF, animated WebP, and APNG keep their original frames and bytes; an animation over 3 MiB returns `422` rather than a still image. Non-image files do not support `optimized` and return `422`. Lossy copies preserve appearance at normal viewing sizes, rather than every original pixel; use the ordinary URL or the app's Download action when you need the original.

## A file's details in a card

| Property | Description |
| --- | --- |
| `id` | The file's ID. |
| `name` | Its name, without slashes. |
| `type` | Its type, such as `image/png`. |
| `size` | Its size in bytes. |
| `kind` | `image`, `audio`, or `file`. |
| `width`, `height?` | A picture's size, once the app has read it. |
| `duration?` | A sound's length in seconds, once the app has read it. |
| `url` | Where to read it: `…/api/v1/cards/:id/files/:fileId`. |

A new picture or sound may show without its size until the app has read it. It reads them the next time it syncs.

---

# Same Space

Same Space finds the cards close to a card. It works on the person's device, with small AI models, once they have at least 50 cards and the app open. The results are saved on the Google Drive, so the API can read them.

## Find related cards

`GET /cards/:id/connections`

| Parameter | Default | Description |
| --- | --- | --- |
| `images` | `0` | `1` also compares pictures. |
| `limit` | `24` | The most to return. Up to `100`. |

```json
{
  "card": { "id": "0b9f6c1e-7c1d-4a55-9d2e-3f6a1b2c4d5e", "short_id": "0b9f6c1e" },
  "ready": true,
  "connections": [
    {
      "id": "7a1e9d3c-2b4f-4c6a-8e0d-9f1a2b3c4d5e",
      "type": "note",
      "title": "Garden ideas",
      "score": 0.91,
      "threads": { "meaning": 0.88, "color": 0.4, "tags": 0.2, "time": 0.6 }
    }
  ]
}
```

- `score` goes from 0 to 1. The closer to 1, the nearer the cards.
- `threads` says what the cards are close in: `meaning`, `look`, `color`, `tags`, `box`, `links`, `time`, `mood`. A thread that doesn't apply is left out.
- When `ready` is `false`, the card hasn't been worked out yet. Open the app, and wait for it to sync.

---

# Canvas

A canvas is a board of shapes, lines and pictures, in pages. You can read one, make one from a diagram written as code, and draw on one again.

## Diagram code

A diagram is sent as text, in one of four languages. Set `format` to its name.

| `format` | What it is | What it draws |
| --- | --- | --- |
| `mermaid` | [Mermaid](https://mermaid.js.org): a `flowchart` (or `graph`), or a `mindmap`. | One page. |
| `d2` | [D2](https://d2lang.com): names, `a -> b: label`, shapes, and groups in `{ }`. | One page. |
| `jsoncanvas` | [JSON Canvas](https://jsoncanvas.org), the open format Obsidian uses. `code` can be the text or the JSON object. | One page. |
| `canvas` | SY's own canvas code: one line for each thing, as the app's Code panel shows it. | The whole board, every page. |

Mermaid and D2 don't say where things go, so SY lays them out: a flowchart in rows, a mind map as a tree growing to the right. JSON Canvas and canvas code give every place and size.

In the app, anything with lines leaving it can be **folded**: its branch is put away, and a tap opens it again. So a mind map can be read one branch at a time.

## Make a canvas

`POST /cards`

Send `canvas` in place of `url` or `content`. `title`, `tags` and `boxes` work as for any card. It answers `201` with the card, whose type is `canvas`.

```json
{
  "title": "How we ship",
  "canvas": {
    "format": "mermaid",
    "code": "flowchart TD\n  plan[Plan] --> build[Build]\n  build --> check{Works?}\n  check -->|Yes| ship([Ship])\n  check -. No .-> build"
  }
}
```

A mind map:

```json
{
  "title": "Trip ideas",
  "canvas": { "format": "mermaid", "code": "mindmap\n  root((Trip))\n    Where\n      Sea\n      Hills\n    When\n    Who" }
}
```

A line that can't be read is left out, and the rest is drawn. The answer then lists those lines under `warnings`. When nothing can be drawn, it answers `422` and makes no card. Code over 200,000 characters answers `413`.

## Read a canvas

`GET /cards/:id/canvas`

Returns the board's pages and what is on each, as JSON. Answers `422` for a card that isn't a canvas.

| Parameter | Default | Description |
| --- | --- | --- |
| `format` | | Give the board as code instead: `mermaid`, `d2`, `jsoncanvas` or `canvas`. The answer has `code`, `format`, and `pages` (how many there are). |
| `page` | `1` | Which page, for `mermaid`, `d2` and `jsoncanvas`. |

Mermaid, D2 and JSON Canvas say shapes, texts, cards, frames and the lines joining them. Drawings, pictures, icons and comments have no word there, so they are left out of that code (they stay on the board).

## Draw on a canvas

`PUT /cards/:id/canvas`

Draws code on a canvas card that is already there. Send `{ "format", "code" }`, and `page` for `mermaid`, `d2` and `jsoncanvas` (`1` by default; one past the last page adds a page, named by `page_name`). It answers `200` with the board as JSON, and `warnings` for lines left out.

- The code is the whole page. A thing whose name is still in the code **keeps its place, size and look**. A new name is put beside what it is joined to. A name that is gone is taken off the page.
- Drawings, pictures, icons and comments on the page are never touched.
- With `canvas` as the format, the code is the whole board, all pages.

The safe way to change a diagram: read it with `GET /cards/:id/canvas?format=mermaid`, change the code, and send it back.

---

# Boxes

A box is the older kind of group, from before Indexes. The app has no boxes page any more: it shows **Indexes**. These routes still work, for scripts that use them. For anything new, use Indexes through [MCP](#mcp).

Some boxes are **smart**: they have a `tag`, and every card with that tag is in the box on its own.

## Boxes and Indexes

- The next time the app syncs, a new box becomes an Index with the same name and cards. If an Index already has that name, the cards join it.
- **This happens once for each box.** After that, putting a card in the box or taking one out changes the box, but may not change the Index the person sees.
- So send a new box's `cards` along with it in `POST /boxes`.
- An Index made in the app doesn't show in `GET /boxes`.
- The REST API has no routes for Indexes. The MCP tools `list`, `get_index` and `edit_index` read and change them. A script can call those too, with its key (see [Connect another agent](#connect-another-agent)).

## The box model

| Property | Type | Description |
| --- | --- | --- |
| `id` | string | The box's ID. |
| `name` | string | Its name. Up to 40 letters. No two boxes share a name. |
| `tag?` | string | A smart box's tag. |
| `created` | Timestamp | When it was made. |
| `modified` | Timestamp | When it last changed. |
| `cards?` | array | `[{ "id": "…" }]`, the cards in it. Only when you get one box. |

## List boxes

`GET /boxes`

## Get a box

`GET /boxes/:id`

Returns the box with the list of cards in it.

## Create a box

`POST /boxes`

```json
{
  "name": "Design research",
  "cards": [{ "id": "0b9f6c1e-7c1d-4a55-9d2e-3f6a1b2c4d5e" }]
}
```

`name` is required. A name already in use answers `409 Conflict`. `cards` is optional.

## Put a card in a box

`PUT /boxes/:boxId/cards/:cardId`

Answers `204`. Adding a card that is already there does nothing. It may not change the Index in the app (see [Boxes and Indexes](#boxes-and-indexes)).

## Take a card out of a box

`DELETE /boxes/:boxId/cards/:cardId`

Answers `204`. The card itself stays, and so does its place in the Index the box became.

A box can't be renamed or deleted through the API. To rename or delete the Index it became, use the app, or `edit_index` through MCP.

---

# Tags

Tags are free words you put on cards. A tag comes to be the first time it is used; there is nothing to create.

## List tags

`GET /tags`

Returns every tag in use, the most recently used first.

```json
[
  { "name": "writing", "count": 14, "modified": "2026-04-01T10:30:00.000Z" },
  { "name": "tools", "count": 8, "modified": "2026-03-28T15:45:00.000Z" }
]
```

---

# Search

`GET /search?q=…`

Finds cards and returns their IDs, best match first.

| Parameter | Default | Description |
| --- | --- | --- |
| `q` (required) | | The query. URL-encode it. |
| `limit` | `100` | The most to return. Up to `2500`. |

```json
{
  "matches": [
    { "id": "0b9f6c1e-7c1d-4a55-9d2e-3f6a1b2c4d5e", "score": 1 },
    { "id": "7a1e9d3c-2b4f-4c6a-8e0d-9f1a2b3c4d5e", "score": 0.5 }
  ]
}
```

`score` goes from 0 to 1. To get the cards themselves in one step, use `GET /cards?q=…`.

Search here is by words. Finding by meaning is [Same Space](#same-space), which runs on the device.

## Query syntax

Capitals and small letters are the same.

| Write | Example | Finds |
| --- | --- | --- |
| a word | `design` | Cards with the word in the title, text, address or tags. Parts of words match too. |
| a phrase | `"design tools"` | Those exact words together. |
| two words | `design tools` | Cards with both. (`&&` between them means the same.) |
| `\|\|` | `design \|\| sketch` | Cards with either. |
| `-` | `design -figma` | Leaves out cards with the word. |

## Fields

Write `field:value`. Put the value in quotes when it has a space: `title:"plain text"`.

| Field | Example | Finds |
| --- | --- | --- |
| `tag` | `tag:reading` | Cards with that tag. |
| `type` | `type:article` | Cards of that kind. |
| `title` | `title:"plain text"` | Words in the title only. |
| `domain` | `domain:nytimes.com` | Links saved from that site. |
| `completed` | `completed:false` | Done, or not done. |
| `pinned` | `pinned:true` | Pinned to Home. |
| `box` | `box:"Design research"` | In that [box](#boxes) (by name or ID), not in an Index. In MCP, `search_cards` has `index` for that. |
| `file` | `file:image` | Keeping a picture, PDF or sound (`image`, `audio`, or `file`). |
| `created` | `created:2026-03` | Saved in that year, month or day. |
| `modified` | `modified:2026-03-01T00:00:00Z/P7D` | Changed in the 7 days from that moment. |

---

# Sessions

## Get the current session

`GET /sessions/current`

Tells you who a key acts for. Handy to check that a key works.

```json
{
  "id": "Zp3n0s8yQk2x1m7vB4c6dA",
  "account": { "name": "Ada" },
  "key": { "name": "My script", "kind": "key" },
  "isReadOnly": true,
  "created": "2026-04-08T09:00:00.000Z"
}
```

---

# MCP

MCP lets an AI agent use SY as a set of tools, right in the chat. There is nothing to code.

## The address

```
{{origin}}/mcp
```

The server speaks MCP over HTTP and signs agents in with OAuth. The server's name is **sy**.

## Connect Claude

1. In Claude, open the [Connectors page](https://claude.ai/customize/connectors).
2. Choose **Add**, then **Add custom connector**.
3. Paste the address above, and name it Sincerely Yours.
4. Keep the sign-in choice Claude picked (OAuth), and choose **Add**.
5. If you see **Connect**, choose it. Claude opens the SY app. Pick Read & write or Read only, then **Allow**.

On a Team or Enterprise plan, an Owner adds the connector first, in the organization's settings. Then each person connects.

## Connect ChatGPT

1. In ChatGPT on the web, open the [Plugins page](https://chatgpt.com/plugins).
2. Choose the plus button, then **Add custom MCP server**.
3. Name it Sincerely Yours, and paste the address above as the **Server URL**.
4. Set the sign-in to **OAuth**.
5. Read the warning, tick **I understand and want to continue**, then choose **Create as a plugin**.
6. Install the plugin. ChatGPT opens the SY app. Pick what it may do, then **Allow**.

A work or school account may need an admin to allow this.

## Connect another agent

Any agent that supports remote MCP servers with OAuth needs only the address. In Claude Code:

```bash
claude mcp add --transport http sy {{origin}}/mcp
```

An agent on your own computer that can send a header but can't sign in can use an access key instead. Send the key ID and the secret, joined by a colon:

```
Authorization: Bearer <kid>:<secret>
```

## Signing in happens on your device

When an agent asks to connect, it sends you to the SY app. Open the link **in the browser where you use the app and are signed in**. The app asks you, and only then hands the agent what it needs. Each agent you allow shows on the Extensions page, where you can disconnect it.

## Tools

Twelve tools at most, so an agent picks the right one fast. Today there are eleven.

| Tool | What it does | Cost |
| --- | --- | --- |
| `search_cards` | Find cards by a query (the same syntax as [Search](#search)), or the newest with no query. Gives 20, or up to 200 with `limit`. `index` looks only in one Index and its sections. A note on a card shows its card under `on_card`. | 3 |
| `get_card` | Read one card in full: its text, tags, files, the Indexes it is in (`in_index`), its notes in order (`notes`) or the card it sits on (`parent`), and `private`. For a canvas card, `canvas_format` (`mermaid`, `d2`, `jsoncanvas` or `canvas`) gives its board as code. | 1 |
| `get_connections` | Cards close to one card, as [Same Space](#same-space) worked them out. | 3 |
| `get_file` | Read a picture, PDF or sound as base64, up to 3 MB. Optional `optimized: true` returns a smaller image copy and adds `optimized` and `original_size` to its details. The original stays unchanged. | 1 |
| `show_card` | Displays a card in the chat, as mymind's show_object does: the text "Rendered <title>", and the card with its picture, title, short summary and a link that opens it in SY. Large static pictures automatically use an optimized copy (up to 2 MiB, from originals up to 32 MiB), loaded through a link valid for 10 minutes. Animations keep their frames, up to 3 MiB. Use `get_card` for the whole text. A card you can't read is not found. | 1 |
| `list` | `what`: `indexes` (every Index, with its count, sections, pin and Smart Indexer), `tags`, or `usage` (the limits and their warnings; free). | 1 (usage 0) |
| `get_index` | Read one Index (by id or name) as the app shows it: its sections, then its cards, in its sort. | 1 |
| `save_card` | Save one of: `content` (a note), `url` (a link), `file_base64` + `file_name` (a picture, PDF or sound, up to 3 MB), `canvas` (`{ format, code }`, a diagram), or `copy_of` (a copy of a card, inside `parent`). `parent` saves it as a note on that card; `index` lists it in an Index. With `content`: `tables` (see [Smart tables](#smart-tables)) and `files` (below). | 5 (files 10) |
| `update_card` | Change a title, tags, done, pinned, a note's text, the card it sits on (`parent`), its place among its card's notes (`position`), or a canvas board (`canvas`). A note's smart tables' columns (`tables`), and `files` placed in its text with `content`: `[{ file_base64, file_name }]`, each written where it goes as `[name](#new-file-1)`, `#new-file-2` and on, most often in a smart table's File column. A picture shows in place (made small first); a PDF or sound is kept with the card and linked as `#file-<id>`. Every file must be placed, up to 10 at a time and 3 MB each. | 5 (files 10) |
| `delete_card` | Move a card to the trash, or `restore: true` to bring it back. A card with notes keeps them as cards, unless `notes: "delete"` sends them too. | 5 |
| `edit_index` | `action`: `create`, `update` (name, description, sort, pinned, view, Smart Indexer), `delete` (the Index alone, never its cards), `add`, `remove` or `move` a card or a section. Only when the person asks. | 5 |

An agent connected as Read only sees only the first seven.

### Old tool names

The tools from before are no longer listed, but still answer by name **until March 8, 2027**. Each answer adds `deprecated: { use, ends }` and a line that says what to use instead. From that day an old name answers only with that line, as an error. Agents like Claude and ChatGPT read the new list on their own; a script that calls a tool by name should switch:

| Old name | Use instead |
| --- | --- |
| `list_cards` | `search_cards` with no `query` |
| `get_canvas` | `get_card` with `canvas_format` |
| `draw_canvas` | `save_card` with `canvas` (new), or `update_card` with `canvas` |
| `list_boxes` | `list` with `what: "indexes"` (boxes are Indexes now) |
| `list_tags` | `list` with `what: "tags"` |
| `get_usage` | `list` with `what: "usage"` |
| `save_note` | `save_card` with `content` |
| `save_link` | `save_card` with `url` |
| `save_file` | `save_card` with `file_base64` and `file_name` |
| `restore_card` | `delete_card` with `restore: true` |
| `create_box` | `edit_index` with `action: "create"` |
| `add_to_box` | `edit_index` with `action: "add"` |
| `remove_from_box` | `edit_index` with `action: "remove"` |

### Notes on cards and Indexes

The same rules as the app. A card can hold other cards as its notes, one level deep: a note can't hold notes, and a card with notes can't go inside another card. A note is private when its card is. An Index points to cards and never holds them: a card can be in many, an Index can hold others as sections (never itself), and deleting one leaves its cards. Boxes from the old Shelf show as the Indexes they become (id `box-<box id>`), and changing one makes it for real. The Smart Indexer follows a tag or a pattern over tags and never adds a private card. Changes wait on Drive until the app syncs, like every other change.

### Card IDs

Every tool that takes a card (`id`, or `card_id` for `get_file`) takes its full ID or its short ID: the first 8 characters, the way the app and `[[b659ef49]]` links name a card. Any start of the ID works from 6 characters on. When no card matches, the tool says "No card matches that ID. Short IDs must be at least 6 characters." When more than one card starts that way, it says "Ambiguous ID" and lists each one's full ID and title, so send more characters. Cards in the trash count. `get_card`, `search_cards` and `save_card` give both `id` and `short_id`, and a note's text keeps `[[short_id]]` links as written, so they stay links in the app. A card that only holds a file has the type `file` and its file's name as its title.

## Think before you connect

Connecting gives the agent your cards, private notes too. What it reads may be kept or used by its maker under their own rules. Connect only agents you trust, and prefer Read only.

---

# Naming

SY's API uses the app's own words, so what you see in the app is what the API calls it:

| In the app | In the API |
| --- | --- |
| Card | `card` (`/cards`) |
| Note on a card | `parent` and `notes` |
| Index | `index`, through MCP (`list`, `get_index`, `edit_index`) |
| Box (from before Indexes) | `box` (`/boxes`) |
| Tag | `tag` (`/tags`) |
| Pin | `pinned` |
| Picture, PDF, sound | `file` (`/files`) |
| Same Space | `connections` |
| Canvas | `canvas` |

The beta used the names "object" and "space" for cards and boxes. Those names are gone now.

---

# Example SDK

A small client you can copy. It signs each request and waits after a `429`.

```js
import crypto from "node:crypto";

const BASE = "{{origin}}";

export class SY {
  #kid;
  #secret;
  #userAgent;
  #waitUntil = 0;

  constructor(kid, secret, userAgent) {
    this.#kid = kid;
    this.#secret = Buffer.from(secret, "base64");
    this.#userAgent = userAgent;
  }

  listCards(params = {}) {
    return this.#send("GET", "/api/v1/cards?" + new URLSearchParams(params));
  }
  getCard(id) {
    return this.#send("GET", "/api/v1/cards/" + id);
  }
  createCard(body) {
    return this.#send("POST", "/api/v1/cards", body);
  }
  connections(id) {
    return this.#send("GET", `/api/v1/cards/${id}/connections`);
  }
  usage() {
    return this.#send("GET", "/api/v1/usage");
  }

  async #send(method, pathAndQuery, body) {
    const wait = this.#waitUntil - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const path = pathAndQuery.split("?")[0];
    const res = await fetch(BASE + pathAndQuery, {
      method,
      headers: {
        Authorization: "Bearer " + this.#sign(method, path),
        "User-Agent": this.#userAgent,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const t = /t=(\d+)/.exec(res.headers.get("RateLimit") || "");
      this.#waitUntil = Date.now() + (t ? Number(t[1]) : 60) * 1000;
    }
    if (!res.ok) throw Object.assign(new Error("SY API error"), await res.json());
    return res.status === 204 ? null : res.json();
  }

  #sign(method, path) {
    const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    const iat = Math.floor(Date.now() / 1000);
    const data = b64url({ alg: "HS256", kid: this.#kid }) + "." + b64url({ method, path, iat, exp: iat + 300 });
    return data + "." + crypto.createHmac("sha256", this.#secret).update(data).digest("base64url");
  }
}
```

```js
const sy = new SY(KID, SECRET, "my-script/1.0");

await sy.createCard({ url: "https://example.com" });
const unread = await sy.listCards({ q: "type:article completed:false" });
const usage = await sy.usage();
if (usage.warnings.length) console.warn(usage.warnings.join("\n"));
```

---

# LLM Instructions

One block that sums up the whole SY API. Paste it into Claude, ChatGPT, Cursor or any other model before asking it to write code against the API.

````
# SY API (Sincerely Yours Extensions API)

Base URL: `{{origin}}/api/v1`. JSON unless noted.

SY is a private journal and card keeper. A "card" is anything saved (note, link, picture, PDF, sound, canvas). A card can hold other cards as its notes, one level deep. An "Index" is a named list of cards (read and changed through MCP only). A "box" is the older group from before Indexes. The data lives in the user's own Google Drive backup: the API reads it from there, and writes wait on Drive until the user's app syncs (reads through the API show them at once).

## Authentication

Every request needs a fresh HS256 JWT signed with an access key from the app's Extensions page. A key has a `kid` (starts with `sy_`) and a base64 `secret`.

- Header: `{ "alg": "HS256", "kid": "<kid>" }`
- Claims: `method` (uppercase), `path` (full path without query, e.g. `/api/v1/cards`), `iat`, `exp` (Unix seconds; use `iat + 300`).
- Each segment is base64url without padding. Sign `header.payload` with HMAC-SHA256 using the base64-decoded secret.

Send `Authorization: Bearer <jwt>` and a `User-Agent` header (required).

Keys are `Read only` or `Read & write`. A read-only key gets `403` on writes.

## Errors

`application/problem+json`: `{ "type": "<PascalCase>", "status": <int>, "detail": "<text>" }`. Branch on `type`.
`400` BadRequest, `401` Unauthorized, `403` Forbidden, `404` NotFound, `406` NotAcceptable, `409` Conflict or Ambiguous (a short ID fits several cards), `413` PayloadTooLarge (file over 4 MB, or diagram code over 200,000 characters), `415` UnsupportedMediaType, `422` Unprocessable, `429` RateLimited, `500` InternalServerError, `503` Unavailable.

## Credits and usage

600 credits per 5 minutes per key. Usage check free (0); read 1; search and connections 3; write 5; upload 10. Headers: `RateLimit-Policy`, `RateLimit` (`r` left, `t` seconds to reset), `RateLimit-Cost`. After `429`, wait `t` seconds. `GET /usage` returns credits, waiting changes, Drive space and `warnings`: check it before large jobs.

Size: a whole request is at most 4.5 MB; a file is at most 4 MB through the API. A card's text holds up to 2,000,000 characters, a title 300, and a card 30 tags of up to 40 letters.

## Card

`{ id, type, title, summary?, excerpt, content?: { type: "text/markdown", body }, tables?: [{ table, columns: [{ name, type }] }], source?: { url }, tags: [{ name }], boxes: [{ id }], files?: [{ id, name, type, size, kind, width?, height?, duration?, url }], completed: boolean, pinned?: Timestamp, created, modified, deleted?: Timestamp, parent?: { id, title, number }, notes?: [{ id, title, number }], private?: boolean }`

`:id` in an address is the full ID, never the 8-character short one. `parent` in a body takes either.

Endpoints:

- `GET /cards`: list, newest first, with notes on cards (they have `parent`) and private cards (`private: true`) included. Query: `q` (search syntax, best first, max 1000), `id` (repeatable), `boxId`, `include=content`, `limit` (default 1000, max 10000). `Accept: application/jsonl` streams every match.
- `POST /cards`: JSON with exactly one of `url`, `content` (string or `{ type, body }`) or `canvas` (below), plus optional `title`, `tags`, `boxes`, `parent` (a card's ID: saved as a note on it) and, with `content`, `tables` (smart table columns: `[{ "table": 1, "columns": ["text", "checkbox", { "type": "select", "options": [{ "name": "Done", "color": "green" }] }] }]`; types: text, number, file, select, multi, date, checkbox, url, email, phone). Or `multipart/form-data` with a `file` part (picture, PDF or sound, up to 4 MB) and optional `content`, `title`, `tags` (JSON list), `boxes` (JSON list). `201` with the card. A link saved before returns the existing card with `200`.
- `GET /cards/:id`: one card with content (works for a card in the trash; it has `deleted`).
- `GET /cards/:id/content`: text as `text/markdown`.
- `PATCH /cards/:id`: body `{ title?, completed?, parent? }`, at least one. `parent` moves the card inside another as a note; `null` or `""` makes it a card of its own. `422` when the card has notes itself, or when `parent` is a note.
- `PUT /cards/:id/content`: replace a written note's text (`Content-Type: text/markdown`). `422` for link cards and canvases. Read the content first: keep `![name](#picture-N)` to keep a picture, and the `{: smart=…}` line after a table to keep its column types. `[[short ID]]` links to a card.
- `POST /cards/:id/tags`, `DELETE /cards/:id/tags`: body `[{ name }]`.
- `POST /cards/:id/boxes`: body `[{ id }]`.
- `POST /cards/:id/pin`, `DELETE /cards/:id/pin`: up to 100 pinned cards.
- `POST /cards/:id/files`: multipart with a `file` part. Up to 10 files per card.
- `GET /cards/:id/files/:fileId`: the original file's bytes (up to 4,000,000). Add `?optimized=1` for a compact image copy (static: at most 2 MiB and 2560 px; originals up to 32 MiB). Animation is preserved, up to 3 MiB. `X-Original-Size` and `X-Image-Optimized` describe the copy; the original is unchanged.
- `GET /cards/:id/connections?images=1&limit=24`: Same Space's nearest cards: `{ ready, connections: [{ id, type, title, score (0 to 1), threads }] }`.
- `GET /cards/:id/canvas`: a canvas board as JSON. `422` if not a canvas. `?format=mermaid|d2|jsoncanvas|canvas` (and `&page=1`) gives it as diagram code: `{ code, format, pages }`.
- `POST /cards` with `{ "title": "…", "canvas": { "format": "mermaid" | "d2" | "jsoncanvas" | "canvas", "code": "…" } }`: makes a canvas card from diagram code (Mermaid `flowchart`/`graph`/`mindmap`, D2, JSON Canvas, or SY canvas code). SY lays out Mermaid and D2. `201` with the card; unreadable lines are listed in `warnings`; `422` when nothing can be drawn. Code is up to 200,000 characters.
- `PUT /cards/:id/canvas` with `{ "format", "code", "page"?, "page_name"? }`: redraws one page of a canvas card (the whole board for `canvas`). Things whose names stay keep their place and look; new names are placed near what they join; missing names are removed; drawings, pictures, icons and comments stay. Read the page as code first, edit it, send it back.
- `DELETE /cards/:id`: to the trash (`204`), for 30 days. Its notes stay, as cards of their own. `POST /cards/:id/restore`: out of the trash.

Card types, by what the user wants: note (plain text), checklist (most lines `- [ ]`), quote (text in quote marks, author after a dash), code (fenced block), table (Markdown table), contact (2 to 8 short lines, name first), countdown (one line: name and date), palette (only colors), image (one picture), gallery (several pictures), pdf (a PDF), audio (a sound), canvas (a diagram from code: send `canvas` with a format and code, or draw it in the app). A link's type is decided by the app when it reads the page: YouTube video, Wikipedia, GitHub repo, article, social posts, and so on.

## Box

`{ id, name, tag?, created, modified, cards?: [{ id }] }`. `tag` marks a smart box that holds every card with that tag.

Boxes are from before Indexes. The app turns each new box into an Index once, at its next sync; later changes to the box may not reach that Index. Send `cards` with `POST /boxes`, or use MCP's `edit_index` to change an Index.

- `GET /boxes`, `GET /boxes/:id`
- `POST /boxes`: body `{ name (required, max 40), cards?: [{ id }] }`. Duplicate name is `409`.
- `PUT /boxes/:boxId/cards/:cardId`, `DELETE /boxes/:boxId/cards/:cardId`: `204`.

## Tags

- `GET /tags`: `[{ name, count, modified }]`, most recently used first.
- `private`, `nsfw` and `hidden` are reserved: a card with one is hidden in the app until searched for. Add or remove them only when the user asks.

## Search

- `GET /search?q=…&limit=…`: `{ matches: [{ id, score }] }`, score 0 to 1. Default limit 100, max 2500.

Query syntax (case-insensitive): words (all must match; parts of words match), `"exact phrase"`, `a || b`, `-word`. Fields: `tag:`, `type:`, `title:`, `domain:`, `completed:true|false`, `pinned:true|false`, `box:<name or id>`, `file:image|audio|file`, `created:` and `modified:` (`2026`, `2026-03`, `2026-03-01`, or `2026-03-01T00:00:00Z/P7D`). Quote values with spaces. URL-encode the whole query.

## Usage

- `GET /usage`: free. `{ key, credits, waiting_changes, drive, limits, warnings }`.

## Session

- `GET /sessions/current`: `{ id, account: { name }, key: { name, kind }, isReadOnly, created }`.

## MCP

Remote MCP server at `{{origin}}/mcp` (OAuth 2.1 with PKCE and dynamic client registration). Server name `sy`. Tools (twelve at most): `search_cards`, `get_card`, `get_connections`, `get_file`, `show_card`, `list`, `get_index`, `save_card`, `update_card`, `delete_card`, `edit_index`. Tools take a card's full or short ID (its first 8 characters). Older tool names answer, unlisted, until 2027-03-08. Scripts and local agents may send `Authorization: Bearer <kid>:<secret>` instead of signing in. Indexes can only be read and changed here: `list` with `what: "indexes"`, `get_index`, `edit_index`.
````
