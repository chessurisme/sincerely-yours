// A problem that stops something big (signing in, bringing cards back, an
// import) says so in a sheet that stays until it's closed: a toast is gone
// before it is read. The way to the whole list is one tap (Debug > Problems).
import { showSheet } from "../views/components/sheet.js";
import { go } from "./route.js";

/** `p` is what models/problems.js: report returned. `actions` go before the way to Debug. */
export function showProblem(p, { actions = [], note = "" } = {}) {
	showSheet({
		title: p.what,
		text: [p.why, p.next, note].filter(Boolean).join(" "),
		actions: [...(actions.length ? actions : [{ label: "OK", style: "dark" }]), { label: "See the details", style: "white", onClick: () => go("debug") }],
	});
}
