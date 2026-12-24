// Components (Ctrl+K).
import { groupInto } from "../../models/canvas-groups.js";
import { isLinear, newId } from "../../models/canvas.js";
import { normalizeElement } from "../../models/canvas-check.js";
import { db } from "../../models/db.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { change, els, selectedEls } from "./core.js";
import { askText } from "./panels.js";
import { middle, pasteEls } from "./place.js";

// What's picked, kept by name to put on any canvas again: the copy placed is
// a group, picked and moved as one. Synced to your other devices with the
// settings (models/synced-settings.js).

const COMPONENTS = "canvasComponents";
let components = null; // [{ id, name, elements, createdAt }] made with Ctrl+K, synced with the settings

/** Read again when next wanted (another device changed them). */
export function forgetComponents() {
	components = null;
}

export async function loadComponents() {
	if (components) return components;
	const rows = await db.getSetting(COMPONENTS, []);
	components = (Array.isArray(rows) ? rows : [])
		.filter((c) => c && typeof c.id === "string" && typeof c.name === "string" && Array.isArray(c.elements))
		.map((c) => ({ id: c.id, name: c.name.slice(0, 120), createdAt: c.createdAt || "", elements: c.elements.map(normalizeElement).filter(Boolean) }))
		.filter((c) => c.elements.length);
	return components;
}

export function createComponent() {
	const sel = selectedEls();
	if (!sel.length) return toast("Pick what goes in the component first");
	// Lines between the picked things come along, held to them.
	const ids = new Set(sel.map((e) => e.id));
	const list = els().filter((e) => ids.has(e.id) || (isLinear(e) && e.from && e.to && ids.has(e.from.id) && ids.has(e.to.id)));
	const first = sel.find((e) => e.type === "frame" || e.type === "text" || (e.type === "shape" && e.text));
	askText({
		title: "Create component",
		text: "Keep these to use again on any canvas (Components, in the canvas menu).",
		value: (first && (first.name || first.text) ? (first.name || first.text).split("\n")[0].slice(0, 40) : "") || `Component ${(components ? components.length : 0) + 1}`,
		label: "Component name",
		action: "Create",
		onDone: async (name) => {
			const all = await loadComponents();
			const group = list.length > 1 ? newId("g") : "";
			const kept = JSON.parse(JSON.stringify(list)).map((e) => {
				delete e.locked;
				return e;
			});
			if (group) groupInto(kept, group);
			all.unshift({ id: newId("c"), name, createdAt: new Date().toISOString(), elements: kept });
			await db.setSetting(COMPONENTS, all);
			// The ones on the board become one group too.
			if (group) change(() => groupInto(list, group));
			toast(`Component “${name}” created`);
		},
	});
}

export async function addComponent(id, at) {
	const c = (await loadComponents()).find((x) => x.id === id);
	if (!c) return;
	pasteEls(c.elements, at || middle());
}

/** Asks, then takes a component off the list; `onGone` draws the list again. */
export async function deleteComponent(id, onGone) {
	const all = await loadComponents();
	const c = all.find((x) => x.id === id);
	if (!c) return;
	showSheet({
		tone: "danger",
		title: "Delete component?",
		text: `“${c.name}” goes from Components. Copies already on canvases stay.`,
		actions: [
			{
				label: "Delete",
				style: "ghost",
				onClick: async () => {
					components = all.filter((x) => x.id !== id);
					await db.setSetting(COMPONENTS, components);
					onGone();
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}
