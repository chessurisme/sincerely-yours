// Settings > AI: Whisper, downloaded ahead of time or taken off this device
// (services/hear/). Loaded when the page opens. docs/wiki/ai.md.
import { HEAR_CACHE, HEAR_MB } from "../../config/constants.js";
import { cancelWhisper, checkWhisper, deleteWhisper, downloadWhisper, model } from "../../services/hear/index.js";
import { modelBytes } from "../../services/space/index.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { renderWhisper } from "../../views/settings/whisper.js";

let bytes = 0;
let started = false;
const paint = () => renderWhisper(model, bytes);

async function measure() {
	await checkWhisper();
	bytes = model.here ? await modelBytes(HEAR_CACHE) : 0;
	paint();
}

function confirmDelete() {
	showSheet({
		title: "Delete Whisper?",
		text: `This frees ${Math.round(bytes / 1e6) || HEAR_MB} MB on this device. Your cards and their summaries stay. To sum up a new recording, you download it again.`,
		actions: [
			{ label: "Cancel", style: "ghost" },
			{
				label: "Delete",
				style: "outline-danger",
				onClick: async () => {
					await deleteWhisper();
					await measure();
					toast("Whisper is deleted");
				},
			},
		],
	});
}

/** `networkOk(mb)` asks before mobile data is used (./ai.js). */
export function openWhisper(networkOk) {
	if (!started) {
		started = true;
		window.addEventListener("sy-whisper", paint);
		$("#whisper-get").addEventListener("click", async () => {
			if (!(await networkOk(HEAR_MB)) || !(await downloadWhisper())) return;
			await measure();
			toast("Whisper is ready");
		});
		$("#whisper-cancel").addEventListener("click", cancelWhisper);
		$("#whisper-delete").addEventListener("click", confirmDelete);
	}
	measure();
}
