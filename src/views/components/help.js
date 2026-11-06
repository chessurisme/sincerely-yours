// What an ⓘ shows (controllers/help.js): the one-line answer, how it works
// in short points, and a tip (a warning, when it's one). Set as text only.

function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
}

export function helpContent({ lead, points = [], tip, warn }) {
	const box = el("div", "help");
	if (lead) box.append(el("p", "help__lead", lead));
	const shown = points.filter(Boolean);
	if (shown.length) {
		const list = el("ul", "help__points");
		for (const p of shown) list.append(el("li", "help__point", p));
		box.append(list);
	}
	if (tip) {
		const t = el("p", `help__tip${warn ? " help__tip--warn" : ""}`);
		t.append(el("span", "help__tip-label", warn ? "Careful" : "Good to know"), el("span", "", tip));
		box.append(t);
	}
	return box;
}
