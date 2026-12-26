// Another copy of the app committed data. Refresh the read model, while open
// editors retain their original base for transaction-time reconciliation.
import { report } from "../models/problems.js";
import { db, onDatabaseChange } from "../models/db.js";
import { state } from "../models/state.js";
import { loadSyncedSettings } from "../models/synced-settings.js";
import { normalizeTrash } from "../models/trash.js";
import { normalizeBoxes } from "../models/shelf.js";
import { normalizeIndexes } from "../models/index-rules.js";
import { refreshBackupKey } from "../services/backup-crypto.js";
import { renderThread } from "../views/thread/thread.js";
import { readDisplaySettings, applyDisplay } from "./settings-sync.js";

export function initCrossTab() {
	if (typeof BroadcastChannel !== "function") return;
	const channel = new BroadcastChannel("sincerely-yours-data");
	let timer = 0;
	const refresh = async () => {
		try {
			await refreshBackupKey();
			const [notes, settings] = await Promise.all([db.allNotes(), db.allSettings()]);
			state.notes = notes;
			state.deleted = settings.get("deleted") || {};
			state.trash = normalizeTrash(settings.get("trash") || [], { check: false });
			state.boxes = normalizeBoxes(settings.get("boxes") || []);
			state.indexes = normalizeIndexes(settings.get("indexes") || []);
			state.indexDismissed = settings.get("indexDismissed") || {};
			loadSyncedSettings(settings);
			readDisplaySettings((key, fallback) => settings.has(key) ? settings.get(key) : fallback);
			applyDisplay(); renderThread({ keepScroll: true });
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
		} catch (e) { report("This tab could not load what another tab changed", e, { part: "Saving" }); /* storage failure is surfaced by the next explicit save */ }
	};
	channel.onmessage = () => { clearTimeout(timer); timer = setTimeout(refresh, 30); };
	onDatabaseChange(() => channel.postMessage({ changed: true }));
	window.addEventListener("pagehide", (e) => { if (!e.persisted) channel.close(); });
}
