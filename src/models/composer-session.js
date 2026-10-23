// The note being written in the editor (the composer).

export const composer = {
	files: [], // attachment metadata of the note being written; blobs are already stored
	when: new Date(), // the note's date (the editor's date button changes it)
	routePushed: false, // opening the editor added #/editor to the history
};
