// Draws Same Orbit (#/orbit): one card, the glass shapes it can go to with the cards
// already circling them, and the end of a round. It holds nothing: every change is
// drawn from what controllers/same-orbit.js hands it.
import "../../styles/pages/orbits.css";
import "../../styles/pages/same-orbit.css";
import { shapeById } from "../../config/orbit-shapes.js";
import { MAX_INDEX_NAME } from "../../models/index-rules.js";
import { shortName } from "../../models/on-this-day.js";
import { reduceMotion } from "../media-queries.js";
import { faceEl, glassSvg, skyEl } from "./glass.js";

const icon = (name) => `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const make = (tag, cls, text) => {
	const el = document.createElement(tag);
	if (cls) el.className = cls;
	if (text !== undefined) el.textContent = text;
	return el;
};
const button = (cls, act, label, name = "") => {
	const b = make("button", cls);
	b.type = "button";
	b.dataset.act = act;
	b.innerHTML = name ? icon(name) : "";
	b.append(make("span", "", label));
	return b;
};
const many = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The most small cards drawn around a shape; the number under it says the rest. */
const CIRCLING = 6;

/** The page's fixed parts, made once: the sky stays while the round changes over it. */
export function setStage(root) {
	const page = root.closest(".page");
	if (!page.querySelector(":scope > .sky")) page.prepend(skyEl());
	const say = make("p", "sr-only");
	say.setAttribute("role", "status");
	const body = make("div", "so");
	root.replaceChildren(body, say);
	return { body, say: (words) => (say.textContent = words) };
}

/** Small copies of the cards in a shape, turning around it. */
function circling(notes) {
	const ring = make("span", "so-ring");
	const shown = notes.slice(-CIRCLING);
	shown.forEach((n, i) => {
		const at = make("span", "so-ring__at");
		at.style.setProperty("--a", `${Math.round((i * 360) / shown.length)}deg`);
		at.append(faceEl(n));
		ring.append(at);
	});
	return ring;
}

/** A shape to tap or drop a card on. `target`: { key, shape, name, notes, index?, fresh? }. */
function shapeEl(target, card) {
	const b = make("button", "so-shape");
	b.type = "button";
	b.dataset.target = target.key;
	const shape = shapeById(target.shape);
	b.innerHTML = glassSvg(shape);
	b.append(circling(target.notes));
	const name = target.name || (target.fresh ? "" : "No name yet");
	if (!target.fresh) {
		const words = make("span", `so-shape__name${target.name ? "" : " so-shape__name--none"}`, name);
		b.append(words);
	}
	const held = target.notes.length ? `, with ${many(target.notes.length, "card")} from this round` : "";
	b.setAttribute("aria-label", target.fresh ? `New shape: ${shape.id}` : `${card ? "Put it with " : ""}${target.name || `the ${shape.id}`}${held}`);
	return b;
}

/**
 * One card and its shapes. `round`: { card, targets, picking, first, done, all, waiting, canUndo, canPick }.
 */
export function drawCard(body, round) {
	const top = make("div", "so__top");
	const dots = make("div", "so__dots");
	dots.setAttribute("role", "progressbar");
	dots.setAttribute("aria-label", "Cards placed in this round");
	dots.setAttribute("aria-valuemin", "0");
	dots.setAttribute("aria-valuemax", String(round.all));
	dots.setAttribute("aria-valuenow", String(round.done));
	for (let i = 0; i < round.all; i++) dots.append(make("i", i < round.done ? "is-done" : i === round.done ? "is-now" : ""));
	const waiting = make("span", "so__waiting", round.waiting ? `${round.waiting} waiting` : "");
	waiting.hidden = !round.waiting;
	top.append(dots, waiting);

	const ask = make("h2", "so__ask", round.first ? "Pick any shape for this card." : round.picking ? "Which shape should it start?" : "Does it belong with any of these?");
	const field = make("div", "so__field");
	field.dataset.count = String(round.targets.length);
	field.append(...round.targets.map((t) => shapeEl(t, true)));

	const deck = make("div", "so__deck");
	const card = make("button", "so-card");
	card.type = "button";
	card.dataset.act = "open";
	card.setAttribute("aria-label", `${shortName(round.card)}. Open the whole card`);
	card.append(faceEl(round.card, "orbit-face--big"));
	deck.append(card);

	const acts = make("div", "so__acts");
	if (!round.first && round.canPick) acts.append(round.picking ? button("so-act so-act--main", "pick", "Back", "arrow-left") : button("so-act so-act--main", "pick", "No, new shape", "plus"));
	acts.append(button("so-act", "later", "Not sure yet", "hourglass"), button("so-act", "delete", "Delete", "trash"));
	if (round.canUndo) acts.append(button("so-act", "undo", "Undo", "undo"));
	body.className = "so so--card";
	body.replaceChildren(top, ask, field, deck, acts);
	return card;
}

/** The end of a round: each shape with its cards, a name for the ones that have none, then Start over and Save. */
export function drawEnd(body, { groups, later }) {
	const n = groups.reduce((sum, g) => sum + g.notes.length, 0);
	const head = make("h2", "so__ask", n ? `${many(n, "card")} in ${many(groups.length, "orbit")}.` : "Nothing is in orbit yet.");
	const lines = [n && "Name a shape if you know its name. If not, name it later.", later && `${many(later, "card")} will come back another time.`].filter(Boolean);
	const sub = make("p", "so__sub", lines.join(" "));
	const field = make("div", "so__field so__field--end");
	for (const g of groups) {
		const box = make("div", "so-end");
		box.innerHTML = glassSvg(shapeById(g.shape));
		box.append(circling(g.notes));
		if (g.index) box.append(make("span", "so-shape__name", g.name));
		else {
			const input = make("input", "so-end__name");
			input.type = "text";
			input.maxLength = MAX_INDEX_NAME;
			input.placeholder = "Name it later";
			input.value = g.name;
			input.autocomplete = "off";
			input.dataset.group = g.key;
			input.setAttribute("aria-label", `A name for the ${g.shape} with ${many(g.notes.length, "card")}`);
			box.append(input);
		}
		field.append(box);
	}
	const ctas = make("div", "so__ctas");
	if (n) ctas.append(button("btn so-btn", "restart", "Start over"), button("btn btn--dark so-btn", "save", "Save"));
	else ctas.append(button("btn so-btn", "restart", "Start over"), button("btn btn--dark so-btn", "next", "Next cards"));
	body.className = "so so--end";
	body.replaceChildren(head, sub, ...(n ? [field] : []), ctas);
}

/** A quiet page of words with up to two buttons: after saving, and when every card has a home. */
export function drawWords(body, { title, text, shape, buttons }) {
	const art = make("div", "so__art");
	art.innerHTML = glassSvg(shapeById(shape));
	const ctas = make("div", "so__ctas");
	buttons.forEach(([act, label], i) => ctas.append(button(`btn so-btn${i === buttons.length - 1 ? " btn--dark" : ""}`, act, label)));
	body.className = "so so--words";
	body.replaceChildren(art, make("h2", "so__ask", title), make("p", "so__sub", text), ctas);
}

/** The card flies to the shape it was put in (or away, with none), and then `done` runs: at once with less motion. */
export function flyCard(card, target, done) {
	if (reduceMotion.matches || !card?.animate) return done();
	const from = card.getBoundingClientRect();
	const to = target?.getBoundingClientRect();
	const move = to
		? `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height * 0.42 - from.top - from.height / 2}px) scale(.16)`
		: "translate(0, 60px) scale(.85)";
	const was = card.style.transform || "none";
	card.animate([{ transform: was, opacity: 1 }, { transform: move, opacity: to ? 0.7 : 0 }], { duration: to ? 320 : 220, easing: "cubic-bezier(0.645, 0.045, 0.355, 1)", fill: "forwards" });
	// A timer, not `finished`: a page put away mid-flight never finishes it.
	setTimeout(done, to ? 310 : 210);
}

/**
 * Lets the card be dragged onto a shape. `onDrop(targetEl)` when it is let go over
 * one. Answers whether the last press was a drag, so its click doesn't open the card.
 */
export function wireDrag(card, field, onDrop) {
	let press = null;
	let over = null;
	let dragged = false;
	const light = (el) => {
		if (el === over) return;
		over?.classList.remove("so-shape--over");
		over = el;
		over?.classList.add("so-shape--over");
	};
	card.addEventListener("pointerdown", (e) => {
		if (e.button > 0 || press) return;
		dragged = false;
		press = { id: e.pointerId, x: e.clientX, y: e.clientY };
	});
	card.addEventListener("pointermove", (e) => {
		if (press?.id !== e.pointerId) return;
		const [dx, dy] = [e.clientX - press.x, e.clientY - press.y];
		if (!dragged) {
			if (Math.hypot(dx, dy) < 6) return;
			dragged = true;
			card.setPointerCapture(e.pointerId);
			card.classList.add("so-card--held");
			field.classList.add("so__field--ready");
		}
		card.style.transform = `translate(${dx}px, ${dy}px) rotate(${Math.max(-6, Math.min(6, dx / 24))}deg) scale(.6)`;
		light(document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest?.(".so-shape")).find(Boolean) || null);
	});
	const end = (e) => {
		if (press?.id !== e.pointerId) return;
		press = null;
		const target = e.type === "pointerup" ? over : null;
		light(null);
		card.classList.remove("so-card--held");
		field.classList.remove("so__field--ready");
		if (target && dragged) return onDrop(target);
		card.style.transform = "";
	};
	card.addEventListener("pointerup", end);
	card.addEventListener("pointercancel", end);
	card.addEventListener("dragstart", (e) => e.preventDefault());
	return () => dragged;
}
