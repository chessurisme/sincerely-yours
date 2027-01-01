// Settings > AI: Whisper's box (download, its bar, done, delete).
import { HEAR_MB } from "../../config/constants.js";
import { $ } from "../dom.js";

/** `model`: services/hear/index.js's; `bytes`: what it takes on this device. */
export function renderWhisper(model, bytes) {
	const d = model.download;
	$("#whisper-size").textContent = model.here && bytes ? `${Math.round(bytes / 1e6)} MB` : `~${HEAR_MB} MB`;
	$("#whisper-download").hidden = !d;
	if (d) {
		const pct = Math.min(100, Math.round(d.share * 100));
		$("#whisper-fill").style.width = `${pct}%`;
		$("#whisper-bar").setAttribute("aria-valuenow", String(pct));
		$("#whisper-text").textContent = pct < 100 ? `${Math.round(d.share * HEAR_MB)} of ${HEAR_MB} MB` : "Almost done";
	}
	$("#whisper-done").hidden = !!d || !model.here;
	const error = $("#whisper-error");
	error.hidden = !!d || !model.error;
	error.textContent = model.error;
	const get = $("#whisper-get");
	get.hidden = !!d || model.here;
	get.textContent = model.error ? "Try again" : "Download";
	$("#whisper-cancel").hidden = !d;
	$("#whisper-delete").hidden = !!d || !model.here;
}
