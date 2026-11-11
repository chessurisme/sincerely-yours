# Introduction

The Sincerely Yours Extensions API lets you reach your cards from outside the app. Write a small script for your own use, or connect the AI agent you already talk to (Claude, ChatGPT, and others) through MCP.

> **Beta.** The API is new. It is good enough to build on, but names and shapes may still change.

## How Sincerely Yours works

Everything you save is a **card**. The API calls a card an **object**: a note you wrote, or a link you saved (an article, a video, a book, a song, and many more kinds). Objects carry **tags**, sit in **spaces** (the boxes on your Shelf), and can be found with a search query.

| In the app | In the API |
| --- | --- |
| Card | Object |
| Box (on the Shelf) | Space |
| Tag | Tag |
| The board (pinned cards) | Pin |
| Done (read, watched, bought) | `completed` |
| Trash | `deleted` |

## Where your cards live

This matters, because it is different from most APIs.

Sincerely Yours keeps your cards **on your device**, with a backup in **your own Google Drive**. There is no Sincerely Yours database with your cards in it. So the API works like this:

- **Reading.** The server reads your Google Drive backup, using a Google sign-in sealed inside your key. It keeps no copy. (A busy server may hold what it just read in memory for a few minutes, never on disk.)
- **Writing.** The server never rewrites your backup. It leaves each change on your Drive as a small waiting file. The API shows the change to you right away. Your app takes it in the next time it syncs, as if you had made it there.

What this means for you:

- **Google Drive backup must be on** in the app (Settings, Security & Data).
- **The backup lock must be off.** A backup locked with a password can only be read by your own devices. The API answers `403` for a locked backup.
- **The API sees what your backup has.** A card you just wrote shows in the API after the app has synced it.
- **Changes you make by API show in the app after its next sync** (opening the app is enough).
- **A link you save becomes a full card when the app opens.** Until then it is a note holding the address.

## Base URL

```
{{origin}}/api/v1
```

## A first request

```bash
curl {{origin}}/api/v1/objects?limit=5 \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIs..." \
  -H "User-Agent: my-script/1.0"
```

## Requests

Every request must send a `User-Agent` header naming your app. Requests with a JSON body must set `Content-Type: application/json`. All times are ISO 8601 in UTC.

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
| `path` | The request path, without the query: `/api/v1/objects`. |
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

