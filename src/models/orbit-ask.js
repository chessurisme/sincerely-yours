// Reads a message to Orbit that the app can answer by itself ("find my tea cards", "pin
// this"), so no AI is asked. It knows only short, plain asks: anything it is not sure about
// is null and goes to the AI. No DOM and no app state, tested. Answering: orbit-alone.js.
import { dayKey } from "../utils/dates.js";
import { nextTime } from "./come-back.js";
import { readTypedDateTime } from "./typed-date.js";

const NOUN = "(?:cards?|notes?|ones?)";
// What a person calls a kind of card, and the search for it. Only words that are hardly ever
// what a card is about: "work" or "home" are kinds for the search, but not here.
const KIND = { recipe: "recipe", book: "book", movie: "movie", film: "movie", video: "video", article: "article", song: "music", album: "album", playlist: "playlist", podcast: "podcast", picture: "image", photo: "image", image: "image", quote: "quote", checklist: "checklist", pdf: "pdf", document: "pdf", canvas: "canvas", product: "product", place: "place", event: "event", course: "course", palette: "palette" };
const KINDS = `(?:${Object.keys(KIND).join("|")})(?:e?s)?`;
const THIS = `(?:(?:this|that|the|these|those|both|all)(?: (?:of )?(?:these|those|them))?(?: (?:${NOUN}|${KINDS}|page|link))?|it|them)`;
const MANY = /^(?:these|those|them|both|all)\b|(?:cards|notes|ones)$/i;
const SHOW = "(?:find|show|get|list|see|open|give)(?: me)?";
const WHEN = "today|yesterday|(?:this|last) (?:week|month|year)";

// Words that ask for a choice or for thinking, not for a search or a name as typed.
const THINKING = /\b(?:and|or|then|but|not|without|except|this|that|it|its|these|those|them|their|which|who|whose|what|whatever|how|why|when|where|if|so|to|than|best|better|good|right|fitting|suitable|similar|like|most|least|first|last|next|same|compare|explain|make|me|your?|for|based|by|each|every|something|anything|everything|some|a|an|longest|shortest|oldest|cheapest|biggest|sum\w*)\b/i;

