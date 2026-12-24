// The Canvas tab's state while it's open (controllers/canvas/): which canvas,
// which page, what's picked, the tool in hand and where the board is looked at.
// No import of models/canvas.js: the app reads this (cv.unsaved) on every
// start, and the Canvas model loads only with the Canvas.

export const cv = {
	active: false, // the Canvas tab is in front
	doc: null, // the canvas on the board (models/canvas.js), made when the Canvas first loads (initCanvas)
	noteId: "", // the card it's saved in, or "" for the board kept on this device
	title: "",
	page: 0, // index into doc.pages
	selected: new Set(), // ids of the picked elements
	tool: "select", // select | rectangle | ellipse | arrow | line | draw | text | icon | frame | comment
	snap: true, // Z: things snap to the dots
	present: false, // presenting (Alt+P): the tools step aside, the board is only looked at (controllers/canvas/present.js)
	layoutOnFold: true, // folding moves what is around it in order (a presenter can turn it off)
	view: { x: 0, y: 0, z: 1 }, // the board on screen: screen = board * z + (x, y)
	pen: { mode: "pen", size: "m", color: "ink" }, // the Draw tool: pen or eraser, its size and color
	loaded: false, // the board kept on this device has been read
	unsaved: false, // changed since the last save
	docAt: "", // its card's updatedAt as loaded or last saved here (a newer one came from another device)
};

/** The page on the board. */
export const currentPage = () => cv.doc.pages[Math.min(cv.page, cv.doc.pages.length - 1)];
