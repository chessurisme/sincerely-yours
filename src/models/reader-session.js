// The card open in the reader, and the reader's state while it is open.
// Shared by the reader's views and controllers.
import { state } from "./state.js";

export const session = {
	note: null,
	returnFocus: null, // what had focus before the reader opened; it gets it back on close
	annotationTimer: 0, // a save of the notes pad, waiting for typing to pause
	annotationPage: "first", // the notes page in the pad (models/annotation-pages.js)
	notesTab: "notes", // the pane's open tab while notes and comments are separate
	preview: -1, // index into the card's versions being looked at; -1 is the current text
	editVersioned: false, // this edit session already saved the "before" version
	mode: "read", // every card opens in read mode
	notesAwayForEdit: false, // editing tucks the notes pane away (the setting stays as it was) until it's asked back
	editTimer: 0, // a save of the edited card, waiting for typing to pause
	edited: false, // the card changed here; the thread re-renders on close
	lastScroll: 0, // where the card was scrolled to, to tell scrolling up from down
	plainText: null, // the id of the PDF card being read as plain text, if any
	pageNums: true, // a PDF read as text shows its page numbers at the side (on until hidden)
};

export const currentReaderNote = () => (session.note && state.notes.find((x) => x.id === session.note.id)) || session.note;

export const readerBookmarks = () => (currentReaderNote() && currentReaderNote().bookmarks) || [];

export const readerHighlights = () => (currentReaderNote() && currentReaderNote().highlights) || [];
