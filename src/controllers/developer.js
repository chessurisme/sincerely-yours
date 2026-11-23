import { saveNoteChange } from "../models/note-commands.js";
// Developer settings: hidden until the logo on the About page is tapped five
// times in a row; then a "Developer" row shows at the foot of Settings
// (controllers/developer-gate.js, which loads this file when the page opens).
//
//   Saved on Google Drive   the backup as it is split: the prerequisites
//       (name, boxes, settings, trash, deletes and the list of volumes), then
//       Volume I, II, III… of fifty cards each (models/volumes.js). A tap
//       opens one to see what's in it.
//   Cards and the AI        send every link card to the AI again, or only
//       write the line under the titles of articles saved before there was one.
//   Tools                   the Debug page, the trash, a sync, a download of
//       what Google Drive holds with its pictures (a ZIP Settings > Data can
//       import), and a few things to reset.
import { EXPORT_SIGNATURE } from "../config/constants.js";
import { payload } from "../models/backup.js";
import { db } from "../models/db.js";
import { setDevMode } from "../models/dev-mode.js";
import { paintDeveloperRow } from "./developer-gate.js";
import { cardType } from "../models/note.js";
import { normalizeArticle } from "../models/note-schema.js";
import { shortName } from "../models/on-this-day.js";
import { clearRecentSearches } from "../models/recent-searches.js";
import { state } from "../models/state.js";
import { normalizeTags } from "../models/tags.js";
import { assignVolumes, listMap, noteJson, volumeJson, volumeName, volumeRev, volumeSpan, VOLUME_SIZE } from "../models/volumes.js";
import { knownVolumes, pushBackup, seenRemote } from "../services/drive-sync.js";
import { downloadDriveArchive, rescueDriveArchive } from "../services/drive-download.js";
import { isSignedIn } from "../services/google/auth.js";
import { LockedBackupError } from "../services/backup-crypto.js";
import { dayKey } from "../utils/dates.js";
import { summaryInput } from "../services/fill-card.js";
import { canSummarize, summarizeCardStatus } from "../services/link-cards/summarize.js";
import { showSheet, toast } from "../views/components/sheet.js";
import { $ } from "../views/dom.js";
import { setPhrase } from "../views/door.js";
import { scheduleLayout } from "../views/thread/masonry.js";
import { reshuffleThemes } from "../views/thread/themes.js";
import { renderThread } from "../views/thread/thread.js";
import { go } from "./router.js";
import { markDirty, sync } from "./sync.js";

