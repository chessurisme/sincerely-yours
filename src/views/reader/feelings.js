// The card's feelings, a row in its metadata: one chip each, with a dot in
// its mood meter color (config/emotions.js). Like tags, a tap on one searches
// for it ("mood:nostalgic"), its × takes it off, and the "+" puts one
// on. Feelings set here are the person's own: they win over the AI's
// (models/feelings.js: cardEmotions) and are never asked for again.
import { MAX_EMOTIONS, moodOf } from "../../config/emotions.js";
import { cardEmotions } from "../../models/feelings.js";

const cap = (w) => w.replace(/^./, (c) => c.toUpperCase());

/** The Feelings chips for card `n`, in the Tags panel of Details. */
export function feelingsEl(n) {
	const list = document.createElement("ul");
	list.className = "tags reader__feelings";
	list.dataset.feelingsOf = n.id;
	const feels = cardEmotions(n);
	for (const f of feels) {
		const li = document.createElement("li");
		li.className = "tag tag--feeling";
		li.dataset.mood = moodOf(f);
		const name = document.createElement("button");
		name.type = "button";
		name.className = "tag__name";
		name.dataset.feelingSearch = f;
		name.title = `Cards that feel ${f}`;
		const dot = document.createElement("span");
		dot.className = "tag__dot";
		dot.setAttribute("aria-hidden", "true");
		name.append(dot, cap(f));
		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "tag__remove";
		remove.setAttribute("aria-label", `Remove the feeling ${f}`);
		remove.innerHTML = '<svg class="icon icon--12" aria-hidden="true"><use href="#i-x" /></svg>';
		remove.dataset.feelingRemove = f;
		li.append(name, remove);
		list.append(li);
	}
	if (feels.length < MAX_EMOTIONS) {
		const add = document.createElement("li");
		add.className = "tag tag--add";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "tag__name tag__plus";
		btn.innerHTML = '<svg class="icon icon--12" aria-hidden="true"><use href="#i-plus" /></svg>';
		btn.setAttribute("aria-label", "Add feeling");
		btn.title = "Add feeling";
		btn.dataset.feelingAdd = "";
		add.append(btn);
		list.append(add);
	}
	return list;
}
