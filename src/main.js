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
import * as rem from "./reminders.js";
import { EXPORT_SIGNATURE, EXPORT_VERSION } from "./config.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
	notes: [], // newest first
	query: "",
	name: "",
	driveBackup: false,
	pendingBackup: false,
	googleLinked: false, // true after a successful Google sign-in until log out / delete
	avatar: "", // Google profile picture (data URL) once signed in; empty shows the &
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
	state.name = await db.getSetting("name", "");
	state.driveBackup = await db.getSetting("driveBackup", false);
	state.pendingBackup = await db.getSetting("pendingBackup", false);
	state.googleLinked = await db.getSetting("googleLinked", false);
	state.avatar = await db.getSetting("avatar", "");
	await rem.loadReminders();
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
	await db.setSetting("googleLinked", on);
	if (!on) await setAvatarSource("");
	renderProfile();
	renderData();
}

// ---------------------------------------------------------------------------
// Home thread
// ---------------------------------------------------------------------------

function noteText(n) {
	return n.title ? `${n.title}\n\n${n.body}` : n.body;
}

function matches(n, q) {
	if (!q) return true;
	const hay = `${n.title || ""}\n${n.body}\n${dayLabel(n.dayKey)}`.toLowerCase();
	return hay.includes(q);
}

function star(cls, w, h) {
	return `<img class="${cls}" src="/assets/star.svg" alt="" width="${w}" height="${h}">`;
}

function cardHTML(n) {
	const title = n.title ? `<h3 class="card__title"></h3>` : "";
	return `<article class="card" data-id="${n.id}" tabindex="0">${title}<p class="card__body"></p></article>`;
}

function fillCard(el, n) {
	const t = el.querySelector(".card__title");
	if (t) t.textContent = n.title;
	el.querySelector(".card__body").textContent = n.body;
}