const sizeLabel = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`);
const dayLabel = (key) => (key ? new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

// ── Saved on Google Drive ──────────────────────────────────────────────────

/** The prerequisites file as it would go up: everything but the cards. */
function prerequisites(list) {
	return { ...payload(), version: 2, notes: [], volumes: list };
}

/**
 * The backup as it's split: the volumes this device's cards are in, with
 * what Drive holds of each. Resolves { volumes: [{ n, notes, rev, bytes,
 * onDrive, stale }], list }.
 */
async function split() {
	const known = await knownVolumes();
	const byN = new Map(known.map((v) => [v.n, v]));
	const plan = assignVolumes(state.notes, listMap(known));
	const volumes = [...plan].map(([n, notes]) => {
		const rev = volumeRev(notes);
		const was = byN.get(n);
		return { n, notes, rev, onDrive: !!was, stale: !was || was.rev !== rev, bytes: was && was.rev === rev && was.bytes ? was.bytes : 0 };
	});
	return { volumes, list: known };
}

let shown = null; // what the volume page is showing: { n, notes } (n 0: the prerequisites)

async function renderDeveloper() {
	const { volumes, list } = await split();
	const note = $("#dev-drive-note");
	note.textContent = !state.driveBackup
		? `Google Drive backup is off. This is how your ${state.notes.length} cards would be split: ${VOLUME_SIZE} to a volume, in the order they were saved.`
		: list.length
			? `Your backup is one small file of prerequisites and ${volumes.length} volume${volumes.length === 1 ? "" : "s"} of up to ${VOLUME_SIZE} cards. A sync sends only the volumes that changed.`
			: // With no cards there is nothing to put in a volume, so an empty list is
				// the right shape, not a backup that was never split.
				!state.notes.length
				? "There are no cards, so there are no volumes. Only the prerequisites are on Google Drive; the deletes stay in them so every device lets go of the same cards."
				: "Your backup is still one file. The next sync splits it into volumes.";
	const rows = $("#dev-volumes");
	rows.replaceChildren();
	const row = (n, name, size, what, stale) => {
		const li = document.createElement("li");
		const b = document.createElement("button");
		b.type = "button";
		b.className = `dev__volume${stale ? " dev__volume--stale" : ""}`;
		b.dataset.volume = String(n);
		const nameEl = Object.assign(document.createElement("span"), { className: "dev__volume-name", textContent: name });
		const sizeEl = Object.assign(document.createElement("span"), { className: "dev__volume-size", textContent: size });
		const whatEl = Object.assign(document.createElement("span"), { className: "dev__volume-what", textContent: what });
		b.append(nameEl, sizeEl, whatEl);
		li.append(b);
		rows.append(li);
	};
	const preSize = (state.driveBackup && (await db.getSetting("prerequisitesSize", 0))) || JSON.stringify(prerequisites(list)).length;
	const p = payload();
	row(0, "Prerequisites", sizeLabel(preSize), `Your name, ${state.boxes.length} box${state.boxes.length === 1 ? "" : "es"}, ${Object.keys(p.settings).length} settings, ${state.trash.length} in the trash, ${Object.keys(state.deleted).length} deletes, and the list of volumes`, false);
	for (const v of volumes) {
		const [from, to] = volumeSpan(v.notes);
		// Not on Drive as it is here: its size as text, before packing.
		const bytes = v.bytes || v.notes.reduce((sum, n) => sum + noteJson(n).bytes, 0);
		const span = from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`;
		row(v.n, volumeName(v.n), `${v.bytes ? "" : "~"}${sizeLabel(bytes)}`, `${v.notes.length} card${v.notes.length === 1 ? "" : "s"} · ${span}`, state.driveBackup && v.stale);
	}
	paintAiRows();
}

function item(name, what) {
	const li = document.createElement("li");
	li.className = "dev__item";
	li.append(Object.assign(document.createElement("span"), { className: "dev__item-name", textContent: name }), Object.assign(document.createElement("span"), { className: "dev__item-what", textContent: what }));
	return li;
}

async function renderVolume() {
	const { volumes, list } = await split();
	// Opened afresh (a reload): the prerequisites.
	const n = shown ? shown.n : 0;
	const v = volumes.find((x) => x.n === n);
	const items = $("#dev-volume-items");
	items.replaceChildren();
	if (!v) {
		shown = { n: 0, json: () => JSON.stringify(prerequisites(list), null, 1) };
		const p = payload();
		$("#dev-volume-title").textContent = "Prerequisites";
		$("#dev-volume-note").textContent = "What every device needs before the cards: who you are, how the app looks, your boxes, what is in the trash or deleted, and which cards are in which volume.";
		const size = (value) => sizeLabel(JSON.stringify(value ?? null).length);
		items.append(item("Name", p.name || "(none)"), item("Boxes", `${p.boxes.length} · ${size(p.boxes)}${p.boxes.some((b) => b.tag) ? ` · ${p.boxes.filter((b) => b.tag).length} fill themselves by a tag` : ""}`), item("Trash", `${p.trash.length} cards · ${size(p.trash)}`), item("Deletes", `${Object.keys(p.deleted).length} markers · ${size(p.deleted)}`), item("Usage", `${Object.keys(p.usage || {}).length} devices · ${size(p.usage)}`), item("List of volumes", `${list.length} volumes · ${size(list)}`));
		for (const [key, row] of Object.entries(p.settings)) items.append(item(`Setting: ${key}`, `${size(row.value)} · changed ${row.at ? new Date(row.at).toLocaleString() : "before settings synced"}`));
		return;
	}
	shown = { n, json: () => JSON.stringify(JSON.parse(volumeJson(EXPORT_SIGNATURE, n, v.notes)), null, 1) };
	const [from, to] = volumeSpan(v.notes);
	$("#dev-volume-title").textContent = volumeName(n);
	$("#dev-volume-note").textContent = `${v.notes.length} of ${VOLUME_SIZE} cards, saved ${dayLabel(from)} to ${dayLabel(to)}. ${!state.driveBackup ? "Not on Google Drive: backup is off." : v.stale ? "Changed here since it last went up: the next sync sends it." : "On Google Drive as it is here."}`;
	for (const note of v.notes) items.append(item(shortName(note), `${cardType(note) || "empty"} · ${sizeLabel(noteJson(note).bytes)} · changed ${new Date(note.updatedAt).toLocaleString()} · ${note.id}`));
}

