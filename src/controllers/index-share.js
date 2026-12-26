// Share an Index: Export in its "…" saves it as a file (.sy-index.zip), and
// Import on the Index page (or Settings > Data's Import) brings one in from
// another account as new cards. Loaded with controllers/indexes.js, or on
// first use from Settings. The file and its rules: services/index-share.js,
// models/index-share.js.
import { report } from "../models/problems.js";
import { flushWrites } from "../models/persistence.js";
import { packFileName, privateUnder } from "../models/index-share.js";
import { state } from "../models/state.js";
import { exportIndex, importIndex, readIndexFile } from "../services/index-share.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { renderPins } from "../views/pins.js";
import { renderThread } from "../views/thread/thread.js";
import { go } from "./route.js";
import { markDirty } from "./sync.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function download(blob, name) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function saveFile(index, withPrivate) {
	try {
		await flushWrites();
		const { blob, cards, missing } = await exportIndex(index.id, { withPrivate });
		download(blob, packFileName(index.name));
		const gone = missing ? ` ${plural(missing, "file")} not on this device yet ${missing === 1 ? "was" : "were"} left out.` : "";
		toast(`Saved ${index.name} with ${plural(cards, "card")}.${gone}`);
	} catch (e) {
		report("An Index could not be saved as a file", e, { part: "Index" });
		showSheet({ title: "The Index was not saved", text: e.message || "Please try again.", actions: [{ label: "Close", style: "white" }] });
	}
}

/** Export from an Index's "…": asks first only when private cards are in it. */
export function shareIndex(index) {
	const hidden = privateUnder({ rootId: index.id, indexes: state.indexes, notes: state.notes });
	const how = "Anyone with Sincerely Yours can bring it in with Import on their Index page. It gets its own copy of the cards.";
	if (!hidden) {
		showSheet({
			title: `Share ${index.name}`,
			text: `This saves the Index, its sections and its cards as one file. ${how}`,
			actions: [
				{ label: "Save file", style: "dark", onClick: () => saveFile(index, false) },
				{ label: "Cancel", style: "white" },
			],
		});
		return;
	}
	showSheet({
		title: `Share ${index.name}`,
		text: `${plural(hidden, "private card")} ${hidden === 1 ? "is" : "are"} in this Index. They stay out of the file unless you add them. ${how}`,
		actions: [
			{ label: "Save without private cards", style: "dark", onClick: () => saveFile(index, false) },
			{ label: "Add private cards too", style: "outline", onClick: () => saveFile(index, true) },
			{ label: "Cancel", style: "white" },
		],
	});
}

function failed(message) {
	showSheet({ tone: "danger", title: "Nothing was added", text: message || "This file could not be read.", actions: [{ label: "Try another file", style: "white", onClick: pickIndexFile }, { label: "Close", style: "ghost" }] });
}

/** Asks, then brings the shared Index in. `shared` is readIndexFile's answer. */
export function confirmImport(shared) {
	const root = shared.pack.indexes.find((x) => x.id === shared.pack.root);
	const sections = shared.pack.indexes.length - 1;
	const what = [plural(shared.pack.notes.length, "card"), ...(sections ? [plural(sections, "section")] : [])].join(" and ");
	showSheet({
		title: `Add ${root.name}?`,
		text: `This adds the Index with ${what} to your account, as new cards. Nothing you have now changes.`,
		actions: [
			{
				label: "Add Index",
				style: "dark",
				onClick: async () => {
					try {
						const { index, cards, missingFiles } = await importIndex(shared);
						markDirty({ now: true });
						renderThread();
						renderPins();
						window.dispatchEvent(new CustomEvent("sy-indexes-changed"));
						if (index) go(`index/${index.id}`);
						const gone = missingFiles ? ` ${plural(missingFiles, "file")} didn't come with it.` : "";
						toast(`Added ${root.name} with ${plural(cards, "card")}.${gone}`);
					} catch (e) {
						report("A shared Index could not be added", e, { part: "Import" });
						failed(e.message);
					}
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

/** Reads a picked file and asks to add it. */
export async function importIndexFile(file) {
	if (!file) return;
	try {
		confirmImport(await readIndexFile(file));
	} catch (e) {
		report("A shared Index could not be read", e, { part: "Import" });
		hideSheet(true);
		failed(e.message);
	}
}

let input = null;
/** Import on the Index page: a file picker for .sy-index.zip files. */
export function pickIndexFile() {
	if (!input) {
		input = document.createElement("input");
		input.type = "file";
		input.accept = ".zip,application/zip";
		input.hidden = true;
		input.addEventListener("change", () => importIndexFile(input.files && input.files[0]));
		document.body.append(input);
	}
	input.value = "";
	input.click();
}
