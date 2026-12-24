// What the parts of the pointer share: what the hand is doing now, the look it last
// used, and what the rest of the Canvas does for it. No events here.

// What the hand is doing now. One object, so every part reads and writes the same.
export const hand = {
	gesture: null, // the gesture under way: { kind, … }
	hoverId: "", // the element whose nodes show, with Arrow or Line in hand
	overId: "", // the element under the mouse with the Select tool: its fold button shows
	anchorHint: null, // { id, side } the end being dragged would hold to
	marquee: null, // { x, y, w, h } on the board
	stroke: null, // a stroke being drawn: { pts }
	eraser: null, // the eraser's spot: [x, y]
	guides: [], // smart-snap guides while moving: [{ x } | { y }] on the board
};

export const pointers = new Map(); // pointerId -> { x, y } on screen

// What the rest of the Canvas does when a tool finishes, or something is opened.
export const pointerHooks = {
	setTool: () => {},
	openIcon: () => {},
	openComment: () => {},
	openCard: () => {},
	closePops: () => {},
	contextMenu: () => {},
	emptyMenu: () => false, // the empty spot's menu (Paste); false when there's nothing to offer
	copy: () => {}, // Copy, Paste and whether there is something to paste, for the phone's sheet (clipboard.js)
	paste: () => {},
	canPaste: () => false,
	fold: () => {}, // folds a thing shut or opens it (controllers/canvas/fold.js)
	reflow: () => {}, // frames with an auto layout take in what was moved or resized (fold.js)
	layout: () => {}, // gives frames an auto layout and gap, or takes them off (fold.js)
	crop: () => {}, // adjusts which part of a cropped picture shows (controllers/canvas/crop.js)
	organize: () => {}, // sets the branches under a thing in order, as a mind map
};

// New things take the look last chosen for their kind (controllers/canvas/toolbar.js keeps it).
export const lastStyle = { shape: {}, line: {}, text: {}, icon: {} };
