// Notes that are something more particular than words, told from their text
// alone: a piece of code, a table, a contact, a countdown. Like a palette or
// a quote, each gets a card of its own (models/note.js: cardType), and the
// note stays what was typed: edit it and it's a plain note again.
//
// The rules are tight on purpose. A note becomes one of these only when it
// is nothing else; ordinary writing must never turn into a contact or a
// countdown by accident (tests/note-kinds.test.js has the notes that must not).
// Read on the device only: nothing here is sent anywhere.

import { holdPictures } from "./held-pictures.js";

const lines = (md) => (md || "").replace(/\r\n?/g, "\n").split("\n");
// The editor escapes markdown punctuation as it saves ("12\-20", "a\@b.c").
const unescape = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");

// ── Code: a note that is one fenced block ──────────────────────────────────

/** { lang, code } when the note is only one fenced code block, else null. */
export function parseCodeNote(md) {
	const m = /^\s*(```+|~~~+)[ \t]*([\w+#.-]*)[^\n]*\n([\s\S]*?)\n?\1[ \t]*\s*$/.exec((md || "").replace(/\r\n?/g, "\n"));
	if (!m || !m[3].trim()) return null;
	// Another fence inside means there is more than one block (or text between two).
	if (new RegExp(`^${m[1][0]}{3,}`, "m").test(m[3])) return null;
	return { lang: m[2].toLowerCase(), code: m[3] };
}

// ── Table: a note that is mostly a markdown table ──────────────────────────

const cells = (line) =>
	line
		.trim()
		.replace(/^\||\|$/g, "")
		.split(/(?<!\\)\|/)
		.map((c) => unescape(c.trim()).replace(/[*_`]/g, ""));
const isDivider = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes("-");

/** The cells and source lines when most of the note is one table, else null. */
export function parseTableNote(md) {
	// Pictures set aside: a row holding one shows its words.
	const { text, putBack } = holdPictures(md || "");
	const all = lines(text).filter((l) => l.trim());
	const at = all.findIndex(isDivider);
	if (at < 1 || !all[at - 1].includes("|")) return null;
	const head = cells(all[at - 1]);
	if (head.length < 2) return null;
	const rows = [];
	for (let i = at + 1; i < all.length && all[i].includes("|"); i++) rows.push(cells(all[i]));
	if (!rows.length) return null;
	// The table (its head, its rule and its rows) must be most of the note.
	if ((rows.length + 2) / all.length < 0.6) return null;
	return { head: head.map(putBack), rows: rows.map((r) => r.map(putBack)), source: all.slice(at - 1, at + 1 + rows.length).map(putBack) };
}

// ── Contact: a name, and a phone or an email ───────────────────────────────

const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}$/i;
const PHONE = /^\+?[\d\s().-]{7,22}$/;
const digits = (s) => s.replace(/\D/g, "").length;
const LABELS = /^(phone|tel|telephone|mobile|cell|email|e-mail|mail|work|home|company|org|organization|title|role|address|web|website|site|birthday|note|notes|telegram|whatsapp|viber|instagram|x|twitter|linkedin)$/i;

/**
 * { name, phones, emails, more: [{ label, value }] } when the note is a
 * name on its first line and then only short lines of contact details, at
 * least one of them a phone number or an email. Else null.
 */
