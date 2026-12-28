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

/** `{ text, putBack }`: the text with a short name for each big picture, and what turns those names back into pixels. */
export function holdPictures(md) {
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
	if (!held.length) return { text: md, putBack: (html) => html };
	parts.push(md.slice(from));
	return { text: parts.join(""), putBack: (html) => html.replace(new RegExp(`${name}\\.(\\d+)\\.`, "g"), (_, i) => held[i]) };
}
