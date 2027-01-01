// The "Sent to AI" history (Settings > AI): each call to the server's AI
// (Gemini, unless it was swapped: api/_ai.js), newest first. Tap one to see
// exactly what went and what came back.
// Everything is set as text, never as HTML: it came from web pages.

const RESULT = { ok: "Answered", busy: "The AI was busy", failed: "Didn't work", offline: "Not sent: no connection", off: "Not answered: turned off on the server" };
const WHAT = { summary: "Summary, tags and feelings", title: "A name for a shared picture", feelings: "Feelings for each card", surprise: "Why Surprise Me picked a card", hook: "The line under an article's title", author: "Who said a quote", caption: "A caption for a picture", chat: "An answer from Orbit" };

function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
}

/** One labelled part: a label, then its words (left out when empty). */
function part(label, value) {
	const v = Array.isArray(value) ? value.join(", ") : value;
	if (!v) return null;
	const wrap = el("div", "ai-history__part");
	wrap.append(el("p", "ai-history__label", label), el("p", "ai-history__value", v));
	return wrap;
}

function when(iso) {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function item(e) {
	const box = el("details", "ai-history__item");
	const head = el("summary", "ai-history__head");
	head.append(el("span", "ai-history__card", e.card || "A card"), el("span", "ai-history__meta", `${when(e.at)} · ${RESULT[e.result] || e.result || ""}`));
	box.append(head);

	const s = e.sent || {};
	const sent = el("section", "ai-history__side");
	sent.append(el("h3", "ai-history__title", `Sent to ${e.provider || "Google's Gemini"}`));
	sent.append(...[part("Asked for", WHAT[e.what] || e.what), part("Kind of card", s.type === "chat" ? "" : s.type), part("Title", s.title), part(s.type === "chat" ? "With the words and pictures of" : "Details", s.details), part("Language", s.lang), part(`Text (${(s.text || "").length.toLocaleString()} letters)`, s.text)].filter(Boolean));
	// Feelings: many cards in one call, each with the words that went.
	if (Array.isArray(s.cards)) sent.append(...s.cards.map((c, i) => part(`${i + 1}. ${c.title || "A card"}`, c.text)).filter(Boolean));
	if (Array.isArray(s.pictures) && s.pictures.length) {
		const pics = el("div", "ai-history__pictures");
		pics.append(el("p", "ai-history__label", s.pictures.length === 1 ? "Picture" : `${s.pictures.length} pictures`));
		for (const src of s.pictures) {
			if (typeof src !== "string" || !src.startsWith("data:image/")) continue;
			const img = el("img", "ai-history__picture");
			img.src = src;
			img.alt = "A picture that was sent";
			pics.append(img);
		}
		sent.append(pics);
	}
	sent.append(el("p", "ai-history__never", e.what === "chat" ? "Orbit's notes and the chat's last messages went too. Never sent: comments, highlights or cards you didn't pick." : e.what === "feelings" || e.what === "author" || s.type === "note" ? "Your own words went for these cards. Never sent: comments, highlights or other cards." : "Never sent: your own writing, comments, highlights or other cards."));
	box.append(sent);

	if (e.got) {
		const got = el("section", "ai-history__side");
		const g = e.got;
		got.append(el("h3", "ai-history__title", "What came back"));
		got.append(...[part("Answer", g.answer), part("Title", g.title), part("Summary", g.summary), part("Plot", g.plot), part("Line under the title", g.hook), part("Tags", g.tags), part("Mood words", g.vibe), part("Feelings", g.emotions), part("Who said it", g.author), part(g.captions && g.captions.length > 1 ? "Captions" : "Caption", (g.captions || []).filter(Boolean).join("\n"))].filter(Boolean));
		if (Array.isArray(g.cards)) got.append(...g.cards.map((c, i) => part(`${i + 1}. ${c.title || "A card"}`, c.emotions.length ? c.emotions : "No answer")).filter(Boolean));
		box.append(got);
	}
	return box;
}

/** The list, or a line saying there's nothing yet. */
export function aiHistoryList(entries) {
	const list = el("div", "ai-history");
	if (!entries.length) {
		list.append(el("p", "ai-history__empty", "Nothing has been sent yet. When you save a link, its card goes to the AI for a summary, and it shows up here."));
		return list;
	}
	for (const e of entries) list.append(item(e));
	return list;
}