/** The router's: draws the Developer page, or a volume's. */
export function renderDeveloperPage(path) {
	init();
	if (path === "developer") renderDeveloper().catch(() => {});
	else renderVolume().catch(() => {});
}

// ── Cards and the AI ───────────────────────────────────────────────────────

const READS = ["article", "webpage", "recipe"];
const linkCards = () => state.notes.filter((n) => n.article && !n.aiLocked && canSummarize({ ...n.article, body: n.body }));
const noHook = () => linkCards().filter((n) => READS.includes(n.article.type) && !n.article.hook);

function paintAiRows() {
	$("#dev-ai-value").textContent = `${linkCards().length} cards`;
	$("#dev-hooks-value").textContent = `${noHook().length} articles`;
}

let refreshing = false;

/**
 * Sends cards to the AI again, one at a time, until they're done or the AI
 * needs a rest. `only`: "hook" keeps everything on the card but adds the
 * line under its title; "all" takes the new summary, plot, facts, feelings
 * and line (the card's own tags stay, with the AI's added).
 */
async function refreshCards(notes, only) {
	if (refreshing) return;
	refreshing = true;
	let done = 0;
	let why = "";
	const ui = showSheet({
		title: only === "hook" ? "Writing the lines" : "Refreshing cards",
		text: `0 of ${notes.length}`,
		progress: true,
		dismissible: false,
		actions: [{ label: "Stop", style: "white", onClick: () => (refreshing = false) }],
	});
	try {
		for (const start of notes) {
			if (!refreshing) break;
			const n = state.notes.find((x) => x.id === start.id);
			if (!n || !n.article) continue;
			const { card, status } = await summarizeCardStatus(await summaryInput(n));
			if (status === "busy" || status === "offline") {
				why = status === "busy" ? "The AI needs a rest (its daily or per-minute limit). Run this again later: it carries on from here." : "You're offline.";
				break;
			}
			if (status === "ok") {
				const cur = state.notes.find((x) => x.id === n.id);
				if (cur && cur.article) {
					const now = new Date().toISOString();
					const { summary, plot, hook, book, vibe, emotions, facts } = card;
					const fresh = only === "hook" ? (hook ? { hook } : null) : { summary, ...(plot ? { plot } : {}), ...(hook ? { hook } : {}), ...(book ? { book } : {}), ...(vibe ? { vibe } : {}), ...(emotions ? { emotions } : {}), ...(Array.isArray(facts) ? { facts } : {}) };
					if (fresh) {
						const article = normalizeArticle({ ...cur.article, ...fresh }, cur.article.fetchedAt || cur.createdAt);
						const tags = only === "hook" ? cur.tags : normalizeTags([...(cur.tags || []), ...(card.tags || [])]);
						let updated = { ...cur, article: article || cur.article, ...(tags && tags.length ? { tags } : {}), updatedAt: now };
						updated = await saveNoteChange(updated, { base: cur, source: "ai-refresh" });
					}
				}
			}
			done++;
			ui.setProgress(done / notes.length);
			ui.update(`${done} of ${notes.length}`);
		}
	} finally {
		const stopped = !refreshing;
		refreshing = false;
		if (done) {
			markDirty();
			renderThread({ keepScroll: true });
		}
		paintAiRows();
		showSheet({
			title: done === notes.length ? "All done" : stopped ? "Stopped" : "Paused",
			text: `${done} of ${notes.length} cards went to the AI. ${why}`.trim(),
			actions: [{ label: "OK", style: "dark" }],
		});
	}
}