export function parseContactNote(md) {
	const all = lines(md).map((l) => unescape(l.replace(/^\s*[-*+]\s+/, "").replace(/[*_`]/g, "")).trim()).filter(Boolean);
	if (all.length < 2 || all.length > 8) return null;
	const name = all[0].replace(/^#+\s*/, "");
	// A name: a few words, letters (and . ' -) only, no sentence.
	if (!/^[\p{L}][\p{L}.' -]{1,58}$/u.test(name) || name.split(/\s+/).length > 5 || /[.]$/.test(name.replace(/\b(Jr|Sr|II|III)\.$/, ""))) return null;
	const phones = [];
	const emails = [];
	const more = [];
	for (const line of all.slice(1)) {
		if (line.length > 90) return null;
		const m = /^([\p{L}-]{1,14})\s*[:：]\s*(.+)$/u.exec(line);
		const label = m && LABELS.test(m[1]) ? m[1] : "";
		// A labelled line needs a known label ("Phone: …"); anything else must be a bare phone, email or web address.
		if (m && !label && !/^https?$/i.test(m[1])) return null;
		const value = label ? m[2].trim() : line;
		const mail = value.replace(/^<|>$/g, "").replace(/^mailto:/i, "");
		if (EMAIL.test(mail)) emails.push(mail);
		// A phone number, not a date that looks like one ("2026-11-20").
		else if (PHONE.test(value) && digits(value) >= 7 && digits(value) <= 15 && !/^\d{4}-\d{1,2}-\d{1,2}$/.test(value)) phones.push(value);
		else if (label && !/^(phone|tel|telephone|mobile|cell|email|e-mail|mail)$/i.test(label)) more.push({ label: label[0].toUpperCase() + label.slice(1).toLowerCase(), value });
		else if (/^(https?:\/\/|www\.)\S+$/i.test(value)) more.push({ label: "Web", value });
		else return null;
	}
	if (!phones.length && !emails.length) return null;
	return { name, phones, emails, more };
}

/** A contact as a vCard (3.0), for "Save to phone". */
export function contactVcard(c) {
	const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
	const parts = c.name.trim().split(/\s+/);
	const last = parts.length > 1 ? parts.pop() : "";
	const out = ["BEGIN:VCARD", "VERSION:3.0", `N:${esc(last)};${esc(parts.join(" "))};;;`, `FN:${esc(c.name)}`];
	for (const p of c.phones) out.push(`TEL;TYPE=CELL:${p.replace(/[^\d+]/g, "")}`);
	for (const e of c.emails) out.push(`EMAIL:${esc(e)}`);
	for (const { label, value } of c.more) {
		if (/^(company|org|organization|work)$/i.test(label)) out.push(`ORG:${esc(value)}`);
		else if (/^(title|role)$/i.test(label)) out.push(`TITLE:${esc(value)}`);
		else if (/^(web|website|site)$/i.test(label)) out.push(`URL:${esc(value)}`);
		else if (/^address$/i.test(label)) out.push(`ADR:;;${esc(value)};;;;`);
		else out.push(`NOTE:${esc(`${label}: ${value}`)}`);
	}
	out.push("END:VCARD");
	return out.join("\r\n");
}

// ── Countdown: a name and a date ───────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
// A date at the end of the line: 2027-03-14 · Dec 20 · December 20, 2026 · 20 Dec 2026.
const DATE_AT_END = new RegExp(`(?:(\\d{4})-(\\d{1,2})-(\\d{1,2})|${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?|(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}(?:,?\\s+(\\d{4}))?)$`, "i");

const key = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * { name, date: "YYYY-MM-DD" } when the note is one short line that is a
 * name and then a date ("Trip to Baguio — Dec 20", "Mom's birthday
 * 2027-03-14"), else null. A date with no year is the next time it comes
 * (this year's, until it is more than a month past).
 */
export function parseCountdownNote(md, now = new Date()) {
	const all = lines(md).filter((l) => l.trim());
	if (all.length !== 1) return null;
	const line = unescape(all[0].replace(/^#+\s*/, "").replace(/[*_`]/g, "")).trim();
	if (line.length > 80) return null;
	const m = DATE_AT_END.exec(line);
	if (!m) return null;
	const name = line.slice(0, m.index).replace(/[\s—–:,|·(-]+$/u, "").trim();
	// A name: some letters, and not a sentence that happens to end in a date.
	if (name.length < 2 || !/\p{L}/u.test(name) || name.split(/\s+/).length > 8 || /[.!?]/.test(name.slice(0, -1))) return null;
	let y;
	let mo;
	let d;
	if (m[1]) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	else {
		const monthName = (m[4] || m[8]).toLowerCase().slice(0, 3);
		mo = MONTHS.indexOf(monthName) + 1;
		d = Number(m[5] || m[7]);
		y = Number(m[6] || m[9]) || 0;
		if (!y) {
			y = now.getFullYear();
			// Long past this year: the next one is meant.
			if (new Date(y, mo - 1, d) < new Date(now.getFullYear(), now.getMonth(), now.getDate() - 31)) y++;
		}
	}
	const date = new Date(y, mo - 1, d);
	if (mo < 1 || mo > 12 || date.getMonth() !== mo - 1 || date.getDate() !== d || y < 1900 || y > 2200) return null;
	return { name, date: key(y, mo, d) };
}

/** How far a day is: { days, big: "12 days" | "Today" | "3 days ago", past }. */
export function countdownTo(dateKey, now = new Date()) {
	const [y, m, d] = dateKey.split("-").map(Number);
	const days = Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
	const n = Math.abs(days);
	const big = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : days > 0 ? `${n} days` : `${n} days ago`;
	return { days, big, past: days < 0 };
}
