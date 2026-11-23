// The question a sync asks before it takes many cards off this device
// (models/merge-guard.js). Loaded the first time it is needed.
import { showSheet } from "../views/components/sheet.js";

// Closed without an answer: the sync waits, and asks again after this long
// rather than every time it runs.
const ASK_AGAIN_MS = 10 * 60 * 1000;
let laterAt = 0;
let open = null;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Resolves "keep", "delete" or "later". */
export function askAboutLoss(loss) {
	if (open) return open;
	if (Date.now() - laterAt < ASK_AGAIN_MS) return Promise.resolve("later");
	open = new Promise((resolve) => {
		let answered = false;
		const answer = (value) => {
			if (answered) return;
			answered = true;
			open = null;
			if (value === "later") laterAt = Date.now();
			resolve(value);
		};
		const parts = [loss.cards.length ? plural(loss.cards.length, "card") : "", loss.trash.length ? `${plural(loss.trash.length, "card")} from the Trash` : ""].filter(Boolean).join(" and ");
		showSheet({
			tone: "danger",
			title: `Another device deleted ${parts}`,
			text: "The next sync would remove them from this device too, for good. Keep them, and they go back to Google Drive and your other devices. Until you choose, nothing is removed and syncing waits.",
			actions: [
				{ label: "Keep them", style: "dark", onClick: () => answer("keep") },
				{ label: "Delete them here too", style: "ghost", onClick: () => answer("delete") },
			],
			onDismiss: () => answer("later"),
		});
	});
	return open;
}
