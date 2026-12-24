# Extensions API and MCP

Reaching the cards from other apps and AI agents.

Other apps and AI agents reach the cards through `api/v1.js` (REST, at
`/api/v1/…`) and `api/mcp.js` (MCP at `/mcp`, with its OAuth sign-in). The
reference is `docs/api.md`, shown at `/api` by `api-docs.html` and
`src/api-docs/` (a page of its own, like `privacy.html`). Change the API and
that file together, its LLM Instructions block at the end too: it says everything
again in short. `tests/api-docs.test.js` checks its tool names, card types and
limits against the code. The steps to connect Claude and ChatGPT are there and in
`controllers/settings/extensions.js: AGENTS`; both apps move their menus, so look
them up again when changing either. `vercel.json` maps the addresses; `vite.config.js` does
the same in dev. The API is named SY in its docs and MCP server ("sy").
New routes go in `api/v1.js` or `api/mcp.js`, not as new files in `api/`.

## No database

The server reads the caller's Drive backup
(`api/_api-drive.js`) with a Google refresh token sealed inside the key or
the agent's token (`api/_api-auth.js`, AES-GCM under `API_SECRET` with each kind's prefix sealed in, and a grant's `from` checked against its list entry's `kind`; or one
made from `GOOGLE_CLIENT_SECRET`). A locked backup can't be read (403).
A changed volume goes up as a new file under the same name while the old one
stays a while, so `loadMind` reads each volume by the list's `fileId` (by
name only for an old list, then the newest file of that number).

## Writes are ops

The server never rewrites the backup. Each change is a
small Drive file, `sy-api-op-…`. `models/api-ops.js: applyOps` is the one
place that says what an op does: the server lays waiting ops over what it
reads, and the app takes them in during a sync (`controllers/api-inbox.js`,
loaded by `controllers/sync.js` when a sync runs, and saved in one durable commit), then removes the files once the backup
is up. A new kind of write is a new op there, with a test in `tests/api.test.js`.

## Boxes in REST

REST still has `/boxes`, and no routes for Indexes (MCP has those). The app turns a
box into an Index once (`models/index-rules.js: shelvesToIndexes`), so a later
`PUT` or `DELETE /boxes/:id/cards/:id` changes the box and not the Index the
person sees. The docs say so.

## Keys

`sy-api-keys.json` on Drive lists the live keys and agents; only
the app writes it (`controllers/settings/extensions.js`, loaded on demand
with its CSS). The server checks it on every request, so deleting an
entry turns the key off. The server writes last-used times to
`sy-api-seen.json` and nothing else.

## Agent sign-in

`/oauth/authorize` is the app itself: `router.js` puts
the request aside and opens `#/extensions/connect`, where the person
allows it. Client ids, codes and tokens are sealed notes, not stored rows.

## Twelve tools at most

`api/mcp.js: TOOLS` is what an agent is shown (it throws past `MAX_TOOLS`); one tool does each kind of job, by its arguments (`save_card` takes a note, link, file, canvas or copy; `list` takes `what`). The tools from before are `OLD_TOOLS`: answered by name, never listed, each answer naming its replacement (`oldToolNotice`, `REPLACED_BY`) until `OLD_TOOLS_END` (2027-03-08), then only an error that says so; delete them after that. Notes on cards (`order`, `copy`, `delete` `withNotes` ops) and Indexes (`index.*` ops, `_api-core.js: indexesOf`, which shows unmerged shelves as their Indexes, and `editIndex`) follow the app's rules in `models/child-cards.js` and `models/index-rules.js`; `api-inbox.js` saves `indexes` when they change.

## Smart tables through the API

`get_card` and REST `content` show a note's pasted pictures as `![name](#picture-N)` and keep a smart table's `{: smart=…}` line; `tables` lists each smart table's columns by name (`models/smart-table-text.js: smartTablesOf`, `withPicturePlaces`; `_api-objects.js: editable`). `_api-core.js: replaceContent` puts pictures back (`withPicturesBack`), keeps tables smart by column name when an AI drops the line or moves columns (`keepSmartTables`, tested), takes `tables` to set columns, and places `files` written as `[name](#new-file-N)`: pictures as small data: links (`optimizedImage(…, "card")`), PDFs and sounds as attachments linked `#file-<id>` (`placeFiles`).

## Card IDs in MCP

Every MCP tool that takes a card runs its id through
`_api-core.js: resolveCardId` (full id, or a start of 6+ characters such as
the app's 8-character short id; trash counts; more than one match is a 409
"Ambiguous ID"). The REST routes still take the full id, all but a body's `parent` (`parentInput`). `[[links]]` are
saved unescaped (`markdown-schema.js: esc`), and older escaped ones are read
back plain (`_api-objects.js: unescapeWikilinks`).

