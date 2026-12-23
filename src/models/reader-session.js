// The card open in the reader, and the reader's state while it is open.
// Shared by the reader's views and controllers.
import { state } from "./state.js";

export const session = {
	note: null,
	tabId: "",
	returnFocus: null, // what had focus before the reader opened; it gets it back on close
	annotationTimer: 0, // a save of the notes pad, waiting for typing to pause
	annotationPage: "first", // the notes page in the pad (models/annotation-pages.js)
	notesTab: "details", // the reader panel's selected tab (Details opens first)
	preview: -1, // index into the card's versions being looked at; -1 is the current text
	checkboxBody: null, // source behind the checkboxes currently shown
	edited: false, // the card changed here; the thread re-renders on close
	plainText: null, // the id of the PDF card being read as plain text, if any
	pageNums: true, // a PDF read as text shows its page numbers at the side (on until hidden)
};

// Cards with words typed for a new card on them, not saved yet (views/reader/child-cards.js).
export const childDrafts = new Set();

export const readerPositions = new Map(); // tab ID -> the card and scroll position

export const currentReaderNote = () => (session.note && state.notes.find((x) => x.id === session.note.id)) || session.note;

export const readerBookmarks = () => (currentReaderNote() && currentReaderNote().bookmarks) || [];

export const readerHighlights = () => (currentReaderNote() && currentReaderNote().highlights) || [];
