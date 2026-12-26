// 24-hour share links: the "Share for 24 hours" sheets on a card, and the
// "Shared by you" list in Settings (Security & Data). The network part
// (services/share.js) is loaded the first time it's needed, so opening the
// app doesn't pay for it.
import { report } from "../models/problems.js";
import { changedSince, faceRev, SHARE_LIMIT, SHARE_TEXT_MAX, shareProblem, shareText, timeLeft } from "../models/share.js";
import { state } from "../models/state.js";
import { isSignedIn } from "../services/google/auth.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { signInWithGoogle } from "./account.js";

const loadService = () => import("../services/share.js");

// Cards this device has shared, so deleting one can stop its link without
// asking the server about every delete.
const SHARED_KEY = "sy:shared-ids";

function sharedIds() {
	try {
		return new Set(JSON.parse(localStorage.getItem(SHARED_KEY) || "[]"));
	} catch (_) {
		return new Set();
	}
}

function rememberShared(id) {
	try {
		localStorage.setItem(SHARED_KEY, JSON.stringify([...sharedIds().add(id)].slice(-200)));
	} catch (_) {
		/* a full or blocked store: the link still ends by itself in 24 hours */
	}
}

function el(tag, cls, text) {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
}

const signedIn = () => state.googleLinked && !state.needsSignIn && isSignedIn();

// ---- what to say when something goes wrong ----------------------------------

const PROBLEM = {
	limit: `You're sharing ${SHARE_LIMIT} cards. Stop one, or wait for one to end, to share another.`,
	offline: "You're offline. Sharing needs internet.",
	needs_sign_in: "Please sign in again to share.",
	slow_down: "Too many shares just now. Try again in a few minutes.",
	gone: "That share has ended.",
};

function problem(e, fallback = "Couldn't make the link. Nothing was shared. Try again.") {
	const why = PROBLEM[e && e.code] || "";
	report("A share link did not work", e, { level: "warn", part: "Sharing", why });
	toast(why || fallback);
}

// ---- the countdown on a sheet ------------------------------------------------

let ticking = 0;

function stopTick() {
	clearInterval(ticking);
	ticking = 0;
}

function startTick(fn) {
	stopTick();
	fn();
	ticking = setInterval(fn, 1000);
}

document.addEventListener("sheet:closed", stopTick);

/** A line that counts down to `expiresAt`, in the words of `say(timeLeft)`. */
function countdown(expiresAt, say) {
	const p = el("p", "share__left");
	startTick(() => {
		const t = timeLeft(expiresAt);
		p.textContent = t.over ? "This link has gone private." : say(t);
	});
	return p;
}

// ---- sheets ------------------------------------------------------------------

function askSignIn() {
	showSheet({
		title: "Sign in to share",
		text: "Sharing is limited to 10 cards at a time, and that limit follows your Google account. Your notes stay on this device.",
		actions: [
			{ label: "Sign in with Google", style: "dark", onClick: () => signInWithGoogle() },
			{ label: "Not now", style: "white" },
		],
	});
}

function confirmStop(share, after) {
	stopTick();
	showSheet({
		tone: "danger",
		title: "Stop sharing",
		text: "Stop sharing this card? The link stops working right away.",
		actions: [
			{
				label: "Stop sharing",
				style: "ghost",
				onClick: async () => {
					try {
						await (await loadService()).stopShare(share.id);
						toast("Stopped sharing. The link no longer works.");
					} catch (e) {
						if (e && e.code === "gone") toast(PROBLEM.gone);
						else problem(e, "Couldn't stop that share. Try again.");
					}
					after();
				},
			},
			{ label: "Keep", style: "white", onClick: after },
		],
	});
}

async function copyLink(share) {
	try {
		await navigator.clipboard.writeText(share.url);
		toast(`Link copied. It goes private in ${timeLeft(share.expiresAt).text}.`);
	} catch (e) {
		report("The share link could not be copied", e, { level: "warn", part: "Copy" });
		toast("Could not copy on this browser");
	}
}

