// Every Lucide icon name the app can offer (the core set and the lab set), in
// the kebab-case it saves them by (src/views/icons/lucide-set.js). Shared by
// scripts/check-lucide.mjs and tests/lucide.test.js.
export const kebab = (name) =>
	name
		.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
		.replace(/(?<=[a-zA-Z])(?<!\dx)(?=\d)/g, "-")
		.toLowerCase();

/** { names: Set of every name, nodes: Map name -> drawing } from the installed packages. */
export async function installedIcons() {
	const [core, lab] = await Promise.all([import("lucide"), import("@lucide/lab")]);
	const nodes = new Map();
	for (const [name, node] of Object.entries(core.icons)) nodes.set(kebab(name), node);
	for (const [name, node] of Object.entries(lab)) if (Array.isArray(node) && !nodes.has(kebab(name))) nodes.set(kebab(name), node);
	return { names: new Set(nodes.keys()), nodes };
}
