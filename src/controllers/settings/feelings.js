// Settings > AI > Feelings for every card (FLAGGED: FEELINGS_FOR_ALL; the
// row stays hidden while it's off). Says how many cards are still to go,
// asks before sending, then finds them a batch at a time
// (services/feelings.js). Feelings already found are read at start either way.
import { FEELINGS_FOR_ALL } from "../../config/constants.js";
import { state } from "../../models/state.js";
import { cardsToFeel, findAllFeelings, findingFeelings, loadFeelings } from "../../services/feelings.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";

let progress = "";

/** The row and its count (on opening Settings > AI too: controllers/settings/ai.js). */
export function paintFeelings() {
	$("#feelings-row").hidden = !FEELINGS_FOR_ALL;
	if (!FEELINGS_FOR_ALL) return;
	const left = cardsToFeel(state.notes).length;
	$("#feelings-value").textContent = findingFeelings() ? progress : left ? `${left.toLocaleString()} to go` : "All done";
}

const SAID = {
	busy: "The AI is busy or out of calls for today. Try again later; it goes on from here",
	off: "Feelings are switched off on the server. Set FEELINGS_ENABLED to 1 in Vercel",
	nokey: "The server has no AI key. Add GEMINI_API_KEY in Vercel",
	offline: "No connection. Try again when you're online",
	failed: "That didn't work. Try again later",
};

async function run() {
	const result = await findAllFeelings(state.notes, {
		onProgress: (done, total) => {
			progress = `${done.toLocaleString()} of ${total.toLocaleString()}`;
			paintFeelings();
		},
	});
	progress = "";
	paintFeelings();
	toast(result.status === "done" ? `Feelings found for ${result.done.toLocaleString()} card${result.done === 1 ? "" : "s"}` : SAID[result.status] || SAID.failed);
}

function ask() {
	if (findingFeelings()) return toast("Already finding feelings…");
	const left = cardsToFeel(state.notes).length;
	if (!left) return toast("Every card has its feelings");
	showSheet({
		title: "Feelings for every card",
		text: `The words of ${left.toLocaleString()} card${left === 1 ? "" : "s"}, your own notes too, go to the AI (Google's Gemini) to find their top feelings, 20 at a time. Every call shows in Sent to AI. Comments and highlights don't go.`,
		actions: [
			{ label: "Find feelings", style: "dark", onClick: run },
			{ label: "Not now", style: "white" },
		],
	});
}

export function initFeelings() {
	loadFeelings();
	$("#feelings-btn").addEventListener("click", ask);
	window.addEventListener("sy-feelings", paintFeelings);
	paintFeelings();
}
