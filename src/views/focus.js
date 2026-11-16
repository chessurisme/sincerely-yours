// A dialog temporarily owns keyboard focus; nested sheets preserve the inert
// state they inherited from an already open reader.
export function trapFocus(root) {
	const before = new Map();
	for (const child of document.body.children) {
		if (child === root || child.contains(root) || child.hidden || ["sheet", "sheet-backdrop", "toast"].includes(child.id)) continue;
		before.set(child, child.hasAttribute("inert")); child.setAttribute("inert", "");
	}
	const key = (e) => {
		if (e.key !== "Tab") return;
		const items = [...root.querySelectorAll('button,a[href],input,textarea,select,[tabindex],[contenteditable="true"]')].filter((node) => node.tabIndex >= 0 && !node.disabled && !node.closest("[inert]") && node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
		const first = items[0] || root, last = items.at(-1) || root;
		if (!items.length || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
	};
	root.addEventListener("keydown", key);
	return () => { root.removeEventListener("keydown", key); for (const [child, inert] of before) if (!inert) child.removeAttribute("inert"); };
}
