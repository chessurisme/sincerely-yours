# Smart tables

Column types, Calculate, sorting, sizing and picking cells. The API side is in extensions-api.md.

## Smart tables

- Smart tables (Convert to smart, at the end of every table menu, or a right-click on a table; types guessed from the words). Convert to plain takes the types away again.
- Each column has a type: text, number (right, Roboto Mono `--f-num`; plain, commas, percent or any currency, 1 to 5 decimal places; money lines up like a ledger, its sign at the cell's left edge, `smart-table.js: moneyParts`), file (pictures as data: images, other files kept with the note through `sy-cell-files`, handled in `controllers/composer/attachments.js`, linked as `#file-<id>`), select and multi-select (chips, options with colors), date (a calendar pop-up), checkbox, URL, email, phone.
- A Calculate row under it (a menu of None, Count ›, Percent ›, More options ›, `smart-table.js: calcGroups`, also in the column menu; pointing at an option or its "?" shows a dark card with an example, "COUNT 4", and what it does), and Sort in the column menu (any table).
- Kept on the table's `{: …}` line as `smart=<code>` (base64 in letters, digits, `-`, `.`), each column's setup on its header cell's `col`; cells keep plain words.
- The rules are pure and tested (`models/smart-table.js`, `tests/smart-table.test.js`); cards and the reader draw it with `views/smart-cells.js: drawSmartTable`; the editor draws chips as widgets made only when a cell changes, its `TableView` adds the Calculate `<tfoot>` sized by a ResizeObserver.
- A new table made in the editor lines up with the words on both sides (`fill`, the `.fill` mark, `block-switch.js: createTable`), its columns even and 100px at least, on any screen, until a column is sized; then each column keeps its own width and the mark goes. A table from before, pasted or sent by the API is as wide as its words, up to the note's column (`width: auto`), each column 120px at least, until a column is sized. There is no Full width to pick: an old `.full` mark is ignored and goes on the next save. See Column widths below for sizing. In the Notepad its scroll box (`.tableWrapper`, `smart-table-view.js: TableView`) reaches across the note's margins, so a wide table scrolls sideways through them, and read mode does the same (`.reader__body .table-wrap` in `styles/reader/article.css`, measured from `.reader__doc` plus `--doc-pad-x`); on a phone, a table wider than the note also scrolls 48px past both its ends while it is edited (`TableView.makeRoom`, `.tableWrapper--wide`), so the first and last columns come away from the screen's edge; it still opens in line with the words. In both the sideways scrollbar is hidden (a swipe, a finger or Shift + the wheel still scrolls).
- A new row (Insert below, or the + under the table) follows the rows above it, per column: the same words, or the next number or date (`models/row-pattern.js: nextCellText`, tested), with their bold or italic, color and alignment (`table-edits.js: fillNewRow`); a blank line between paragraphs in a cell is kept as `<br />` (`markdown-schema.js`).
- A new column copies each row's cell color from its left (`table-edits.js: addColumnAt`). A table with merged cells can be turned smart anyway after a caution sheet: a merged cell takes its leftmost column's type and counts once (`smart-table-cells.js: startsAt`, `smart-cells.js: gridCells`). A date can be typed (`smart-table.js: readTypedDate`).
- The Number format list offers the two currencies picked last first (`models/recent-currencies.js`, kept in `localStorage`). A tap that opens a table menu has its own click ignored (`table-controls.js: swallowNextClick`): on a phone the long menu opens over the finger.
- A header cell merged down reads as it looks in the editor: a browser cuts a merged cell at the end of its `<thead>`, so on cards and in the reader the rows it reaches are moved into the head (`utils/markdown.js: growHead`), and a pinned header keeps them all in view. The editor has no `<thead>`, so it never needed this.
- Column icons is in a smart table's column menu, under More. Every table menu ends the same way under one line: Convert to smart or plain, then its deletes, Delete table last and the only red one.
- A mouse drag from a cell picks words in it, then, once it reaches another cell, the box of cells between the two (prosemirror-tables' own `CellSelection`, drawn live by `table-controls.js: outline`); Shift+click does too, and a finger holds and slides (`table-touch-select.js`). A whole column or row is picked with its handle.
- A column can have its own icon (Icon in the column menu's More, the editor's icon picker without the callout presets, `openIconPicker(…, { presets: false })`; a Lucide name or an emoji kept as `icon` in its setup, `smart-table.js: cleanIcon`, drawn through `[data-lucide]`).
- Align is in the row, column and cell menus: a column's is the Markdown's `:---:`, a row's `.alrow-R-center` and a cell's `.al-R-C-right` on the `{: …}` line (`table-layout.js: layoutAlign`, a cell over its column over its row). Picked rows, columns or cells take the toolbar's styles in every cell (`menus.js: syncDockFormat`, `clearFormatting`).
- A narrow column's Calculate shows the name's initials ("S 10"), by a container query on `.sm-calc`. A picked cell (select, date, checkbox, file) is selected as a cell (`smart-table-cells.js: cellPicked`), never a cursor in its hidden words; a press in the note while a picker or table menu is open gives the editor its focus first, or it would put its old selection back over the press.
- While typing in a table its handles hide (`table-controls.js: changed`), and smart cells redraw only where a change reached (`smart-table-decorations.js: nextDecorations`)

Files: `models/smart-table.js`, `views/smart-cells.js`, `views/editor/smart-table.js`, `views/editor/table-controls.js`, `styles/content/smart-table.css`, `styles/editor/smart-table.css`

## Table controls (`views/editor/table-controls.js`)

The handles, bars, dragging and drawing the menus are in `table-controls.js`; what a menu lists is `table-menu-items.js: menuItems`; the changes themselves (copy, move, insert, sort, delete a line) are `table-edits.js`.

Table controls for the body editor (`body-editor.js`), after Notion's:

- three handles on a table's lines, each a short bar: one on its top edge over the column under the pointer (or the cursor's column), one on its left edge beside that row, and one on the right wall of the cursor's cell or the selected cells
- a click on a handle selects that row, column or those cells, turns the bar into a grip (three dots for the cell's) for as long as they stay selected (`picked`), and opens their menu
- the menus are short groups with a line between them, in the same order for all three. Column: Paste, Insert ▸, Duplicate; a smart table's Type, Number format (with Decimal places in it) and Calculate; Color, Sort (the rows by this column), Align, More ▸ (Icon, Column icons, Header column, Pin, Clear contents); Convert and the deletes. Row: the same, and its Sort puts the columns in order of what the row says (`table-edits.js: sortColumns`). Cell: Paste, Insert ▸, Clear contents; Color, Align, Merge or Unmerge; Convert, Delete row (Delete column when whole columns are picked), Delete table
- header cells, a row's or a column's, are bold and grey in the editor, the reader and cards; a checkbox sits at the left of its cell, right under its header's icon, unless the cell has an Align of its own
- dragging the row or column handle moves it. A merged cell has to stay whole: a row or column crossed by one can't move until it's unmerged, and nothing can be dropped inside one
- a "+" bar past the right edge adds a column, one under the bottom edge adds a row; each shows only while the pointer is at that edge or just past it. Dragged away from the table, it draws the columns or rows it will add (`.pm-table-ghost`, "+3 rows") and adds them as one Undo step (`addLinesAtEnd`). A column added there makes the table wider: a `fill` table's columns first keep the widths they show (`holdWidths`), and one wider than the screen scrolls to its new end
- under a finger the two bars show while the cursor is in the table, and come back after a pause in typing (`touch`, `TYPING_PAUSE_MS`). A tap adds one. With no room to pull outward (a phone's edge, a small window) a pull inward draws and adds them too (`tight`). A table wider than the screen shows its column bar at its end, on a phone in the room past it, never over the last column
- an outline around the cursor's cell or the selected cells
- a new row goes in a group that fits it, or in More: `design-laws.md` has the checklist. A ▸ row with `folds` (Insert, More) is opened up by the search box, so "Header column" is found by typing. A switch in a ▸ list has `toggle` and `command`, and both lists stay open when it flips
- each menu has a grab bar on top: dragging it slides the menu aside, so the cells under it can be seen
- a right-click on a table opens the cell menu there; a smart table's column items (Type, Number format…) come from `views/editor/smart-table-menu.js`

The handles, bars and menus are `position: fixed` elements on <body>, like the other editor menus (`menus.js`); the outline is a decoration on the cells.

## Column widths (`views/editor/table-widths.js`)

- The narrowest a column goes, dragged or fitted, is 36px (`COLUMN_MIN`): a checkbox or a two-digit number and its padding. At that width its Calculate shows the number alone, with no name or hint (`styles/content/smart-table.css`).
- A mouse within 5px of a column's line shows it and drags it, whether or not the note has focus (prosemirror-tables `columnResizing`). A finger on a phone has to hold still on the line for a third of a second, then the line shows, the phone buzzes and the column follows (`table-touch-resize.js: HOLD_MS`); a swipe that starts on a line only scrolls, since sizing at once changed tables by accident. It grabs the line within 14px, or a quarter of a narrow column so its checkbox can still be tapped, and is listened to on the touched cell since a redraw takes it off the page.
- The other columns hold still: from the first move of a drag every column with no width keeps the one it is drawn at (`holdWidths`, not an Undo step). With every column sized, the table is their sum.
- A double click (or two quick taps) on a line fits the column to its words (`fitColumn`), 36 to 560px. It measures a hidden copy of the column beside the editor, so the note never moves.
- Kept as `.w-C-180` on the `{: …}` line (`utils/table-layout.js`), drawn in cards by `utils/markdown.js: applyWidths`. A new column in a sized table gets 120px. In read mode and on cards a sized column wraps its words even with Wrap tables and code off, or they would run over the next column.

## Copy and paste (`views/editor/table-clipboard.js`)

- A copy leaves with the note's HTML plus what only a smart table has: `data-sy-smart` and `data-sy-col` on a whole table, or `data-sy-cells` (the columns' setup and names) on some of its cells. Its plain text is rows with tabs, showing what the person sees ("$1,200.00"), for spreadsheets and chats.
- Pasted in a table, it starts at the cursor's cell, or fills the picked cells when they hold it a whole number of times. The table grows when it needs room; it is never cut to the picked cells, as prosemirror-tables' own paste does.
- Bold, links, pictures, colors and merges stay (a smart table takes merged cells apart). The table pasted in keeps its own headers, column types and widths. Words change only when the column's kind does (`models/table-paste.js`, tested): a tick becomes Yes in a plain table, "Dec 25" a date in a date column. A select column gains the new options in their old colors, and new columns come with their type, name and width.
- A copied header row that says the same as the one there is left out.
- Some of a smart table's cells pasted in plain words make a smart table of their own, with its column names.
- With no HTML, tabbed rows and a Markdown table are read too, in a table.
- `body-editor.js`'s Markdown paste steps aside for a table copied from the editor: a checkbox cell's plain `[x]` would read as a checklist, and the table be lost.

## Words and a table picked together (`views/editor/table-span-select.js`)

A selection that starts outside a table and ends in it (or the other way) takes the whole table: it is tinted as one block (`.table-in-pick`), its words aren't marked, and copy, cut, delete and typing act on all of it (`spanOf`). `tableEditingPlugin` wraps prosemirror-tables' `tableEditing`, which would shrink such a selection back out of the table. Three clicks on the line above a table still pick only that line.

A smart cell hides its words behind chips, so the browser finds no spot in it to pick up to. The plugin follows such a drag itself: over a table it picks up to the table's far end, whatever cell the pointer is on.

## Smart cells in the editor (`views/editor/smart-table.js`)

| File in `views/editor/` | Its one job |
| --- | --- |
| `smart-table.js` | The plugin, and the keys on a smart cell |
| `smart-table-cells.js` | Reading a table, and changing its cells, columns and rows |
| `smart-table-decorations.js` | The icons and chips drawn over the words |
| `smart-table-view.js` | The box every table sits in, and the Calculate row |
| `smart-table-pickers.js` | The panels: options, calendar, files, Calculate |
| `smart-table-menu.js` | What a smart table adds to the table menus |

Smart tables in the body editor (`models/smart-table.js` has the rules):

- each cell shows what its column's type makes of its words: chips for selects, links, emails and phones, a box for a checkbox, a date, a formatted number, pictures and file chips. Typed types (number, URL, email, phone) show their words again while the cursor is in the cell; picked types (select, multi-select, date, checkbox, file) open a picker on a tap, Enter or a letter, and Backspace clears them
- a header shows its column's type icon (the table's Column icons switch)
- the Calculate row under the table: tap a column's spot to pick a sum, a count, a percent… ("?" says what each one does)
- the column menu's Type, Number format and Sort, and the table's Convert to smart / plain (`views/editor/table-menu-items.js` asks colItems() and tableItems() for them)

The pickers are `position: fixed` panels on <body>, like the table menus.
