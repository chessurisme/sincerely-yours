// Sincerely Yours — main app module.
import "./style.css";
import { registerSW } from "virtual:pwa-register";
import { db, uid } from "./db.js";
import { dayKey, dayLabel } from "./dates.js";
import { QUESTIONS } from "./questions.js";
import { showSheet, hideSheet, toast } from "./sheet.js";
import { openPicker } from "./timepicker.js";
import { openDatePicker } from "./datepicker.js";
import * as drive from "./drive.js";
import { startGoogleSignIn, finishGoogleSignIn, signOutGoogle, hasRefreshToken, isSignedIn } from "./client-auth.js";
import * as rem from "./reminders.js";
import * as bio from "./biometric.js";
import { EXPORT_SIGNATURE, EXPORT_VERSION } from "./config.js";
import { createBodyEditor } from "./body-editor.js";
import { fileToDataURL } from "./image-compress.js";
import {
	markdownToCardHTML,
	setCheckboxInMarkdown,
	isEmptyMarkdown,
	parseImageNote,
	parseQuoteNote,
	quoteNoteToCardHTML,
	trimMarkdown,
} from "./markdown-preview.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
	notes: [], // newest first
	deleted: {}, // id -> deletedAt (ISO); lets a delete win over an older copy on another device
	query: "",
	name: "",
	driveBackup: false,
	pendingBackup: false,
	googleLinked: false, // true after a successful Google sign-in until log out / delete
	needsSignIn: false, // Google can no longer renew access quietly; show the sign-in button
	avatar: "", // Google profile picture (data URL) once signed in; empty shows the &
	biometricEnabled: false,
	bioSupported: false,
	theme: "system", // "system" | "light" | "dark"
	textSize: "1", // "1" | "1.2" | "1.3" | "1.4" | "1.5" (multiplier on base text)
	showDates: true, // false: no day labels, every card in one grid
	editing: null, // note being edited, or null for a new one
	draft: { title: "", body: "" },
	lastQuestion: -1,
};

const app = $("#app");
const home = $("#home");
const thread = $("#thread");
const threadInner = $("#thread-inner");
const searchWrap = $("#search-wrap");
const searchInput = $("#search");
const searchClear = $("#search-clear");
const avatarImg = $("#avatar-img");
const avatarLetter = $("#avatar-letter");

async function loadState() {
	state.notes = await db.allNotes();
	state.deleted = await db.getSetting("deleted", {});
	state.name = await db.getSetting("name", "");
	state.driveBackup = await db.getSetting("driveBackup", false);
	state.pendingBackup = await db.getSetting("pendingBackup", false);
	state.googleLinked = await db.getSetting("googleLinked", false);
	state.avatar = await db.getSetting("avatar", "");
	state.biometricEnabled = await db.getSetting("biometricEnabled", false);
	state.theme = await db.getSetting("theme", "system");
	state.textSize = normalizeTextSize(await db.getSetting("textSize", "1"));
	state.showDates = await db.getSetting("showDates", true);
	state.bioSupported = await bio.isSupported();
	await rem.loadReminders();
	applyTheme();
	applyTextSize();
}

// The avatar shows the Google profile picture once signed in, otherwise an ampersand.
function setAvatar() {
	const has = !!state.avatar;
	avatarImg.hidden = !has;
	avatarLetter.hidden = has;
	if (has && avatarImg.src !== state.avatar) avatarImg.src = state.avatar;
}
avatarImg.addEventListener("error", () => {
	avatarImg.hidden = true;
	avatarLetter.hidden = false;
});

async function setAvatarSource(src) {
	state.avatar = src || "";
	await db.setSetting("avatar", state.avatar);
	setAvatar();
}

async function setGoogleLinked(on) {
	state.googleLinked = on;
	state.needsSignIn = false;
	await db.setSetting("googleLinked", on);
	if (!on) await setAvatarSource("");
	renderProfile();
	renderData();
}

// ---------------------------------------------------------------------------
// Home thread
// ---------------------------------------------------------------------------

// Pasted images live in the markdown as base64 data URLs. They are pulled
// out of copied/shared text (they would be megabytes of gibberish) and shared
// as real image files instead.
const DATA_IMAGE_RE = /!\[[^\]]*\]\((data:image\/[^)\s]+)(?:\s+"[^"]*")?\)/g;

function noteText(n) {
	const body = n.body.replace(DATA_IMAGE_RE, "").replace(/\n{3,}/g, "\n\n").trim();
	return n.title ? `${n.title}\n\n${body}` : body;
}

/** The note's pasted images as File objects, ready for navigator.share. */
function noteImageFiles(n) {
	const files = [];
	for (const [, url] of n.body.matchAll(DATA_IMAGE_RE)) {
		const m = /^data:(image\/[\w.+-]+)(;base64)?,(.*)$/s.exec(url);
		if (!m) continue;
		try {
			const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
			const bytes = new Uint8Array(raw.length);
			for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
			const ext = m[1].split("/")[1].replace("svg+xml", "svg").replace("jpeg", "jpg");
			files.push(new File([bytes], `sincerely-yours-${files.length + 1}.${ext}`, { type: m[1] }));
		} catch (_) {
			/* skip a malformed image */
		}
	}
	return files;
}

function matches(n, q) {
	if (!q) return true;
	const hay = `${n.title || ""}\n${n.body}\n${dayLabel(n.dayKey)}`.toLowerCase();
	return hay.includes(q);
}

function star(cls, w, h) {
	return `<img class="${cls}" src="/assets/star.svg" alt="" width="${w}" height="${h}">`;
}

/**
 * A note that is only images (no title, no text) shows as an image card:
 * one image fills the card, two or more make a gallery.
 */
function imageNote(n) {
	return n.title ? null : parseImageNote(n.body);
}

function imageCardClass(images) {
	if (!images) return "";
	return images.length > 1 ? "card--gallery" : "card--image";
}

function cardHTML(n) {
	const title = n.title ? `<h3 class="card__title"></h3>` : "";
	const cls = `card ${imageCardClass(imageNote(n))}`.trim();
	return `<article class="${cls}" data-id="${n.id}" tabindex="0">${title}<div class="card__body"></div></article>`;
}

function imageEl(image, cls) {
	const img = document.createElement("img");
	img.className = cls;
	img.src = image.src;
	img.alt = image.alt;
	img.draggable = false;
	return img;
}

// A gallery shows up to four square tiles in two columns. Three images leave
// the fourth slot empty; five or more dim the fourth and count the rest.
function galleryTiles(images) {
	const shown = images.length > 4 ? 3 : images.length;
	const tiles = images.slice(0, shown).map((img) => {
		const tile = document.createElement("div");
		tile.className = "gallery__tile";
		tile.append(imageEl(img, "gallery__image"));
		return tile;
	});
	if (images.length === 3) {
		const empty = document.createElement("div");
		empty.className = "gallery__tile gallery__tile--empty";
		tiles.push(empty);
	}
	if (images.length > 4) {
		const more = document.createElement("div");
		more.className = "gallery__tile gallery__tile--more";
		const count = document.createElement("span");
		count.className = "gallery__more";
		count.textContent = `+${images.length - 3}`;
		more.append(imageEl(images[3], "gallery__image"), count);
		tiles.push(more);
	}
	return tiles;
}

