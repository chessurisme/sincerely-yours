// The card's AI button, among the reader's quick buttons. What it shows:
//   bot-plus   something is missing: a tap counts down from 5, then sends
//              (a second tap cancels), and the AI fills in what's missing
//              (services/fill-card.js: a summary and tags, a picture's title,
//              its feelings);
//   bot-check  already sent: a tap opens a sheet that says so, offering to
//              ask again (Regenerate) or to lock the card;
//   bot-off    locked: never sent; a tap offers to unlock it.
// Off while offline, or when the server has no AI. The sending and saving
// are controllers/reader/extras.js's: this only asks, with events.
import { cardEmotions } from "../../models/feelings.js";
import { state } from "../../models/state.js";
import { cardAiState, hearingOf, missingParts } from "../../services/fill-card.js";
import { showSheet, toast } from "../components/sheet.js";
import { $ } from "../dom.js";
import { haptic } from "../../utils/haptics.js";

const COUNTDOWN = 5;
const PART_NAME = { summary: ["a summary", "tags"], note: ["a summary", "tags"], media: ["a summary", "tags"], look: ["a summary", "tags"], tidy: ["tags", "facts"], title: ["a title"], words: ["the words in its pictures"], feelings: ["its feelings"] };
const ICON = { send: "i-bot-plus", counting: "i-bot-plus", sending: "i-bot-plus", sent: "i-bot-check", locked: "i-bot-off" };

// The card counting down to being sent: { id, left, timer }.
let counting = null;
// The server said it has no AI (status "nokey"): off until the app opens again.
let aiDown = false;

const button = () => $("#reader-ai-btn");
const noteOf = (id) => state.notes.find((x) => x.id === id);
const ask = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));

function stopCountdown() {
	if (!counting) return false;
	clearInterval(counting.timer);
	counting = null;
	return true;
}

/** "a, b and c" */
function listed(words) {
	return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0] || "";
}

/** Paints the button for card `n` (or hides it when there's nothing it could do). */
export function paintAiQuick(n) {
	const btn = button();
	if (!btn) return;
	if (!n) {
		btn.hidden = true;
		return;
	}
	const mine = counting && counting.id === n.id;
	const now = mine ? "counting" : cardAiState(n);
	// Whisper writing down a recording first, here on the device.
	const heard = now === "sending" ? hearingOf(n.id) : null;
	btn.hidden = now === "empty";
	btn.dataset.ai = now;
	btn.dataset.aiNote = n.id;
	btn.querySelector("use").setAttribute("href", `#${ICON[now] || "i-bot"}`);
	btn.querySelector(".reader__ai-count").textContent = mine ? String(counting.left) : heard ? `${heard.percent}%` : "";
	const offline = !navigator.onLine;
	const blocked = (offline || aiDown) && (now === "send" || now === "sent");
	btn.disabled = now === "sending" || blocked;
	btn.classList.toggle("reader__ai-btn--busy", now === "sending");
	const label =
		mine ? `Sending to the AI in ${counting.left}. Tap to cancel` :
		heard ? (heard.stage === "download" ? `Getting Whisper, ${heard.percent}%` : `Listening on this device, ${heard.percent}%`) :
		now === "sending" ? "Sending to the AI…" :
		blocked ? (offline ? "AI needs a connection" : "The AI is not set up on the server") :
		now === "send" ? `Send to AI: ${listed([...new Set(missingParts(n).flatMap((p) => PART_NAME[p] || [p]))])}` :
		now === "sent" ? "Sent to AI" :
		"Never sent to AI";
	btn.setAttribute("aria-label", label);
	btn.title = label;
}

const repaint = () => paintAiQuick(noteOf(button()?.dataset.aiNote || ""));

/** What the AI said when it was last asked: "nokey" keeps the button off. */
export function aiAnswered(status) {
	if (status === "nokey") aiDown = true;
	repaint();
}

function startCountdown(n) {
	stopCountdown();
	counting = { id: n.id, left: COUNTDOWN, timer: 0 };
	counting.timer = setInterval(() => {
		// The card closed or another opened: nothing goes behind the reader's back.
		if (!counting || button().dataset.aiNote !== counting.id || button().hidden) {
			stopCountdown();
			return repaint();
		}
		counting.left--;
		if (counting.left > 0) return repaint();
		const id = counting.id;
		stopCountdown();
		if (!noteOf(id)?.aiLocked) {
			haptic("tap");
			ask("sy-ai-send", { id });
		}
		repaint();
	}, 1000);
	repaint();
}

/** The sheet for a card already sent: what the AI gave it, Regenerate, lock. */
export function showSent(n) {
	const box = document.createElement("div");
	const p = (t) => Object.assign(document.createElement("p"), { className: "sheet__text", textContent: t });
	box.append(p("This card was already sent to the AI."));
	const gave = [];
	const kept = n.article || n;
	if (kept.summary) gave.push(kept.summaryByHand ? "a summary (now in your words)" : "a summary");
	const feels = cardEmotions(n);
	if (feels.length) gave.push(`feelings (${feels.slice(0, 3).join(", ")})`);
	if (gave.length) box.append(p(`It has ${listed(gave)}.`));
	if (navigator.onLine && !aiDown) box.append(p("Want an update? Regenerate asks the AI again and puts its new answer in place of the old one."));
	showSheet({
		title: "Already sent to AI",
		content: box,
		actions: [
			// Offline (or no AI on the server) there is nothing to ask again.
			...(navigator.onLine && !aiDown ? [{ label: "Regenerate", style: "dark", onClick: () => ask("sy-ai-send", { id: n.id, again: true }) }] : []),
			{ label: "Never send to AI", style: "white", onClick: () => ask("sy-ai-lock", { id: n.id, locked: true }) },
		],
	});
}

function showLocked(n) {
	// A card the Notepad can edit switches back there (Block AI, beside Attach files);
	// one it can't (a PDF, a fetched article) is unlocked right here.
	const editable = !$("#reader-edit").hidden;
	showSheet({
		title: "Blocked from AI",
		content: Object.assign(document.createElement("p"), {
			className: "sheet__text",
			textContent: editable
				? "This card never goes to the AI. To switch it back to Manual, edit it and use the AI button next to Attach files."
				: "This card is locked: it never goes to the AI, from here or anywhere.",
		}),
		actions: editable
			? [{ label: "Edit card", style: "dark", onClick: () => $("#reader-edit").click() }]
			: [{ label: "Allow sending to AI", style: "dark", onClick: () => ask("sy-ai-lock", { id: n.id, locked: false }) }],
	});
}

export function initAiQuick() {
	const btn = button();
	btn.addEventListener("click", () => {
		const n = noteOf(btn.dataset.aiNote);
		if (!n) return;
		// A second tap while counting down: not sent.
		if (counting && counting.id === n.id) {
			stopCountdown();
			toast("Cancelled. Nothing was sent");
			return repaint();
		}
		const now = cardAiState(n);
		if (now === "send") startCountdown(n);
		else if (now === "sent") showSent(n);
		else if (now === "locked") showLocked(n);
	});
	// A card sent or locked (here or from Settings), or the connection coming and going.
	window.addEventListener("sy-feelings", repaint);
	window.addEventListener("online", repaint);
	window.addEventListener("offline", repaint);
}