function renderThread({ keepScroll = false } = {}) {
	const q = state.query.trim().toLowerCase();
	const prevTop = thread.scrollTop;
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

	// Group by day, newest day first; inside a day, newest note first.
	const days = new Map();
	visible.forEach((n) => {
		if (!days.has(n.dayKey)) days.set(n.dayKey, []);
		days.get(n.dayKey).push(n);
	});

	const frag = document.createDocumentFragment();
	for (const [key, notes] of days) {
		const day = document.createElement("section");
		day.className = "day";
		day.innerHTML = `<div class="day__head"><span class="day__label"></span><span class="day__line"></span></div>`;
		day.querySelector(".day__label").textContent = dayLabel(key);
		notes.forEach((n) => {
			const wrap = document.createElement("div");
			wrap.innerHTML = cardHTML(n);
			const card = wrap.firstElementChild;
			fillCard(card, n);
			day.appendChild(card);
		});
		frag.appendChild(day);
	}
	const end = document.createElement("div");
	end.className = "end-mark";
	end.innerHTML = `${star("end-mark__star", 79, 77)}<p>Nothing is here anymore!</p>`;
	frag.appendChild(end);
	threadInner.appendChild(frag);

	thread.scrollTop = keepScroll ? prevTop : 0;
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
		if (liftCard.scrollHeight > liftCard.clientHeight + 2) liftCard.classList.add("card--clipped");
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
	const card = e.target.closest(".card");
	if (!card) return;
	e.preventDefault();
	const note = state.notes.find((n) => n.id === card.dataset.id);
	if (note) openLift(note, card);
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
				const updated = { ...note, createdAt: when.toISOString(), dayKey: dayKey(when) };
				await db.putNote(updated);
				state.notes = state.notes.map((n) => (n.id === updated.id ? updated : n));
				state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
				renderThread();
				markDirty();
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
		if (navigator.share) {
			try {
				await navigator.share(data);
			} catch (_) {
				/* user closed the share sheet */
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
					renderThread({ keepScroll: true });
					markDirty();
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
const editorBody = $("#editor-body");
const editorSave = $("#editor-save");
const editorShuffle = $("#editor-shuffle");
const editorClose = $("#editor-close");

function autosize(el) {
	el.style.height = "auto";
	el.style.height = el.scrollHeight + "px";
}

function refreshSave() {
	editorSave.disabled = !editorBody.value.trim();
	editorBody.placeholder = editorTitle.value.trim() ? "Start typing your answer here..." : "Start typing here...";
	editorShuffle.hidden = !!(editorTitle.value.trim() || editorBody.value.trim());
}

function refreshCollapsedHint() {
	const d = state.draft.body.trim() || state.draft.title.trim();
	editorHint.textContent = d ? d.split("\n")[0].slice(0, 80) : "Start typing here...";
}

let editingWhen = new Date();

function openEditor(note = null) {
	state.editing = note;
	editingWhen = note ? new Date(note.createdAt) : new Date();
	editorDate.textContent = dayLabel(editingWhen);
	editorTitle.value = note ? note.title || "" : state.draft.title;
	editorBody.value = note ? note.body : state.draft.body;
	autosize(editorTitle);
	refreshSave();
	app.classList.remove("app--scrolled");
	editor.classList.add("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "true");
	setTimeout(() => editorBody.focus({ preventScroll: true }), 380);
}

function closeEditor() {
	if (!state.editing) {
		state.draft = { title: editorTitle.value, body: editorBody.value };
		refreshCollapsedHint();
	}
	state.editing = null;
	editorBody.blur();
	editor.classList.remove("editor--open");
	editorOpenBtn.setAttribute("aria-expanded", "false");
}

async function saveNote() {
	const body = editorBody.value.trim();
	if (!body) return;
	const title = editorTitle.value.trim();
	const now = new Date();
	const when = editingWhen;
	let note;
	if (state.editing) {
		note = { ...state.editing, title, body, createdAt: when.toISOString(), dayKey: dayKey(when), updatedAt: now.toISOString() };
		state.notes = state.notes.map((n) => (n.id === note.id ? note : n));
	} else {
		note = { id: uid(), title, body, createdAt: when.toISOString(), updatedAt: now.toISOString(), dayKey: dayKey(when) };
		state.notes.unshift(note);
		state.draft = { title: "", body: "" };
		refreshCollapsedHint();
	}
	state.notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
	await db.putNote(note);
	state.editing = null;
	editorTitle.value = "";
	editorBody.value = "";
	closeEditor();
	renderThread();
	markDirty();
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
		},
	});
});
editorTitle.addEventListener("input", () => {
	autosize(editorTitle);
	refreshSave();
});
editorBody.addEventListener("input", refreshSave);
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
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && editor.classList.contains("editor--open")) closeEditor();
	if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && editor.classList.contains("editor--open")) saveNote();
});

// ---------------------------------------------------------------------------
// Router (hash based so the back button works)
// ---------------------------------------------------------------------------

const pages = $$(".page");
const PARENT = {
	profile: "settings",
	notifications: "settings",
	data: "settings",
	privacy: "settings",
	about: "settings",
	"profile/name": "profile",
	"profile/logout": "profile",
	"profile/delete": "profile",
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
	const open = new Set();
	let p = path;
	while (p && p !== "home") {
		open.add(p);
		if (from === "home" && p === "profile") break;
		p = PARENT[p];
	}
	// The root settings page slides in from the left because it is opened from the hamburger.
	// Nested settings pages and profile screens should slide in from the right, and closing
	// pages keep their side.
	const fromLeft = path === "settings";
	pages.forEach((el) => {
		const on = open.has(el.dataset.page);
		if (on) el.classList.toggle("page--left", fromLeft);
		el.classList.toggle("page--open", on);
		el.setAttribute("aria-hidden", String(!on));
	});
	const profile = pages.find((el) => el.dataset.page === "profile");
	const useEl = profile.querySelector("[data-back-icon]");
	useEl.setAttribute("href", from === "home" ? "#i-x" : "#i-arrow-left");
	profile.querySelector("[data-back]").setAttribute("aria-label", from === "home" ? "Close" : "Back");

	if (path === "profile") renderProfile();
	if (path === "profile/name") {
		$("#name-input").value = state.name;
		setTimeout(() => $("#name-input").focus(), 500);
	}
	if (path === "notifications") renderReminders();
	if (path === "data") renderData();
	if (path !== "home") {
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
	}
});
$("#btn-menu").addEventListener("click", () => go("settings"));
$("#btn-avatar").addEventListener("click", () => go("profile", { from: "home" }));

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

