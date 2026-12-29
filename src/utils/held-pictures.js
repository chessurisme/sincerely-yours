// A picture pasted into a note is megabytes of letters in its text. Every step
// that turns the text into HTML used to read them all again, a dozen times
// over, so the pixels are set aside first and put back at the very end.
//
// Only base64's own letters are ever set aside: they mean nothing in HTML, so
// putting them back after the cleaner has run can't let anything past it.

const START = /data:image\/[a-z0-9.+-]{1,20};base64,/gi;
const PIXELS = /[A-Za-z0-9+/=]*/y;
/** Shorter ones are quicker left where they are. */
const HELD_MIN = 2000;

// Opening or saving one card asks for the same text a dozen times. The last few
// answers are kept, for a few seconds only: each one keeps its whole note in memory.
const KEPT = 3;
const KEPT_MS = 5000;
const KEPT_MIN = 50_000;
let kept = [];
let forget = 0;

/**
 * `{ text, putBack, count }`: the text with a short name for each big picture,
 * what turns those names back into pixels, and how many there are.
 */
export function holdPictures(md) {
	if (md.length < KEPT_MIN) return hold(md);
	let known = kept.find((k) => k.md === md);
	if (!known) {
		known = { md, answer: hold(md) };
		kept = [known, ...kept].slice(0, KEPT);
	}
	clearTimeout(forget);
	forget = setTimeout(() => (kept = []), KEPT_MS);
	// Node (the tests) shouldn't wait for it.
	forget.unref?.();
	return known.answer;
}

/** `fn` run on the text with its pictures set aside, and the pictures put back in what it gives. */
export function aroundPictures(md, fn) {
	if (!md || !md.includes("data:image/")) return fn(md);
	const { text, putBack, count } = holdPictures(md);
	if (!count) return fn(md);
	const out = fn(text);
	return out === text ? md : putBack(out);
}

function hold(md) {
	const held = [];
	let name = "";
	const parts = [];
	let from = 0;
	START.lastIndex = 0;
	while (START.test(md)) {
		const at = (PIXELS.lastIndex = START.lastIndex);
		PIXELS.test(md);
		const end = PIXELS.lastIndex;
		if (end - at < HELD_MIN) continue;
		// The dots keep it apart from real pixels, which never have one; the rest, from the person's own words.
		if (!name) for (name = "held"; md.includes(`${name}.`); ) name += "x";
		parts.push(md.slice(from, at), `${name}.${held.length}.`);
		held.push(md.slice(at, end));
		from = START.lastIndex = end;
	}
	if (!held.length) return { text: md, putBack: (html) => html, count: 0 };
	parts.push(md.slice(from));
	return { text: parts.join(""), putBack: (html) => html.replace(new RegExp(`${name}\\.(\\d+)\\.`, "g"), (_, i) => held[i]), count: held.length };
}
