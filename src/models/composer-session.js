// The note being written in the editor (the composer).

export const composer = {
	tabId: "", // the tab that owns the mounted editor
	files: [], // attachment metadata of the note being written; blobs are already stored
	when: new Date(), // the note's date (the editor's date button changes it)
	routePushed: false, // opening the editor added #/editor to the history
	returnPath: "", // where to return after resuming a tab's edit
	attaching: false,
	quickSaving: false,
	intoBox: "", // a box's id: the new note goes into it when saved (the box's New note)
	intoCard: "", // a card's id: the new note sits on that card when saved (the reader's Cards tab, models/child-cards.js)
	aiLocked: false, // Block AI picked in the Notepad (controllers/composer/ai-mode.js): saved as the note's aiLocked
	autosaved: false, // the card being edited was autosaved once (its earlier copy is kept)
	leaving: false, // the Notepad is going back where it came from: a card opens in this tab (router.js: go)
};

export const parkedEdits = new Map(); // unfinished card edits keyed by app tab ID
