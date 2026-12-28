// Another copy of the app committed data. Refresh the read model, while open
// editors retain their original base for transaction-time reconciliation.
import { report } from "../models/problems.js";
import { db, onDatabaseChange } from "../models/db.js";
import { state } from "../models/state.js";
import { rereadNotes } from "../models/note-refresh.js";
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
	// The cards changed since the last refresh; null when it isn't known which ("*": all of them).
	let ids = new Set();
	const refresh = async () => {
		const changed = ids;
		ids = new Set();
		try {
			await refreshBackupKey();
			if (!changed) state.notes = await db.allNotes();
			else if (changed.size) await rereadNotes([...changed]);
			const settings = await db.allSettings();
			state.deleted = settings.get("deleted") || {};
			state.trash = normalizeTrash(settings.get("trash") || [], { check: false });
			state.boxes = normalizeBoxes(settings.get("boxes") || []);
			state.indexes = normalizeIndexes(settings.get("indexes") || []);
			state.indexDismissed = settings.get("indexDismissed") || {};
			loadSyncedSettings(settings);
			readDisplaySettings((key, fallback) => settings.has(key) ? settings.get(key) : fallback);
			applyDisplay(); renderThread({ keepScroll: true });
			window.dispatchEvent(new CustomEvent("sy-indexes-changed", { detail: { added: 0 } }));
		} catch (e) { ids = null; report("This tab could not load what another tab changed", e, { part: "Saving" }); /* storage failure is surfaced by the next explicit save */ }
	};
	channel.onmessage = ({ data }) => {
		// A tab still on an older version doesn't say which cards.
		if (!Array.isArray(data?.ids) || data.ids.includes("*")) ids = null;
		else if (ids) for (const id of data.ids) ids.add(id);
		clearTimeout(timer); timer = setTimeout(refresh, 30);
	};
	onDatabaseChange((detail) => channel.postMessage({ changed: true, ids: detail?.ids }));
	window.addEventListener("pagehide", (e) => { if (!e.persisted) channel.close(); });
}
