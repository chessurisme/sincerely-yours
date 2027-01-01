// How a new answer comes in: its words one after another, and a skeleton where a box, code
// or a callout is being made. Everything is on the page from the start and only its CSS
// animations wait, so nothing moves as it comes, and drawing the chat again ends it.
import { arriveTimes } from "../../models/orbit-pace.js";
import { el } from "./pieces.js";

const PIECE = ".orbit-code, .orbit-callout, .orbit-fold";

/** Cuts the words under `box` into spans, in reading order. */
function wordsOf(box) {
	const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
	const found = [];
	while (walk.nextNode()) found.push(walk.currentNode);
	return found.flatMap((n) => {
		const words = n.data.split(/(?<=\s)(?=\S)/).map((w) => el("span", "orbit-fade", w));
		n.replaceWith(...words);
		return words;
	});
}

/** Puts a skeleton of the same size over `piece` from `start` to `end` (ms), when the piece takes its place. */
function skeletonOver(piece, { start, end }) {
	const wrap = el("div", "orbit-coming");
	wrap.style.setProperty("--start", `${start}ms`);
	wrap.style.setProperty("--end", `${end}ms`);
	const bones = el("div", "orbit-skeleton");
	bones.setAttribute("aria-hidden", "true");
	bones.append(...Array.from({ length: 8 }, () => el("i")));
	piece.replaceWith(wrap);
	wrap.append(piece, bones);
}

/** Makes the message `row`, just drawn, come in. */
export function arrive(row) {
	const answer = row.querySelector(".orbit-chat__answer");
	const parts = [...(answer?.children || [])].map((e) => (e.matches(PIECE) ? { piece: e } : { words: wordsOf(e) }));
	const boxes = [...row.querySelectorAll(":scope > .orbit-box")];
	const times = arriveTimes(parts.map((p) => (p.words ? p.words.length : "piece")), boxes.map((b) => b.querySelectorAll("li").length));
	parts.forEach((p, i) => {
		if (p.piece) skeletonOver(p.piece, times.parts[i]);
		else p.words.forEach((w, j) => (w.style.animationDelay = `${times.parts[i][j]}ms`));
	});
	boxes.forEach((b, i) => skeletonOver(b, times.boxes[i]));
	// Quick replies and the icons wait for the last word.
	for (const e of row.querySelectorAll(":scope > :is(.orbit-chat__replies, .orbit-chat__acts)")) {
		e.classList.add("orbit-after");
		e.style.animationDelay = `${times.end}ms`;
	}
}

/** Whether a message in `talk` is still coming in. */
export const arriving = (talk) => [...talk.querySelectorAll(".orbit-chat__turn:last-child :is(.orbit-fade, .orbit-coming > *, .orbit-after)")].some((e) => e.getAnimations().some((x) => x.playState === "running"));
