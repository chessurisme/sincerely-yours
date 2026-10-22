// Look up a single selected word. Free Dictionary API first (phonetics, parts
// of speech, examples), then Wiktionary, which also knows abbreviations and
// internet words ("tl;dr", "imo") and most hyphenated compounds. Both answer
// browsers directly; nothing goes through a server of ours.
import DOMPurify from "dompurify";

// A word: letters or digits, joined by at most single inner marks — hyphen,
// apostrophe, period, semicolon, ampersand, slash ("well-known", "don't",
// "e.g.", "tl;dr", "AT&T", "and/or"). Dashes (– —) and spaces split words.
const WORD_RE = /^[\p{L}\p{N}]+(?:[-‐'’.;&/][\p{L}\p{N}]+)*\.?$/u;
// Wrapping punctuation a selection often picks up: quotes, brackets, commas,
// dashes, and a sentence's closing stop.
const EDGE_RE = /^[\s"'“”‘’«»()[\]{}<>,:!?¡¿\-–—―…*_~`]+|[\s"'“”‘’«»()[\]{}<>,:;!?¡¿\-–—―…*_~`]+$/gu;

/** The selection cleaned up as one word, or "" when it's more (or less) than that. */
export function singleWord(text) {
	const t = (text || "").replace(EDGE_RE, "").replace(/’/g, "'").replace(/‐/g, "-");
	if (!t || t.length > 48 || !WORD_RE.test(t)) return "";
	return t;
}

/** Spellings worth trying, most specific first: "Tl;dr." → tl;dr., tl;dr, Tl;dr … */
function candidates(word) {
	const out = [];
	const add = (w) => w && !out.includes(w) && out.push(w);
	const bare = word.replace(/\.$/, "");
	for (const w of [word, bare]) {
		add(w);
		add(w.toLowerCase());
	}
	// "E-mail" → "email"; possessive "Dickens's" → "Dickens".
	if (bare.includes("-")) add(bare.replace(/-/g, "").toLowerCase());
	add(bare.replace(/'s$/i, ""));
	return out;
}

async function freeDictionary(word) {
	const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
	if (!res.ok) return null;
	const data = await res.json();
	if (!Array.isArray(data) || !data.length) return null;
	const phonetic = data.map((e) => e.phonetic || (e.phonetics || []).map((p) => p.text).find(Boolean)).find(Boolean) || "";
	const senses = [];
	for (const entry of data) {
		for (const m of entry.meanings || []) {
			senses.push({
				pos: m.partOfSpeech || "",
				defs: (m.definitions || []).slice(0, 3).map((d) => ({ text: d.definition, example: d.example || "" })),
			});
		}
	}
	return senses.length ? { word: data[0].word || word, phonetic, senses, source: "Free Dictionary", url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}` } : null;
}

const htmlText = (html) => {
	const box = document.createElement("div");
	box.innerHTML = DOMPurify.sanitize(html || "");
	return box.textContent.replace(/\s+/g, " ").trim();
};

async function wiktionary(word) {
	const res = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
	if (!res.ok) return null;
	const data = await res.json();
	// English first, then whatever language the word belongs to.
	const langs = data.en ? ["en", ...Object.keys(data).filter((k) => k !== "en")] : Object.keys(data);
	const senses = [];
	for (const lang of langs.slice(0, 2)) {
		for (const u of data[lang] || []) {
			const defs = (u.definitions || [])
				.map((d) => ({ text: htmlText(d.definition), example: (d.examples || []).map(htmlText).find(Boolean) || "" }))
				.filter((d) => d.text)
				.slice(0, 3);
			if (defs.length) senses.push({ pos: [u.partOfSpeech, lang !== "en" ? u.language : ""].filter(Boolean).join(" · "), defs });
		}
		if (senses.length) break;
	}
	return senses.length ? { word, phonetic: "", senses, source: "Wiktionary", url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}` } : null;
}

/** { word, phonetic, senses: [{ pos, defs: [{ text, example }] }], source, url } or null. */
export async function lookUp(word) {
	const tries = candidates(word);
	const attempt = async (source, w) => {
		try {
			return await source(w);
		} catch (_) {
			return null; // offline, or (Free Dictionary) a miss without CORS headers
		}
	};
	// Plain words: Free Dictionary, which has phonetics and examples. Anything
	// with inner punctuation ("tl;dr", "e.g.", "well-known") it rarely has, so
	// those go to Wiktionary first, spelling by spelling.
	const plain = /^[\p{L}\p{N}']+$/u.test(tries[0]);
	if (plain) {
		const hit = await attempt(freeDictionary, tries[0].toLowerCase());
		if (hit) return hit;
	}
	for (const w of tries) {
		const hit = await attempt(wiktionary, w);
		if (hit) return hit;
	}
	for (const w of tries.slice(plain ? 1 : 0)) {
		const hit = await attempt(freeDictionary, w);
		if (hit) return hit;
	}
	return null;
}

/** The definition laid out for a sheet. */
export function definitionEl(entry) {
	const box = document.createElement("div");
	box.className = "define";
	if (entry.phonetic) {
		const p = document.createElement("p");
		p.className = "define__phonetic";
		p.textContent = entry.phonetic;
		box.append(p);
	}
	for (const s of entry.senses.slice(0, 4)) {
		const sec = document.createElement("section");
		sec.className = "define__sense";
		if (s.pos) {
			const pos = document.createElement("h3");
			pos.className = "define__pos";
			pos.textContent = s.pos;
			sec.append(pos);
		}
		const ol = document.createElement("ol");
		ol.className = "define__defs";
		for (const d of s.defs) {
			const li = document.createElement("li");
			li.textContent = d.text;
			if (d.example) {
				const ex = document.createElement("span");
				ex.className = "define__example";
				ex.textContent = `“${d.example}”`;
				li.append(ex);
			}
			ol.append(li);
		}
		sec.append(ol);
		box.append(sec);
	}
	const src = document.createElement("p");
	src.className = "define__source";
	src.textContent = `From ${entry.source}`;
	box.append(src);
	return box;
}
