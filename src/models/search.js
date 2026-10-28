// Which notes match the search.
import { dayLabel } from "../utils/dates.js";
import { typeNamed } from "./card-types.js";
import { shortId } from "./note-links.js";
import { cardType } from "./note.js";

/**
 * Whether a note matches the search. "type:audio" asks for a kind of card
 * ("type:document" for PDFs, see typeNamed); "#word" asks for a tag, and a
 * tag with spaces is searched with dashes ("#rainy-days"). The rest is
 * looked for in the text, tags and summary.
 */
export function matches(n, q) {
	if (!q) return true;
	const type = cardType(n);
	const tags = (n.tags || []).map((t) => t.replace(/\s+/g, "-"));
	let text = q;
	for (const m of q.matchAll(/(?:^|\s)type:([^\s]+)/gi)) {
		const wanted = typeNamed(m[1]);
		if (wanted && type !== wanted) return false;
		if (wanted) text = text.replace(m[0], " ");
	}
	for (const m of q.matchAll(/(?:^|\s)#([^\s#]+)/g)) {
		if (!tags.includes(m[1])) return false;
		text = text.replace(m[0], " ");
	}
	text = text.trim();
	if (!text) return true;
	const files = (n.attachments || []).map((a) => a.name).join("\n");
	const comments = (n.comments || []).map((c) => c.text || "").join("\n");
	const card = n.article ? `${n.article.title}\n${n.article.source}\n${n.article.summary || ""}` : "";
	const hay = `${shortId(n)}\n${n.title || ""}\n${n.body}\n${n.annotation || ""}\n${comments}\n${files}\n${dayLabel(n.dayKey)}\n${(n.tags || []).join("\n")}\n${card}`.toLowerCase();
	return hay.includes(text);
}