function showReady(note, share, used) {
	const changed = changedSince(share, note);
	const box = el("div", "share");
	const link = el("input", "share__link");
	link.readOnly = true;
	link.value = share.url;
	link.setAttribute("aria-label", "Share link");
	link.addEventListener("focus", () => link.select());
	box.append(link, countdown(share.expiresAt, (t) => `Goes private in ${t.text}`), el("p", "share__count", `${used} of ${SHARE_LIMIT} shares in use`));
	if (changed) box.append(el("p", "share__changed", "Changed since you shared it"));
	if (!state.name) box.append(el("p", "share__nudge", "Add your name in Settings to show who shared this."));

	const title = note.title || (note.article && note.article.title) || "A card";
	const actions = [{ label: "Copy link", style: "dark", close: false, onClick: () => copyLink(share) }];
	if (navigator.share) {
		actions.push({
			label: "Share…",
			style: "outline",
			close: false,
			onClick: async () => {
				try {
					await navigator.share({ title, text: `${title}, shared from my Sincerely Yours.`, url: share.url });
				} catch (_) {
					/* closed the share sheet */
				}
			},
		});
	}
	if (changed) {
		actions.push({
			label: "Update link",
			style: "outline",
			close: false,
			onClick: async () => {
				try {
					const got = await (await loadService()).updateShare(note, share.id, state.name);
					toast("Link updated.");
					showReady(note, { ...share, rev: faceRev(note), expiresAt: got.expiresAt || share.expiresAt }, used);
				} catch (e) {
					problem(e, "Couldn't update the link. Try again.");
				}
			},
		});
	}
	actions.push({ label: "Stop sharing", style: "outline-danger", close: false, onClick: () => confirmStop(share, () => hideSheet()) });
	showSheet({ title: "Your link is ready", content: box, actions });
}

async function make(note) {
	stopTick();
	showSheet({ title: "Share this card?", text: "Making your link…", dismissible: false });
	try {
		const got = await (await loadService()).createShare(note, state.name);
		rememberShared(note.id);
		if (got.skipped) toast("We couldn't shrink the picture, so we shared the card without it.");
		showReady(note, { id: got.id, url: got.url, expiresAt: got.expiresAt, rev: faceRev(note) }, got.used);
	} catch (e) {
		hideSheet();
		problem(e);
	}
}

function askConfirm(note) {
	// A note you wrote is its words, so they go; a card with a link behind it
	// shows only its face and sends none of your own notes on it.
	const writing = !!shareText(note);
	const list = el("ul", "share__facts");
	const lines = writing
		? ["What they see: the title, your words and one picture.", "What they don't see: comments, tags and Indexes."]
		: ["What they see: the title, the picture and the link.", "What they don't see: your notes, comments, tags and Indexes.", "Articles open on the author's site."];
	for (const line of lines) list.append(el("li", "", line));
	const box = el("div", "share");
	box.append(list, el("p", "share__fine", "We keep a scrambled copy of your Google ID for 24 hours to count your shares."));
	showSheet({
		title: writing ? "Share this note?" : "Share this card?",
		text: writing ? "Anyone with the link can read this note for 24 hours. Then it goes private." : "Anyone with the link can see this card for 24 hours. Then it goes private.",
		content: box,
		actions: [
			{ label: "Make link", style: "dark", close: false, onClick: () => make(note) },
			{ label: "Cancel", style: "white" },
		],
	});
}

/** The card menu's "Share for 24 hours". */
export async function openShare(note) {
	const blocked = shareProblem(note);
	if (blocked === "empty") return toast("This card has no title, link, picture or words to share.");
	if (blocked === "long") return toast(`This note is too long to share (over ${SHARE_TEXT_MAX.toLocaleString("en-US")} characters).`);
	if (state.offline) return toast(PROBLEM.offline);
	if (!signedIn()) return askSignIn();
	stopTick();
	showSheet({ title: "Share for 24 hours", text: "One moment…" });
	let list;
	try {
		list = await (await loadService()).listShares();
	} catch (e) {
		hideSheet();
		return problem(e, "Couldn't reach sharing. Try again.");
	}
	paintCount(list.shares.length);
	const mine = list.shares.find((s) => s.noteId === note.id);
	if (mine) return showReady(note, mine, list.shares.length);
	if (list.shares.length >= (list.limit || SHARE_LIMIT)) {
		return showSheet({
			title: "You're sharing 10 cards",
			text: PROBLEM.limit,
			actions: [
				{ label: "See what I'm sharing", style: "dark", onClick: () => showShared() },
				{ label: "Not now", style: "white" },
			],
		});
	}
	askConfirm(note);
}