function renderProfile() {
	const off = !state.googleLinked;
	["#row-logout", "#row-delete-account"].forEach((sel) => {
		const el = $(sel);
		el.setAttribute("aria-disabled", String(off));
		el.title = off ? "Sign in with Google (Data > Google Drive backup) to use this" : "";
	});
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

$("#logout-yes").addEventListener("click", async () => {
	await drive.signOut();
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
		if (drive.hasLiveToken()) {
			try {
				await drive.deleteBackups();
			} catch (_) {
				/* best effort */
			}
		}
		await drive.signOut();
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
let importCancelled = false;

function payload() {
	return {
		app: EXPORT_SIGNATURE,
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		name: state.name,
		notes: state.notes,
	};
}

function renderData() {
	toggleDrive.setAttribute("aria-checked", String(state.driveBackup));
	const del = $("#row-delete-backup");
	del.setAttribute("aria-disabled", String(!state.googleLinked));
	del.title = state.googleLinked ? "" : "Turn on Google Drive backup first to sign in";
	driveStatus.hidden = !state.driveBackup;
	driveStatus.textContent = state.pendingBackup
		? "Some changes are waiting to back up. They will go up when you are back online."
		: "Backing up to a hidden folder in your Google Drive after every save.";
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
	return toPut.length;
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
	return { name: typeof data.name === "string" ? data.name : "", notes: normalizeNotes(data.notes) };
}

// ---- Drive toggle -------------------------------------------------------------

toggleDrive.addEventListener("click", async () => {
	if (state.driveBackup) {
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		renderData();
		return;
	}
	toggleDrive.disabled = true;
	try {
		await drive.getToken();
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
		const existing = await drive.findBackup();
		if (existing) {
			const remote = parseBackup(await drive.downloadBackup(existing.id));
			if (remote && remote.notes.length) {
				const added = await mergeNotes(remote.notes);
				if (!state.name && remote.name) {
					state.name = remote.name;
					await db.setSetting("name", state.name);
					setAvatar();
				}
				if (added) {
					renderThread();
					toast(`Restored ${added} note${added === 1 ? "" : "s"} from Google Drive`);
				}
			}
		}
		state.driveBackup = true;
		await db.setSetting("driveBackup", true);
		await drive.uploadBackup(payload());
		state.pendingBackup = false;
		await db.setSetting("pendingBackup", false);
		toast("Backed up to Google Drive");
	} catch (e) {
		state.driveBackup = false;
		await db.setSetting("driveBackup", false);
		toast(e.message || "Could not connect to Google Drive");
	}
	toggleDrive.disabled = false;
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
						toast(e.message || "Could not reach Google Drive");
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
// Sync to Drive on every save (when online); queue when offline
// ---------------------------------------------------------------------------

let syncTimer = 0;
async function markDirty() {
	state.pendingBackup = true;
	await db.setSetting("pendingBackup", true);
	clearTimeout(syncTimer);
	syncTimer = setTimeout(sync, 1200);
}

async function sync() {
	if (!state.driveBackup || !state.pendingBackup || !navigator.onLine) {
		renderData();
		return;
	}
	try {
		await drive.uploadBackup(payload());
		state.pendingBackup = false;
		await db.setSetting("pendingBackup", false);
	} catch (e) {
		// Stay pending; we'll try again when back online or on next save.
	}
	renderData();
}
window.addEventListener("online", sync);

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
// Boot
// ---------------------------------------------------------------------------

async function boot() {
	await loadState();
	setAvatar();
	refreshCollapsedHint();
	renderProfile();
	renderThread();
	render();
	rem.startClock();
	if (state.pendingBackup) sync();
	registerSW({ immediate: true });
}

boot();
