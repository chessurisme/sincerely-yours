// The Notepad's Canvas button, between Attach files and the AI choice: a small board
// inside the note being written, or the full-size Canvas. The note stays in its tab
// as it was left, as with any move away from the Notepad.
import { openPopMenu } from "../../views/components/pop-menu.js";
import { editorBody, editorCanvas } from "../../views/composer/elements.js";
import { go } from "../route.js";

export function initComposerCanvas() {
	editorCanvas.addEventListener("click", () => {
		editorCanvas.setAttribute("aria-expanded", "true");
		openPopMenu({
			anchor: editorCanvas,
			label: "Canvas",
			items: [
				{ head: "Canvas" },
				{ id: "inside", label: "Put one in this note", icon: "plus", key: "P" },
				{ id: "full", label: "Open the full Canvas", icon: "grip", key: "O" },
			],
			onPick: (id) => (id === "full" ? go("canvas") : editorBody.insertBlock("canvas")),
			onClose: () => editorCanvas.setAttribute("aria-expanded", "false"),
		});
	});
}
