// Tidying a web article's text: the site's leftovers at the end, and the
// byline it opens with.

// Substack's page around a post: the "more posts" list (it reads "No posts"
// until Substack's script fills it in), subscribe and share boxes, the
// like/comment bar, the footer.
export const SUBSTACK_CHROME = [
	".portable-archive",
	".post-footer",
	".post-ufi",
	".footer-wrap",
	".subscription-widget-wrap",
	".subscription-widget-wrap-editor",
	".subscription-widget",
	'[data-component-name="SubscribeWidgetToDOM"]',
	'[data-component-name="ButtonCreateButton"]',
	".button-wrapper",
	".captioned-button-wrap",
	".comments-section",
].join(", ");

// Leftover lines a page's chrome can still leave at the end of an article.
const LEFTOVER_LINES = /^(?:no posts|share|subscribe(?: now)?|leave a comment|ready for more\??|continue reading on .+|advertisement|read more|read next|up next|more stories|related(?: articles| stories)?|back to top)$/i;

/** The article's markdown minus such leftovers at its end. */
export function trimLeftovers(md) {
	const blocks = md.trim().split(/\n{2,}/);
	while (blocks.length > 1 && LEFTOVER_LINES.test(blocks[blocks.length - 1].replace(/[\\*_[\]»›]/g, "").replace(/\(https?:[^)]*\)/g, "").trim())) blocks.pop();
	return blocks.join("\n\n").trim();
}

// ---- A byline in the text ---------------------------------------------------------
//
// Pages with little metadata often open the article with a line like
// "By Jane Doe · March 3, 2024 · 5 min read". When the first lines of the
// text are only that (an author after "by", a date, a reading time), they
// are the article's details, not its text.

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE_RES = [
	new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}$`, "i"), // March 3, 2024
	new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4}$`, "i"), // 3 March 2024
	/^\d{4}-\d{2}-\d{2}(?:[t\s][\d:.]+z?)?$/i, // 2024-03-03
];
const DATE_LEAD = /^(?:published|posted|updated|last updated|written|originally published)(?:\s+on)?:?\s+/i;
const READ_TIME = /^\d+\s*(?:min(?:ute)?s?|m)\.?\s+read$/i;
// "by Jane Doe", "Written by Jane Doe", "By: Jane Doe", "by Jane Doe on March 3, 2024"
const BY_RE = /^(?:written\s+|posted\s+|words\s+)?by:?\s+(.+?)(?:\s+(?:on|in)\s+(.+))?$/i;
// Lowercase words a name may hold ("Ludwig van Beethoven", "Ana de la Cruz", "Jane and John").
const NAME_PARTICLES = /^(?:and|&|de|da|del|della|der|den|di|du|la|le|van|von|bin|ibn|al|el|y|e|of)$/i;

/** Whether text reads as a name (or names): one to six capitalised words, not a sentence. */
function isName(text) {
	const words = text.replace(/,/g, " ").split(/\s+/).filter(Boolean);
	if (!words.length || words.length > 6 || NAME_PARTICLES.test(words[0])) return false;
	// A sentence's full stop, but not an initial's ("Jane Q.").
	if (/[.!?]$/.test(text) && !/(?:^|\s)\p{Lu}\.$/u.test(text)) return false;
	return words.every((w) => NAME_PARTICLES.test(w) || /^@?\p{Lu}[\p{L}\p{M}'’.\-]*$/u.test(w));
}

/** A date written out ("March 3, 2024", "3 March 2024", "2024-03-03") as ISO, or "". */
function parseLooseDate(text) {
	const written = text.replace(DATE_LEAD, "").trim();
	if (!DATE_RES.some((re) => re.test(written))) return "";
	// Date.parse wants it plain: no weekday, no "3rd", a date-only ISO day read as local.
	const t = written.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, "").replace(/(\d)(st|nd|rd|th)\b/i, "$1");
	const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00` : t);
	if (isNaN(ms)) return "";
	const year = new Date(ms).getFullYear();
	return year >= 1990 && year <= new Date().getFullYear() + 1 ? new Date(ms).toISOString() : "";
}

/** One line's author and date, or null when the line is anything more than those. */
function bylineLine(block) {
	// As plain text: no emphasis, links as their words, no headings marks.
	const text = block
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\\([!-/:-@[-`{-~])/g, "$1")
		.replace(/^#+\s+|[*_`]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (!text || text.length > 160) return null;
	let byline = "";
	let date = "";
	for (const part of text.split(/\s*[·•|]\s*|\s+[—–-]\s+/).filter(Boolean)) {
		const by = BY_RE.exec(part);
		if (by && isName(by[1].trim()) && !byline) {
			byline = by[1].trim();
			if (by[2]) {
				date = parseLooseDate(by[2]);
				if (!date) return null;
			}
			continue;
		}
		// "@Jane Doe": the author as a handle, next to a date.
		if (/^@/.test(part) && isName(part) && !byline) {
			byline = part.slice(1);
			continue;
		}
		const d = !date && parseLooseDate(part);
		if (d) {
			date = d;
			continue;
		}
		if (READ_TIME.test(part)) continue;
		return null;
	}
	return byline || date ? { byline, date } : null;
}

/**
 * The author and date an article's text opens with, and the text without
 * them: { byline, date, body }. Looks at the first few lines only (pictures
 * and blank lines aside) and stops at the first that is real text.
 */
export function splitByline(md) {
	const blocks = (md || "").split(/\n{2,}/);
	let byline = "";
	let date = "";
	const drop = new Set();
	for (let i = 0, seen = 0; i < blocks.length && seen < 3; i++) {
		const b = blocks[i].trim();
		if (!b || /^(?:<br\s*\/?>|!\[[^\]]*\]\([^)]*\))$/i.test(b)) continue;
		seen++;
		const found = bylineLine(b);
		if (!found) break;
		byline ||= found.byline;
		date ||= found.date;
		drop.add(i);
	}
	if (!drop.size) return { byline: "", date: "", body: md };
	return { byline, date, body: blocks.filter((_, i) => !drop.has(i)).join("\n\n").trim() };
}
