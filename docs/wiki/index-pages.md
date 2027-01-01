# Indexes

Lists that point to cards: the pages, searching in one, sharing one, and the old boxes.

## Index

- Index (`#/index`, `#/index/<id>`; in the side panel after Canvas and on Home's quick buttons): lists that point to cards, never hold them.
- An entry is `{ kind: note|index, id, addedAt, by }`, so a card is in any number of Indexes; Indexes nest (no loops, `wouldLoop`; past 3 levels only a warning, `tooDeep`, with an X that closes it: on the Index page it stays closed until the Index gets deeper, `index-detail.js: closeWarning`, `localStorage` `sy-index-warn-closed`).
- A tag on 8+ cards is only suggested (`suggestIndexes`), never before the person's first Index, only when it shares a card with one, and never when an Index or section already has its name, follows it or lists 70% of its cards.
- Suggestions are one quiet line under the list ("3 ideas for new Indexes", `index-ideas.js: ideasLineEl`), never a card or a dot; it opens a sheet with Make, Edit (the creation sheet: untick cards, Smart Indexer on/off) and an X for never (`indexDismissed`, a synced setting).
- The Smart Indexer (`smartIndex`; in the Index's "…", `controllers/index-smart.js: openSmart`) follows a tag or a regular expression over tags (`about: { pattern }`, `index-rules.js: readAbout`, `tagPattern`, never the private tags) and adds new cards that fit `about` only to an Index a person made (`approvedAt`) with `follow` on; one tap takes an entry off and puts it in `skip`.
- Sort ▸ in the Index's "…" and in each section's "···" (`index-sort.js: sortItems`, `applySort`) picks My order, Date added (the default, newest first), Date modified, Name or Type, either way (`sort: { by, dir }` on the Index, `index-rules.js: SORTS`, `orderedEntries` with `indexes.js: entryFacts`, tested); in My order a held row moves (its grip is hidden, shown only to the keyboard for arrow keys).
- Holding a card or section (450 ms) drags it anywhere: a copy follows the pointer, dropped on another entry of its list it takes that place (a sorted list turns to My order first, keeping what it showed: `setSort` puts sections first, as `treeEntries` shows them), dropped on the middle of a section's row it moves into that section (`index-drag.js: dropAt`, `moveInto`; `drop-to-index.js` leaves `.index-tree` alone).
- Pin puts an Index at the top of the Index list, or a section at the top of the Index it is in (`treeEntries`), and lists it under Pinned in the side panel (`views/pins.js: indexRow`, with the Index's own "…" on its button or a right-click, `side.js`; dragged among the pinned Indexes it takes a pin time between its neighbors, `pin-order.js: placeIndex`); nothing else.
- A right-click on an Index in the list or on its page's column opens its "…" (`indexMenu`); a nested card or section has Move out to (the Index above it, `index-tree.js: outTo`), and dragging one onto another list's rows moves it there (`relocate`). Ctrl/Cmd+Z undoes the last sort or move (`indexes.js: rememberIndexes`, `undoIndexes`).
- The list's count is every card reached, sections too (`cardsUnder`). Deleting an Index made from a box marks the box so the merge never makes it again. In Masonry a card's right-click opens its row's menu. An older pin with no `sort` is read as My order.
- The Index's own card has two icons in its top right corner, Pin and a "…" (Play music, Rename, Description, Sort, Delete), a trail over its name saying where it sits (`crumbsEl`); one Add menu: Add cards (`openPicker`: cards only), New section, and Put an Index inside… (`openInside`, only Indexes in no other one, `insideChoices`). A section's ··· has the same three.
- An Index in a list to pick from says where it sits (`index-rules.js: placesOf`).
- Its music (`models/indexes.js: indexNotes`, sections too, in the page's order) plays with Play music in its "…", there only when it has a song or recording (`hasMusic`), and each song's row has its own button; Next and Previous stay in that Index (`nowPlaying.scope`, `music:queue` with `index`; `paintPlaying` follows `music:changed`).
- A card row's ID is a button that copies it (`data-copy-id`). On a computer the detail page has no back arrow (the tab's chevrons do it). One Index is what it is on top, then its entries right on the page, on a computer and a phone alike: its own cards are glass rows, and only a section is a box, its cards plain rows inside with a line under the chevron's middle.
- Kept in settings `indexes`, in the backup beside the boxes and merged entry by entry (`models/index-merge.js: mergeIndexLists`, tested: each entry has its own time and a taken-off one leaves a mark in `gone`, the name and note go by `metaAt`, an Index made twice from one box or shelf name is folded into one, deletes in `state.deleted`). A card's menu has Add to Index.
- `#/index` is a plain list of the Indexes no other points to (`rootIndexes`), one row each with its count and "…", and from 8 Indexes a box that finds one by name at any level; an Index's page holds its entries as an accordion, its sections (Indexes inside it) folding open, before its cards (`treeEntries`, both tested); a card row is its kind's icon, name, short ID and a ··· (the card's own menu with Remove in Index just over Delete, `index-tree.js: withRemove`); a section's ··· has Add cards, New section inside, Rename, Sort ▸, Pin, Details, Delete (an empty Index goes on one tap; one with entries asks for its name typed).
- Open branches are kept by path in `localStorage` (`sy-index-open`).
- Entries show as List (the default) or Masonry (`view: "masonry"` on the Index, `index-detail.js: viewSwitch`): every card it reaches, its sections' too, each once, on one wall placed like Cards (`index-rules.js: wallEntries`, tested, in the Index's own sort; `index-tree.js: wallEl`, `placeWall`, `thread/masonry.js: layoutDay`), with no sections, no parent names and no dragging: those are the List's.
- A note on a card reads "⤷ Trip to Hawaii - Card #1: Beach day" and a private card, while private cards are hidden, "Private card" (`index-tree.js: entryName`). About this card lists a card's Indexes under In Index.
- Sharing one with another account: Share as a file… in its "…" saves `<name>.sy-index.zip` (`index.json` and `files/<id>`): the Index, its sections and their cards, each card with its notes and a note listed alone with its card, so none comes loose; private cards stay out unless the person adds them; pins and boxes stay home (`models/index-share.js: packIndex`, tested).
- Import on `#/index` (or Settings > Data's Import, by the file's name or a missing `backup.json`) adds it as new cards: new ids for cards, Indexes and files, `[[ID]]` links and `#file-` links follow (`unpackIndex`), never writing over anything (`services/index-share.js`, `controllers/index-share.js`)

Files: `models/index-rules.js` (tested), `models/indexes.js`, `models/index-share.js`, `services/index-share.js`, and in `controllers/`:

| File | Its one job |
| --- | --- |
| `indexes.js` | The front door: opens a page, draws the list, hears taps and keys. Loaded on first open, with `styles/pages/indexes.css`; the rest of the app imports only this one |
| `index-detail.js` | One Index's page |
| `index-tree.js` | Its entries, as an accordion or a wall |
| `index-menu.js` | The "…" menu: pin, rename, describe, delete |
| `index-sort.js`, `index-smart.js`, `index-music.js`, `index-share.js` | One thing each from that menu |
| `index-create.js`, `index-ideas.js` | Making an Index, and the ideas for one |
| `index-pick.js` | The sheets to pick cards or Indexes from |
| `index-drag.js` | Moving entries by hand |
| `index-watch.js` | The Smart Indexer and the ideas, kept up to date. A change that lands during a pass, as from another tab, gets a pass of its own |
| `index-parts.js` | Small pieces they share, and `redraw` |

A sheet or menu calls `redraw` (or `changed`, after saving) in `index-parts.js`; `indexes.js` tells it how with `onRedraw`, so none of them imports the page back.

## Searching inside one Index

- Searching inside one Index: the box in its page's head (shown once it has a card; the row reads Search, as wide as there is room, then List/Masonry, then Add at the far right) looks only through its cards, its sections' and the notes on them, by the Cards search's rules (`models/index-search.js`, tested; an ID is found however it was copied; private cards only when the words ask).
- While the search is in use (`index-find.js: leave`) chips show the kinds and tags this Index has, each with how many cards it leaves: one kind at a time, tags add up. Out of it they go, and Search all cards with them; only the picked chips stay.
- What is found shows in the Index's own view and sort, as one plain list ("in Portugal" names a section) or one wall (`index-tree.js: foundEl`), with no dragging; with nothing found, Search all cards takes the same search to Cards. Each Index keeps its search until the Index list is opened (`index-find.js: closeFinds`)
- A page takes the focus itself half a second after it opens, for screen readers (`router.js: drawRoute`), but never from a box already in use on it: that put the chips and Search all cards away under someone typing.

Files: `models/index-search.js`, `controllers/index-find.js`, `controllers/index-tree.js`, `styles/pages/indexes.css`

## Picking a card or an Index

Picking a card or an Index from a list (Add cards, Add to Index, Add a card, Move to, Copy into): the sheet never outgrows the window, only its list scrolls (`showSheet`'s `className: "sheet--pick"`); a card is found by name, tag or ID, however the ID was copied (`pickMatches`, tested). Its styles are imported by the files that build the lists (`index-pick.js`, `child-cards.js`), never by the Index pages. Outside the Index pages these sheets open through `controllers/indexes.js`, which also brings the New Index sheet's styles: Orbit once skipped it, and its "Pick an Index" was taller than the window

Files: `models/card-pick.js`, `styles/components/index-pick.css`, `controllers/child-cards.js: pickCard`, `controllers/index-pick.js: openPicker`, `chooseIndexes`

## Dragging a card into an Index

Putting a card in an Index by dragging: a card on Cards or in the side panel's list (a mouse only: `draggable` is set on pointerdown, so a held finger still opens the card's menu) dropped on a pinned Index in the side panel or an open Index's page, which lights (`.index-drop--over`). A pinned card's own drag (`pin-order.js`) drops into a pinned Index too

Files: `controllers/drop-to-index.js`, `controllers/pin-order.js`

## Boxes from before

- Boxes from before (the Shelf is gone; every box became an Index): `#/shelf` and `#/shelf/<id>` open `#/index` or the Index the box became (`router.js: drawRoute`).
- Each box becomes an Index once (`index-rules.js: shelvesToIndexes`, tested; id `box-<boxId>`, stamped with the box's own time so a late device never wins, `from` lists merged boxes) or joins an Index of the same name; a pinned box hands its pin over. Run by `models/indexes.js: mergeShelves` from `index-watch.js` and on opening the Index.
- Boxes stay in storage and the backup, since the API still writes them and older backups hold them: never drop `models/shelf.js` or this step. A box drawn on an old canvas still shows (`views/canvas/box-face.js`)

Files: `models/shelf.js`, `models/index-rules.js`, `models/indexes.js`

## Merging an old box into an Index

The Shelf, merged into the Index: every box (shelf) not merged yet becomes an Index with its cards, in the box's order, following the box from now on. A box with the same name as an Index joins that Index instead (its cards added, nothing taken away). Merged boxes are kept in each Index's `from`, so it happens once, on any device, and two devices make the same Index (its id is the box's).

What it makes carries the box's own time, never now: a device that was away makes the same old Index again before its first sync, and with today's time that copy won over every change made to it since on other devices. Returns { changed: [Index], made, joined }.

## How two copies of an Index become one (`models/index-merge.js`)

Two devices' Indexes made one. Pure rules, no storage or DOM: used by a sync (`models/indexes.js: mergeIndexes`), an import (`models/restore.js`) and the Extensions API (`models/api-ops.js`).

An Index used to be taken whole from whichever device changed it last, so a card added on one device was lost to a rename on another, and a device that had been away wiped out newer sections. Now each entry is judged by itself:

- An entry on either copy stays, unless it was taken off after it was put there (`gone`).
- The name, description, order, sort, view, pin and Smart Indexer come from the copy where a person changed one of them last (`metaAt`). The Smart Indexer adding a card doesn't count, so it can't win over a rename made elsewhere.

Both devices work out the same answer, whichever syncs first.
