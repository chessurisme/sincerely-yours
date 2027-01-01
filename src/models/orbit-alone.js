// What Orbit answers by itself, here on the device: no AI is asked, nothing is sent and no
// message is used up. orbit-ask.js reads the message; this finds the answer with what the
// app has: its search, Same Space, Indexes, and what the AI already wrote on a card. Every
// change still waits for its button. No DOM, tested.
import { cardEmotions } from "./feelings.js";
import { shortId } from "./note-links.js";
import { shortName } from "./on-this-day.js";
import { readAsk } from "./orbit-ask.js";
import { MAX_FOUND, MAX_GATHER, offersFrom } from "./orbit-offers.js";
import { chatCards } from "./orbit-chats.js";
import { mayAsk } from "./orbit-words.js";
import { bestFirst, lastSearchWasClose, searchNotes } from "./search.js";
import { state } from "./state.js";
import { normalizeTasks } from "../utils/tasks.js";

const HELP = "I can do these by myself, and they use up no messages:\n- **Find cards:** “find my tea cards”, “what did I save last week”\n- **Count them:** “how many recipes do I have”\n- **Sort them:** “put my tea cards together”, “find lost cards”\n- **With a card picked:** “pin this”, “tag this tea”, “rename this to Lunch”, “show me this on Monday”, “summarize this”\n- **Write one down:** “new note: buy milk”\n\nFor anything else I ask the AI.";

const SAID = {
	lost: "These cards sit in no Index. Give each one a home.",
	near: "These cards are close to it.",
	create: "Here is the note.",
	write: "This goes at the end of the note.",
	rename: "Here is the new title.",
	tag: "Here are the tags.",
	index: "Here is the Index.",
	pin: "It is ready to pin.",
	back: "Here is the day.",
	summary: "I can write its summary again.",
	delete: "Ready to move to the Trash.",
};

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** Words of a card's own, set in an answer with none of its marks read as the answer's. */
const title = (n) => `*${shortName(n).replace(/[*`\n]/g, " ").trim()}*`;

/** Every card the searches find, the first search's first, each with its best match first. `close`: only by forgiving the spelling. */
function search(searches) {
	const may = state.notes.filter(mayAsk);
	let close = false;
	const found = searches.flatMap((s) => {
		const some = bestFirst(searchNotes(may, s), s);
		if (some.length && lastSearchWasClose()) close = true;
		return some;
	});
	return { found: [...new Set(found)], close };
}

/** The boxes of a card that are not ticked, as written. */
const left = (n) => normalizeTasks(n.body || "").split("\n").map((l) => /^\s*(?:>\s*)*[-*+]\s+\[([ xX])\]\s+(.+)$/.exec(l)).filter(Boolean);

/** What a card says about itself: words the app already has. "" when it has none, so the AI is asked. */
const FACTS = {
	sum(n) {
		const words = String(n.article ? n.article.summary || "" : n.summary || "").trim();
		const feels = cardEmotions(n).slice(0, 3).map((e) => (typeof e === "string" ? e : e?.name || "")).filter(Boolean);
		return words && [words, feels.length && `**Feels:** ${feels.join(", ")}`].filter(Boolean).join("\n\n");
	},
	left(n) {
		const boxes = left(n);
		if (!boxes.length) return "";
		const open = boxes.filter((m) => m[1] === " ").map((m) => m[2]);
		return open.length ? `${open.length} of ${boxes.length} left in ${title(n)}:\n${open.map((t) => `- ${t}`).join("\n")}` : `Nothing is left in ${title(n)}. All ${boxes.length} are done.`;
	},
	words(n) {
		const words = (n.pictureText || "").trim();
		// As code, so it can be copied as it is.
		return words && !words.includes("```") ? `The words in ${title(n)}:\n\`\`\`text\n${words}\n\`\`\`` : "";
	},
};

/** Whether Orbit's last message in `chat` asks something: what comes next answers the AI. */
function asksBack(chat) {
	const last = chat?.turns.at(-1);
	return last?.who === "orbit" && !last.alone && (!!last.replies?.length || /\?\s*$/.test(last.text));
}

/**
 * The answer to a message, or null when it takes the AI. `cards` are the ones picked for it.
 * @returns {{ answer: string, offers: object[], alone: "yes" | "talk", sure: boolean } | null} `sure`: false
 * when an AI may find more, so it is used only if the AI can't be asked.
 */
export function answerAlone({ text, cards = [], chat = null, name = "Orbit", now = new Date(), uid }) {
	if (!text || asksBack(chat)) return null;
	const may = (ids) => ids.filter((id) => mayAsk(state.notes.find((n) => n.id === id)));
	const picked = may(cards);
	const inChat = may([...new Set([...chatCards(chat), ...cards])]);
	const noteOf = (id) => state.notes.find((n) => n.id === id);
	const ask = readAsk(text, { picked, inChat, ids: picked.map((id) => shortId(noteOf(id))), indexes: state.indexes.map((x) => x.name), name, now });
	if (!ask) return null;
	const say = (answer, offers = [], more = {}) => ({ answer, offers, alone: "yes", sure: true, ...more });
	if (ask.do === "hello") return say("Hello!", [], { alone: "talk" });
	if (ask.do === "thanks") return say("You're welcome.", [], { alone: "talk" });
	if (ask.do === "help") return say(HELP, [], { alone: "talk" });
	if (FACTS[ask.do]) {
		const answer = FACTS[ask.do](noteOf(ask.cards[0]));
		return answer && answer.length < 7500 ? say(answer) : null;
	}
	if (ask.do === "count" && !ask.searches) return say(`You have ${plural(searchNotes(state.notes.filter(mayAsk), "").length, "card")}. Private and blocked cards are not in this count.`);
	if (ask.searches) {
		const { found, close } = search(ask.searches);
		const ids = (max) => found.slice(0, max).map((n) => n.id);
		const sure = found.length > 0 && !close;
		if (ask.do === "gather") return say(`Here are the cards for “${ask.label}”. Take off what doesn't belong.`, offersFrom([{ do: "gather", title: ask.title, words: ask.searches[0] }], [], uid).map((o) => ({ ...o, found: ids(MAX_GATHER) })), { sure });
		const answer = ask.do === "count" ? `${plural(found.length, "card")} for “${ask.label}”.` : found.length ? `Here is what I found for “${ask.label}”.` : `I looked for “${ask.label}”.`;
		return say(answer, offersFrom([{ do: "find", words: ask.searches[0] }], [], uid).map((o) => ({ ...o, found: ids(MAX_FOUND) })), { sure });
	}
	const offers = offersFrom([{ ...ask, cards: (ask.cards || []).map((_, i) => i + 1) }], ask.cards || [], uid);
	// Nothing left of it: a private tag, say.
	return offers.length ? say(SAID[ask.do], offers) : null;
}