function fillCard(el, n) {
	const images = imageNote(n);
	el.classList.remove("card--image", "card--gallery");
	if (images) {
		el.classList.add(imageCardClass(images));
		const body = el.querySelector(".card__body");
		if (images.length === 1) body.replaceChildren(imageEl(images[0], "card__image"));
		else {
			const grid = document.createElement("div");
			grid.className = "gallery";
			grid.append(...galleryTiles(images));
			body.replaceChildren(grid);
		}
		return;
	}
	const t = el.querySelector(".card__title");
	if (t) t.textContent = n.title;
	const body = el.querySelector(".card__body");
	const quoteNote = parseQuoteNote(n.body);
	body.classList.toggle("card__body--quote", !!quoteNote);
	body.innerHTML = quoteNote ? quoteNoteToCardHTML(quoteNote) : markdownToCardHTML(n.body);
	body.querySelectorAll('input[type="checkbox"]').forEach((cb, i) => {
		cb.disabled = false;
		cb.dataset.checkboxIndex = String(i);
	});
	body.querySelectorAll("a[href]").forEach((a) => {
		a.target = "_blank";
		a.rel = "noopener noreferrer";
	});
	body.querySelectorAll("img").forEach((img) => {
		img.draggable = false;
	});
}

function showLinkConfirm(url) {
	showSheet({
		tone: "dark",
		title: "Stepping out!",
		text: `This link opens a page outside Sincerely Yours. Your journal will be right here when you come back.\n\nLink: ${url}`,
		actions: [
			{ label: "Cancel", style: "ghost" },
			{ label: "Visit link", style: "white", onClick: () => window.open(url, "_blank", "noopener,noreferrer") },
		],
	});
}

// ---- Card masonry ------------------------------------------------------------
//
// Each day's cards go round the columns in order — newest first, the next to
// its right, and the 4th (with three columns) under the 1st — and each card
// sits right under the one above it. Positions are set with `translate`, which
// the CSS transitions, so cards glide when the columns change (resize, text
// size, an image loading). Across re-renders, flipCards() animates cards from
// where they were to where they land.

const CARD_GAP = 12;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function columnCount() {
	const w = window.innerWidth;
	return w >= 1024 ? 3 : w >= 640 ? 2 : 1;
}

function layoutDay(box) {
	const cards = Array.from(box.children);
	const full = box.clientWidth;
	const cols = columnCount();
	const colW = (full - CARD_GAP * (cols - 1)) / cols;
	// Set every width first, then read every height: one reflow, not one per card.
	// --card-w lets the CSS cap text cards at 3:4.
	cards.forEach((c) => {
		c.style.width = colW + "px";
		c.style.setProperty("--card-w", colW + "px");
	});
	const heights = cards.map((c) => c.offsetHeight);
	const clipped = cards.map((c) => c.scrollHeight > c.clientHeight + 2);
	cards.forEach((c, i) => c.classList.toggle("card--clipped", clipped[i]));
	const tops = new Array(cols).fill(0);
	cards.forEach((c, i) => {
		const col = i % cols;
		c.style.translate = `${col * (colW + CARD_GAP)}px ${tops[col]}px`;
		tops[col] += heights[i] + CARD_GAP;
	});
	box.style.height = Math.max(0, Math.max(...tops) - CARD_GAP) + "px";
}

function layoutCards() {
	threadInner.querySelectorAll(".day__cards").forEach(layoutDay);
}

let layoutFrame = 0;
function scheduleLayout() {
	if (layoutFrame) return;
	layoutFrame = requestAnimationFrame(() => {
		layoutFrame = 0;
		layoutCards();
		markOverflow();
	});
}

// Card sizes change with the window, the text size and late-loading images.
const cardResize = new ResizeObserver(scheduleLayout);
cardResize.observe(threadInner);

function cardRects() {
	const out = new Map();
	threadInner.querySelectorAll(".card").forEach((c) => out.set(c.dataset.id, c.getBoundingClientRect()));
	return out;
}

/** Glide cards from their old on-screen place to their new one; fade new ones in. */
function flipCards(before) {
	if (!before.size || reduceMotion.matches) return;
	const view = thread.getBoundingClientRect();
	threadInner.querySelectorAll(".card").forEach((c) => {
		const now = c.getBoundingClientRect();
		if (now.bottom < view.top || now.top > view.bottom) return; // off screen
		const was = before.get(c.dataset.id);
		const opts = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
		if (!was) {
			c.animate([{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], opts);
			return;
		}
		const dx = was.left - now.left;
		const dy = was.top - now.top;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
		c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], opts);
	});
}

function renderThread({ keepScroll = false } = {}) {
	const q = state.query.trim().toLowerCase();
	const prevTop = thread.scrollTop;
	const before = cardRects();
	cardResize.disconnect();
	cardResize.observe(threadInner);
	threadInner.innerHTML = "";
	threadInner.className = "thread__inner";

	if (!state.notes.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `
      <div class="empty">
        ${star("empty__star", 103, 100)}
        <img class="empty__logo" src="/assets/logo.svg" alt="Sincerely Yours">
        <p>Start writing and it will appear here!</p>
      </div>`;
		return;
	}

	const visible = state.notes.filter((n) => matches(n, q));
	if (!visible.length) {
		threadInner.classList.add("thread__inner--empty");
		threadInner.innerHTML = `<div class="empty">${star("empty__star", 79, 77)}<p>Nothing matches that search.</p></div>`;
		return;
	}

	// Group by day, newest day first; inside a day, newest note first. With
	// dates hidden (Display > Show dates), everything is one group with no label.
	const days = new Map();
	if (state.showDates) {
		visible.forEach((n) => {
			if (!days.has(n.dayKey)) days.set(n.dayKey, []);
			days.get(n.dayKey).push(n);
		});
	} else {
		days.set(null, visible);
	}

	const frag = document.createDocumentFragment();
	for (const [key, notes] of days) {
		const day = document.createElement("section");
		day.className = "day";
		if (key === null) {
			day.innerHTML = `<div class="day__cards"></div>`;
		} else {
			day.innerHTML = `<div class="day__head"><span class="day__label"></span><span class="day__line"></span></div><div class="day__cards"></div>`;
			day.querySelector(".day__label").textContent = dayLabel(key);
		}
		// Newest first; layoutDay() places them round the columns.
		const cards = day.querySelector(".day__cards");
		notes.forEach((n) => {
			const wrap = document.createElement("div");
			wrap.innerHTML = cardHTML(n);
			const card = wrap.firstElementChild;
			fillCard(card, n);
			cards.appendChild(card);
			cardResize.observe(card);
		});
		frag.appendChild(day);
	}
	const end = document.createElement("div");
	end.className = "end-mark";
	end.innerHTML = `${star("end-mark__star", 79, 77)}<p>Nothing is here anymore!</p>`;
	frag.appendChild(end);
	threadInner.appendChild(frag);

	layoutCards();
	thread.scrollTop = keepScroll ? prevTop : 0;
	flipCards(before);
	// Turn the glide on only after the first placement, so fresh cards
	// don't fly in from the corner.
	requestAnimationFrame(() => threadInner.querySelectorAll(".day__cards").forEach((b) => b.classList.add("day__cards--live")));
	markOverflow();
}

// The end mark appears only once there is more thread than screen.
function markOverflow() {
	requestAnimationFrame(() => {
		threadInner.classList.toggle("thread__inner--overflow", thread.scrollHeight > thread.clientHeight + 4);
	});
}
window.addEventListener("resize", markOverflow);

// Scrolling into older entries tucks the top bar and the editor away (mymind's floating header);
// scrolling back toward the newest brings them back.
let lastTop = 0;
let scrollTick = false;
thread.addEventListener(
	"scroll",
	() => {
		if (scrollTick) return;
		scrollTick = true;
		requestAnimationFrame(() => {
			scrollTick = false;
			const top = thread.scrollTop;
			const delta = top - lastTop;
			if (top < 24 || delta < -6) app.classList.remove("app--scrolled");
			else if (delta > 6 && top > 60) app.classList.add("app--scrolled");
			lastTop = top;
		});
	},
	{ passive: true },
);

