// The reason a link was saved: a card on the link's card, known by its title
// (controllers/save-why.js asks for it). No DOM, so it can be tested on its own.

export const WHY_TITLE = "Why I saved this";

/** The reason among a card's notes, on one line, or "". */
export function whyOf(notes) {
	const card = notes.find((n) => (n.title || "").trim() === WHY_TITLE);
	return card ? (card.body || "").replace(/\s+/g, " ").trim() : "";
}
