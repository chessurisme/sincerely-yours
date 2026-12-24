// Folding and presenting, each loaded when first wanted.
import { cv } from "../../models/canvas-session.js";
import { toast } from "../../views/components/sheet.js";
import { els } from "./core.js";
import { pointerHooks } from "./pointer.js";

// Folding and its motion, loaded at the first fold.
let foldCode = null;
export const loadFold = async () => (foldCode ||= await import("./fold.js"));
// Presenting (Alt+P) is read when first wanted.
let presentCode = null;
export async function startPresent() {
	if (cv.present) return;
	presentCode ||= await import("./present.js");
	presentCode.enterPresent();
}
export const exitPresent = () => presentCode?.exitPresent();
export const presentKeys = (e) => presentCode?.keys(e);

/** What the board asks of folding and of frames with a layout. */
export function hookFolds() {
	pointerHooks.fold = async (id) => (await loadFold()).toggleFold(id);
	pointerHooks.layout = async (ids, mode, gap) => (await loadFold()).setFrameLayout(ids, mode, gap);
	// Frames with an auto layout take in what was moved or resized, in the same undo step when the code is in.
	pointerHooks.reflow = (moved) => {
		if (!els().some((e) => e.type === "frame" && e.layout)) return;
		if (foldCode) foldCode.reflowAll(false, moved);
		else loadFold().then((m) => m.reflowAll(true, moved));
	};
	pointerHooks.organize = async (id) => (await loadFold()).organizeMind(id) || toast("These branches join up in more than one way, so they can't be set in order");
}