// ---- long press -------------------------------------------------------------

const lift = $("#lift");
const liftCard = $("#lift-card");
const liftMenu = $("#lift-menu");
let pressTimer = 0;
let pressStart = null;
let liftedNote = null;
let selectedLiftCard = null;
let liftFocusTimer = 0;

function cancelPress() {
	clearTimeout(pressTimer);
	pressTimer = 0;
	if (pressStart) {
		pressStart.el.classList.remove("card--pressing");
		pressStart = null;
	}
}

function openLift(note, card = null) {
	clearTimeout(liftClosing);
	clearTimeout(liftFocusTimer);
	if (selectedLiftCard && selectedLiftCard !== card) {
		selectedLiftCard.classList.remove("card--selected");
	}
	const targetCard = card || (pressStart && pressStart.el);
	if (targetCard) {
		targetCard.classList.add("card--selected");
		selectedLiftCard = targetCard;
	}
	if (pressStart) {
		pressStart = null;
	}
	lift.classList.remove("is-closing");
	liftedNote = note;
	liftCard.innerHTML = cardHTML(note).replace(/^<article[^>]*>|<\/article>$/g, "");
	fillCard(liftCard, note);
	liftCard.classList.remove("card--clipped");
	lift.hidden = false;
	requestAnimationFrame(() => {
		if (!imageNote(note) && liftCard.scrollHeight > liftCard.clientHeight + 2) liftCard.classList.add("card--clipped");
		// Let the overlay settle before focusing the first action; focusing during the
		// long-press transition can make mobile browsers jump the underlying thread.
		liftFocusTimer = setTimeout(() => {
			if (!lift.hidden) liftMenu.querySelector("button").focus({ preventScroll: true });
		}, 400);
	});
}

let liftClosing = 0;
function clearSelectedLiftCard() {
	for (const card of document.querySelectorAll(".card--selected, .card--pressing")) {
		card.classList.remove("card--selected", "card--pressing");
	}
	selectedLiftCard = null;
	if (pressStart) {
		pressStart = null;
	}
}
function closeLift() {
	if (lift.hidden) return;
	clearTimeout(liftFocusTimer);
	liftedNote = null;
	clearSelectedLiftCard();
	clearTimeout(liftClosing);
	lift.classList.remove("is-closing");
	lift.hidden = true;
}

thread.addEventListener("pointerdown", (e) => {
	const card = e.target.closest(".card");
	if (!card || e.button !== 0) return;
	if (e.target.closest('.card__body input[type="checkbox"], .card__body a[href]')) return;
	cancelPress();
	pressStart = { el: card, x: e.clientX, y: e.clientY };
	card.classList.add("card--pressing");
	pressTimer = setTimeout(() => {
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (note) {
			if (navigator.vibrate) navigator.vibrate(12);
			openLift(note, card);
		}
		cancelPress();
	}, 450);
});
thread.addEventListener("pointermove", (e) => {
	if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 8) cancelPress();
});
["pointerup", "pointercancel", "pointerleave"].forEach((t) => thread.addEventListener(t, cancelPress));
thread.addEventListener("scroll", cancelPress, { passive: true });
thread.addEventListener("contextmenu", (e) => {
	if (e.target.closest("img") && !e.target.closest(".card--image, .card--gallery")) {
		e.preventDefault();
		return;
	}
	const card = e.target.closest(".card");
	if (!card) return;
	e.preventDefault();
	const note = state.notes.find((n) => n.id === card.dataset.id);
	if (note) openLift(note, card);
});
thread.addEventListener("click", async (e) => {
	const checkbox = e.target.closest('.card__body input[type="checkbox"]');
	if (checkbox) {
		e.stopPropagation();
		const card = checkbox.closest(".card");
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (!note) return;
		const index = Number(checkbox.dataset.checkboxIndex);
		const updated = {
			...note,
			body: setCheckboxInMarkdown(note.body, index, checkbox.checked),
			updatedAt: new Date().toISOString(),
		};
		state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
		await db.putNote(updated);
		markDirty({ now: true });
		return;
	}
	const link = e.target.closest(".card__body a[href]");
	if (link) {
		e.preventDefault();
		e.stopPropagation();
		showLinkConfirm(link.href);
	}
});
thread.addEventListener("keydown", (e) => {
	const card = e.target.closest(".card");
	if (card && (e.key === "Enter" || e.key === " ")) {
		e.preventDefault();
		const note = state.notes.find((n) => n.id === card.dataset.id);
		if (note) openLift(note, card);
	}
});

lift.addEventListener("pointerdown", (e) => {
	if (e.target.closest("[data-lift-close]")) closeLift();
});
lift.addEventListener("click", (e) => {
	if (e.target.hasAttribute("data-lift-close")) closeLift();
});
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && !lift.hidden) closeLift();
});

liftMenu.addEventListener("click", async (e) => {
	const btn = e.target.closest("[data-action]");
	if (!btn || !liftedNote) return;
	const note = liftedNote;
	const action = btn.dataset.action;
	closeLift();
	if (action === "edit") openEditor(note);
	if (action === "date") {
		openDatePicker({
			date: new Date(note.createdAt),
			onSave: async (when) => {
				const updated = { ...note, createdAt: when.toISOString(), dayKey: dayKey(when), updatedAt: new Date().toISOString() };
				await db.putNote(updated);
				state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
				state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
				renderThread();
				markDirty({ now: true });
				toast("Date updated");
			},
		});
	}
	if (action === "copy") {
		try {
			await navigator.clipboard.writeText(noteText(note));
			toast("Copied");
		} catch (_) {
			toast("Could not copy on this browser");
		}
	}
	if (action === "share") {
		const data = { title: note.title || "From Sincerely Yours", text: noteText(note) };
		// Build the files synchronously so the share still counts as a tap.
		const files = noteImageFiles(note);
		const withFiles = files.length && navigator.canShare && navigator.canShare({ ...data, files });
		if (withFiles) data.files = files;
		if (navigator.share) {
			try {
				await navigator.share(data);
				if (files.length && !withFiles) toast("This browser can't share images, so only the text was shared");
			} catch (e) {
				// AbortError: the user closed the share sheet.
				if (e && e.name !== "AbortError") toast("Could not share this note");
			}
		} else {
			try {
				await navigator.clipboard.writeText(noteText(note));
				toast("Sharing is not available here, so it was copied");
			} catch (_) {
				toast("Sharing is not available on this browser");
			}
		}
	}
	if (action === "delete") confirmDeleteNote(note);
});