function askRefresh(notes, only) {
	if (!notes.length) {
		toast(only === "hook" ? "Every article has its line already" : "There are no link cards to refresh");
		return;
	}
	showSheet({
		title: only === "hook" ? "Write the line under older articles?" : "Refresh every link card?",
		text:
			only === "hook"
				? `${notes.length} article${notes.length === 1 ? "" : "s"} saved before the AI wrote a line under the title. Each one is sent to the AI once for its line; nothing else on the card changes. The AI answers about 100 cards a day, so a long list takes a few days of runs.`
				: `${notes.length} link card${notes.length === 1 ? "" : "s"} will be sent to the AI again. Each gets a new summary, facts, feelings and (articles) the line under its title; your own tags and notes stay. The AI answers about 100 cards a day, so a long list takes a few days of runs.`,
		actions: [
			{ label: "Start", style: "dark", onClick: () => refreshCards(notes, only) },
			{ label: "Cancel", style: "white" },
		],
	});
}

// ── Google Drive downloads ─────────────────────────────────────────────────

/** Signed in to Google and online; says why not when it isn't. */
function driveReady() {
	if (!isSignedIn()) toast("Sign in with Google first (Profile > Log-in/Sign up)", 4000);
	else if (!navigator.onLine) toast("You're offline");
	else return true;
	return false;
}

function driveTrouble(e, otherwise) {
	if (e instanceof LockedBackupError) return "The backup is locked. Turn Drive backup on once and type its password, then try again";
	if (e && e.message === "needs_sign_in") return "Google needs you to sign in again (Profile > Log-in/Sign up)";
	return otherwise;
}

function saveZip(blob, name) {
	const url = URL.createObjectURL(blob);
	const a = Object.assign(document.createElement("a"), { href: url, download: name });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60000);
}

let rescuing = false;

/**
 * Gathers the deleted cards still on Drive (services/drive-download.js),
 * saves them as a recovery ZIP first, so they are safe on the computer
 * whatever happens next, then offers to bring them back here.
 */
async function rescue() {
	rescuing = true;
	const ui = showSheet({ title: "Looking for your cards", text: "Reading Google Drive…", progress: true, dismissible: false });
	let found;
	try {
		found = await rescueDriveArchive((step, done, total) => {
			if (!total) return;
			ui.setProgress(step === "cards" ? (done / total) * 0.3 : 0.3 + (done / total) * 0.7);
			ui.update(step === "cards" ? `Reading cards: ${done} of ${total} files` : `Pictures and files: ${done} of ${total}`);
		});
	} catch (e) {
		rescuing = false;
		showSheet({ title: "The rescue stopped", text: driveTrouble(e, "Google Drive couldn't be read just now. Nothing was changed. Try again in a moment."), actions: [{ label: "OK", style: "dark" }] });
		return;
	}
	rescuing = false;
	if (!found.cards) {
		showSheet({ title: "No cards were found", text: "Google Drive has no old cards left to bring back.", actions: [{ label: "OK", style: "dark" }] });
		return;
	}
	saveZip(found.blob, `sincerely-yours-rescue-${dayKey(new Date())}.zip`);
	const what = `${found.cards} card${found.cards === 1 ? "" : "s"} and ${found.files} picture${found.files === 1 ? "" : "s"} or file${found.files === 1 ? "" : "s"}`;
	const lost = [found.missing ? `${found.missing} file${found.missing === 1 ? " was" : "s were"} already gone, so this can't be brought back here; keep the download.` : "", found.unread ? `${found.unread} old file${found.unread === 1 ? "" : "s"} couldn't be opened.` : ""].filter(Boolean).join(" ");
	showSheet({
		title: `Found ${what}`,
		text: `They are saved in your Downloads as a recovery file. ${lost || "Bring them back now? Your boxes and settings stay as they are."}`,
		actions: found.missing
			? [{ label: "OK", style: "dark" }]
			: [
					{ label: "Bring them back", style: "dark", onClick: () => bringBack(found.blob) },
					{ label: "Not now", style: "white" },
				],
	});
}

