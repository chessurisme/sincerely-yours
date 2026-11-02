// Settings > AI: downloading Same Space's model (with its bar, Cancel, and
// going on when the connection comes back), Wi-Fi only, Lost star, Nebulas,
// Rebuild and Delete the model.
import { addCards, boxNameTaken, cleanBoxName, createBox } from "../../models/shelf.js";
import { nebulas } from "../../models/space-groups.js";
import { cacheSize } from "../../models/space-cache.js";
import { isPictureCard, spaceReady } from "../../models/space.js";
import { shortName } from "../../models/on-this-day.js";
import { state } from "../../models/state.js";
import { cancelDownload, checkModels, downloadModels, expectedMB, modelBytes, models, onMobileData } from "../../services/space/index.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { renderAiPage } from "../../views/settings/ai.js";
import { forgetSpace, rebuildSpace, setSpaceSetting, spaceProgress, spaceSettings, startSpace } from "../space-indexer.js";
import { parseHash } from "../router.js";
import { markDirty } from "../sync.js";

let bytes = 0;
let waiting = false; // the download stopped for want of a connection; it goes on when one is back
let drawQueued = false;

const wantPicture = () => state.notes.some(isPictureCard);

async function measure() {
	bytes = await modelBytes();
	renderAi();
}

/** Paints Settings > AI (and its row on the Settings list), at most once a frame. */
export function renderAi() {
	if (drawQueued) return;
	drawQueued = true;
	requestAnimationFrame(() => {
		drawQueued = false;
		const { placed, total } = spaceProgress();
		const onPage = parseHash().path === "ai";
		renderAiPage({
			cards: state.notes.length,
			placed,
			total,
			wantPicture: wantPicture(),
			wifiOnly: spaceSettings.wifiOnly,
			lostStar: spaceSettings.lostStar,
			nebulas: onPage && models.text ? nebulas().length : 0,
			bytes,
			waiting,
		});
	});
}

/** Asks before using mobile data, when Wi-Fi only is on. Resolves true to go ahead. */
function networkOk() {
	return new Promise((resolve) => {
		const mobile = onMobileData();
		const askAnyway = (title, text) =>
			showSheet({
				title,
				text,
				actions: [
					{
						label: "Download now",
						style: "dark",
						onClick: async () => {
							await setSpaceSetting("dataOk", true);
							resolve(true);
						},
					},
					{ label: "Wait for Wi-Fi", style: "white", onClick: () => resolve(false) },
				],
				onDismiss: () => resolve(false),
			});
		if (!spaceSettings.wifiOnly || mobile === false) return resolve(true);
		if (mobile === true) return askAnyway("You're on mobile data", `The model is about ${expectedMB(wantPicture())} MB. Download it on mobile data anyway?`);
		// The browser can't tell Wi-Fi from mobile data: asked once.
		if (spaceSettings.dataOk) return resolve(true);
		askAnyway("Are you on Wi-Fi?", `This browser can't tell Wi-Fi from mobile data. The model is about ${expectedMB(wantPicture())} MB, downloaded once.`);
	});
}

export async function startDownload() {
	if (models.download) return;
	if (state.offline || !navigator.onLine) {
		waiting = true;
		models.error = "Waiting for a connection…";
		renderAi();
		return;
	}
	if (!(await networkOk())) return;
	waiting = false;
	const ok = await downloadModels({ picture: wantPicture() });
	// The text model alone is enough for Same Space to start.
	if (!ok && !models.text) {
		// Lost the connection on the way: it goes on by itself when it's back.
		waiting = !navigator.onLine && !!models.error;
		renderAi();
		return;
	}
	await checkModels();
	measure();
	startSpace();
	toast(spaceReady(state.notes.length) ? "Same Space is ready" : "Downloaded. Same Space opens at 50 cards");
}

function confirmRebuild() {
	showSheet({
		title: "Rebuild Same Space?",
		text: "Every card is placed again in the background. Same Space keeps working meanwhile, with the cards placed so far.",
		actions: [
			{ label: "Rebuild", style: "dark", onClick: () => rebuildSpace().then(() => toast("Placing your cards again")) },
			{ label: "Cancel", style: "white" },
		],
	});
}

