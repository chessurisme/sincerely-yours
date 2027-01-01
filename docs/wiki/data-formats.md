# Data formats

The shape of what is saved and sent. Keep every field when you add one: a field one device drops is gone on the others.

## A canvas (`models/canvas.js`)

The Canvas: a board of shapes, lines, arrows, drawings, text, icons, frames, comments, pictures and cards, in pages. No DOM here: the data, its rules, and the canvas as text ("code") and back.

A canvas is a document: { v, pages: [{ id, name, elements }], updatedAt }. The board on the Canvas page is kept on this device until it is saved as a card; a card that is a canvas keeps it in `note.canvas` (type "canvas"), which backs up and syncs with the note like any other field.

Every element has an id, a type and a place (x, y, w, h, in board units). The order of `elements` is the order they're drawn in: last on top.

~~~text
shape    shape (SHAPES), fill (a color or "none"), tone (light | bold),
         stroke (a color), look (plain | shadow | watercolor), weight
         (s | m | l | xl), dash, text (a label inside), textColor, size, font
line / arrow   x1 y1 x2 y2 (ends, absolute), route (straight | elbow |
         arc | curve; an arrow starts as an elbow; a curve leaves square
         to the side it holds to, as a mind map's branches do), label
         (words on its middle), bend (arc's pull, -1..1), split
         (where an elbow's middle run sits between its ends, 0..1), runs and runsFrom (an
         elbow shaped by hand: where each straight piece between its ends lies, in order,
         the first on the runsFrom axis ("x": it goes up and down at that x; "y": across
         at that y), the rest turning in turn; none: the route is worked out, see
         elbowRuns), startHead, endHead, from / to
         ({ id, side }: an end held to the node in the middle of a side
         of another element, t | r | b | l), stroke, weight, dash
draw     points (flat [x, y, x, y, …] inside the box), stroke, pen (s | m | l | xl)
text     text, textColor, size (s | m | l), font (sans | serif | mono),
         textAlign (left | center | right; a shape's label has it too),
         bold, italic, underline, strike (the whole text's style; a shape's label has them too)
~~~

A color is one of COLORS, or any "#rrggbb" picked by hand (colorHex gives its light fill).

~~~text
icon     icon ("lucide:<name>" | "brand:<slug>"), nodes (its SVG drawn as
         [tag, attrs] pairs, kept so it shows offline and exports), filled, color
frame    name, layout (row | column | grid: keeps what is inside in order), gap,
         kids (with a layout: what it sets in order; only what is dragged in joins),
         fullH and holds (only while collapsed: its open height, and what it hides)
comment  text, createdAt
card     noteId (a card of the notes, drawn small)
box      boxId (a box from before Indexes, drawn with its name and how many cards)
image    src (a data: picture); iw, ih (its own size), fx, fy (which part shows when it is
         cropped: 0 to 1, the middle is .5) and zoom (1 and up): drawn from these (double-click)
~~~

Any element can also carry group (the id it shares with the rest of a component it was placed with: picked and moved together) and locked. One that lines leave can be collapsed: what its lines lead to is folded away, and those lines with it, until it is opened again (foldInfo).

## The canvas as code

One line per element, readable and easy to change by hand, then turned back into the picture:

~~~text
page "Ideas"
rectangle #a1 x=96 y=64 w=160 h=96 fill=yellow tone=light text="Hello"
arrow #a3 from=a1:r to=a2:l route=elbow
~~~

A line starts with what the element is (a shape's name, or line, arrow, draw, text, icon, frame, comment, card, image), then its #id, then key=value pairs. Words with spaces go in double quotes (\" and \n inside). Anything left out takes the usual value.

## Ops: changes through the API (`models/api-ops.js`)

Changes asked for through the API (`api/v1.js`, `api/mcp.js`).

The server never rewrites the backup: that is this app's job, and a half-written volume would stop every device's sync. Instead each change is left on Drive as a small file of its own, an "op". The server lays the waiting ops over the backup when it reads, so a caller sees its own change at once; the app takes them in for real on its next sync (`controllers/api-inbox.js`) and removes the files.

An op: { id, at, by, type, … }. `at` is when it was asked, `by` the key that asked. By type:

~~~text
create        note: { id, title, body, tags, canvas?, parentId? } (with a canvas, a canvas card;
              with parentId, a note on that card, models/child-cards.js)
canvas.set    noteId, canvas (a canvas card's whole board, drawn again)
update        noteId, title?, body?, completed?
tag           noteId, add: [], remove: []
move          noteId, parentId (into that card as one of its notes; "" takes it out)
order         noteId, to (a note's place among its card's notes, 0 first)
copy          noteId, newId, parentId (a copy of the card, as a note on that card)
pin           noteId, on
delete        noteId, withNotes? (its notes go to the trash too; else they stay as cards)
restore       noteId
space.create  box: { id, name }
space.add     boxId, noteId
space.remove  boxId, noteId
index.create  index: { id, name, note?, about?, follow?, noteIds?, indexIds?, sort?, view? }, intoId? (a section of that Index)
index.update  indexId, name?, note?, sort?, pinned?, view?, about? (null: none), follow?
index.delete  indexId (the Index alone: never a card)
index.add     indexId, kind ("note" | "index"), itemId
index.remove  indexId, kind, itemId
index.move    indexId, kind, itemId, to (0 first; the Index turns to My order)
~~~

The Index ops work on the Indexes as the app shows them: shelves (boxes) not merged yet are merged first (`models/index-rules.js: shelvesToIndexes`).

No DOM, no storage and no shared state here: the server runs this for many people at once, and the tests run it on its own.

## A note's Markdown (`models/markdown-schema.js`)

The body editor's document model and its markdown round-trip: a ProseMirror schema (prosemirror-markdown's CommonMark schema plus task items, tables, strikethrough, highlight and underline) and the parser/serializer pair that turn a note's stored markdown into that document and back.

The markdown this writes stays the same dialect notes have always been saved in, so cards (`utils/markdown.js`) and older notes keep working:

~~~text
`==text==`   highlight      `++text++`   underline     `~~text~~` strike
`^text^`     superscript    `~text~`     subscript
`[1](#fn-1)` a footnote mark; its note is item 1 of the last numbered list
`a. item`    a lettered list (`A.` capitals); `i. item` Roman numerals (`I.`)
`- [ ] item` task item      `<br />`     an empty line (blank paragraph)
`![alt](data:... "caption")` images, kept as base64 data URLs; a
             `{: .left}`, `{: .right}` or `{: .full}` and `width=40%` right
             after one: its layout and size (models/picture-layout.js)
`| a | b |` GFM tables    ``` fenced code
             An all-empty header row means the table has none; a
             `{: .header-col .pin-row .pin-col}` line under a table
             makes its first column a header and pins the headers;
             the same line keeps merged cells and cell colors
             (utils/table-layout.js): a merged cell's text sits in its
             top-left spot, the spots it covers are left empty;
             `smart=<code>` at its end makes it a smart table, its
             columns typed (models/smart-table.js)
`> [!pencil]` a callout: a quote whose first line names its icon, a
             Lucide icon name (kebab-case) or an emoji, and maybe its
             color after a bar (`> [!info|blue]`, models/callouts.js)
`$x^2$`      LaTeX math in a line    `$$` … `$$` a block of math
             (drawn by KaTeX, utils/tex.js); a `$` that would read as
             math but was typed as text is saved escaped (`\$`)
```mermaid    a canvas in the note (views/editor/canvas-block.js): a
             fenced Mermaid flowchart or mind map, drawn as a little board
~~~

## An Index (`models/index-rules.js`)

Indexes: lists that point to cards, like a book's table of contents. An Index never holds a card: each entry is only an id, so a card can be in no Index, one, or many, and its boxes, tags and other Indexes stay as they are. An entry can point to another Index too, so they nest.

~~~text
{ id, name, entries: [{ kind: "note" | "index", id, addedAt, by: "you" | "indexer" }],
  createdAt, updatedAt, approvedAt,
  about?: { tag } | { box } | { pattern },   // what it follows: a tag, a box, or a pattern (regex) over tags
  follow?: true,               // the Smart Indexer adds new cards that fit `about`
  skip?: [noteId],             // taken out by hand: never added back by the indexer
  pinnedAt?,                   // pinned to the top of the Index list
  note?,                       // its description
  sort?: { by, dir },          // how its entries are shown (SORTS); "manual" is My order, dragged by hand
  view?: "masonry",           // its cards as a masonry of cards (a list when missing)
  from?: [boxId],             // the old shelves (boxes) merged into it (shelvesToIndexes)
  metaAt?,                     // when its name, order, sort, pin… last changed (updatedAt when missing)
  gone?: { "note:<id>": when } } // entries taken off, so a sync never brings one back (models/index-merge.js)
~~~

An entry may carry `at`: when it was put back after being taken off. addedAt keeps its first day, so sorting by date added never jumps.

AI and the app only ever suggest one (`suggestIndexes`). Nothing is made until the person says yes, and the Smart Indexer (`smartIndex`) only works on an Index the person made (`approvedAt`). Pure rules here, no storage or DOM: `models/indexes.js` keeps them, `controllers/indexes.js` draws them.

## A link card (`models/note-schema.js`)

Checking notes that come from Drive or an import, so only well-formed notes are kept.

A link card is a note with an `article`: what was fetched from the link. Every note that comes from Drive or an import goes through this, so it must keep all of each kind's fields. A field it drops is gone on the other device, and a card that loses its `article` turns into a long written note made of the fetched text. Fields every kind has:

~~~text
kind, source, license, url (the original), link (as typed), title,
description, image (data: or https:), fetchedAt, lang
~~~

and by kind:

~~~text
youtube   videoId, media { duration } (seconds, when known)
github    repo { owner, fullName, stars, forks, watchers, issues,
          language, topics, homepage, branch, archived, fork, createdAt, pushedAt }
web       byline, publication, publishedAt, originalImage, coverSource
~~~

Every card also has a `type` (`models/card-types.js`), the kind of thing it is; cards saved before types existed get theirs from their kind. Cards of the newer types keep their kind equal to their type, and carry:

~~~text
via (api | firecrawl | page | file), provider, summary (light Markdown:
a sentence, then a heading and a list), plot (a book's
or film's, by Gemini), vibe[] (a few mood words by Gemini, for Same
Space), emotions[] (its top feelings from config/emotions.js, by
Gemini, for the search), pictures[]
and one object of details named after the type (DETAIL_KEYS); a
Substack Note keeps its author, text and pictures in `post`, and so does
a social post (models/social.js; its pictures as files, by fileId).
~~~

## A smart table (`models/smart-table.js`)

Smart tables: a table whose columns each have a type (text, number, file, select, multi-select, date, checkbox, URL, email, phone), with a Calculate row under it and sorting. Plain rules and data, no DOM: the editor (`views/editor/smart-table.js`) and the card renderer (`utils/markdown.js`, `views/smart-cells.js`) both read them, and so does the API, with no page.

The cells keep plain words, so the Markdown still reads anywhere:

~~~text
number    `1007.5`             select     `Done`
date      `2026-12-02`         multi      `Red, Blue`
checkbox  `[x]` or `[ ]`       file       `![a.png](data:…)` or `[a.pdf](#file-<id>)`
~~~

What the columns are is kept on the table's `{: …}` line, after its other options, as `smart=<code>`: the JSON of { icons, cols: [{ type, format, currency, decimals, calc, options: [{ name, color }] }] }, in base64 that uses only letters, digits, `-` and `.` (so Markdown never reads it as emphasis or a link).

## A Same Space row (`models/space-cache.js`)

Same Space's cache: every card's nearest cards, kept in IndexedDB ("space") and in memory once read. Opening Same Space is a lookup here, never a search. A row:

~~~text
{ id,        the card's short ID
  at,        when its lists were last worked out (ISO)
  v,         the model version that worked them out
  all,       its SPACE_KEPT nearest cards of any kind, closest first
  images,    a picture card's nearest pictures (pictures only)
  stale }    true when the lists should be worked out again
~~~

An entry in a list is { to, s, parts } (`models/space-score.js`).

Rows are read once, after the thread is on screen; until then `listsFor` reads the one row it's asked for. Changes are written together, at most every two seconds, and mark the cache as changed for Drive (`services/space/sync.js`).

## A table's layout line (`utils/table-layout.js`)

A table's merged cells and colors, kept on the `{: …}` line under a markdown table (`models/markdown-schema.js` writes it). Shared by the editor and the card renderer (`utils/markdown.js`):

~~~text
`.merge-R-C-ROWS-COLS`  the cell at row R, column C covers ROWS x COLS
`.row-R-blue`           every cell in row R is blue
`.col-C-blue`           every cell in column C is blue (over a row's color)
`.cell-R-C-blue`        that one cell (over both)
`.w-C-180`              column C is 180px wide (dragged in the editor)
`.fill`                 the table is as wide as the note's words, until every
                        column has a width (a table made in the editor)
`.alrow-R-center`       every cell in row R is centered (a column's own
                        alignment is the Markdown `:---:`, over a row's)
`.al-R-C-right`         that one cell (over both)
~~~

R and C count from 0 over the table's own rows; an all-empty header row (a table without one) isn't counted.

## An AI history entry (`models/ai-history.js`)

What this device sent to an AI off the device, and what came back: the "Sent to AI" history in Settings > AI. Only the server's AI (Gemini, `api/_ai.js`) is off the device; Same Space runs here and sends nothing, so it isn't kept. Included in the optional settings backup, the newest AI_HISTORY_MAX calls.

An entry: { at, what ("summary" | "title" | "feelings" | "author" | "caption" | "chat"), card (its title,

~~~text
or how many cards), provider (the AI's name, from the server),
sent: { type, title, details, text, lang, pictures (small copies) }
      or, for feelings, { cards: [{ title, text }] },
      or, for Orbit, { type: "chat", text (the question), details (its cards' names) },
got: { title, summary, plot, tags, vibe, emotions, cards?, answer? } | null,
result ("ok" | "busy" | "failed" | "offline" | "off") }
~~~

## Orbit's settings (`models/orbit.js`, `models/orbit-chats.js`)

~~~text
orbit: { on (false until turned on), name, bubble (the floating face shows), tell (notifications), look, color, extra, extraColors: { bow: "pink", … } }     names from models/orbit.js
orbitChats: {
  chats: [{ id, changedAt (for merging), title, notes: ["…"],
            turns: [{ id, who ("me" | "orbit"), text, at, cards?: [card IDs], replies?: [words to tap], kept? (the note it was kept in), alone? ("yes" | "talk": answered with no AI), about? (words of the answer it replies to), hearted? (when),
                      offers?: [{ id, do, cards?, title?, text?, words?, tags?, day?, found?: [card IDs], homes?: { card ID: Index ID }, done? }] }],
            trashedAt? }],   newest first
  gone: { id: when it was deleted } }
orbitWeek: { at (when the weekly look back was first shown), skipped? }
orbitUnread: the chat with an answer not seen yet (this device only)
orbitRest: { until: when Orbit wakes up, in ms } (this device only)
~~~