const token = sign(KID, SECRET, "GET", "/api/v1/objects");
const res = await fetch("{{origin}}/api/v1/objects", {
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
| Read only | List, read and search. It cannot change anything. |
| Read & write | Everything above, plus add, change and delete. |

**Important:** a Read & write key can move your cards to the trash. Give that level only to something that truly needs to write.

## Content scope

There is one scope today: **everything**. A key sees every card in your backup, private notes too. Finer scopes may come later.

## How turning a key off works

The list of your keys is kept in **your** Google Drive, next to your backup. The server checks that list on every request. Deleting a key on the Extensions page takes it off the list, so it stops working at once, everywhere.

Signing out of Google on one device does not turn keys off. Removing Sincerely Yours at [myaccount.google.com/permissions](https://myaccount.google.com/permissions) turns off every key and every device.

---

# Rate Limits

Usage is counted in credits.

| Action | Cost |
| --- | --- |
| Read (list, get, tags, spaces) | 1 |
| Search (`/search`, or `/objects?q=`) | 3 |
| Write (create, change, delete) | 5 |

Each key has **600 credits every 5 minutes**. Go over and the API answers `429 Too Many Requests` until the window ends.

> **Honest note.** The count is kept in the server's memory. It is a brake against a runaway script, not an exact meter: after a quiet spell the count starts fresh. Google Drive has its own limits behind it. If Drive asks for a pause, the API answers `503`.

## RateLimit headers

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

## Waiting changes

Changes you make wait on your Drive until the app syncs. At most **200** may wait at once. After that, writes answer `503` until you open the app.

---

# Error Handling

Errors use normal HTTP status codes and a small JSON body (RFC 9457). The `Content-Type` is `application/problem+json`.

```json
{
  "type": "NotFound",
  "status": 404,
  "detail": "No object with that ID exists."
}
```

Branch on `type`. The `detail` text is for people and may change.

| Status | Type | Meaning |
| --- | --- | --- |
| 200 | | It worked. |
| 201 | | Created. |
| 204 | | It worked, and there is nothing to send back. |
| 400 | BadRequest | The request is malformed or missing something. |
| 401 | Unauthorized | The token is missing or wrong, or the key was deleted. |
| 403 | Forbidden | The key is read only, or the backup is locked with a password. |
| 404 | NotFound | Nothing with that ID. |
| 406 | NotAcceptable | Content was asked for in a format the API can't give. |
| 409 | Conflict | A space with that name exists already. |
| 415 | UnsupportedMediaType | The content type isn't supported. |
| 422 | Unprocessable | Well formed, but it can't be done (the board is full, the note is empty). |
| 429 | RateLimited | Out of credits. See the `RateLimit` header. |
| 500 | InternalServerError | Our mistake. Safe to try again. |
| 503 | Unavailable | Google Drive can't be reached, or too many changes are waiting. Try later. |

---

# Objects

An object is a card: a note you wrote or a link you saved.

## The object model

| Property | Type | Description |
| --- | --- | --- |
| `id` | string | The card's ID. |
| `type` | string | The kind of card: `note`, `checklist`, `quote`, `article`, `wikipedia`, `video`, `book`, `music`, `repo`, `recipe`, `image`, `pdf`, and more. |
| `title` | string | The title. For a note without one, its first line. |
| `summary?` | string | A link card's summary, when it has one. |
| `excerpt` | string | The first 280 letters of the text. |
| `content?` | Content | The whole text as Markdown: `{ "type": "text/markdown", "body": "…" }`. Always there when you get one object. In a list, only with `?include=content`. Pictures pasted into a note are left out. |
| `source?` | object | `{ "url": "…" }`, where a link card came from. |
| `tags` | array | `[{ "name": "reading" }]` |
| `spaces` | array | `[{ "id": "…" }]`, the boxes it is in. |
| `completed` | boolean | Marked done (read, watched, bought). |
| `pinned?` | Timestamp | When it was pinned to the board. Missing when it isn't pinned. |
| `created` | Timestamp | When it was saved. |
| `modified` | Timestamp | When it last changed. |
| `deleted?` | Timestamp | Only on a card in the trash: when it was put there. |

```json
{
  "id": "0b9f6c1e-7c1d-4a55-9d2e-3f6a1b2c4d5e",
  "type": "article",
  "title": "The Art of Plain Text",
  "summary": "Why plain text outlasts every format.",
  "excerpt": "Plain text is the most portable, future-proof format…",
  "source": { "url": "https://example.com/plain-text" },
  "tags": [{ "name": "writing" }, { "name": "tools" }],
  "spaces": [{ "id": "5d0c1a52-0f6e-4f0a-8a59-0f0d7f0e4b11" }],
  "completed": false,
  "created": "2026-03-01T12:00:00.000Z",
  "modified": "2026-03-01T12:00:00.000Z"
}
```

## List objects

`GET /objects`

Returns your cards, the newest first. Cards in the trash are left out.

| Parameter | Default | Description |
| --- | --- | --- |
| `q` | | A search query. See [Search](#search). Results come best match first. |
| `id` | | Only these IDs. Repeat it: `?id=…&id=…`. |
| `spaceId` | | Only cards in this space. |
| `include` | | `content` adds each card's whole text. |
| `limit` | `1000` | The most to return. Up to `10000`, or `1000` with `q`. |

Send `Accept: application/jsonl` to get every match as one JSON object per line, with no limit.

```
GET /api/v1/objects?limit=100
GET /api/v1/objects?q=tag%3Areading%20completed%3Afalse
GET /api/v1/objects?spaceId=5d0c1a52-0f6e-4f0a-8a59-0f0d7f0e4b11&include=content
```

## Create an object

`POST /objects`

Saves a link or a written note. Send **exactly one** of `url` or `content`.

| Property | Type | Description |
| --- | --- | --- |
| `url` | string | A web address to save. |
| `content` | string or Content | A note. A plain string is read as Markdown. |
| `title` | string | A title. Optional. |
| `tags` | array | `[{ "name": "work" }]`. Plain strings work too. |
| `spaces` | array | `[{ "id": "…" }]`, boxes to put it in. |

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

Answers `201 Created` with the new object.

If you save a link that is already one of your cards, you get **that card** back with `200 OK`, and nothing new is made.

A saved link starts as a note that holds the address. The app reads the page and turns it into a full card (with its title, picture and text) the next time it opens.

Uploading files is not supported yet.

## Get an object

`GET /objects/:id`

Returns one object with its `content`. A card in the trash can still be read by its ID; it has a `deleted` time.

## Get object content

`GET /objects/:id/content`

Returns only the text, as `text/markdown`.

## Update an object

`PATCH /objects/:id`

Send only what should change.

| Property | Type | Description |
| --- | --- | --- |
| `title` | string | A new title. |
| `completed` | boolean | Mark it done, or `false` to clear that. |

## Update object content

`PUT /objects/:id/content`

Replaces the whole text of a **written note**. Send the new Markdown as the body, with `Content-Type: text/markdown`. Answers `422` for a link card, a canvas, or a card made of files.

The app keeps earlier copies of a note's writing, so a replaced text can be found again on the device.

## Add tags

`POST /objects/:id/tags`

```json
[{ "name": "design" }, { "name": "inspiration" }]
```

Tags are kept in small letters. Adding a tag that is already there does nothing.

## Remove tags

`DELETE /objects/:id/tags`

Same body as adding. Removing a tag that isn't there does nothing.

## Add an object to spaces

`POST /objects/:id/spaces`

```json
[{ "id": "5d0c1a52-0f6e-4f0a-8a59-0f0d7f0e4b11" }]
```

## Pin and unpin

`POST /objects/:id/pin` pins a card to the board at the top of home. The board holds 10 cards; one more answers `422`.

`DELETE /objects/:id/pin` takes it off. Doing either twice is the same as once.

## Delete an object

`DELETE /objects/:id`

Moves the card to the trash. Answers `204`. It can be restored for 30 days, here or in the app (type `trash` in the search).

## Restore an object

`POST /objects/:id/restore`

Brings a card back from the trash.

---

# Spaces

A space is a box on your Shelf: a named group of cards. A card can be in many boxes.

Some boxes are **smart**: they have a `tag`, and every card with that tag is in the box on its own.

## The space model

| Property | Type | Description |
| --- | --- | --- |
| `id` | string | The box's ID. |
| `name` | string | Its name. Up to 40 letters. No two boxes share a name. |
| `tag?` | string | A smart box's tag. |
| `created` | Timestamp | When it was made. |
| `modified` | Timestamp | When it last changed. |
| `objects?` | array | `[{ "id": "…" }]`, the cards in it. Only when you get one space. |

## List spaces

`GET /spaces`

## Get a space

`GET /spaces/:id`

Returns the space with the list of cards in it.

## Create a space

`POST /spaces`

```json
{
  "name": "Design research",
  "objects": [{ "id": "0b9f6c1e-7c1d-4a55-9d2e-3f6a1b2c4d5e" }]
}
```

`name` is required. A name already in use answers `409 Conflict`. `objects` is optional.

## Add an object to a space

`PUT /spaces/:spaceId/objects/:objectId`

Answers `204`. Adding a card that is already there does nothing.

## Remove an object from a space

`DELETE /spaces/:spaceId/objects/:objectId`

Answers `204`. The card itself stays.

Renaming and deleting a box are done in the app for now.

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

`score` goes from 0 to 1. To get the cards themselves in one step, use `GET /objects?q=…`.

Search here is by words. Finding by meaning (Same Space) runs only on your device.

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
| `pinned` | `pinned:true` | On the board. |
| `space` | `space:"Design research"` | In that box (by name or ID). |
| `created` | `created:2026-03` | Saved in that year, month or day. |
| `modified` | `modified:2026-03-01T00:00:00Z/P7D` | Changed in the 7 days from that moment. |

---

# MCP

MCP lets an AI agent use your cards as a tool, right in the chat. There is nothing to code.

## The address

```
{{origin}}/mcp
```

The server speaks MCP over HTTP (Streamable HTTP) and signs agents in with OAuth.

## Connect Claude

1. In Claude, open **Settings**, then **Connectors**.
2. Choose **Add custom connector**.
3. Name it Sincerely Yours and paste the address above.
4. Claude opens the Sincerely Yours app. Pick Read & write or Read only, then **Allow**.

## Connect ChatGPT

1. In ChatGPT on the web, open **Settings**, then **Apps** (or Connectors).
2. Choose **Create**, name it Sincerely Yours, and paste the address above.
3. Set **Authentication** to **OAuth**.
4. ChatGPT opens the Sincerely Yours app. Pick what it may do, then **Allow**.

## Connect another agent

Any agent that supports remote MCP servers with OAuth needs only the address. In Claude Code:

```bash
claude mcp add --transport http sincerely-yours {{origin}}/mcp
```

An agent on your own computer that can send a header but can't sign in can use an access key instead. Send the key ID and the secret, joined by a colon:

```
Authorization: Bearer <kid>:<secret>
```

## Signing in happens on your device

When an agent asks to connect, it sends you to the Sincerely Yours app. Open the link **in the browser where you use the app and are signed in**. The app asks you, and only then hands the agent what it needs. Each agent you allow shows on the Extensions page, where you can disconnect it.

## Tools

| Tool | What it does |
| --- | --- |
| `search` | Find cards by a query (the same syntax as [Search](#search)). |
| `fetch` | Read one card in full. |
| `list_cards` | List cards, newest first. |
| `list_spaces` | List boxes. |
| `list_tags` | List tags. |
| `save_note` | Write a new note. |
| `save_link` | Save a web address. |
| `update_card` | Change a title, tags, done, pinned, or a note's text. |
| `delete_card` | Move a card to the trash. |
| `restore_card` | Bring a card back from the trash. |
| `create_space` | Make a box. |
| `add_to_space` | Put a card in a box. |
| `remove_from_space` | Take a card out of a box. |

An agent connected as Read only sees only the first five.

## Think before you connect

Connecting gives the agent your cards, private notes too. What it reads may be kept or used by its maker under their own rules. Connect only agents you trust, and prefer Read only.

---

# Example SDK

A small client you can copy. It signs each request and waits after a `429`.

```js
import crypto from "node:crypto";

const BASE = "{{origin}}";

export class SincerelyYours {
  #kid;
  #secret;
  #userAgent;
  #waitUntil = 0;

  constructor(kid, secret, userAgent) {
    this.#kid = kid;
    this.#secret = Buffer.from(secret, "base64");
    this.#userAgent = userAgent;
  }

  listObjects(params = {}) {
    return this.#send("GET", "/api/v1/objects?" + new URLSearchParams(params));
  }
  getObject(id) {
    return this.#send("GET", "/api/v1/objects/" + id);
  }
  createObject(body) {
    return this.#send("POST", "/api/v1/objects", body);
  }
  search(q) {
    return this.#send("GET", "/api/v1/search?" + new URLSearchParams({ q }));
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
    if (!res.ok) throw Object.assign(new Error("Sincerely Yours API error"), await res.json());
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
const client = new SincerelyYours(KID, SECRET, "my-script/1.0");

await client.createObject({ url: "https://example.com" });
const unread = await client.listObjects({ q: "type:article completed:false" });
```

---

# LLM Instructions

One block that sums up the whole API. Paste it into Claude, ChatGPT, Cursor or any other model before asking it to write code against the API.

````
# Sincerely Yours Extensions API

Base URL: `{{origin}}/api/v1`. JSON unless noted. No version in the path beyond `/v1`.

Sincerely Yours is a private journal and card keeper. A card is called an "object"; a box of cards is a "space". The data lives in the user's own Google Drive backup: the API reads it from there, and writes wait on Drive until the user's app syncs (reads through the API show them at once).

## Authentication

Every request needs a fresh HS256 JWT signed with an access key from the app's Extensions page. A key has a `kid` (starts with `sy_`) and a base64 `secret`.

- Header: `{ "alg": "HS256", "kid": "<kid>" }`
- Claims: `method` (uppercase), `path` (full path without query, e.g. `/api/v1/objects`), `iat`, `exp` (Unix seconds; use `iat + 300`; more than an hour ahead is refused).
- Each segment is base64url without padding. Sign `header.payload` with HMAC-SHA256 using the base64-decoded secret.

Send `Authorization: Bearer <jwt>` and a `User-Agent` header (required).

Keys are `Read only` or `Read & write`. A read-only key gets `403` on writes.

## Errors

`application/problem+json`: `{ "type": "<PascalCase>", "status": <int>, "detail": "<text>" }`. Branch on `type`.
`400` BadRequest, `401` Unauthorized, `403` Forbidden (read-only key, or backup locked with a password), `404` NotFound, `406` NotAcceptable, `409` Conflict, `415` UnsupportedMediaType, `422` Unprocessable, `429` RateLimited, `500` InternalServerError, `503` Unavailable (Google Drive unreachable, or 200 changes already waiting for the app).

## Rate limits

600 credits per 5 minutes per key. Read 1, search 3, write 5. Headers: `RateLimit-Policy: "burst";q=600;w=300`, `RateLimit: "burst";r=<left>;t=<seconds to reset>`, `RateLimit-Cost`. After `429`, wait `t` seconds.

## Object

`{ id, type, title, summary?, excerpt, content?: { type: "text/markdown", body }, source?: { url }, tags: [{ name }], spaces: [{ id }], completed: boolean, pinned?: Timestamp, created, modified, deleted?: Timestamp }`

`type` is the kind of card: `note`, `checklist`, `quote`, `article`, `wikipedia`, `video`, `book`, `music`, `repo`, `recipe`, `image`, `pdf`, and others. `content` is always present on a single object; in lists only with `?include=content`.

Endpoints:

- `GET /objects` — list, newest first. Query: `q` (search syntax; best match first; max 1000), `id` (repeatable), `spaceId`, `include=content`, `limit` (default 1000, max 10000). `Accept: application/jsonl` streams every match, one JSON per line.
- `POST /objects` — body: exactly one of `url` or `content` (string or `{ type: "text/markdown" | "text/plain", body }`), plus optional `title`, `tags` (`[{ name }]` or strings), `spaces` (`[{ id }]`). `201` with the object. A link saved before returns the existing object with `200`. A new link is a note holding the address until the user's app opens and reads the page. No file uploads.
- `GET /objects/:id` — one object with content. Works for a card in the trash (it has `deleted`).
- `GET /objects/:id/content` — the text as `text/markdown`.
- `PATCH /objects/:id` — body `{ title?, completed? }`.
- `PUT /objects/:id/content` — replace a written note's whole text; body is Markdown with `Content-Type: text/markdown`. `422` for link cards.
- `POST /objects/:id/tags`, `DELETE /objects/:id/tags` — body `[{ name }]`. Idempotent.
- `POST /objects/:id/spaces` — body `[{ id }]`.
- `POST /objects/:id/pin`, `DELETE /objects/:id/pin` — the board holds 10; one more is `422`.
- `DELETE /objects/:id` — to the trash, `204`. Recoverable for 30 days.
- `POST /objects/:id/restore` — out of the trash.

## Spaces

`{ id, name, tag?, created, modified, objects?: [{ id }] }` (`objects` only on a single space; `tag` marks a smart box that holds every card with that tag).

- `GET /spaces`, `GET /spaces/:id`
- `POST /spaces` — body `{ name (required, max 40), objects?: [{ id }] }`. Duplicate name is `409`.
- `PUT /spaces/:spaceId/objects/:objectId`, `DELETE /spaces/:spaceId/objects/:objectId` — `204`. Idempotent.

## Tags

- `GET /tags` — `[{ name, count, modified }]`, most recently used first.

## Session

- `GET /sessions/current` — `{ id, account: { name }, key: { name, kind }, isReadOnly, created }`.

## Search

- `GET /search?q=…&limit=…` — `{ matches: [{ id, score }] }`, score 0 to 1. Default limit 100, max 2500.

Query syntax (case-insensitive): words (all must match; parts of words match), `"exact phrase"`, `a || b`, `-word`. Fields: `tag:`, `type:`, `title:`, `domain:`, `completed:true|false`, `pinned:true|false`, `space:<name or id>`, `created:` and `modified:` (`2026`, `2026-03`, `2026-03-01`, or `2026-03-01T00:00:00Z/P7D`). Quote values with spaces. URL-encode the whole query.

## MCP

Remote MCP server at `{{origin}}/mcp` (Streamable HTTP, OAuth 2.1 with PKCE and dynamic client registration). Tools: `search`, `fetch`, `list_cards`, `list_spaces`, `list_tags`, `save_note`, `save_link`, `update_card`, `delete_card`, `restore_card`, `create_space`, `add_to_space`, `remove_from_space`. Local agents may send `Authorization: Bearer <kid>:<secret>` instead of signing in.
````