function confirmDelete() {
	showSheet({
		title: "Delete the model?",
		text: "This frees its space on this device. Same Space stops until you download the model again. Your cards stay as they are.",
		tone: "danger",
		actions: [
			{
				label: "Delete",
				style: "white",
				onClick: async () => {
					await forgetSpace();
					await measure();
					toast("The model is deleted");
				},
			},
			{ label: "Cancel", style: "outline" },
		],
	});
}

/** A name for a nebula's box: its most shared tag, else its first card's name. */
function nebulaName(notes) {
	const count = new Map();
	for (const n of notes) for (const t of n.tags || []) count.set(t, (count.get(t) || 0) + 1);
	const [tag, times] = [...count].sort((a, b) => b[1] - a[1])[0] || [];
	let name = cleanBoxName(tag && times >= 2 ? tag[0].toUpperCase() + tag.slice(1) : shortName(notes[0]));
	for (let i = 2; boxNameTaken(name); i++) name = cleanBoxName(`${name.replace(/ \d+$/, "")} ${i}`);
	return name;
}

function showNebulas() {
	const groups = nebulas();
	if (!groups.length) return toast("No nebulas right now");
	const list = document.createElement("div");
	list.className = "nebulas";
	for (const g of groups.slice(0, 6)) {
		const item = document.createElement("section");
		item.className = "nebula";
		const head = document.createElement("p");
		head.className = "nebula__head";
		head.textContent = `These ${g.notes.length} cards feel alike.`;
		const names = document.createElement("p");
		names.className = "nebula__names";
		names.textContent = g.notes
			.slice(0, 5)
			.map(shortName)
			.join(" · ")
			.concat(g.notes.length > 5 ? ` · and ${g.notes.length - 5} more` : "");
		const make = document.createElement("button");
		make.type = "button";
		make.className = "btn btn--dark nebula__btn";
		make.textContent = "Make a box";
		make.addEventListener("click", async () => {
			const box = await createBox(nebulaName(g.notes));
			await addCards(box, g.notes.map((n) => n.id));
			markDirty({ now: true });
			make.disabled = true;
			make.textContent = `In “${box.name}”`;
			toast(`Box “${box.name}” made`);
			renderAi();
		});
		item.append(head, names, make);
		list.append(item);
	}
	showSheet({ title: "Nebulas", content: list, actions: [{ label: "Done", style: "white" }] });
}

export function initSettingsAi() {
	$("#space-download-btn").addEventListener("click", startDownload);
	$("#space-cancel-btn").addEventListener("click", () => {
		waiting = false;
		cancelDownload();
		toast("Stopped. The next download goes on from here");
	});
	$("#toggle-space-wifi").addEventListener("click", () => setSpaceSetting("wifiOnly", !spaceSettings.wifiOnly));
	$("#toggle-space-star").addEventListener("click", async () => {
		await setSpaceSetting("lostStar", !spaceSettings.lostStar);
		window.dispatchEvent(new Event("sy-space-lost-star"));
	});
	$("#space-rebuild-btn").addEventListener("click", confirmRebuild);
	$("#space-delete-btn").addEventListener("click", confirmDelete);
	$("#space-nebulas-btn").addEventListener("click", showNebulas);
	for (const ev of ["sy-space-model", "sy-space-progress", "sy-space-settings", "sy-space-ready"]) window.addEventListener(ev, renderAi);
	window.addEventListener("sy-space-ready", measure);
	// The connection is back: a download that stopped for it goes on.
	window.addEventListener("online", () => {
		if (!waiting) return;
		waiting = false;
		models.error = "";
		startDownload();
	});
}

/** Settings > Usage: what Same Space takes on this device. */
export async function paintSpaceUsage() {
	const el = $("#space-usage-note");
	const model = await modelBytes();
	const placed = spaceProgress().placed;
	if (!model && !cacheSize()) {
		el.hidden = true;
		return;
	}
	// About 1 KB of numbers and 0.4 KB of connections a card.
	const lists = Math.max(placed, cacheSize()) * 1400;
	el.hidden = false;
	el.textContent = `Same Space: the model takes ${Math.round(model / 1e6)} MB on this device, and the connections of ${cacheSize().toLocaleString()} cards about ${Math.max(1, Math.round(lists / 1e6))} MB.`;
}

/** Settings > AI was opened. */
export function openAi() {
	measure();
	renderAi();
}