- `api/_api-core.js` holds what both servers can do; `api/_api-objects.js`
is how a card looks from outside and the API's own small search;
`api/_api-files.js` checks uploads by their bytes (`sniff`) and reads
multipart forms. Pictures and sounds go to Drive as `sy-file-<id>`, and the
app reads their size when it takes the card in (`controllers/api-inbox.js`).
The app sends its own up as `sy-file-<id>~plain` (`~<lock>` when locked) and
names each in the backup's `fileRefs`; `_api-drive.js: fileIdsOf` finds them
by that list first, then by name, and never a locked copy.

- `api/_api-images.js` makes compact image copies with Sharp for
`GET /cards/:id/files/:fileId?optimized=1`, MCP `get_file` with `optimized`
and `show_card` automatically. Source attachments stay untouched. Copies
are bounded by `config/images.js` (2 MiB/2560 px), cached briefly in memory;
originals are capped at 32 MiB/64 MP. GIF/APNG/animated WebP retain frames.

- Same Space: `loadMind` reads `sincerely-yours-space.json` (the app's
connection lists) and `connectionsOf` in `_api-objects.js` gives a card's
nearest cards. The API only reads it; the app works the lists out.

## Diagrams

`POST /cards` with `canvas: { format, code }` makes a canvas
card, `PUT /cards/:id/canvas` draws on one, `GET …/canvas?format=` gives
it back as code; MCP has `canvas` in `save_card` and `update_card`, and `canvas_format` in `get_card`. All go through
`_api-core.js: drawCanvas` and `models/canvas-langs.js`, the same reader
the Code panel uses. The ops are `create` with a `canvas`, and `canvas.set`.

## Runs without a page

The server reads cards with the app's own rules
(`cardType`), so anything those reach must work with no `document`
(`utils/palette.js: plainText`). `_api-objects.js: kindOf` calls a card a
note if a rule still throws; after a write, `_api-core.js: shownAfterSave`
answers with the id even if the card can't be shown. Unknown errors are
logged (`console.error`), and a failed write never says "safe to try again".

- Limits are sent as they are: `GET /usage` (`core.usage`) reports credits,
waiting changes, Drive space and warnings. Changes get strictly increasing
times (`nextAt` in `_api-drive.js`), so a card and its box keep their order.

## What is sealed in a key (`api/_api-auth.js`)

Who is calling the Extensions API (`api/v1.js`) or the MCP server (`api/mcp.js`).

The server keeps no list of people and no list of keys. Everything it needs to act for someone rides inside what they hold, scrambled so only this server can read it (AES-256-GCM under SERVER_KEY):

~~~text
an access key's id ("sy_…")   { id, rt, access }
an MCP access token ("syt_…") { id, rt, access, exp }
an MCP refresh token ("syr_…")  { id, rt, access }
a one-time sign-in code ("syx_…") and a registered client ("syc_…")
~~~

`rt` is the person's Google refresh token, the same kind their own device holds, good only for this app's hidden Drive folder. `id` names the grant: it must also be on the list the person keeps in their Drive (sy-api-keys.json), so deleting it there turns the key off at once.

An access key's secret is made from its id (HMAC under SERVER_KEY), so the server can check a signature without keeping the secret anywhere.

## The MCP server's addresses (`api/mcp.js`)

Vercel serverless function: the Sincerely Yours MCP server, at /mcp, and the sign-in (OAuth 2.1) that Claude, ChatGPT and other agents use to reach it.

vercel.json sends these here:

~~~text
/mcp                                          the MCP server (POST, JSON-RPC)
/.well-known/oauth-protected-resource[/mcp]   ?op=resource
/.well-known/oauth-authorization-server       ?op=metadata
/oauth/register                               ?op=register  (an agent introduces itself)
/oauth/token                                  ?op=token     (a code or refresh token for an access token)
~~~

/oauth/authorize is the app itself: it asks the person, then calls ?op=client and ?op=grant here (the app's Origin only).

Nothing is stored: a client id, a code and the tokens are each a sealed note to ourselves (`api/_api-auth.js`). The grant is listed in the person's own Drive by the app, where deleting it turns the agent's access off.

## The REST function (`api/v1.js`)

Vercel serverless function: the SY API (Sincerely Yours' Extensions API).

~~~text
https://<the app>/api/v1/cards, /boxes, /tags, /search, /usage, /sessions/current
~~~

(vercel.json sends /api/v1/<path> here as ?path=<path>.) The reference is `docs/api.md`, shown at /api. A request is signed with an access key made on the app's Extensions page; the key carries what the server needs to read that person's own Google Drive backup (`api/_api-auth.js`), so the server keeps nothing of anyone's.

One route is the app's own: POST /api/v1/keys makes a key. Only the app may call it (its Origin), with the Google token the person's device holds.
