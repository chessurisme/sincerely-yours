// "Earlier copies" in the notes menu: the safety copies this device kept of
// the open card's notes (models/db.js), newest first, each with a button that
// brings it back without replacing anything written now.
import { noted } from "../../models/problems.js";
import { db } from "../../models/db.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { bringBackCopy } from "./annotation.js";

// When each copy was kept, in plain words.
const BEFORE = {
	"notes pad": "Before an edit in the notes",
	sync: "Before a sync",
	import: "Before an import",
	restore: "Before a copy was brought back",
	delete: "Before the card was deleted",
	save: "Before a change",
};

/** The start of each page, so copies can be told apart: "Page one… · Page two…". */
function preview(copy) {
	const starts = [copy.annotation, ...(copy.pages || []).map((p) => p.body)]
		.map((t) => (t || "").replace(/\s+/g, " ").trim())
		.filter(Boolean)
		.map((t) => (t.length > 40 ? `${t.slice(0, 39)}…` : t));
	return starts.join(" · ");
}

export async function showEarlierCopies(n) {
	const copies = (await db.safetyCopies(n.id).catch(noted("The earlier copies of a card could not be read", { level: "error", part: "Saving" }, []))).slice().reverse();
	if (!copies.length) return toast("No earlier copies of these notes on this device yet");
	const list = document.createElement("ul");
	list.className = "copies";
	for (const copy of copies) {
		const li = document.createElement("li");
		li.className = "copies__item";
		const pages = 1 + (copy.pages || []).length;
		const head = document.createElement("p");
		head.className = "copies__head";
		head.textContent = `${new Date(copy.at).toLocaleString()} · ${pages} page${pages === 1 ? "" : "s"}`;
		const why = document.createElement("p");
		why.className = "copies__why";
		why.textContent = `${BEFORE[copy.source] || BEFORE.save}${copy.why === "removed" ? ", which removed some writing" : ""}`;
		const text = document.createElement("p");
		text.className = "copies__text";
		text.textContent = preview(copy) || "(empty)";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "btn btn--dark copies__back";
		btn.textContent = "Bring back";
		btn.addEventListener("click", async () => {
			hideSheet();
			const added = await bringBackCopy(copy);
			toast(added ? `Brought back ${added} page${added === 1 ? "" : "s"}` : "Everything in that copy is already here");
		});
		li.append(head, why, text, btn);
		list.append(li);
	}
	showSheet({ title: "Earlier copies", text: "Copies of these notes kept on this device. Bringing one back adds what's missing and keeps what's here.", content: list });
}
