// Where a card's own card or note opens on a computer: in a split beside the
// card read (the default), or in a new tab. Kept on this device only.
const KEY = "sy-nested-open";

export function nestedOpen() {
	try {
		return localStorage.getItem(KEY) === "tab" ? "tab" : "split";
	} catch (_) {
		return "split";
	}
}

export function setNestedOpen(value) {
	try {
		localStorage.setItem(KEY, value === "tab" ? "tab" : "split");
	} catch (_) {
		/* storage blocked: it stays a split */
	}
}
