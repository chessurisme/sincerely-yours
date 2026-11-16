import { onDatabaseChange } from "../../models/db.js";
// Settings > AI > Sent to AI: opens the history (views/settings/ai-history.js),
// keeps the count on its row, and clears it.
import { AI_HISTORY_MAX, aiHistory, clearAiHistory } from "../../models/ai-history.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { aiHistoryList } from "../../views/settings/ai-history.js";

async function paintCount() {
	const n = (await aiHistory()).length;
	$("#ai-history-value").textContent = n ? `${n}` : "";
}

async function showHistory() {
	const entries = await aiHistory();
	showSheet({
		title: "Sent to AI",
		text: `What went to the AI off this device (Google's Gemini), newest first (the last ${AI_HISTORY_MAX}). Same Space runs on this device and sends nothing, so it isn't here.`,
		content: aiHistoryList(entries),
		actions: entries.length
			? [
					{ label: "Done", style: "white" },
					{
						label: "Clear the history",
						style: "outline",
						onClick: async () => {
							await clearAiHistory();
							toast("History cleared");
						},
					},
				]
			: [{ label: "Done", style: "white" }],
	});
}

export function initAiHistory() {
	$("#ai-history-btn").addEventListener("click", showHistory);
	onDatabaseChange(({ settings }) => { if (settings.includes("aiHistory")) paintCount(); });
	paintCount();
}