function confirmDeleteNote(note) {
	showSheet({
		tone: "danger",
		title: "Delete Note",
		text: "Are you sure you want to delete your note? This cannot be undone.",
		actions: [
			{
				label: "Yes, delete note",
				style: "ghost",
				onClick: async () => {
					await db.deleteNote(note.id);
					state.notes = state.notes.filter((n) => n.id !== note.id);
					state.deleted = { ...state.deleted, [note.id]: new Date().toISOString() };
					await db.setSetting("deleted", state.deleted);
					renderThread({ keepScroll: true });
					markDirty({ now: true });
					toast("Note deleted");
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

const editor = $("#editor");
const editorOpenBtn = $("#editor-open");
const editorHint = $("#editor-hint-text");
const editorDate = $("#editor-date");
const editorTitle = $("#editor-title");
const editorBody = createBodyEditor($("#editor-body"));
const editorSave = $("#editor-save");
const editorShuffle = $("#editor-shuffle");
const editorClose = $("#editor-close");
const editorImage = $("#editor-image");
const editorCheckbox = $("#editor-checkbox");

function autosize(el) {
	el.style.height = "auto";
	el.style.height = el.scrollHeight + "px";
}

function refreshSave() {
	const bodyText = trimMarkdown(editorBody.getMarkdown());
	editorSave.disabled = isEmptyMarkdown(bodyText);
	editorShuffle.disabled = !!(editorTitle.value.trim() || bodyText);
}

function refreshCollapsedHint() {
	const d = state.draft.body.trim() || state.draft.title.trim();
	editorHint.textContent = d ? d.split("\n")[0].slice(0, 80) : "Start typing here...";
}

let editingWhen = new Date();
let editorRoutePushed = false;

function openEditor(note = null) {
	if (parseHash().path !== "editor") {
		editorRoutePushed = true;
		go("editor");
	}
	state.editing = note;
	editingWhen = note ? new Date(note.createdAt) : new Date();
	editorDate.textContent = dayLabel(editingWhen);
	editorTitle.value = note ? note.title || "" : state.draft.title;
	autosize(editorTitle);
	const ready = editorBody.mount(note ? note.body : state.draft.body, { onChange: refreshSave });
	refreshSave();
	app.classList.remove("app--scrolled");
	editor.classList.add("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "true");
	Promise.all([ready, new Promise((r) => setTimeout(r, 380))]).then(() => editorBody.focus());
}

function closeEditor({ skipDraftSave = false, fromHistory = false } = {}) {
	if (!state.editing && !skipDraftSave) {
		state.draft = { title: editorTitle.value, body: editorBody.getMarkdown() };
		refreshCollapsedHint();
	}
	if (!fromHistory && parseHash().path === "editor") {
		if (editorRoutePushed) {
			editorRoutePushed = false;
			history.back();
		} else {
			go("home");
		}
	}
	state.editing = null;
	editorBody.destroy();
	editor.classList.remove("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "false");
}

async function saveNote() {
	const body = trimMarkdown(editorBody.getMarkdown());
	if (isEmptyMarkdown(body)) return;
	const title = editorTitle.value.trim();
	const now = new Date();
	const when = editingWhen;
	let note;
	if (state.editing) {
		note = {
			...state.editing,
			title,
			body,
			createdAt: when.toISOString(),
			dayKey: dayKey(when),
			updatedAt: now.toISOString(),
		};
		state.notes = state.notes.map((n) => (n.id === note.id ? note : n));
	} else {
		note = {
			id: uid(),
			title,
			body,
			createdAt: when.toISOString(),
			updatedAt: now.toISOString(),
			dayKey: dayKey(when),
		};
		state.notes.unshift(note);
		state.draft = { title: "", body: "" };
		refreshCollapsedHint();
	}
	state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	await db.putNote(note);
	state.editing = null;
	editorTitle.value = "";
	closeEditor({ skipDraftSave: true });
	renderThread();
	markDirty({ now: true });
}

editorOpenBtn.addEventListener("click", () => openEditor(null));
editorClose.addEventListener("click", closeEditor);
editorSave.addEventListener("click", saveNote);
editorDate.addEventListener("click", () => {
	openDatePicker({
		date: editingWhen,
		onSave: (when) => {
			editingWhen = when;
			editorDate.textContent = dayLabel(when);
			refreshSave();
		},
	});
});
editorTitle.addEventListener("input", () => {
	autosize(editorTitle);
	refreshSave();
});
editorTitle.addEventListener("keydown", (e) => {
	if (e.key === "Enter") {
		e.preventDefault();
		editorBody.focus();
	}
});
editorShuffle.addEventListener("click", () => {
	let i;
	do {
		i = Math.floor(Math.random() * QUESTIONS.length);
	} while (QUESTIONS.length > 1 && i === state.lastQuestion);
	state.lastQuestion = i;
	editorTitle.value = QUESTIONS[i];
	autosize(editorTitle);
	refreshSave();
	editorBody.focus();
});
editorImage.addEventListener("click", () => editorBody.insertImage());
editorCheckbox.addEventListener("click", () => editorBody.insertTaskList());
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && editor.classList.contains("editor--open")) closeEditor();
	if ((e.metaKey || e.ctrlKey) && editor.classList.contains("editor--open")) {
		if (e.key.toLowerCase() === "s") {
			e.preventDefault();
			saveNote();
		}
		if (e.key === "Enter") saveNote();
	}
});

// ---------------------------------------------------------------------------
// Router (hash based so the back button works)
// ---------------------------------------------------------------------------

const pages = $$(".page");
const pageBackdrop = $("#page-backdrop");
const PARENT = {
	profile: "settings",
	notifications: "settings",
	display: "settings",
	data: "settings",
	privacy: "settings",
	about: "settings",
	"profile/name": "profile",
	"profile/picture": "profile",
	"profile/logout": "profile",
	"profile/delete": "profile",
	"display/theme": "display",
	"display/text-size": "display",
};

function parseHash() {
	const raw = location.hash.replace(/^#\/?/, "");
	const [path, qs] = raw.split("?");
	const params = new URLSearchParams(qs || "");
	return { path: path || "home", from: params.get("from") || "" };
}

function go(path, { from = "" } = {}) {
	location.hash = path === "home" ? "" : `/${path}${from ? `?from=${from}` : ""}`;
}

function render() {
	const { path, from } = parseHash();
	if (path !== "editor" && editor.classList.contains("editor--open")) closeEditor({ fromHistory: true });
	const open = new Set();
	let p = path;
	while (p && p !== "home") {
		open.add(p);
		if (from === "home" && p === "profile") break;
		p = PARENT[p];
	}
	// Settings (opened from the hamburger) always slides to/from the left; every
	// other page always slides to/from the right — a fixed property of which
	// page this is, not of whichever path is currently being navigated to, so
	// the direction can't go stale from a previous navigation.
	pages.forEach((el) => {
		const on = open.has(el.dataset.page);
		el.classList.toggle("page--left", el.dataset.page === "settings");
		el.classList.toggle("page--open", on);
		el.setAttribute("aria-hidden", String(!on));
	});
	pageBackdrop.classList.toggle("page-backdrop--visible", path !== "home" && path !== "editor");
	const profile = pages.find((el) => el.dataset.page === "profile");
	const useEl = profile.querySelector("[data-back-icon]");
	useEl.setAttribute("href", from === "home" ? "#i-x" : "#i-arrow-left");
	profile.querySelector("[data-back]").setAttribute("aria-label", from === "home" ? "Close" : "Back");

	if (path === "profile") renderProfile();
	if (path === "profile/name") {
		$("#name-input").value = state.name;
		setTimeout(() => $("#name-input").focus(), 500);
	}
	if (path === "profile/picture") renderPicturePage();
	if (path === "notifications") renderReminders();
	if (path === "display/theme") renderThemeOptions();
	if (path === "display/text-size") renderTextSizeOptions();
	if (path === "display") renderDatesToggle();
	if (path === "data") renderData();
	if (path !== "home" && path !== "editor") {
		const current = pages.find((el) => el.dataset.page === path);
		if (current && path !== "profile/name") setTimeout(() => current.focus({ preventScroll: true }), 500);
	} else {
		hideSheet(true);
	}
}

window.addEventListener("hashchange", render);
document.addEventListener("click", (e) => {
	const nav = e.target.closest("[data-nav]");
	if (nav) {
		go(nav.dataset.nav);
		return;
	}
	const back = e.target.closest("[data-back]");
	if (back) {
		if (history.length > 1) history.back();
		else go("home");
		return;
	}
	const themeOption = e.target.closest("[data-theme-option]");
	if (themeOption) {
		setTheme(themeOption.dataset.themeOption);
		return;
	}
	const textSizeOption = e.target.closest("[data-text-size-option]");
	if (textSizeOption) {
		setTextSize(textSizeOption.dataset.textSizeOption);
	}
});
pageBackdrop.addEventListener("click", () => {
	if (history.length > 1) history.back();
	else go("home");
});
$("#btn-menu").addEventListener("click", () => go("settings"));
$("#btn-avatar").addEventListener("click", () => go("profile", { from: "home" }));

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

function renderProfile() {
	const off = !state.googleLinked;
	const deleteRow = $("#row-delete-account");
	deleteRow.setAttribute("aria-disabled", String(off));
	deleteRow.title = off ? "Sign in with Google (Data > Google Drive backup) to use this" : "";
	$("#profile-login").textContent = off || state.needsSignIn ? "Log-in/Sign up" : "Log out";
}

$("#name-done").addEventListener("click", async () => {
	state.name = $("#name-input").value.trim();
	await db.setSetting("name", state.name);
	setAvatar();
	markDirty();
	history.back();
});
$("#name-input").addEventListener("keydown", (e) => {
	if (e.key === "Enter") $("#name-done").click();
});

// ---- Change Profile Picture --------------------------------------------------

const pictureFrameImg = $("#picture-frame-img");
const pictureFrameLetter = $("#picture-frame-letter");
let pendingAvatar = null; // null = no pending change; "" = pending removal; dataURL = pending new image

function renderPicturePage() {
	pendingAvatar = null;
	showPicturePreview(state.avatar);
}
function showPicturePreview(src) {
	const has = !!src;
	pictureFrameImg.hidden = !has;
	pictureFrameLetter.hidden = has;
	if (has) pictureFrameImg.src = src;
}

$("#picture-camera-btn").addEventListener("click", () => $("#picture-camera-input").click());
$("#picture-gallery-btn").addEventListener("click", () => $("#picture-gallery-input").click());

async function handlePictureFile(e) {
	const file = e.target.files[0];
	e.target.value = "";
	if (!file) return;
	pendingAvatar = await fileToDataURL(file);
	showPicturePreview(pendingAvatar);
}
$("#picture-camera-input").addEventListener("change", handlePictureFile);
$("#picture-gallery-input").addEventListener("change", handlePictureFile);

$("#picture-delete-btn").addEventListener("click", () => {
	pendingAvatar = "";
	showPicturePreview("");
});

$("#picture-save").addEventListener("click", async () => {
	if (pendingAvatar !== null) await setAvatarSource(pendingAvatar);
	history.back();
});

$("#logout-yes").addEventListener("click", async () => {
	await signOutGoogle();
	state.driveBackup = false;
	await db.setSetting("driveBackup", false);
	await setGoogleLinked(false);
	go("home");
	toast("Logged out. Your notes are still on this device.");
});

$("#delete-backup-first").addEventListener("click", () => exportData());

$("#delete-account").addEventListener("click", async () => {
	const btn = $("#delete-account");
	btn.disabled = true;
	try {
		if (isSignedIn()) {
			try {
				await drive.deleteBackups();
			} catch (_) {
				/* best effort */
			}
		}
		await signOutGoogle();
		await db.wipe();
		localStorage.clear();
		sessionStorage.clear();
		if (navigator.serviceWorker) {
			const reg = await navigator.serviceWorker.getRegistration();
			if (reg) {
				const keys = await caches.keys();
				await Promise.all(keys.map((k) => caches.delete(k)));
			}
		}
		location.replace(location.pathname);
	} catch (e) {
		btn.disabled = false;
		toast("Could not finish deleting. Try again.");
	}
});

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

const toggleRem = $("#toggle-reminders");
const remList = $("#reminders");
const addRemBtn = $("#add-reminder");

function isInstalled() {
	return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function renderReminders() {
	const r = rem.getReminders();
	toggleRem.setAttribute("aria-checked", String(r.enabled));
	addRemBtn.disabled = !r.enabled;
	$("#install-note").hidden = isInstalled();
	remList.innerHTML = "";
	if (!r.times.length) {
		remList.innerHTML = '<li class="reminders__empty">No reminders yet.</li>';
	}
	r.times.forEach((t) => {
		const d = rem.describe(t);
		const li = document.createElement("li");
		li.className = "reminder" + (r.enabled ? "" : " reminder--off");
		li.innerHTML = `
      <div class="reminder__text"><div class="reminder__label"></div><div class="reminder__time"></div></div>
      <button class="iconbtn reminder__edit" type="button" aria-label="Edit reminder" ${r.enabled ? "" : "disabled"}>
        <svg class="icon icon--16"><use href="#i-pencil"/></svg>
      </button>`;
		li.querySelector(".reminder__label").textContent = d.label;
		li.querySelector(".reminder__time").textContent = d.time;
		li.querySelector(".reminder__edit").addEventListener("click", () => {
			openPicker({
				hour: t.hour,
				minute: t.minute,
				onSave: async ({ hour, minute }) => {
					await rem.updateReminder(t.id, hour, minute);
					renderReminders();
				},
				onDelete: async () => {
					await rem.removeReminder(t.id);
					renderReminders();
				},
			});
		});
		remList.appendChild(li);
	});
}

toggleRem.addEventListener("click", async () => {
	const r = rem.getReminders();
	const want = !r.enabled;
	const ok = await rem.setEnabled(want);
	if (want && !ok) {
		const p = rem.permissionState();
		toast(
			p === "denied"
				? "Notifications are blocked for this site in your browser settings."
				: p === "unsupported"
					? "This browser cannot show notifications."
					: "Allow notifications to turn reminders on.",
		);
	}
	renderReminders();
});

addRemBtn.addEventListener("click", () => {
	openPicker({
		hour: 8,
		minute: 15,
		deleteLabel: "Cancel",
		onSave: async ({ hour, minute }) => {
			await rem.addReminder(hour, minute);
			renderReminders();
		},
	});
});

// ---------------------------------------------------------------------------
// Data: Drive backup, export, import
// ---------------------------------------------------------------------------

const toggleDrive = $("#toggle-drive");
const driveStatus = $("#drive-status");
const importFile = $("#import-file");
const toggleBiometric = $("#toggle-biometric");
const bioNote = $("#biometric-note");
let importCancelled = false;

function payload() {
	return {
		app: EXPORT_SIGNATURE,
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		name: state.name,
		notes: state.notes,
		deleted: state.deleted,
	};
}

function renderData() {
	toggleDrive.setAttribute("aria-checked", String(state.driveBackup));
	const del = $("#row-delete-backup");
	del.setAttribute("aria-disabled", String(!state.googleLinked));
	del.title = state.googleLinked ? "" : "Turn on Google Drive backup first to sign in";
	driveStatus.hidden = !state.driveBackup;
	driveStatus.textContent = state.needsSignIn
		? "Google needs you to sign in again. Go to Profile and tap Log-in/Sign up."
		: state.pendingBackup
		? "Some changes are waiting to back up. They will go up when you are back online."
		: "Syncing with a hidden folder in your Google Drive after every save. Pull down on your notes to get changes from your other devices.";

	toggleBiometric.setAttribute("aria-checked", String(state.biometricEnabled));
	toggleBiometric.disabled = !state.bioSupported;
	bioNote.hidden = state.bioSupported;
}

// Merge notes by id; the newer updatedAt wins.
async function mergeNotes(incoming, onProgress) {
	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const toPut = [];
	incoming.forEach((n) => {
		const cur = byId.get(n.id);
		if (!cur || (n.updatedAt || "") > (cur.updatedAt || "")) {
			byId.set(n.id, n);
			toPut.push(n);
		}
	});
	const CHUNK = 25;
	for (let i = 0; i < toPut.length; i += CHUNK) {
		if (importCancelled) break;
		await db.putNotes(toPut.slice(i, i + CHUNK));
		onProgress && onProgress(Math.min(1, (i + CHUNK) / Math.max(1, toPut.length)));
		await new Promise((r) => setTimeout(r, 40)); // let the bar breathe
	}
	state.notes = await db.allNotes();
	// An explicit import brings notes back even if this device deleted them
	// earlier; drop their tombstones so the next sync does not delete them again.
	const revived = toPut.filter((n) => state.deleted[n.id]);
	if (revived.length) {
		state.deleted = { ...state.deleted };
		revived.forEach((n) => delete state.deleted[n.id]);
		await db.setSetting("deleted", state.deleted);
	}
	return toPut.length;
}

// Two-way merge with the Drive copy, per note: the most recent change wins,
// whether that is an edit (updatedAt) or a delete (tombstone time).
// Returns how many notes changed here and whether Drive is missing anything
// this device has (so the caller knows to upload).
async function mergeRemote(remote) {
	const deleted = { ...state.deleted };
	for (const [id, at] of Object.entries(remote.deleted)) {
		if (at > (deleted[id] || "")) deleted[id] = at;
	}
	const isDead = (n) => !!deleted[n.id] && deleted[n.id] >= (n.updatedAt || "");

	const byId = new Map(state.notes.map((n) => [n.id, n]));
	const remoteById = new Map(remote.notes.map((n) => [n.id, n]));
	const toPut = [];
	const toDelete = [];
	remote.notes.forEach((n) => {
		if (isDead(n)) return;
		const cur = byId.get(n.id);
		if (!cur || (n.updatedAt || "") > (cur.updatedAt || "")) {
			byId.set(n.id, n);
			toPut.push(n);
		}
	});
	for (const n of byId.values()) {
		if (isDead(n)) {
			byId.delete(n.id);
			toDelete.push(n.id);
		}
	}

	let remoteStale = Object.keys(deleted).some((id) => deleted[id] !== remote.deleted[id]);
	if (!remoteStale) {
		for (const n of byId.values()) {
			const r = remoteById.get(n.id);
			if (!r || (n.updatedAt || "") > (r.updatedAt || "")) {
				remoteStale = true;
				break;
			}
		}
	}

	// Update memory first, in one step, so a save that lands while IndexedDB
	// is still writing is not overwritten by this merge.
	state.notes = [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	state.deleted = deleted;
	if (toPut.length) await db.putNotes(toPut);
	for (const id of toDelete) await db.deleteNote(id);
	await db.setSetting("deleted", deleted);
	return { changed: toPut.length + toDelete.length, remoteStale };
}

function validNote(n) {
	return n && typeof n.id === "string" && typeof n.body === "string" && typeof n.createdAt === "string";
}

function normalizeNotes(arr) {
	return arr.filter(validNote).map((n) => ({
		id: n.id,
		title: typeof n.title === "string" ? n.title : "",
		body: n.body,
		createdAt: n.createdAt,
		updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : n.createdAt,
		dayKey: typeof n.dayKey === "string" ? n.dayKey : dayKey(new Date(n.createdAt)),
	}));
}

function parseBackup(text) {
	let data;
	try {
		data = typeof text === "string" ? JSON.parse(text) : text;
	} catch (_) {
		return null;
	}
	if (!data || data.app !== EXPORT_SIGNATURE || !Array.isArray(data.notes)) return null;
	const deleted = {};
	if (data.deleted && typeof data.deleted === "object") {
		for (const [id, at] of Object.entries(data.deleted)) if (typeof at === "string") deleted[id] = at;
	}
	return { name: typeof data.name === "string" ? data.name : "", notes: normalizeNotes(data.notes), deleted };
}

// ---- Drive sign-in --------------------------------------------------------
//
// The app has no separate account system: "signed in" means linked to
// Google with Drive backup on. This flow is shared by the Data page's
// backup toggle and the Profile page's "Log-in/Sign up" button.
//
// Sign-in is a full-page trip to Google and back, so anything unsaved is
// kept first: an open note is saved, and the unsent draft is parked in
// sessionStorage and put back when the page returns.

const DRAFT_KEY = "sy:draft-before-sign-in";

async function signInWithGoogle() {
	// Already signed in on this device (e.g. backup switched off and on
	// again): no need to leave the page.
	if (state.googleLinked && !state.needsSignIn && isSignedIn()) return connectDrive();
	try {
		if (editor.classList.contains("editor--open")) {
			if (!state.editing) state.draft = { title: editorTitle.value, body: editorBody.getMarkdown() };
			await saveNote();
		}
		if (state.draft.title.trim() || state.draft.body.trim()) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state.draft));
		await startGoogleSignIn(); // the page leaves for Google here
	} catch (e) {
		toast(e.message || "Could not open Google sign-in");
	}
	return false;
}

function restoreDraft() {
	try {
		const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
		sessionStorage.removeItem(DRAFT_KEY);
		if (saved && !state.draft.title && !state.draft.body) state.draft = { title: saved.title || "", body: saved.body || "" };
	} catch (_) {
		/* nothing to restore */
	}
}

/** Runs on page load. Returns true when this load is the way back from
 *  Google's sign-in (finished or not), false otherwise. */
async function resumeGoogleSignIn() {
	let back;
	try {
		back = await finishGoogleSignIn();
	} catch (e) {
		toast(e.message || "Google sign-in did not finish. Please try again.");
		return true;
	}
	if (!back) return false;
	await connectDrive();
	renderProfile();
	renderData();
	return true;
}

/** After sign-in: link the account, load the profile picture, merge with the
 *  Drive copy and switch backup on. */
async function connectDrive() {
	try {
		await setGoogleLinked(true);
		try {
			const prof = await drive.fetchProfile();
			if (prof) {
				if (!state.name && prof.given_name) {
					state.name = prof.given_name;
					await db.setSetting("name", state.name);
				}
				if (prof.picture) await setAvatarSource(await drive.fetchAvatar(prof.picture));
			}
		} catch (_) {
			/* profile is optional */
		}
		const remote = await pullRemote();
		if (remote) {
			const { changed } = await mergeRemote(remote);
			if (!state.name && remote.name) {
				state.name = remote.name;
				await db.setSetting("name", state.name);
				setAvatar();
			}
			if (changed) {
				renderThread();
				toast(`Restored ${changed} note${changed === 1 ? "" : "s"} from Google Drive`);
			}
		}
		state.driveBackup = true;
		await db.setSetting("driveBackup", true);
		await drive.uploadBackup(payload());
		state.pendingBackup = false;
		await db.setSetting("pendingBackup", false);
		toast("Backed up to Google Drive");
		return true;
	} catch (e) {
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		toast(e.message || "Could not connect to Google Drive");
		return false;
	}
}

toggleDrive.addEventListener("click", async () => {
	if (state.driveBackup) {
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		renderData();
		return;
	}
	toggleDrive.disabled = true;
	await signInWithGoogle();
	toggleDrive.disabled = false;
	renderData();
});

const profileLogin = $("#profile-login");
profileLogin.addEventListener("click", async () => {
	if (state.googleLinked && !state.needsSignIn) {
		go("profile/logout");
		return;
	}
	profileLogin.disabled = true;
	await signInWithGoogle();
	profileLogin.disabled = false;
	renderProfile();
	renderData();
});

// ---- Biometric toggle --------------------------------------------------------

toggleBiometric.addEventListener("click", async () => {
	if (state.biometricEnabled) {
		await bio.disable();
		state.biometricEnabled = false;
		renderData();
		toast("Biometric credentials turned off.");
		return;
	}
	toggleBiometric.disabled = true;
	try {
		await bio.enable();
		state.biometricEnabled = true;
		toast("Biometric credentials turned on.");
	} catch (e) {
		toast(e.name === "NotAllowedError" ? "Biometric setup was cancelled." : "Could not set up biometric credentials.");
	}
	renderData();
});

// ---- Delete backup ----------------------------------------------------------

$("#row-delete-backup").addEventListener("click", () => {
	showSheet({
		tone: "danger",
		title: "Delete Backup",
		text: "This permanently deletes the hidden Sincerely Yours backup files from Google Drive.",
		actions: [
			{
				label: "Yes, delete backup",
				style: "ghost",
				onClick: async () => {
					try {
						const n = await drive.deleteBackups();
						state.driveBackup = false;
						await db.setSetting("driveBackup", false);
						renderData();
						toast(n ? "Backup deleted. Automatic backup is now off." : "There was no backup to delete.");
					} catch (e) {
						if (isNeedsSignIn(e)) {
							showSignInNeeded();
							toast("Sign in with Google again (Profile > Log-in/Sign up) to delete the backup.");
						} else toast(e.message || "Could not reach Google Drive");
					}
				},
			},
			{ label: "Cancel", style: "white" },
		],
	});
});

// ---- Export -------------------------------------------------------------------

function exportData() {
	const blob = new Blob([JSON.stringify(payload(), null, 2)], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `sincerely-yours-${dayKey(new Date())}.json`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
	showSheet({
		title: "Downloaded!",
		text: "Wait for a few seconds to finish download your data. You can close this popup.",
		actions: [{ label: "Close", style: "dark" }],
	});
}
$("#row-download").addEventListener("click", exportData);

// ---- Import -------------------------------------------------------------------

function importFailed() {
	showSheet({
		tone: "danger",
		title: "Import Failed",
		text: "The data you’re trying to import doesn’t belong here. Please try another file.",
		actions: [
			{ label: "Cancel", style: "ghost" },
			{ label: "Try another file", style: "white", onClick: () => importFile.click() },
		],
	});
}

$("#row-import").addEventListener("click", () => {
	importFile.value = "";
	importFile.click();
});

importFile.addEventListener("change", async () => {
	const file = importFile.files && importFile.files[0];
	if (!file) return;
	importCancelled = false;
	const ui = showSheet({
		title: "Import data",
		text: "Wait for a few seconds to finish importing your data. Do not close this popup when the import is still on progress.",
		progress: true,
		dismissible: false,
		actions: [
			{
				label: "Cancel",
				style: "dark",
				onClick: () => {
					importCancelled = true;
				},
			},
		],
	});
	let text;
	try {
		text = await file.text();
	} catch (_) {
		hideSheet();
		importFailed();
		return;
	}
	ui.setProgress(0.1);
	const data = parseBackup(text);
	if (!data) {
		hideSheet();
		importFailed();
		return;
	}
	const added = await mergeNotes(data.notes, (p) => ui.setProgress(0.1 + p * 0.9));
	if (!state.name && data.name) {
		state.name = data.name;
		await db.setSetting("name", state.name);
		setAvatar();
	}
	hideSheet();
	renderThread();
	markDirty();
	toast(importCancelled ? "Import stopped" : `Imported ${added} note${added === 1 ? "" : "s"}`);
});

// ---------------------------------------------------------------------------
// Display: theme + text size
// ---------------------------------------------------------------------------

const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
const metaThemeColors = $$('meta[name="theme-color"]');

function resolvedTheme() {
	return state.theme === "system" ? (prefersDark.matches ? "dark" : "light") : state.theme;
}

function applyTheme() {
	const resolved = resolvedTheme();
	document.documentElement.dataset.theme = resolved;
	const color = resolved === "dark" ? "#17130f" : "#fff0d0";
	metaThemeColors.forEach((el) => el.setAttribute("content", color));
}

// Only matters while the setting is "system" — light/dark stay put either way.
prefersDark.addEventListener("change", () => {
	if (state.theme === "system") applyTheme();
});

async function setTheme(value) {
	state.theme = value;
	await db.setSetting("theme", value);
	applyTheme();
	renderThemeOptions();
}

function renderThemeOptions() {
	$$("#theme-options [data-theme-option]").forEach((el) => {
		el.setAttribute("aria-checked", String(el.dataset.themeOption === state.theme));
	});
}

// Text sizes used to be named "small" (0.875x) / "medium" (1x) / "large"
// (1.125x); 1x is now the smallest, so map old saved values onto the new scale.
const TEXT_SIZES = ["1", "1.2", "1.3", "1.4", "1.5"];
const LEGACY_TEXT_SIZES = { small: "1", medium: "1", large: "1.2" };
function normalizeTextSize(value) {
	if (TEXT_SIZES.includes(value)) return value;
	return LEGACY_TEXT_SIZES[value] || "1";
}

function applyTextSize() {
	document.documentElement.dataset.textSize = state.textSize;
}

const toggleDates = $("#toggle-dates");
function renderDatesToggle() {
	toggleDates.setAttribute("aria-checked", String(state.showDates));
}
toggleDates.addEventListener("click", async () => {
	state.showDates = !state.showDates;
	renderDatesToggle();
	await db.setSetting("showDates", state.showDates);
	renderThread({ keepScroll: true });
});

async function setTextSize(value) {
	state.textSize = value;
	await db.setSetting("textSize", value);
	applyTextSize();
	renderTextSizeOptions();
}

function renderTextSizeOptions() {
	$$("#text-size-options [data-text-size-option]").forEach((el) => {
		el.setAttribute("aria-checked", String(el.dataset.textSizeOption === state.textSize));
	});
}

// ---------------------------------------------------------------------------
// Sync to Drive on every save (when online); queue when offline
// ---------------------------------------------------------------------------

// Each sync pulls the Drive copy, merges it (latest change per note wins) and
// pushes the result back if Drive is behind. That way two devices saving to
// the same backup never overwrite each other's notes.

let syncTimer = 0;
let dirtyGen = 0; // bumps on every local change, so a sync only clears "pending" for what it uploaded
let syncRun = null;
let syncAgain = false;

/** Queue local changes for Drive. Saves, deletes, date changes and
 *  checkbox ticks sync right away ({ now: true }); a change that lands
 *  mid-sync just makes that sync run once more. */
async function markDirty({ now = false } = {}) {
	dirtyGen++;
	state.pendingBackup = true;
	await db.setSetting("pendingBackup", true);
	clearTimeout(syncTimer);
	syncTimer = setTimeout(sync, now ? 0 : 1200);
}

/** Download and parse the Drive copy, or null if there is none yet. */
async function pullRemote() {
	const existing = await drive.findBackup();
	if (!existing) return null;
	return parseBackup(await drive.downloadBackup(existing.id));
}

/** Resolves to { ok, changed }. Runs one at a time; a call that arrives
 *  mid-sync waits for it and then runs once more. */
function sync() {
	if (syncRun) {
		syncAgain = true;
		return syncRun;
	}
	syncRun = (async () => {
		let result;
		do {
			syncAgain = false;
			result = await syncOnce();
		} while (syncAgain);
		return result;
	})().finally(() => {
		syncRun = null;
	});
	return syncRun;
}

async function syncOnce() {
	if (!state.driveBackup || !navigator.onLine) {
		renderData();
		return { ok: false, changed: 0 };
	}
	let changed = 0;
	try {
		// This runs unattended and never shows Google's UI: tokens renew
		// quietly through /api/google-token. If that is no longer possible it
		// throws "needs_sign_in" and local changes stay queued until sign-in.
		const remote = await pullRemote();
		let remoteStale = true;
		if (remote) ({ changed, remoteStale } = await mergeRemote(remote));
		if (changed) renderThread({ keepScroll: true });
		if (remoteStale || state.pendingBackup) {
			const gen = dirtyGen;
			await drive.uploadBackup(payload());
			if (gen === dirtyGen) {
				state.pendingBackup = false;
				await db.setSetting("pendingBackup", false);
			}
		}
		renderData();
		return { ok: true, changed };
	} catch (e) {
		// Stay pending; we'll try again when back online, on the next save or pull.
		if (isNeedsSignIn(e)) showSignInNeeded();
		renderData();
		return { ok: false, changed };
	}
}
window.addEventListener("online", sync);

function isNeedsSignIn(e) {
	return !!e && e.message === "needs_sign_in";
}
// Google can no longer renew access quietly (revoked, or signed in with the
// old 1-hour flow): bring back the sign-in button. Only shown in this case.
function showSignInNeeded() {
	if (!state.googleLinked || state.needsSignIn) return;
	state.needsSignIn = true;
	renderProfile();
}
// Coming back to the app (switching tabs, reopening the PWA) picks up changes
// made on other devices.
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState === "visible" && isSignedIn()) sync();
});

// ---- Pull to sync -----------------------------------------------------------
//
// Drag the thread down while it is at the top. Past the threshold, letting go
// syncs with Google Drive; the star spins until it is done.

const pull = { startY: 0, startX: 0, dist: 0, active: false, busy: false };
const PULL_MAX = 110;
const PULL_TRIGGER = 70;
const PULL_HOLD = 56; // where the star rests while syncing

function setPull(px) {
	home.style.setProperty("--pull", px + "px");
	home.style.setProperty("--pull-p", String(Math.min(1, px / PULL_TRIGGER)));
}

function releasePull(to) {
	home.classList.add("home--pull-release");
	setPull(to);
	if (!to) setTimeout(() => home.classList.remove("home--pull-release"), 550);
}

thread.addEventListener(
	"touchstart",
	(e) => {
		if (pull.busy || e.touches.length !== 1 || thread.scrollTop > 0 || editor.classList.contains("editor--open")) return;
		pull.startY = e.touches[0].clientY;
		pull.startX = e.touches[0].clientX;
		pull.dist = 0;
		pull.active = true;
	},
	{ passive: true },
);

thread.addEventListener(
	"touchmove",
	(e) => {
		if (!pull.active) return;
		const dy = e.touches[0].clientY - pull.startY;
		const dx = e.touches[0].clientX - pull.startX;
		if (dy <= 0 || thread.scrollTop > 0 || (pull.dist === 0 && Math.abs(dx) > dy)) {
			if (pull.dist) setPull(0);
			pull.active = pull.dist > 0;
			pull.dist = 0;
			return;
		}
		if (e.cancelable) e.preventDefault(); // keep the page itself from bouncing
		cancelPress();
		home.classList.remove("home--pull-release");
		// Rubber-band: the further you pull, the slower it follows.
		pull.dist = PULL_MAX * (1 - Math.exp(-dy / (PULL_MAX * 1.6)));
		setPull(pull.dist);
	},
	{ passive: false },
);

async function endPull() {
	if (!pull.active) return;
	pull.active = false;
	const fired = pull.dist >= PULL_TRIGGER * 0.92;
	pull.dist = 0;
	if (!fired) {
		releasePull(0);
		return;
	}
	if (!state.driveBackup) {
		releasePull(0);
		toast("Turn on Google Drive backup (Settings > Data) to sync");
		return;
	}
	if (!navigator.onLine) {
		releasePull(0);
		toast("You are offline. Your notes will sync when you are back online.");
		return;
	}
	await refreshFromDrive();
}

/** Syncs with Drive while the pull-to-sync star spins. Used by the pull
 *  gesture and on every fresh app open ({ onOpen: true }), which stays quiet
 *  unless something actually changed or needs the user's attention. */
async function refreshFromDrive({ onOpen = false } = {}) {
	if (pull.busy) return;
	pull.busy = true;
	releasePull(PULL_HOLD);
	home.classList.add("home--syncing");
	const started = Date.now();
	const { ok, changed } = await sync();
	// Let the spin read as a spin even when the sync is instant.
	await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - started))));
	home.classList.remove("home--syncing");
	releasePull(0);
	pull.busy = false;
	if (!ok && state.needsSignIn) toast("Sign in with Google again (Profile > Log-in/Sign up) to keep syncing.");
	else if (!ok && !onOpen) toast("Could not reach Google Drive. Check your connection and try again.");
	else if (changed) toast(`Synced ${changed} note${changed === 1 ? "" : "s"}`);
	else if (!onOpen) toast("Up to date");
}
thread.addEventListener("touchend", endPull);
thread.addEventListener("touchcancel", endPull);

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

