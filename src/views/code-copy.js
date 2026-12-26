// A code block's Copy button: top right, shown while the block is pointed at
// (always on a touch screen). Used in the reader and in the editor.
import { report } from "../models/problems.js";
import { toast } from "./components/sheet.js";
import { pulse, swapUse } from "../utils/motion.js";

/** The button; `text()` is the code to copy, read when pressed. */
export function codeCopyButton(text) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "code-copy";
	b.contentEditable = "false";
	b.title = "Copy code";
	b.setAttribute("aria-label", "Copy code");
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-copy" /></svg>`;
	// Pressing it doesn't move the editor's cursor or the reader's selection.
	b.addEventListener("mousedown", (e) => e.preventDefault());
	b.addEventListener("click", async (e) => {
		e.preventDefault();
		e.stopPropagation();
		try {
			await navigator.clipboard.writeText(text());
			toast("Code copied");
			// The copy icon blurs into a tick, the button gives one pulse, and
			// the tick turns back into the copy icon a moment later.
			const svg = b.querySelector("svg");
			swapUse(svg, "#i-check");
			pulse(b);
			clearTimeout(b._back);
			b._back = setTimeout(() => swapUse(b.querySelector("svg"), "#i-copy"), 1600);
		} catch (e) {
			report("The code could not be copied", e, { level: "warn", part: "Copy" });
			toast("Could not copy on this browser");
		}
	});
	return b;
}

/** Gives each code block in `root` its Copy button (once). */
export function addCodeCopy(root) {
	root.querySelectorAll("pre").forEach((pre) => {
		if (pre.parentElement && pre.parentElement.classList.contains("code-block")) return;
		const box = document.createElement("div");
		box.className = "code-block";
		pre.replaceWith(box);
		box.append(pre, codeCopyButton(() => pre.textContent.replace(/\n$/, "")));
	});
}
