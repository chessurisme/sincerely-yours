// The Canvas's versions (the clock in its bar), as in a card's history: the
// board now, then each earlier version, newest first. A tap shows that version
// as a picture, with Restore; the star keeps a version as a milestone (and on
// Current, keeps the board as it is now as one). What a version is, and how
// they are kept, is models/canvas-versions.js; core.js takes them while you
// edit. Loaded when the clock is first tapped, with its small stylesheet.
import { addVersion, resolve, starVersion } from "../../models/canvas-versions.js";
import { cv } from "../../models/canvas-session.js";
import { clockTime, shortDate } from "../../utils/format.js";
import { picture } from "../../views/canvas/render.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { boxesMap, changed, dom, forgetHistory, hooks, markVersionBase, notesMap, theme, touchAll } from "./core.js";

const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.2 6-.9z"/></svg>';
const STAR_OFF = STAR.replace('fill="currentColor"', 'fill="none"');

const list = $("#cv-versions");
const button = $("#cv-versions-btn");
let view = null; // the version being looked at: { root, i, page }

const now = () => new Date().toISOString();
const versions = () => cv.doc.versions || [];

function render() {
	const rows = [{ savedAt: cv.doc.updatedAt || now(), current: true, star: false }, ...versions()];
	list.innerHTML =
		rows
			.map((v, k) => {
				const i = k - 1;
				const label = v.current ? "Keep the board as it is now as a milestone" : v.star ? "Milestone: tap to unstar" : "Star as a milestone";
				return `<li class="cv-ver__row"><button type="button" class="versions__item" role="option" aria-selected="${v.current}" data-i="${i}"><span>${shortDate(v.savedAt)}</span><span class="versions__side${v.current ? " versions__side--current" : ""}">${v.current ? "Current" : clockTime(v.savedAt)}</span></button><button type="button" class="cv-ver__star" data-star="${i}" aria-pressed="${!!v.star}" aria-label="${label}" title="${label}">${v.star ? STAR : STAR_OFF}</button></li>`;
			})
			.join("") + (versions().length ? "" : '<li class="cv-ver__note">Versions are kept as you change the board: when you start, and every ten minutes after.</li>');
}

function onList(e) {
	const star = e.target.closest("[data-star]");
	if (star) {
		const i = Number(star.dataset.star);
		if (i < 0) {
			cv.doc.versions = addVersion(versions(), cv.doc.pages, now(), true);
			toast("Kept as a milestone");
		} else {
			const next = starVersion(versions(), i, !versions()[i].star);
			if (!next) return toast("Up to 20 milestones: unstar one first");
			cv.doc.versions = next;
		}
		changed();
		render();
		return;
	}
	const row = e.target.closest("[data-i]");
	if (!row) return;
	const i = Number(row.dataset.i);
	toggleVersions(false);
	if (i >= 0) show(i);
}

function outside(e) {
	if (!e.target.closest("#cv-ver")) toggleVersions(false);
}
function keys(e) {
	if (e.key !== "Escape") return;
	e.stopPropagation();
	if (view) hide();
	else toggleVersions(false);
}

/** Opens the list of versions, or closes it. */
export async function toggleVersions(force) {
	const open = force ?? list.hidden;
	if (!open) {
		list.hidden = true;
		button.setAttribute("aria-expanded", "false");
		list.removeEventListener("click", onList);
		document.removeEventListener("pointerdown", outside, true);
		document.removeEventListener("keydown", keys, true);
		return;
	}
	await import("../../styles/pages/canvas-versions.css");
	render();
	list.hidden = false;
	button.setAttribute("aria-expanded", "true");
	list.addEventListener("click", onList);
	document.addEventListener("pointerdown", outside, true);
	document.addEventListener("keydown", keys, true);
}

// ---- Looking at a version ----------------------------------------------------------

function draw() {
	const v = resolve(versions())[view.i];
	if (!v) return hide();
	const page = v.pages[Math.min(view.page, v.pages.length - 1)];
	const byId = new Map(page.elements.map((e) => [e.id, e]));
	const pic = picture(page.elements, { theme: theme(), byId, notes: notesMap(), boxes: boxesMap(), pad: 32 });
	view.root.querySelector(".cv-verview__when").textContent = `${shortDate(v.savedAt)}, ${clockTime(v.savedAt)}${v.pages.length > 1 ? ` · ${page.name}` : ""}`;
	const star = view.root.querySelector('[data-act="star"]');
	star.setAttribute("aria-pressed", String(!!v.star));
	star.innerHTML = `${v.star ? STAR : STAR_OFF}<span>${v.star ? "Milestone" : "Star"}</span>`;
	view.root.querySelector(".cv-verview__pages").hidden = v.pages.length < 2;
	view.root.querySelector(".cv-verview__pic").innerHTML = pic ? pic.svg : '<p class="cv-verview__empty">This page was empty then.</p>';
}

function show(i) {
	hide();
	const root = document.createElement("div");
	root.className = "cv-verview";
	root.setAttribute("role", "dialog");
	root.setAttribute("aria-label", "A version of this canvas");
	root.innerHTML = `<header class="cv-verview__bar">
		<button type="button" class="cv-verview__btn" data-act="close" aria-label="Back to the board">←</button>
		<span class="cv-verview__when"></span>
		<span class="cv-verview__pages"><button type="button" class="cv-verview__btn" data-act="prev" aria-label="Page before">‹</button><button type="button" class="cv-verview__btn" data-act="next" aria-label="Page after">›</button></span>
		<button type="button" class="cv-verview__btn cv-verview__star" data-act="star"></button>
		<button type="button" class="cv-verview__btn cv-verview__btn--on" data-act="restore">Restore</button>
	</header>
	<div class="cv-verview__pic"></div>`;
	root.addEventListener("click", (e) => {
		const b = e.target.closest("[data-act]");
		if (!b) return;
		const act = b.dataset.act;
		if (act === "close") hide();
		else if (act === "restore") restore(view.i);
		else if (act === "star") {
			const next = starVersion(versions(), view.i, !versions()[view.i].star);
			if (!next) return toast("Up to 20 milestones: unstar one first");
			cv.doc.versions = next;
			changed();
			draw();
		} else {
			view.page = Math.max(0, view.page + (act === "next" ? 1 : -1));
			draw();
		}
	});
	dom.root.append(root);
	view = { root, i, page: cv.page };
	document.addEventListener("keydown", keys, true);
	draw();
}

function hide() {
	if (!view) return;
	view.root.remove();
	view = null;
	document.removeEventListener("keydown", keys, true);
}

/** Puts a version back on the board. The board as it was is kept first, so this can be taken back the same way. */
function restore(i) {
	const v = resolve(versions())[i];
	if (!v) return;
	cv.doc.versions = addVersion(versions(), cv.doc.pages, cv.doc.updatedAt || now());
	cv.doc.pages = JSON.parse(JSON.stringify(v.pages));
	cv.page = Math.min(cv.page, cv.doc.pages.length - 1);
	cv.selected.clear();
	forgetHistory();
	touchAll();
	hooks.pages();
	changed();
	markVersionBase(true);
	hide();
	toast("Restored. The board as it was is kept in Versions.", 2400);
}
