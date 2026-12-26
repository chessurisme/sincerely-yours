// "Bring back on…" in a card's menu: a sheet of days, and Home's Put away
// (views/pins.js draws the cards whose day has come). Loaded on first use.
import { noted } from "../models/problems.js";
import { backChoices, backLabel, withBackOn } from "../models/come-back.js";
import { saveNoteChange } from "../models/note-commands.js";
import { session } from "../models/reader-session.js";
import { state } from "../models/state.js";
import { dayKey } from "../utils/dates.js";
import { openDatePicker } from "../views/components/datepicker.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { renderThread } from "../views/thread/thread.js";
import { markDirty } from "./sync.js";

/** Sets a card's day (or takes it off with ""), and says so with Undo. */
async function setBackOn(id, day, said) {
	const cur = state.notes.find((n) => n.id === id);
	if (!cur) return void toast("This card isn't here anymore.");
	const before = cur.backOn || "";
	const updated = await saveNoteChange(withBackOn(cur, day), { base: cur });
	renderThread({ keepScroll: true });
	markDirty({ now: true });
	// The open card's facts say its day too.
	if (session.note?.id === id && session.preview < 0) {
		session.note = updated;
		import("../views/reader/content.js").then((m) => m.fillReader(updated)).catch(noted("The open card could not show its change", { part: "Reader" }));
	}
	if (said) toast(said, undefined, { label: "Undo", onClick: () => setBackOn(id, before) });
}

const bring = (id, day) => setBackOn(id, day, `Comes back to Home on ${backLabel(day)}`);

/** The sheet of days for a card. */
export function chooseBackDay(note) {
	const { id, backOn } = state.notes.find((n) => n.id === note.id) || note;
	const [y, m, d] = (backOn || backChoices()[0].day).split("-").map(Number);
	showSheet({
		title: "Bring this back on…",
		text: backOn ? `It is set for ${backLabel(backOn)}.` : "It will wait for you on Home that day.",
		actions: [
			...backChoices().map((c) => ({ label: `${c.label}: ${backLabel(c.day)}`, style: "outline", onClick: () => bring(id, c.day) })),
			{ label: "Pick a day", style: "dark", onClick: () => openDatePicker({ date: new Date(y, m - 1, d), future: true, onSave: (when) => bring(id, dayKey(when)) }) },
			...(backOn ? [{ label: "Don't bring it back", style: "outline", onClick: () => setBackOn(id, "", "It won't come back") }] : []),
		],
	});
}

/** Home's Put away: the card leaves the row and stays in Cards. */
export async function putAway(id) {
	await setBackOn(id, "", "Put away. It's still in Cards");
	// The button is gone with its card: the next one takes the keyboard's place.
	if (document.activeElement === document.body) document.querySelector("#come-back [data-put-away]")?.focus({ preventScroll: true });
}
