// When a message is too long for a toast, and how it reads as a sheet
// (views/components/sheet.js: toast, tell).

/** Longer than this is too much to read before a toast goes. */
export const TOAST_MAX = 70;

/** { title, text } for a message: its first sentence is the title. */
export function asSheet(message) {
	const [, first, rest] = /^(.{1,60}?[.!?])\s+(.+)$/s.exec(message) || [];
	return first ? { title: first.replace(/\.$/, ""), text: rest } : { title: "Just so you know", text: message };
}
