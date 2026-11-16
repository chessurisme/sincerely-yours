// Settings > Data: downloading all notes as a file, and importing one.
import { exportArchive, readArchive } from "../../services/backup-archive.js";
import { restoreBackup } from "../../models/restore.js";
import { flushWrites } from "../../models/persistence.js";
import { db } from "../../models/db.js";
import { dayKey } from "../../utils/dates.js";
import { setAvatar } from "../../views/avatar.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { importFile } from "../../views/settings/data.js";
import { renderThread } from "../../views/thread/thread.js";
import { markDirty } from "../sync.js";

let importCancelled = false;

// ---- Export -------------------------------------------------------------------

export async function exportData() {
 try {
  await flushWrites();
  const blob = await exportArchive();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = `sincerely-yours-${dayKey(new Date())}.zip`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  await db.setSetting("lastExportAt", new Date().toISOString());
  toast("Backup downloaded, including available attachment files");
 } catch (e) { showSheet({ title: "Backup was not downloaded", text: e.message || "Please try again", actions: [{ label: "Close" }] }); }
}

// ---- Import -------------------------------------------------------------------

function importFailed(message) {
	showSheet({
		tone: "danger",
		title: "Import Failed",
		text: message || "This backup could not be read. Your data was not erased.",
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
		try {
   const archive = await readArchive(file);
   if (importCancelled) { hideSheet(); return; }
   ui.update("Saving your verified backup. Keep this page open.");
   const result = await restoreBackup(archive);
   hideSheet(); setAvatar(); renderThread(); markDirty();
   window.dispatchEvent(new CustomEvent("sy-settings-synced", { detail: result.settings }));
   toast(`Imported ${result.added} notes${result.rejected ? `; ${result.rejected} invalid notes were skipped` : ""}${archive.legacy ? "; legacy JSON does not include attachment bytes" : " and attachment files"}`);
  } catch (e) { hideSheet(); importFailed(e.message); }

	});
}
