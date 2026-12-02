// Cards for notes that are something particular (utils/note-kinds.js): a
// piece of code, a table, a contact, a countdown.
import { countdownTo } from "../../utils/note-kinds.js";
import { markdownToCardHTML } from "../../utils/markdown.js";
import { resolveWikilinks } from "../note-links.js";

const el = (tag, cls, text) => {
	const e = document.createElement(tag);
	e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
};

// How much of a long note a card shows.
const CODE_LINES = 16;
const TABLE_ROWS = 5;
const TABLE_COLS = 4;

/** Code, in the mono face on a dark card, its language in the corner. Long code fades out (CSS). */
export function codeCardEl({ lang, code }) {
	const wrap = el("div", "kind-code");
	if (lang) wrap.append(el("span", "kind-code__lang", lang));
	const lines = code.split("\n");
	const pre = el("pre", "kind-code__text", lines.slice(0, CODE_LINES).join("\n"));
	if (lines.length > CODE_LINES) wrap.classList.add("kind-code--long");
	wrap.append(pre);
	return wrap;
}

/** The first few rows and columns as a real table; what's left out is counted under it. */
export function tableCardEl({ head, rows, source }, markdown) {
	const wrap = el("div", "kind-table");
	const template = document.createElement("template");
	const references = markdown.split("\n").filter((line) => /^ {0,3}\[[^\]]+\]:\s*\S/.test(line));
	template.innerHTML = markdownToCardHTML(`${source.slice(0, TABLE_ROWS + 2).join("\n")}\n\n${references.join("\n")}`);
	const cols = Math.min(TABLE_COLS, head.length);
	const table = template.content.querySelector("table");
	if (table) {
		for (const row of table.rows) for (const cell of Array.from(row.cells).slice(cols)) cell.remove();
		wrap.append(table);
		resolveWikilinks(wrap);
	} else wrap.append(template.content);
	const more = [rows.length > TABLE_ROWS ? `${rows.length - TABLE_ROWS} more row${rows.length - TABLE_ROWS === 1 ? "" : "s"}` : "", head.length > cols ? `${head.length - cols} more column${head.length - cols === 1 ? "" : "s"}` : ""].filter(Boolean);
	if (more.length) wrap.append(el("p", "kind-table__more", more.join(" · ")));
	return wrap;
}

/** A calling card: a round letter, the name, then phone and email. */
export function contactCardEl({ name, phones, emails, more }) {
	const wrap = el("div", "kind-contact");
	const head = el("div", "kind-contact__head");
	const initials = name
		.split(/\s+/)
		.filter((w) => /^\p{L}/u.test(w))
		.map((w) => w[0])
		.slice(0, 2)
		.join("")
		.toUpperCase();
	head.append(el("span", "kind-contact__face", initials), el("h3", "kind-contact__name", name));
	wrap.append(head);
	const org = more.find((m) => /^(company|org|organization|title|role|work)$/i.test(m.label));
	if (org) wrap.append(el("p", "kind-contact__org", org.value));
	const list = el("ul", "kind-contact__list");
	for (const p of phones.slice(0, 2)) list.append(el("li", "kind-contact__line kind-contact__line--phone", p));
	for (const e of emails.slice(0, 2)) list.append(el("li", "kind-contact__line kind-contact__line--mail", e));
	wrap.append(list);
	return wrap;
}

/** The number of days, big, the name under it. Faded once it has passed. */
export function countdownCardEl({ name, date }) {
	const to = countdownTo(date);
	const wrap = el("div", `kind-countdown${to.past ? " kind-countdown--past" : to.days === 0 ? " kind-countdown--today" : ""}`);
	const when = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
	wrap.append(el("p", "kind-countdown__big", to.big), el("h3", "kind-countdown__name", name), el("p", "kind-countdown__when", when));
	return wrap;
}