// ---- Settings > Shared by you --------------------------------------------------

function paintCount(n) {
	for (const id of ["#shared-links-value", "#settings-shared-links-value"]) {
		const v = $(id);
		if (v) v.textContent = n ? `${n} of ${SHARE_LIMIT}` : "";
	}
}

/** Ends every live link at once, after asking. */
function confirmStopAll(shares) {
	stopTick();
	showSheet({
		tone: "danger",
		title: "Stop all sharing",
		text: `Stop sharing all ${shares.length} cards? Every link stops working right away.`,
		actions: [
			{
				label: "Stop all",
				style: "ghost",
				onClick: async () => {
					try {
						const svc = await loadService();
						await Promise.all(shares.map((s) => svc.stopShare(s.id)));
						toast("Stopped sharing. The links no longer work.");
					} catch (e) {
						problem(e, "Couldn't stop every share. Try again.");
					}
					showShared();
				},
			},
			{ label: "Keep", style: "white", onClick: showShared },
		],
	});
}

function row(share) {
	const note = state.notes.find((n) => n.id === share.noteId);
	const li = el("li", "share-row");
	const head = el("div", "share-row__head");
	head.append(el("span", "share-row__title", share.title || "A card"));
	head.append(countdown(share.expiresAt, (t) => `Goes private in ${t.text}`));
	li.append(head);
	const changed = note && changedSince(share, note);
	if (changed) li.append(el("p", "share__changed", "Changed since you shared it"));

	const buttons = el("div", "share-row__buttons");
	const add = (label, onClick, cls = "") => {
		const b = el("button", `share-row__btn ${cls}`.trim(), label);
		b.type = "button";
		b.addEventListener("click", onClick);
		buttons.append(b);
	};
	add("Copy link", () => copyLink(share));
	if (changed) {
		add("Update link", async () => {
			try {
				await (await loadService()).updateShare(note, share.id, state.name);
				toast("Link updated.");
				showShared();
			} catch (e) {
				problem(e, "Couldn't update the link. Try again.");
			}
		});
	}
	add("Stop sharing", () => confirmStop(share, showShared), "share-row__btn--danger");
	li.append(buttons);
	return li;
}

/** Settings > Shared by you: every live link, with its countdown. */
export async function showShared() {
	if (!signedIn()) return askSignIn();
	if (state.offline) return toast(PROBLEM.offline);
	stopTick();
	showSheet({ title: "Shared by you", text: "One moment…" });
	let list;
	try {
		list = await (await loadService()).listShares();
	} catch (e) {
		hideSheet();
		return problem(e, "Couldn't reach sharing. Try again.");
	}
	paintCount(list.shares.length);
	const box = el("div", "share");
	box.append(el("p", "share__count", `${list.shares.length} of ${list.limit || SHARE_LIMIT} in use`));
	if (!list.shares.length) box.append(el("p", "share__empty", "Nothing shared right now."));
	else {
		const ul = el("ul", "share-list");
		for (const s of list.shares) ul.append(row(s));
		box.append(ul);
	}
	showSheet({
		title: "Shared by you",
		text: "Cards you've shared. Every link goes private by itself after 24 hours.",
		content: box,
		actions: list.shares.length > 1 ? [{ label: "Done", style: "white" }, { label: "Stop all", style: "outline-danger", close: false, onClick: () => confirmStopAll(list.shares) }] : [{ label: "Done", style: "white" }],
	});
}

/** A card was deleted: stop its link if this device made one. Quiet when there is none. */
export async function stopSharesOf(notes, { say = (msg) => toast(msg) } = {}) {
	const known = sharedIds();
	if (!notes.some((n) => known.has(n.id)) || !signedIn() || state.offline) return;
	try {
		const svc = await loadService();
		const { shares } = await svc.listShares();
		const ids = new Set(notes.map((n) => n.id));
		const hit = shares.filter((s) => ids.has(s.noteId));
		await Promise.all(hit.map((s) => svc.stopShare(s.id)));
		if (hit.length) say("This card was shared. The link has been stopped.");
	} catch (e) {
		report("A deleted card's share link could not be stopped now. It ends by itself in 24 hours", e, { level: "warn", part: "Sharing" });
		/* the link ends by itself within 24 hours */
	}
}
