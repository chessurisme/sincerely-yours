// A star pointed at or chosen: its threads light up, and a chosen one gets a
// card saying why it is there, with the camera on it.
import { gsap } from "gsap";
import { cardEmotions } from "../../models/feelings.js";
import { shortName } from "../../models/on-this-day.js";
import { rowFor } from "../../models/space-cache.js";
import { MOOD_PHRASES, sharedMood } from "../../models/space-mood.js";
import { entryWhy } from "../../models/space-score.js";
import { cardMoodCues } from "../../models/space.js";

/** Why a card is on the map, in a few words. */
function whyHere(n, { connected, middle, mix }, whole) {
	if (whole) {
		const count = connected[n.order].length;
		const feelings = cardEmotions(n.note).slice(0, 2);
		const joined = `Joined to ${count} ${count === 1 ? "card" : "cards"}`;
		return feelings.length ? `Feels ${feelings.join(", ")} · ${joined}` : joined;
	}
	const words = { meaning: "Similar ideas", look: "Similar look & feel", color: "Shared colors", tags: "Shared tags", box: "Kept together", links: "Linked cards", time: "Saved around the same time" };
	const cues = sharedMood(cardMoodCues(middle), cardMoodCues(n.note));
	words.mood = cues.length ? MOOD_PHRASES[cues[0]] || `Shared feeling: ${cues[0]}` : "Similar atmosphere";
	const reasons = n.e?.parts ? entryWhy(n.e, mix).map((key) => words[key]) : [];
	return reasons.length ? reasons.join(" · ") : n.e ? "Related to the card you started from" : "The card you started from";
}

export function mapChoice(el, data, drawing, camera, motion, { whole, still, animations }) {
	const { nodes, connected, middle } = data;
	const card = el.querySelector(".constellation__card");
	let chosen = null;
	let highlighted = null;
	const highlight = (index) => {
		if (index === highlighted) return;
		highlighted = index;
		el.classList.toggle("constellation--focus", index !== null);
		const neighbors = new Set([index]);
		const threads = index === null ? [] : connected[index];
		for (const l of threads) { neighbors.add(l.a); neighbors.add(l.b); }
		drawing.light(threads);
		nodes.forEach((n, i) => { n.g.classList.toggle("constellation__star--chosen", i === index); n.g.classList.toggle("constellation__star--lit", neighbors.has(i)); });
	};
	/** Back to the chosen star's threads, or to none. */
	const settle = () => highlight(chosen ? nodes.indexOf(chosen) : null);
	const unchoose = () => {
		chosen?.g.setAttribute("aria-pressed", "false");
		chosen = null;
		card.hidden = true;
		highlight(null);
		camera.unfollow();
	};
	const choose = (i) => {
		unchoose();
		const n = nodes[i];
		if (!n || !n.shown) return;
		chosen = n;
		n.g.setAttribute("aria-pressed", "true");
		highlight(i);
		card.hidden = false;
		card.querySelector(".constellation__name").textContent = shortName(n.note);
		card.querySelector(".constellation__why").textContent = whyHere(n, data, whole);
		card.querySelector("[data-star-hop]").hidden = whole ? !rowFor(n.sid) : n.note === middle;
		camera.glideTo({ node: n, k: Math.max(camera.view.k, whole ? camera.opening * 2.2 : 1.9) });
		if (!still) animations.add(() => gsap.fromTo(card, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.25 }));
		motion.wake();
	};
	return { choose, unchoose, highlight, settle, chosen: () => chosen };
}
