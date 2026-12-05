// The Notepad's AI button, beside Attach files: how the note being written
// may go to the AI. Manual (the default) keeps "Send to AI" in the reader for
// later; Block AI locks the card (`aiLocked`), so it is never sent and the
// reader's button can't send it. Kept with the note when it is saved
// (composer.js: saveOnce). A "?" row says what the choice does.
import { composer } from "../../models/composer-session.js";
import { openPopMenu } from "../../views/components/pop-menu.js";
import { showSheet } from "../../views/components/sheet.js";
import { editorAi } from "../../views/composer/elements.js";

/** Shows the note's choice on the button. */
export function paintAiMode() {
	const locked = !!composer.aiLocked;
	editorAi.querySelector("use").setAttribute("href", locked ? "#i-bot-off" : "#i-bot");
	editorAi.classList.toggle("editor__ai--blocked", locked);
	const label = `AI: ${locked ? "Block AI" : "Manual"}`;
	editorAi.setAttribute("aria-label", label);
	editorAi.title = label;
}

/** What the two choices mean, and where to change them again. */
export function explainAiMode() {
	const box = document.createElement("div");
	const p = (t) => Object.assign(document.createElement("p"), { className: "sheet__text", textContent: t });
	box.append(
		p("Manual (the default): this note goes to the AI only when you press Send to AI on it. Notes you write are never sent on their own."),
		p("Block AI: this note never goes to the AI, and Send to AI is gone from it."),
		p("This changes what can happen to the note from now on. To switch later, edit the note and use this button next to Attach files."),
	);
	showSheet({ title: "Send to AI", content: box, actions: [{ label: "Got it", style: "dark" }] });
}

export function initComposerAi() {
	paintAiMode();
	editorAi.addEventListener("click", () => {
		const locked = !!composer.aiLocked;
		editorAi.setAttribute("aria-expanded", "true");
		openPopMenu({
			anchor: editorAi,
			label: "Send to AI",
			items: [
				{ head: "Send to AI" },
				{ id: "manual", label: "Manual", key: "M", icon: "bot", value: locked ? "" : "✓", title: "Send to AI stays on the card, for you to use later" },
				{ id: "block", label: "Block AI", key: "B", icon: "bot-off", value: locked ? "✓" : "", title: "The card never goes to the AI" },
				"-",
				{ id: "help", label: "What does this do?", key: "?", icon: "info" },
			],
			onPick: (id) => {
				if (id === "help") return explainAiMode();
				composer.aiLocked = id === "block";
				paintAiMode();
			},
			onClose: () => editorAi.setAttribute("aria-expanded", "false"),
		});
	});
}
