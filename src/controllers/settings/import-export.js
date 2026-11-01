// Settings > Data: downloading all notes as a file, and importing one.
import { parseBackup, payload } from "../../models/backup.js";
import { db } from "../../models/db.js";
import { mergeNotes } from "../../models/merge.js";
import { state } from "../../models/state.js";
import { dayKey } from "../../utils/dates.js";
import { setAvatar } from "../../views/avatar.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { importFile } from "../../views/settings/data.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

let importCancelled = false;

// ---- Export -------------------------------------------------------------------

export function exportData() {
	// The weekly offer to keep a copy (controllers/export-nudge.js) waits a week from now.
	db.setSetting("lastExportAt", new Date().toISOString());
	const blob = new Blob([JSON.stringify(payload(), null, 2)], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `sincerely-yours-${dayKey(new Date())}.json`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
	showSheet({
		title: "Downloaded!",
		text: "Wait for a few seconds to finish download your data. You can close this popup.",
		actions: [{ label: "Close", style: "dark" }],
	});
}

// ---- Import -------------------------------------------------------------------

function importFailed() {
	showSheet({
		tone: "danger",
		title: "Import Failed",
		text: "The data you’re trying to import doesn’t belong here. Please try another file.",
		actions: [
			{ label: "Cancel", style: "ghost" },
			{ label: "Try another file", style: "white", onClick: () => importFile.click() },
		],
	});
}

export function initSettingsImportExport() {
	$("#row-download").addEventListener("click", exportData);

	$("#row-import").addEventListener("click", () => {
		importFile.value = "";
		importFile.click();
	});

	importFile.addEventListener("change", async () => {
		const file = importFile.files && importFile.files[0];
		if (!file) return;
		importCancelled = false;
		const ui = showSheet({
			title: "Import data",
			text: "Wait for a few seconds to finish importing your data. Do not close this popup when the import is still on progress.",
			progress: true,
			dismissible: false,
			actions: [
				{
					label: "Cancel",
					style: "dark",
					onClick: () => {
						importCancelled = true;
					},
				},
			],
		});
		let text;
		try {
			text = await file.text();
		} catch (_) {
			hideSheet();
			importFailed();
			return;
		}
		ui.setProgress(0.1);
		const data = parseBackup(text);
		if (!data) {
			hideSheet();
			importFailed();
			return;
		}
		const added = await mergeNotes(data.notes, (p) => ui.setProgress(0.1 + p * 0.9), () => importCancelled, data.boxes);
		if (!state.name && data.name) {
			state.name = data.name;
			await db.setSetting("name", state.name);
			setAvatar();
		}
		hideSheet();
		renderThread();
		markDirty();
		toast(importCancelled ? "Import stopped" : `Imported ${added} note${added === 1 ? "" : "s"}`);
	});
}
