# Smart tables

Column types, Calculate, sorting, sizing and picking cells. The API side is in extensions-api.md.

## Smart tables

- Smart tables (a right-click on a table, or its cell menu: Turn into smart table; types guessed from the words).
- Each column has a type: text, number (right, Roboto Mono `--f-num`; plain, commas, percent or any currency, 1 to 5 decimal places; money lines up like a ledger, its sign at the cell's left edge, `smart-table.js: moneyParts`), file (pictures as data: images, other files kept with the note through `sy-cell-files`, handled in `controllers/composer/attachments.js`, linked as `#file-<id>`), select and multi-select (chips, options with colors), date (a calendar pop-up), checkbox, URL, email, phone.
- A Calculate row under it (a menu of None, Count ›, Percent ›, More options ›, `smart-table.js: calcGroups`, also in the column menu; pointing at an option or its "?" shows a dark card with an example, "COUNT 4", and what it does), and Sort in the column menu (any table).
- Kept on the table's `{: …}` line as `smart=<code>` (base64 in letters, digits, `-`, `.`), each column's setup on its header cell's `col`; cells keep plain words.
- The rules are pure and tested (`models/smart-table.js`, `tests/smart-table.test.js`); cards and the reader draw it with `views/smart-cells.js: drawSmartTable`; the editor draws chips as widgets made only when a cell changes, its `TableView` adds the Calculate `<tfoot>` sized by a ResizeObserver.
- Every table: drag a column's edge to size it (prosemirror-tables `columnResizing` for a mouse; a finger on a phone grabs the line within 14px, `views/editor/table-touch-resize.js`, listened to on the touched cell since a redraw takes it off the page; kept as `.w-C-180` on the `{: …}` line, `utils/table-layout.js`, drawn in cards by `utils/markdown.js: applyWidths`); in the Notepad its scroll box (`.tableWrapper`, `smart-table-view.js: TableView`) reaches across the note's margins, so a wide table scrolls sideways through them, and read mode does the same (`.reader__body .table-wrap` in `styles/reader/article.css`, measured from `.reader__doc` plus `--doc-pad-x`, columns 120px at least); in both the sideways scrollbar is hidden (a swipe, a finger or Shift + the wheel still scrolls); Full width (`.full`, the column menu) makes the table fill it.
- A new row (Insert below, or the + under the table) follows the rows above it, per column: the same words, or the next number or date (`models/row-pattern.js: nextCellText`, tested), with their bold or italic, color and alignment (`table-edits.js: fillNewRow`); a blank line between paragraphs in a cell is kept as `<br />` (`markdown-schema.js`).
- A new column copies each row's cell color from its left (`table-edits.js: addColumnAt`). A table with merged cells can be turned smart anyway after a caution sheet: a merged cell takes its leftmost column's type and counts once (`smart-table-cells.js: startsAt`, `smart-cells.js: gridCells`). A date can be typed (`smart-table.js: readTypedDate`).
- The Number format list offers the two currencies picked last first (`models/recent-currencies.js`, kept in `localStorage`). A tap that opens a table menu has its own click ignored (`table-controls.js: swallowNextClick`): on a phone the long menu opens over the finger.
- Column icons and Full width are in the column menu; the cell menu ends with every delete under one line: Delete row, Delete column, Delete table (the row and column menus end with their Delete too).
- A mouse drag from a cell picks words in it, then the whole column once it goes straight down or up into another cell, and the whole table once it also goes sideways (`models/table-drag.js: dragPick`, tested; `views/editor/table-drag-select.js`, after `tableEditing`); Shift+click still picks a box of cells, and a finger holds and slides (`table-touch-select.js`).
- A column can have its own icon (Icon in the column menu, the editor's icon picker without the callout presets, `openIconPicker(…, { presets: false })`; a Lucide name or an emoji kept as `icon` in its setup, `smart-table.js: cleanIcon`, drawn through `[data-lucide]`).
- Align is in the row, column and cell menus: a column's is the Markdown's `:---:`, a row's `.alrow-R-center` and a cell's `.al-R-C-right` on the `{: …}` line (`table-layout.js: layoutAlign`, a cell over its column over its row). Picked rows, columns or cells take the toolbar's styles in every cell (`menus.js: syncDockFormat`, `clearFormatting`).
- A narrow column's Calculate shows the name's initials ("S 10"), by a container query on `.sm-calc`. A picked cell (select, date, checkbox, file) is selected as a cell (`smart-table-cells.js: cellPicked`), never a cursor in its hidden words; a press in the note while a picker or table menu is open gives the editor its focus first, or it would put its old selection back over the press.
- While typing in a table its handles hide (`table-controls.js: changed`), and smart cells redraw only where a change reached (`smart-table-decorations.js: nextDecorations`)

Files: `models/smart-table.js`, `views/smart-cells.js`, `views/editor/smart-table.js`, `views/editor/table-controls.js`, `styles/content/smart-table.css`, `styles/editor/smart-table.css`

## Table controls (`views/editor/table-controls.js`)

The handles, bars, dragging and drawing the menus are in `table-controls.js`; what a menu lists is `table-menu-items.js: menuItems`; the changes themselves (copy, move, insert, delete a line) are `table-edits.js`.

Table controls for the body editor (`body-editor.js`), after Notion's:

- three handles on a table's lines: one on its top edge over the column under the pointer (or the cursor's column), one on its left edge beside that row, and one on the right edge of the cursor's cell or the selected cells
- tapping a handle selects that row, column or those cells and opens a menu for them: header row/column, color, insert, duplicate, clear, delete; merge and unmerge for cells
- dragging the row or column handle moves it. A merged cell has to stay whole: a row or column crossed by one can't move until it's unmerged, and nothing can be dropped inside one
- a "+" bar past the right edge adds a column, one under the bottom edge adds a row; each shows while the pointer is near that edge
- an outline around the cursor's cell or the selected cells
- each menu has a grab bar on top: dragging it slides the menu aside, so the cells under it can be seen (handy on a phone, where the color list covers the table)
- a right-click on a table opens the cell menu there; its Turn into smart table, and a smart table's column items (Type, Number format…), come from `views/editor/smart-table-menu.js`; a plain table's columns can be aligned, and any table sorted by a column

The handles, bars and menus are `position: fixed` elements on <body>, like the other editor menus (`menus.js`); the outline is a decoration on the cells.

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
- the column menu's Type, Number format, Decimal places and Sort, and the table's Turn into smart table / plain table (`views/editor/table-menu-items.js` asks colItems() and tableItems() for them)

The pickers are `position: fixed` panels on <body>, like the table menus.
