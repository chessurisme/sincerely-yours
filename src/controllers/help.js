// The ⓘ buttons in Settings: a tap shows what that setting does, in a
// sheet (words in config/help.js). One listener for every button.
import { HELP } from "../config/help.js";
import { DAILY } from "../services/link-cards/summarize.js";
import { FREE_DOLLARS, PRICE_PER_PAGE } from "../services/marker-usage.js";
import { showSheet } from "../views/components/sheet.js";
import { helpContent } from "../views/components/help.js";

/** The words for one ⓘ, with any numbers the app knows filled in. */
function helpFor(key) {
	const h = HELP[key];
	if (key === "summaries") return h(DAILY);
	if (key === "marker") return h(FREE_DOLLARS, (PRICE_PER_PAGE * 1000).toFixed(0));
	return typeof h === "function" ? h() : h;
}

export function showHelp(key) {
	const h = helpFor(key);
	if (!h) return;
	showSheet({ title: h.title, content: helpContent(h), actions: [{ label: "Got it", style: "dark" }] });
}

export function initHelp() {
	document.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-info]");
		if (!btn) return;
		// Inside a row that holds a switch: only the ⓘ answers.
		e.preventDefault();
		e.stopPropagation();
		showHelp(btn.dataset.info);
	});
}