const re = (words) => new RegExp(`^(?:${words})$`, "i");
const quoted = (s) => /^["“'‘](.+)["”'’]$/.exec(s.trim())?.[1].trim() || "";

/** A name as typed, or "" when the person wants one thought up ("rename this to something shorter"). */
function nameOf(s) {
	return quoted(s) || (/^(?:something|anything|whatever|what|a |an )|\b(?:better|shorter|fitting|suitable|for me|you (?:think|like|want))\b/i.test(s.trim()) ? "" : s.trim());
}

/** What to search for, from the words after "find": { searches, label }, or null. Every card that any of the searches finds fits. */
function wordsOf(said) {
	let rest = said.trim();
	const parts = [];
	const take = (pattern, part) => {
		rest = rest.replace(pattern, (...m) => (parts.push(part(m)), " "));
	};
	take(new RegExp(`(?:\\b(?:(?:i |that i |i've )?(?:saved|made|added) )?(?:from |on |in )?)(${WHEN})\\b`, "i"), (m) => `on:${m[1].toLowerCase().replace(/\s+/g, "-")}`);
	take(/\b(?:newest|latest|recent)\b/i, () => "on:7d");
	take(/\b(pinned|unread|untagged)\b/i, (m) => `is:${m[1].toLowerCase()}`);
	rest = rest.replace(/\s+/g, " ").trim();
	// "cards about tea", "notes tagged tea", "tea cards"
	const tagged = re(`(?:${NOUN} )?(?:tagged|with the tag)(?: as| with)? #?(.+)`).exec(rest);
	if (tagged) rest = `#${quoted(tagged[1]) || tagged[1]}`.replace(/\s+/g, "-");
	rest = rest.replace(new RegExp(`^${NOUN}(?: (?:about|on|with|of|for|from|named|called|that mention|mentioning))? ?`, "i"), "").replace(new RegExp(` ?\\b${NOUN}$`, "i"), "");
	rest = rest.replace(/^(?:about|with|on|of)\s+/i, "").trim();
	const phrase = quoted(rest);
	const words = phrase ? [phrase] : rest.split(" ").filter(Boolean);
	if (!phrase && (words.length > 4 || THINKING.test(rest) || !/^[\p{L}\p{N}#'’ &-]*$/u.test(rest))) return null;
	const label = [rest, ...parts.map((p) => (p === "on:7d" ? "the last 7 days" : p.replace(/^\w+:/, "").replace(/-/g, " ")))].filter(Boolean).join(", ");
	if (!label) return null;
	const plain = [...parts, phrase ? `"${phrase}"` : rest].filter(Boolean).join(" ");
	// "recipes about tea", "adobo recipe": by its kind, and by the word itself.
	const kindOf = (w) => w && (KIND[w.toLowerCase()] || KIND[w.toLowerCase().replace(/e?s$/, "")] || KIND[w.toLowerCase().replace(/s$/, "")]);
	const at = phrase ? -1 : kindOf(words.at(-1)) ? words.length - 1 : kindOf(words[0]) ? 0 : -1;
	if (at < 0) return { searches: [plain], label };
	const about = words.filter((_, i) => i !== at).join(" ").replace(/^(?:about|with|on|of)\s+/i, "");
	const one = `${words[at].replace(/s$/i, "")} ${about}`.trim();
	return { searches: [[...parts, `type:${kindOf(words[at])}`, about].filter(Boolean).join(" "), ...(about ? [[...parts, one].join(" ")] : [])], label };
}

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** The day some words name, always after today, as a day key; "" when they name none. */
export function dayAhead(said, now = new Date()) {
	const t = said.trim().toLowerCase().replace(/^(?:on|at|by)\s+/, "").replace(/^the\s+/, "");
	const ahead = (days, months = 0) => dayKey(new Date(now.getFullYear(), now.getMonth() + months, now.getDate() + days));
	if (t === "next week") return ahead(7);
	if (t === "next month") return ahead(0, 1);
	const far = /^(?:in\s+)?(\w+) (day|week|month)s?(?: from now)?$/.exec(t);
	const many = far && (NUMBERS[far[1]] || (/^\d{1,3}$/.test(far[1]) ? Number(far[1]) : 0));
	if (many) return far[2] === "month" ? ahead(0, many) : ahead(many * (far[2] === "week" ? 7 : 1));
	const weekday = WEEKDAYS.indexOf(t.replace(/^(?:next|this|coming) /, ""));
	if (weekday >= 0) return ahead((weekday - now.getDay() + 7) % 7 || 7);
	const typed = readTypedDateTime(t, now);
	if (!typed || typed.time) return "";
	const day = dayKey(nextTime(typed.date, t, now));
	return day > dayKey(now) ? day : "";
}

/** The message with its hellos and pleases off, and each card's ID read as "this". */
function bare(text, name, ids) {
	let t = text.trim();
	for (const id of ids) t = t.replace(new RegExp(`(?:\\[\\[|#)?\\b${id}\\b(?:\\]\\])?`, "gi"), "\uE000");
	if (t.includes("\uE000")) {
		const more = t.replace(/\uE000/g, " ");
		t = new RegExp(`\\b(?:this|it|these|those|them)\\b`, "i").test(more) ? more : t.replace(/\uE000(?:(?:\s*,\s*|\s+and\s+|\s+|\s*,\s*and\s+)\uE000)+/g, "these").replace(/\uE000/g, "this");
	}
	const called = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return t
		.replace(new RegExp(`^(?:(?:hey|hi|hello|ok|okay)[ ,]+)?${called}[ ,:!]+(?=\\S)`, "i"), "")
		.replace(/^(?:please|pls|can you|could you|can u|would you|i want to|i want you to|help me)\s+(?:please\s+)?/i, "")
		.replace(/[\s,]*(?:please|pls|thanks|thank you)?[\s.!?]*$/i, (m, at) => (at ? "" : m))
		.trim();
}

/**
 * The ask in a message, or null. `picked` are the cards sent with it, `inChat` all of the
 * chat's (these too), `ids` the short IDs of cards typed in it, `indexes` the names there are.
 * @returns {{ do: string, cards?: string[], title?: string, text?: string, tags?: string[], day?: string, searches?: string[], label?: string } | null}
 */
export function readAsk(text, { picked = [], inChat = [], ids = [], indexes = [], name = "Orbit", now = new Date() } = {}) {
	if (text.length > 600 && !/^\S.{0,30}:/.test(text)) return null;
	// A new note's words are kept exactly as typed.
	const note = /^(?:please\s+)?(?:(?:make|create|write|save|add|take|start)(?: me)?(?: an?)?(?: new| quick)? ?note|new note|note(?: to self)?)\s*:\s*(\S[\s\S]*)$/i.exec(text.trim());
	if (note) {
		const [first, ...more] = note[1].trim().split("\n");
		return more.join("").trim() ? { do: "create", title: first.trim(), text: more.join("\n").trim() } : { do: "create", text: first.trim() };
	}
	/** The cards "this" or "these" stands for; [] when that isn't sure. */
	const cardsFor = (word) => (picked.length === 1 || (picked.length && MANY.test(word)) ? picked : picked.length ? [] : inChat.length === 1 || MANY.test(word) ? inChat : []);
	const on = (ask, word, most = 7) => {
		const cards = cardsFor(word);
		return cards.length && cards.length <= most ? { ...ask, cards } : null;
	};
	const t = bare(text, name, ids);
	let m;
	const write = new RegExp(`^(?:add|write)(?: this)? to (${THIS})\\s*:\\s*(\\S[\\s\\S]*)$`, "i").exec(t);
	if (write) return on({ do: "write", text: write[2] }, write[1], 1);
	if (t.includes("\n")) return null;
	const line = t.replace(/\s+/g, " ");
	const is = (words) => (m = re(words).exec(line));

	if (is("hi|hello|hey|hi there|hello there|good (?:morning|afternoon|evening)") || re(`(?:hi|hello|hey) ${name.replace(/[^\p{L}\p{N} ]/gu, ".")}`).test(line)) return { do: "hello" };
	if (/^(?:thanks|thank you|thank u|ty|salamat)(?: (?:so much|a lot|very much|po))?$/i.test(text.trim().replace(/[.! ]+$/, ""))) return { do: "thanks" };
	if (is("help|what can you do|what do you do|how do you work|what can i ask(?: you)?")) return { do: "help" };

	if (is(`(?:${SHOW} )?(?:my |the |all )*(?:lost|loose|unsorted) cards`) || is(`(?:${SHOW} |which )?(?:my |the |all )*cards (?:that )?(?:are |sit |sitting )?(?:with no|without an|not in an(?:y)?|in no) index`)) return { do: "lost" };
	if (is(`(?:${SHOW} )?(?:more |other |some |the |all )*(?:${NOUN} )?(?:that are )?(?:similar to|like|close to|related to|near) (${THIS})`) || is(`(?:${SHOW} )?(?:more |other |some |the |all )*(?:similar|related|close) ${NOUN}(?: to (${THIS}))?`)) return on({ do: "near" }, m[1] || "this", 1);

	if (is(`(?:write|make|give me) (?:a )?new summary(?: (?:of|for) (${THIS}))?`) || is(`(?:summarize|sum up) (${THIS}) again`)) return on({ do: "summary" }, m[1] || "this", 1);
	if (is(`(?:summarize|summarise|sum up) (${THIS})(?: up)?`) || is(`sum (${THIS}) up`) || is(`(?:give me |show me |show |what is |what's )?(?:a |the |its )?(?:quick |short )?summary(?: of (${THIS}))?`) || is(`what(?: is|'s|’s) (${THIS}) about`) || is("tl;?dr")) return on({ do: "sum" }, m[1] || "this", 1);
	if (is(`what(?: is|'s|’s) (?:still )?(?:left|undone|not done)(?: to do)?(?: (?:in|on|for) (${THIS}))?`)) return on({ do: "left" }, m[1] || "this", 1);
	if (is(`(?:read|get|copy|show me|what are) the (?:words|text) (?:in|on|from) (${THIS})`) || is("what does (?:this|the) (?:picture|photo|image|screenshot) say")) return /picture|photo|image|screenshot/i.test(line) ? on({ do: "words" }, m[1] || "this", 1) : null;

	if (is(`pin (${THIS})(?: to (?:my )?home)?`)) return on({ do: "pin" }, m[1], 1);
	if (is(`(?:delete|trash) (${THIS})`) || is(`(?:move|put|throw) (${THIS}) (?:to|in|into) (?:the )?trash`)) return on({ do: "delete" }, m[1]);
	if (is(`(?:rename|retitle) (${THIS}) (?:to|as) (.+)`) || is(`change the (?:title|name) of (${THIS}) to (.+)`)) return nameOf(m[2]) ? on({ do: "rename", title: nameOf(m[2]) }, m[1], 1) : null;
	if (is(`(?:bring|show|send)(?: me)? (${THIS})(?: back)?(?: to (?:me|home))?(?: again)? (.+)`) || is(`remind me (?:about |of )(${THIS}) (.+)`)) {
		const day = dayAhead(m[2], now);
		return day ? on({ do: "back", day }, m[1]) : null;
	}
	if (is(`remind me (.+) (?:about|of) (${THIS})`)) {
		const day = dayAhead(m[1], now);
		return day ? on({ do: "back", day }, m[2]) : null;
	}
	if (is(`tag (${THIS})(?: as| with|:)? (.+)`) || (is(`add (?:the )?tags? (.+) to (${THIS})`) && (m = [m[0], m[2], m[1]]))) {
		const tags = m[2].split(/\s*,\s*(?:and )?|\s+and\s+/i).map((x) => quoted(x) || x.replace(/^#/, "").trim());
		return tags.every((x) => x && x.split(" ").length <= 3 && !THINKING.test(x) && !/\btags?\b/i.test(x)) ? on({ do: "tag", tags }, m[1]) : null;
	}
	// A list that has no name yet needs the word "Index"; one that has is known by it.
	if (is(`(?:put|add|move|save|file) (${THIS}) (?:in|into|to|under) (?:a |an )?(?:new )?index (?:called|named) (.+)`)) return nameOf(m[2]) ? on({ do: "index", title: nameOf(m[2]) }, m[1]) : null;
	if (is(`(?:put|add|move|save|file) (${THIS}) (?:in|into|to|under) (?:my |the )?(.+?)( index)?`)) {
		const old = indexes.find((x) => x.toLowerCase() === m[2].toLowerCase()) || (m[3] && nameOf(m[2]) && !/^(?:right|best|an?|new|same|any)\b/i.test(m[2]) ? m[2] : "");
		return old ? on({ do: "index", title: quoted(old) || old }, m[1]) : null;
	}

	if (is(`(?:put|gather|group|collect|bring|get) (?:all )?(?:of )?(?:my |the )?(.+?) together(?: in(?:to)? an? (?:new )?index(?: (?:called|named) (.+))?)?`) || is(`(?:make|create|start)(?: me)? an? (?:new )?index (?:of|from|with|about) (?:all )?(?:of )?(?:my |the )?(.+)`)) {
		const words = wordsOf(m[1]);
		if (!words) return null;
		const title = (m[2] && nameOf(m[2])) || words.label.replace(/^#/, "");
		return { do: "gather", title: title[0].toUpperCase() + title.slice(1), ...words };
	}

	if (is(`how many ${NOUN}(?: do i have| have i (?:saved|made)| are there)?(?: in all| in total)?`)) return { do: "count" };
	if (is(`how many (.+?)(?: do i have| have i (?:saved|made)| did i (?:save|make)| are there)(?: (.+))?`)) {
		const words = wordsOf([m[1], m[2]].filter(Boolean).join(" "));
		return words && (new RegExp(`\\b(?:${NOUN}|${KINDS})\\b`, "i").test(m[1])) ? { do: "count", ...words } : null;
	}
	if (is(`(?:${SHOW} )?what (?:did i save|i saved|have i saved) (?:from )?(${WHEN})`)) return { do: "find", ...wordsOf(m[1]) };
	// "Find tea" is enough in a new chat. With cards in it, "find the price" is about them.
	const named = new RegExp(`\\b(?:${NOUN}|${KINDS})\\b`, "i");
	if (is("(find|search|look|show|list|get|open)(?: me)?(?: for| up)?(?: (?:all|any|my|the|of|through))* (.+)") || is("(do i have)(?: any| a| an| some)*(?: (?:my|the))? (.+)") || (is("(where)(?: is| are|'s|’s) my (.+)"))) {
		const sure = named.test(m[2]) || (!inChat.length && /^(?:find|search|look)$/i.test(m[1])) || (/^where$/i.test(m[1]) && !inChat.length);
		const words = sure && !/^look up/i.test(line) && wordsOf(m[2]);
		return words ? { do: "find", ...words } : null;
	}
	return null;
}