async function bringBack(blob) {
	const ui = showSheet({ title: "Bringing your cards back", text: "Keep this page open.", progress: true, dismissible: false });
	try {
		const { readArchive } = await import("../services/backup-archive.js");
		const { restoreBackup } = await import("../models/restore.js");
		const result = await restoreBackup(await readArchive(new File([blob], "rescue.zip")));
		ui.setProgress(1);
		renderThread();
		markDirty();
		window.dispatchEvent(new CustomEvent("sy-settings-synced", { detail: result.settings }));
		showSheet({
			title: `${result.added} card${result.added === 1 ? " is" : "s are"} back`,
			text: state.driveBackup ? "They go up to Google Drive with the next sync." : "Turn Google Drive backup on again (Settings > Google Drive) so they are saved there too.",
			actions: [{ label: "OK", style: "dark" }],
		});
	} catch (e) {
		showSheet({ title: "They weren't brought back", text: `${e.message || "Something went wrong."} The recovery file in your Downloads still has them: Settings > Data > Import.`, actions: [{ label: "OK", style: "dark" }] });
	}
}

// ── Start ──────────────────────────────────────────────────────────────────

// Wired the first time the page is drawn: this file comes down then, not with the app.
let wired = false;
function init() {
	if (wired) return;
	wired = true;
	$("#dev-volumes").addEventListener("click", (e) => {
		const b = e.target.closest("[data-volume]");
		if (!b) return;
		shown = { n: Number(b.dataset.volume) };
		go("developer/volume");
	});
	$("#dev-volume-copy").addEventListener("click", async () => {
		if (!shown || !shown.json) return;
		try {
			await navigator.clipboard.writeText(shown.json());
			toast("Copied as JSON");
		} catch (_) {
			toast("Couldn't copy it");
		}
	});

	$("#dev-ai-refresh").addEventListener("click", () => askRefresh(linkCards(), "all"));
	$("#dev-ai-hooks").addEventListener("click", () => askRefresh(noHook(), "hook"));

	$("#dev-sync").addEventListener("click", async () => {
		const value = $("#dev-sync-value");
		if (!state.driveBackup) {
			toast("Google Drive backup is off");
			return;
		}
		value.textContent = "Syncing…";
		const { ok, changed } = await sync();
		value.textContent = ok ? (changed ? `${changed} came in` : "Up to date") : "Couldn't sync";
		renderDeveloper().catch(() => {});
	});
	$("#dev-drive-download").addEventListener("click", async () => {
		const value = $("#dev-drive-download-value");
		// Signed in is enough: with backup off, Drive is read and never written.
		if (!driveReady() || value.textContent) return;
		value.textContent = "Downloading…";
		try {
			const copy = await downloadDriveArchive((done, total) => {
				if (total) value.textContent = `${done} of ${total} files…`;
			});
			if (!copy) {
				toast("There is no backup on Google Drive yet");
				return;
			}
			value.textContent = "Saving…";
			saveZip(copy.blob, `sincerely-yours-drive-${dayKey(new Date())}.zip`);
			const cards = `${copy.cards} card${copy.cards === 1 ? "" : "s"} and ${copy.files} file${copy.files === 1 ? "" : "s"}`;
			if (copy.missing)
				showSheet({
					title: "Some files weren't there",
					text: `Downloaded ${cards} from Google Drive. ${copy.missing} file${copy.missing === 1 ? " is" : "s are"} not on Drive or on this device, so the download can be kept as a copy but can't be imported as a whole.`,
					actions: [{ label: "OK", style: "dark" }],
				});
			else toast(`Downloaded ${cards} from Google Drive`, 4000);
		} catch (e) {
			toast(driveTrouble(e, "Couldn't download it. Try again"), 4000);
		} finally {
			value.textContent = "";
		}
	});
	$("#dev-rescue").addEventListener("click", () => {
		if (!driveReady() || rescuing) return;
		showSheet({
			title: "Rescue deleted cards?",
			text: "This looks through every file still on Google Drive, the old ones too, and gathers every card and picture it finds. It downloads them as one file first, then can bring them back here. Old files are cleared about a day after a delete, so do it soon. Nothing on Drive is changed.",
			actions: [
				{ label: "Look for cards", style: "dark", onClick: () => rescue() },
				{ label: "Cancel", style: "white" },
			],
		});
	});
	$("#dev-resplit").addEventListener("click", () => {
		if (!state.driveBackup || !navigator.onLine) {
			toast(state.driveBackup ? "You're offline" : "Google Drive backup is off");
			return;
		}
		showSheet({
			title: "Upload every volume again?",
			text: "Every volume and the prerequisites are written to Google Drive again from this device, changed or not. Sync first, so nothing another device saved is missed.",
			actions: [
				{
					label: "Sync, then upload",
					style: "dark",
					onClick: async () => {
						const first = await sync();
						if (!first.ok) {
							toast("Couldn't sync first, so nothing was uploaded");
							return;
						}
						try {
							const saved = await pushBackup(payload(), { all: true });
							await seenRemote(saved && saved.modifiedTime);
							toast("Every volume uploaded");
						} catch (_) {
							toast("The upload didn't finish. Sync will try again");
						}
						renderDeveloper().catch(() => {});
					},
				},
				{ label: "Cancel", style: "white" },
			],
		});
	});
	$("#dev-relayout").addEventListener("click", () => {
		renderThread({ keepScroll: true });
		scheduleLayout();
		toast("Cards laid out again");
	});
	$("#dev-door").addEventListener("click", () => {
		setPhrase();
		reshuffleThemes();
		renderThread({ keepScroll: true });
		toast("New phrase and themes on home");
	});
	$("#dev-recents").addEventListener("click", () => {
		clearRecentSearches();
		toast("Recent searches forgotten");
	});
	$("#dev-copy").addEventListener("click", async () => {
		const { volumes, list } = await split();
		const { version, commit, builtAt } = __APP_VERSION__;
		const est = (await navigator.storage?.estimate?.().catch(() => null)) || {};
		const info = {
			app: { version, commit, builtAt },
			cards: state.notes.length,
			boxes: state.boxes.length,
			trash: state.trash.length,
			volumes: { here: volumes.length, onDrive: list.length, waiting: volumes.filter((v) => v.stale).length },
			drive: { backup: state.driveBackup, pending: state.pendingBackup, stuck: state.syncStuck, offline: state.offline },
			storage: { used: est.usage || 0, room: est.quota || 0 },
			screen: { width: window.innerWidth, height: window.innerHeight, pixelRatio: window.devicePixelRatio },
			userAgent: navigator.userAgent,
		};
		try {
			await navigator.clipboard.writeText(JSON.stringify(info, null, 1));
			toast("Copied this device's details");
		} catch (_) {
			toast("Couldn't copy it");
		}
	});
	$("#dev-hide").addEventListener("click", () => {
		setDevMode(false);
		paintDeveloperRow();
		toast("Developer settings are hidden");
		go("settings");
	});
	// A sync changes what's on Drive: the page, if it's open, follows.
	window.addEventListener("sy-backup-done", () => {
		if (document.querySelector('[data-page="developer"].page--open')) renderDeveloper().catch(() => {});
	});
}
