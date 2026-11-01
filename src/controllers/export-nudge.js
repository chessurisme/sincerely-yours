// Without Google Drive backup, notes live only on this device. Once a week,
// when the app opens, it offers to download a copy (Settings > Download my
// data). "Not now" waits another week; a download resets the week.
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { showSheet } from "../views/components/sheet.js";
import { exportData } from "./settings/import-export.js";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MIN_NOTES = 5;

export async function maybeNudgeExport() {
	if (state.driveBackup || state.notes.length < MIN_NOTES) return;
	const last = Date.parse((await db.getSetting("lastExportAt", "")) || (await db.getSetting("exportNudgeAt", "")) || "");
	if (!last) {
		// The first week starts now.
		await db.setSetting("exportNudgeAt", new Date().toISOString());
		return;
	}
	if (Date.now() - last < WEEK) return;
	await db.setSetting("exportNudgeAt", new Date().toISOString());
	await db.setSetting("lastExportAt", "");
	showSheet({
		title: "Keep a Copy?",
		text: `Your ${state.notes.length} notes are only on this device. Download a copy now and then, so a lost phone or a cleared browser doesn't take them. Or turn on Google Drive backup in Security & Data.`,
		actions: [
			{ label: "Download a copy", style: "dark", onClick: exportData },
			{ label: "Not now", style: "white" },
		],
	});
}
