import { report } from "../../models/problems.js";
import { saveNoteChange } from "../../models/note-commands.js";
// The reader's calls to action (views/reader/extras.js): ticking a card off,
// buying a product; and writing a song's lyrics (the Lyrics tab, ./lyrics.js).
import { currentReaderNote, session } from "../../models/reader-session.js";
import { state } from "../../models/state.js";
import { asIfNeverSent, fillCard } from "../ai-fill.js";
import { HEAR_MB } from "../../config/constants.js";
import { picturesMayGo } from "../../services/ai-gate.js";
import { needsHearing } from "../../services/fill-card.js";
import { aiAnswered } from "../../views/reader/ai-quick.js";
import { isSignedIn } from "../../services/google/auth.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { showLinkConfirm } from "../../views/dialogs.js";
import { $ } from "../../views/dom.js";
import { fillReader } from "../../views/reader/content.js";
import { fillExtras, fillSpace } from "../../views/reader/extras.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";
import { eventIcs, mapUrl } from "../../services/link-cards/structured-kinds.js";
import { contactVcard, parseCodeNote, parseContactNote } from "../../utils/note-kinds.js";
import { saveFile } from "../../utils/download.js";

/** Saves a change to the open card (`fn(note) -> note`) and shows it. */
export async function change(fn) {
	const cur = currentReaderNote();
	if (!cur) return null;
	let updated = { ...fn(cur), updatedAt: new Date().toISOString() };
	updated = await saveNoteChange(updated, { base: cur });
	markDirty({ now: true });
	session.edited = true;
	if (session.note && session.note.id === updated.id) session.note = updated;
	fillExtras(updated);
	renderThread({ keepScroll: true });
	return updated;
}

