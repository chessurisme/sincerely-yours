# Editor and Notepad

Writing and editing: the toolbar, pasting, the Canvas in a note. Tables are in smart-tables.md.

## Editor

Editor (ProseMirror; it opens at once, no sliding; math opens the equation pop-up and a link the link pop-up, `views/editor/math-popup.js` with the symbols and structures of `config/equation-palette.js` (tested; currency signs go in as text, `symbolTex`; the row of kinds shows a chevron where it runs on), `views/editor/link-popup.js`, both loaded on first use with `styles/editor/popups.css`; its toolbar on a computer or tablet is one bar of glass over the note, as wide as its buttons, in groups with a line between (`menus.js: dockRow`), scrolling sideways and fading at the edge when it doesn't fit, Attach files and the AI choice at its end; on a phone (`media-queries.js: phone`) the row sits at the bottom over the keyboard and its chevron swaps the keyboard for a panel of every tool laid out like Word's, tabs Home and Insert (`views/editor/dock-panel.js`, tools in `menus.js: panelTools`; the note keeps its cursor through `inputmode="none"`; `followKeyboard` fits the Notepad over an iPhone's keyboard; only the Notepad has it, `phoneBar`), a new tool goes in both; what the cursor's line is comes from `models/editor-block.js` (tested); its CSS is `styles/editor/dock.css`, loaded with the editor. Emphasis with a space inside its marks (`*words *`, `** bold**`) reads as emphasis and is saved tight, in the editor, cards and while typing (`utils/tight-emphasis.js`, tested; `markRule(…, { loose: true })`). Typing `> ` starts an inline quote, and typing `[` first changes it to a callout; a picture's layout, full width or left or right with words beside it, is set in the picture bar, and its width (a percent of its column) by dragging its corner, `.pm-figure__grip` in `body-editor.js: ImageView` (arrow keys change it by 5, a double-click resets it); both are kept as `{: .left width=40%}` after `![…](…)`, `models/picture-layout.js` (tested), read by `markdown-schema.js` and by `utils/markdown.js` for cards and the reader, styled in `styles/content/blocks.css` (20px between a side picture and its words, 12px under it), full width on a phone; Markdown saved or copied for other apps (the card's and the notes' Download, Copy as Markdown) writes such a picture as `<img align width>`, `picture-layout.js: portablePictures`, while the note keeps its mark; a picture drags to another place in the note (`controllers/image-viewer.js` stops pictures dragging out of the page everywhere but `.ProseMirror`); plain text drops the mark with the picture, `utils/data-images.js`, `note.js: DATA_IMAGE_RE`; a callout or quote holds lists, checkboxes and pictures like the note does: the "/" menu keeps a list, heading or picture inside it, `block-switch.js: plainLine`, and a picture goes right under its line, `body-editor.js: insertImages`; a tick on a card finds its box in `> - [ ]` lines too and skips code blocks, `utils/markdown.js: setCheckboxInMarkdown`)

Files: `controllers/composer/`, `views/editor/`, `views/composer/`

## Math: Professional and Linear

- Professional is big, on a line of its own (`$$`, `math_block`): fractions and limits are full height. Linear is small, in line with the words (`$`, `math_inline`). The names are Word's. The equation pop-up says which in a line of words, shows Linear among sample words, and Done moves the math to the one picked.
- To its own line, the words before and after become paragraphs (`math.js: mathToBlock`). A heading has no room for one, so only Linear can be picked there.
- Into a line, its TeX loses its comments and line breaks (`utils/tex.js: oneLine`), and it stays in a paragraph of its own (`mathToLine`). TeX with a `$` in it stays a block: the `$` would end it early.
- A heading can hold math in a line (`markdown-schema.js`). Before, such a heading was left out of the editor whole.

Files: `views/editor/math.js`, `views/editor/math-popup.js`, `utils/tex.js`

## Editing a card

- Editing a card: always in the Notepad, never in the reader. The reader's pencil (`#reader-edit`, `controllers/reader/edit-mode.js`) opens `openEditor(note)`, the writing alone (to read a card beside it, split its tab); saving or closing goes back to the originating tab's page.
- While the Notepad is open in the tab in focus, opening a card puts it in a new tab beside it (`strip.js: setDetour`; `composer.leaving` keeps the Notepad's own way back in its tab); on a phone, or any route that leaves the Notepad, a changed card is saved first (`composer.js: leaveEditor`), never dropped.
- A card being edited autosaves 1.5 s after typing stops, when its tab is put aside and when the page goes out of sight (`composer.js: autosaveNow`; only the first autosave of an edit keeps an earlier copy, `composer.autosaved`; a new note's words go to its draft, `drafts.js: flushDraftSave`).
- Switching app tabs sets aside an existing card's editor state, title, date and files in `models/composer-session.js`, then restores them when that tab returns. One card edited in two tabs follows its newest save (`composer.js: refreshParked`), unless the other tab has words of its own.
- A second new card starts empty: the first one's words wait in Drafts until its tab returns (`freeDraft`, `models/drafts.js: setDraftAside`). The tab holding the Notepad shows the notebook-pen icon ("New card" for a new one, `strip.js: tabPlace`) and New Card lights in the side panel (`router.js: markSide`).
- The reader only reads, though a checklist's boxes tick in place (`controllers/reader/checklist.js`, `data-checkbox-index` set in `views/reader/content.js`)

Files: `controllers/reader/edit-mode.js`, `controllers/composer/composer.js`

## Pasting

- Pasting: Markdown pasted as plain text is read as Markdown (`utils/markdown-paste.js: looksLikeMarkdown`, unless the HTML has its own formatting, `richHtml`), each line its own paragraph (`body-editor.js: linesApart`).
- The serializer's own writers are replaced in `markdown-schema.js` (`SerializerState`, keeping `tail`): reading the end of a long text made saving a note the square of its length. The cell menu has Paste (`table-menu-items.js: pasteClipboard`). The Change Date sheet takes a typed date and time (`models/typed-date.js`).
- The word count shows "2 of 5 done" for a checklist (`getTasks`)

Files: `views/editor/body-editor.js`, `views/composer/composer.js`

## Answers to sums

- Type a sum and `=` and its answer shows in grey after the cursor (`views/editor/math-ghost.js`), at the end of a line or between words: `lop 2+2=| qw 2`. Tab, a tap on it, or a swipe across the note types it in. The right arrow does too, but only at the end of a line: between words it still walks through the text. Escape hides it.
- It works in every block of words (table cells, callouts, lists, quotes, headings), never in code. Its plugin comes before the keymaps, so Tab takes the answer while one shows, and moves to the next cell or indents a list the rest of the time.
- Nothing is offered when a number or the answer already follows the `=`, or a word touches it (`math-ghost.js: roomForAnswer`, tested).
- The sum is the longest stretch of math before the `=`, in the last 200 characters and after any earlier `=`, `<` or `>` (`utils/smart-math.js: answerFor`, tested).

## Canvas in a note

Canvas in a note (the "/" menu's Canvas: a small board kept in the note as a ```` ```mermaid ```` fence, `canvas_block` in `models/markdown-schema.js`; laid out from the code each time, and a change on the board (Add, Link, Delete, Turn, a box's words) written back as Mermaid; Code shows it to write by hand; the drawing loads with the first one, and the reader draws each fence in place of its code)

Files: `views/editor/canvas-block.js`, `models/inline-canvas.js` (tested), `views/canvas/inline-canvas.js`, `styles/content/canvas-block.css`

## Floating menus (`views/editor/menus.js`)

Floating UI for the body editor (`body-editor.js`):

- a selection toolbar: bold, italic, strike, underline, highlight, link
- a link tooltip when the cursor sits in a link: open, copy, edit, remove
- a "/" slash menu on an empty line to change or insert a block; given a `dock` (the notes pad, the note being written), it's a row of buttons there instead, always in view: typing "/" narrows it down On a phone the Notepad's row sits at the bottom, over the keyboard, and its chevron opens every tool in a panel (`dock-panel.js`)
- an image bar when a picture is selected: download it, give it a caption

(A table's handles and menus live in `table-controls.js`.)

Each is a `position: fixed` element on <body>, placed from the editor's own coordinates: the note sheets animate with transforms, which would otherwise trap a fixed element inside them.
