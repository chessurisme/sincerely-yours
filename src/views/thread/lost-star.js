// Same Space's lost star at the top of home (Settings > AI > Lost star on
// home): once a day, an old card that sits close to what was saved today.
// The day's pick is kept ("lostStarToday"), so it stays put all day; × puts
// it away until tomorrow.
import { db } from "../../models/db.js";
import { shortName } from "../../models/on-this-day.js";
import { agoWords, lostStar } from "../../models/space-groups.js";
import { state } from "../../models/state.js";

let kept = null; // { day, id, near, hidden }

/** The pick kept from earlier today (read at start). */
export function setKeptStar(v) {
	kept = v && typeof v === "object" ? v : null;
}

/** Puts today's star away until tomorrow. */
export function hideLostStar() {
	if (!kept) return;
	kept = { ...kept, hidden: true };
	db.setSetting("lostStarToday", kept);
}

export function lostStarEl() {
	if (!state.spaceLostStar) return null;
	const star = lostStar(kept);
	if (!star) return null;
	if (!kept || kept.day !== star.day || kept.id !== star.note.id) {
		kept = { day: star.day, id: star.note.id, near: star.near && star.near.id };
		db.setSetting("lostStarToday", kept);
	}
	if (kept.hidden) return null;
	const box = document.createElement("section");
	box.className = "lost-star";
	box.setAttribute("aria-label", "Lost star");
	const open = document.createElement("button");
	open.type = "button";
	open.className = "lost-star__open";
	open.dataset.nav = `note/${star.note.id}`;
	open.innerHTML = `<span class="lost-star__spark" aria-hidden="true"></span><span class="lost-star__text"><span class="lost-star__when"></span><span class="lost-star__name"></span><span class="lost-star__near"></span></span>`;
	open.querySelector(".lost-star__when").textContent = `From your space, ${agoWords(star.note.createdAt)}`;
	open.querySelector(".lost-star__name").textContent = shortName(star.note);
	open.querySelector(".lost-star__near").textContent = star.near ? `Close to “${shortName(star.near)}”` : "";
	const hide = document.createElement("button");
	hide.type = "button";
	hide.className = "lost-star__hide";
	hide.dataset.lostStarHide = "";
	hide.setAttribute("aria-label", "Put the lost star away until tomorrow");
	hide.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-x" /></svg>`;
	box.append(open, hide);
	return box;
}