/** The sheet to write or paste a song's lyrics in. */
export function editLyrics() {
	const n = currentReaderNote();
	if (!n) return;
	const area = document.createElement("textarea");
	area.className = "name-input lyrics-input";
	area.rows = 12;
	area.placeholder = "Paste or write the lyrics";
	area.setAttribute("aria-label", "Lyrics");
	area.value = n.lyrics || "";
	showSheet({
		title: n.lyrics ? "Edit Lyrics" : "Add Lyrics",
		content: area,
		actions: [
			{
				label: "Save",
				style: "dark",
				onClick: async () => {
					const text = area.value.replace(/\s+$/, "");
					// Changed by hand, they're the user's own: no longer credited to LRCLIB.
					// Their timing goes too: it no longer matches the words.
					await change(({ lyrics: old, lyricsFrom, lyricsSynced, ...rest }) => (text.trim() ? { ...rest, lyrics: text, ...(text === old ? { ...(lyricsFrom ? { lyricsFrom } : {}), ...(lyricsSynced ? { lyricsSynced } : {}) } : {}) } : rest));
					toast(text.trim() ? "Lyrics saved" : "Lyrics removed");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
	setTimeout(() => area.focus(), 350);
}

const AI_SAID = {
	busy: "The AI is busy or out of calls for today. Try again later",
	off: "Feelings are switched off on the server. Set FEELINGS_ENABLED to 1 in Vercel",
	nokey: "The server has no AI key. Add GEMINI_API_KEY in Vercel",
	offline: "No connection. Try again when you're online",
	failed: "That didn't work. Try again later",
	silent: "Whisper heard no talking in it, so there was nothing to sum up",
	too_long: "Only recordings and videos up to 30 minutes can be summed up",
	stopped: "Stopped. This card was not sent to the AI",
	needs_sign_in: "Sign in with Google to send your own cards to the AI",
};
const FILLED = { summary: "a summary", tags: "tags", title: "a title", words: "the words in its pictures", feelings: "the feelings it brings up" };

/** "a summary, tags and the feelings it brings up" */
function listed(parts) {
	const words = parts.map((p) => FILLED[p]);
	return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0] || "";
}

/**
 * A card's "Send to AI" (views/reader/metadata.js): asks the AI for what
 * the card is missing (services/fill-card.js), then puts it on the card:
 * the summary on its link card, the AI's tags with its own, a picture's
 * title. (Feelings are kept beside the cards, by services/feelings.js.)
 */
async function sendToAi(id, { again = false } = {}) {
	const n = state.notes.find((x) => x.id === id);
	if (!n || n.aiLocked) return;
	// A recording is first written down by Whisper on this device. Signing in comes before that wait, and so does a yes to its download.
	if (needsHearing(again ? asIfNeverSent(n) : n)) {
		if (!(await picturesMayGo())) return askToSignIn(id);
		const { whisperHere } = await import("../../services/hear/index.js");
		if (!whisperYes && !(await whisperHere())) return askForWhisper(id, again);
		toast("Listening on this device. This can take a few minutes");
	}
	const { filled, status, updated } = await fillCard(id, { again });
	aiAnswered(status);
	// Open and only being read: the summary and title show at once (not mid-edit).
	if (updated && session.note && session.note.id === id) {
		session.note = updated;
		fillReader(updated);
	}
	if (status === "needs_sign_in") return askToSignIn(id);
	if (status === "sent") return toast("Nothing is missing on this card");
	if (filled.length && status === "ok") return toast(`The AI added ${listed(filled)}`);
	if (filled.length) return toast(`The AI added ${listed(filled)}. ${AI_SAID[status] || AI_SAID.failed}`, 5000);
	if (again && status === "ok") return toast("The AI had nothing new to add");
	toast(AI_SAID[status] || AI_SAID.failed);
}

// Said yes to Whisper's download since the app opened: a download cut short isn't asked about again.
let whisperYes = false;

/** The first recording sent: Whisper has to come down once, so the person is asked. */
function askForWhisper(id, again) {
	showSheet({
		title: "Get Whisper first?",
		text: `Whisper writes down the talking on this device. It is a one-time download of about ${HEAR_MB} MB, so Wi-Fi is best. Gemini then gets the words, and a few small pictures from a video. The file itself is never sent.`,
		actions: [
			{ label: "Not now", style: "ghost" },
			{
				label: "Download",
				style: "dark",
				onClick: () => {
					whisperYes = true;
					sendToAi(id, { again });
				},
			},
		],
	});
}

/**
 * A person's own pictures go to the AI only once they are signed in and past
 * the age check (models/age.js: mayShareWithAi, COPPA). Signed in already but
 * never asked: the age question now, then the card is sent again. Signed out:
 * Google sign-in, which asks the age first (controllers/account.js).
 */
function askToSignIn(id) {
	showSheet({
		title: "Sign in to send your cards",
		text: "Your own notes and pictures go to the AI only after you sign in with Google and confirm your age. Words from public web pages don't need this.",
		actions: [
			{ label: "Not now", style: "ghost" },
			{
				label: "Sign in",
				style: "dark",
				onClick: async () => {
					if (isSignedIn()) {
						const { mayGoogleSignIn } = await import("../age-check.js");
						if (await mayGoogleSignIn()) sendToAi(id);
						return;
					}
					const { signInWithGoogle } = await import("../account.js");
					await signInWithGoogle();
				},
			},
		],
	});
}

export function initReaderExtras() {
	// Ask Orbit (views/reader/extras.js): a new chat with this card in it. Drawn again when Orbit is turned on, off or renamed.
	$("#reader-space").addEventListener("click", (e) => {
		if (e.target.closest("[data-orbit-ask]")) document.dispatchEvent(new CustomEvent("orbit:ask", { detail: { id: currentReaderNote()?.id } }));
	});
	document.addEventListener("orbit:changed", () => currentReaderNote() && fillSpace(currentReaderNote()));
	window.addEventListener("sy-ai-send", (e) => sendToAi(e.detail && e.detail.id, { again: !!(e.detail && e.detail.again) }));
	// The lock in a card's AI button (views/reader/metadata.js): kept on the card, so it syncs.
	window.addEventListener("sy-ai-lock", async (e) => {
		const { id, locked } = e.detail || {};
		const n = currentReaderNote();
		if (!n || n.id !== id) return;
		let updated = await change(({ aiLocked, ...rest }) => (locked ? { ...rest, aiLocked: true } : rest));
		window.dispatchEvent(new Event("sy-feelings"));
		if (updated) toast(locked ? "Locked. This card is never sent to the AI" : "Unlocked. You can send it to the AI");
	});
	$("#reader-cta").addEventListener("click", async (e) => {
		const btn = e.target.closest("[data-cta]");
		const n = currentReaderNote();
		if (!btn || !n) return;
		if (btn.dataset.cta === "buy") showLinkConfirm(n.article.url);
		if (btn.dataset.cta === "listen") showLinkConfirm(n.article.url);
		// The newer kinds. Files (a calendar entry, a contact) are made here, on the device.
		const fileName = (s) => (s || "card").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "card";
		if (btn.dataset.cta === "calendar") {
			const ics = eventIcs(n.article);
			if (ics) saveFile(`${fileName(n.title || n.article.title)}.ics`, ics, "text/calendar");
		}
		if (btn.dataset.cta === "map") showLinkConfirm(mapUrl(n.article));
		if (btn.dataset.cta === "pdf") showLinkConfirm(n.article.paper.pdf);
		if (btn.dataset.cta === "copy-code") {
			const code = parseCodeNote(n.body);
			try {
				await navigator.clipboard.writeText(code ? code.code : "");
				toast("Copied");
			} catch (e) {
				report("The text could not be copied", e, { level: "warn", part: "Copy" });
				toast("Couldn't copy it");
			}
		}
		const contact = ["call", "mail", "vcard"].includes(btn.dataset.cta) ? parseContactNote(n.body) : null;
		if (contact && btn.dataset.cta === "call") location.href = `tel:${contact.phones[0].replace(/[^\d+]/g, "")}`;
		if (contact && btn.dataset.cta === "mail") location.href = `mailto:${contact.emails[0]}`;
		if (contact && btn.dataset.cta === "vcard") saveFile(`${fileName(contact.name)}.vcf`, contactVcard(contact), "text/vcard");
		if (btn.dataset.cta === "done") {
			let updated = await change(({ doneAt, ...rest }) => (doneAt ? rest : { ...rest, doneAt: new Date().toISOString() }));
			if (updated) toast(updated.doneAt ? "Ticked off" : "Not done yet, then");
		}
	});
}
