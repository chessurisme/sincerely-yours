// The whole Lucide set (https://lucide.dev, ISC license) plus its "lab" set
// of beta icons, for callout icons. About 2,800 icons, so the set is its own
// chunk, loaded the first time a callout needs an icon other than the pencil.
//
// Notes keep icons by name. A name Lucide dropped in an update (a lab icon
// redrawn into the main set under another name) still draws as it did, from
// config/lucide-retired.json, but isn't offered in the finders any more.
// docs/lucide-updates.md says how to update without losing one.
import { pencilIcon } from "./lucide.js";

let loading = null;
let names = null;
const labNames = new Set();
const svgs = new Map([["pencil", pencilIcon]]);
const nodesByName = new Map(); // name -> its drawing as [tag, attrs] pairs (the Canvas keeps these)

const kebab = (name) =>
	name
		.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
		.replace(/(?<=[a-zA-Z])(?<!\dx)(?=\d)/g, "-")
		.toLowerCase();

function toSVG(node) {
	const inner = node
		.map(([tag, attrs]) => {
			const a = Object.entries(attrs)
				.filter(([k]) => k !== "key")
				.map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`)
				.join(" ");
			return `<${tag} ${a} />`;
		})
		.join("");
	return `<svg class="lucide" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

/** Loads the set once; resolves to every icon name (kebab-case), sorted. */
export function loadIconSet() {
	if (!loading) {
		loading = Promise.all([import("lucide"), import("@lucide/lab"), import("../../config/lucide-retired.json")]).then(([core, lab, retired]) => {
			const nodes = new Map();
			for (const [name, node] of Object.entries(core.icons)) nodes.set(kebab(name), { node, lab: false });
			for (const [name, node] of Object.entries(lab)) {
				if (Array.isArray(node) && !nodes.has(kebab(name))) nodes.set(kebab(name), { node, lab: true });
			}
			for (const [name, { node }] of nodes) {
				if (!svgs.has(name)) svgs.set(name, toSVG(node));
				nodesByName.set(name, node.map(([tag, attrs]) => [tag, Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== "key"))]));
			}
			names = [...nodes.keys()].sort();
			// Dropped names: drawn as before, never offered (after `names` is taken).
			for (const [name, node] of Object.entries(retired.default || retired)) {
				if (nodes.has(name)) continue;
				svgs.set(name, toSVG(node));
				nodesByName.set(name, node);
			}
			for (const [name, { lab }] of nodes) if (lab) labNames.add(name);
			return names;
		});
		loading.catch(() => {
			loading = null;
		});
	}
	return loading;
}

let tagging = null;
/**
 * The words each Lucide icon is tagged with, as { name: "word word" }
 * (config/lucide-tags.txt, only the tags), for finding "house" by "home".
 * Its own chunk, read when an icon finder opens; the finders work on names alone if it can't load.
 */
export function loadIconTags() {
	tagging ||= import("../../config/lucide-tags.txt?raw").then((m) => {
		const out = {};
		for (const line of m.default.split("\n")) {
			const i = line.indexOf(" ");
			if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
		}
		return out;
	});
	tagging.catch(() => {
		tagging = null;
	});
	return tagging;
}

/** An icon's SVG if it's loaded (the pencil always is), else "". */
export function iconSVGNow(name) {
	return svgs.get(name) || "";
}

/** An icon's SVG, loading the set if needed; "" for an unknown name. */
export async function iconSVG(name) {
	if (svgs.has(name)) return svgs.get(name);
	try {
		await loadIconSet();
	} catch (_) {
		return "";
	}
	return svgs.get(name) || "";
}

function hydrateOne(el) {
	if (el.dataset.lucideDone === el.dataset.lucide) return;
	const name = el.dataset.lucide;
	el.dataset.lucideDone = name;
	const now = iconSVGNow(name);
	if (now) el.innerHTML = now;
	else
		iconSVG(name).then((svg) => {
			if (el.dataset.lucide === name) el.innerHTML = svg || iconSVGNow("pencil");
		});
}

/** Fills every empty `[data-lucide]` element under `root` (and `root` itself) with its icon. */
export function hydrateIcons(root = document) {
	if (root.nodeType === 1 && root.matches("[data-lucide]")) hydrateOne(root);
	for (const el of root.querySelectorAll("[data-lucide]")) hydrateOne(el);
}

export const iconNames = () => names;

/** An icon's drawing as [tag, attrs] pairs, once the set is loaded; [] for an unknown name. */
export const iconNodesNow = (name) => nodesByName.get(name) || [];

/** Whether an icon is one of the lab's beta icons. */
export const isLabIcon = (name) => labNames.has(name);

/** Keeps every `[data-lucide]` on the page filled, as cards and pages render. */
export function initLucideIcons() {
	// Only what was added is looked through: searching the whole page on each
	// change ran on every key typed in the editor, over every card on the page.
	const added = new Set();
	let queued = false;
	const run = () => {
		queued = false;
		for (const el of added) if (el.isConnected) hydrateIcons(el);
		added.clear();
	};
	new MutationObserver((records) => {
		for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) added.add(node);
		if (queued || !added.size) return;
		queued = true;
		requestAnimationFrame(run);
	}).observe(document.body, { childList: true, subtree: true });
	hydrateIcons(document);
}
