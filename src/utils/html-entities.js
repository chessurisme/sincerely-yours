// Turns HTML character codes in plain text back into the letters they stand for
// ("&copy;" → "©", "&#8217;" → "’"). It runs with no page (the API reads notes
// too), so it can't ask the browser. Numbers cover every letter; names cover
// the ones notes really use, and an unknown name is left as it was written.
const NAMED = {
	amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "­",
	copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±", times: "×", divide: "÷", micro: "µ",
	middot: "·", bull: "•", hellip: "…", ndash: "–", mdash: "—", minus: "−",
	lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›",
	prime: "′", Prime: "″", dagger: "†", Dagger: "‡", sect: "§", para: "¶", permil: "‰",
	cent: "¢", pound: "£", yen: "¥", euro: "€", curren: "¤",
	iexcl: "¡", iquest: "¿", ordf: "ª", ordm: "º", sup1: "¹", sup2: "²", sup3: "³", frac14: "¼", frac12: "½", frac34: "¾",
	larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", hearts: "♥", star: "☆", check: "✓",
	ensp: " ", emsp: " ", thinsp: " ", zwj: "‍", zwnj: "‌",
};
// Accented letters: &eacute; &Uuml; &ntilde; and the like.
const MARKS = { acute: "́", grave: "̀", circ: "̂", tilde: "̃", uml: "̈", ring: "̊", cedil: "̧" };

function named(name) {
	if (Object.hasOwn(NAMED, name)) return NAMED[name];
	const m = /^([a-zA-Z])(acute|grave|circ|tilde|uml|ring|cedil)$/.exec(name);
	if (m) return (m[1] + MARKS[m[2]]).normalize("NFC");
	if (name === "szlig") return "ß";
	if (name === "aelig" || name === "AElig") return name[0] === "a" ? "æ" : "Æ";
	if (name === "oslash" || name === "Oslash") return name[0] === "o" ? "ø" : "Ø";
	return null;
}

export function decodeHTML(text) {
	if (!text.includes("&")) return text;
	return text.replace(/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z][a-zA-Z\d]{1,31}));/g, (all, dec, hex, name) => {
		if (name) return named(name) ?? all;
		const code = dec ? Number(dec) : parseInt(hex, 16);
		// What a browser does with a code that names no letter.
		return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : "�";
	});
}
