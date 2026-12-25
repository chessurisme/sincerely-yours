// A video card with no length learns it the first time its player says one, for
// About this card. A link card keeps it, so it shows on every device; a kept
// file's is only shown, since opening a card isn't an edit.
import { cardType } from "../../models/note.js";
import { currentReaderNote } from "../../models/reader-session.js";
import { fillAbout } from "../../views/reader/content.js";
import { hearLength, videoSeconds } from "../../views/reader/metadata.js";
import { change } from "./extras.js";

export async function learnLength(seconds) {
	const n = currentReaderNote();
	if (!n || !Number.isFinite(seconds) || seconds <= 0 || !["video", "ted"].includes(cardType(n)) || videoSeconds(n)) return;
	const duration = Math.round(seconds * 10) / 10;
	hearLength(n.id, duration);
	fillAbout(n);
	if (n.article) await change((x) => ({ ...x, article: { ...x.article, media: { ...x.article.media, duration } } }));
}