let searchTimer = 0;
function syncSearchState() {
	searchWrap.classList.toggle("search--filled", !!searchInput.value);
}
searchInput.addEventListener("input", () => {
	syncSearchState();
	clearTimeout(searchTimer);
	searchTimer = setTimeout(() => {
		state.query = searchInput.value;
		renderThread();
	}, 120);
});
searchInput.addEventListener("keydown", (e) => {
	if (e.key === "Enter") searchInput.blur();
});
searchClear.addEventListener("click", () => {
	searchInput.value = "";
	state.query = "";
	syncSearchState();
	renderThread();
	searchInput.blur();
});

// ---------------------------------------------------------------------------
// Biometric lock wall
// ---------------------------------------------------------------------------

const lockWall = $("#lock-wall");
const lockUnlock = $("#lock-unlock");
const BIO_UNLOCKED_KEY = "bioUnlocked";

lockUnlock.addEventListener("click", async () => {
	lockUnlock.disabled = true;
	try {
		await bio.verify();
		lockWall.hidden = true;
		sessionStorage.setItem(BIO_UNLOCKED_KEY, "1");
	} catch (_) {
		toast("Authentication failed. Try again.");
	}
	lockUnlock.disabled = false;
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
	await loadState();
	// Linked before, but no refresh token on this device (e.g. signed in with
	// the old 1-hour flow): getAccessToken() would throw needs_sign_in.
	state.needsSignIn = state.googleLinked && !hasRefreshToken();
	restoreDraft(); // a draft parked before the trip to Google's sign-in
	setAvatar();
	refreshCollapsedHint();
	renderProfile();
	renderThread();
	render();
	rem.startClock();
	// Coming back from Google's sign-in syncs as part of connecting; any
	// other fresh open refreshes from Drive (with the pull-to-sync spinner)
	// to pick up what was saved on other devices.
	resumeGoogleSignIn().then((wasSignIn) => {
		if (wasSignIn) return;
		if (state.driveBackup && navigator.onLine) refreshFromDrive({ onOpen: true });
		else sync();
	});
	registerSW({ immediate: true });
	const alreadyUnlocked = sessionStorage.getItem(BIO_UNLOCKED_KEY) === "1";
	if (state.biometricEnabled && state.bioSupported && !alreadyUnlocked) lockWall.hidden = false;
}

boot();
