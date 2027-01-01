// Settings > AI: downloading Same Space's model (with its bar, Cancel, and
// going on when the connection comes back), Wi-Fi only, Lost star, Nebulas,
// Rebuild and Delete Same Space model. Whisper is in ./whisper.js.
import { initAiHistory } from "./ai-history.js";
import { initFeelings, paintFeelings } from "./feelings.js";
import { cleanIndexName, MAX_INDEX_NAME } from "../../models/index-rules.js";
import { createIndex, freeIndexName } from "../../models/indexes.js";
import { nebulas, nebulaTitle } from "../../models/space-groups.js";
import { cacheSize } from "../../models/space-cache.js";
import { isPictureCard, spaceReady } from "../../models/space.js";
import { noted } from "../../models/problems.js";
import { shortName } from "../../models/on-this-day.js";
import { notesMatching } from "../../models/search.js";
import { state } from "../../models/state.js";
import { cancelDownload, checkModels, downloadModels, expectedMB, modelBytes, models, onMobileData } from "../../services/space/index.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { tileEl } from "../../views/cards/card.js";
import { $ } from "../../views/dom.js";
import { renderAiPage } from "../../views/settings/ai.js";
import { forgetSpace, rebuildSpace, setSpaceSetting, spaceProgress, spaceSettings, startSpace } from "../space-indexer.js";
import { parseHash } from "../route.js";
import { openSpaceSearch } from "../search.js";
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
			lost: onPage && models.text ? notesMatching(state.notes, "is:lost").length : 0,
			bytes,
			waiting,
		});
		if (onPage) paintFeelings();
	});
}

/** Asks before using mobile data for a model of `mb` MB, when Wi-Fi only is on. Resolves true to go ahead. */
function networkOk(mb = expectedMB(wantPicture())) {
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
		if (mobile === true) return askAnyway("You're on mobile data", `The model is about ${mb} MB. Download it on mobile data anyway?`);
		// The browser can't tell Wi-Fi from mobile data: asked once.
		if (spaceSettings.dataOk) return resolve(true);
		askAnyway("Are you on Wi-Fi?", `This browser can't tell Wi-Fi from mobile data. The model is about ${mb} MB, downloaded once.`);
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

const DELETE_PHRASE = "Delete this model";
const typed = (v) => v.trim().replace(/\s+/g, " ").toLowerCase() === DELETE_PHRASE.toLowerCase();

/** Deleting the model asks for "Delete this model" typed out first. */
function confirmDelete() {
	const box = document.createElement("div");
	box.className = "space-confirm";
	box.innerHTML = `<label class="space-confirm__label" for="space-delete-input">To delete, type <strong></strong> below.</label>
		<input class="space-confirm__input" id="space-delete-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" />
		<div class="sheet__actions">
			<button class="btn btn--white" type="button" data-delete-go disabled>Delete</button>
			<button class="btn btn--outline" type="button" data-delete-cancel>Cancel</button>
		</div>`;
	box.querySelector("strong").textContent = DELETE_PHRASE;
	const input = box.querySelector("input");
	const go = box.querySelector("[data-delete-go]");
	input.placeholder = DELETE_PHRASE;
	const run = async () => {
		if (!typed(input.value)) return;
		hideSheet();
		await forgetSpace();
		await measure();
		toast("The model is deleted");
	};
	input.addEventListener("input", () => (go.disabled = !typed(input.value)));
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") run();
	});
	go.addEventListener("click", run);
	box.querySelector("[data-delete-cancel]").addEventListener("click", () => hideSheet());
	showSheet({
		title: "Delete the Same Space model?",
		text: "This frees its space on this device. Same Space stops until you download the model again. Your cards stay as they are.",
		tone: "danger",
		content: box,
	});
	setTimeout(() => input.focus({ preventScroll: true }), 50);
}

/** A card as it looks on the thread, small, that can't be opened from here. */
function previewTile(n) {
	const tile = tileEl(n);
	tile.classList.add("nebula-pick__tile");
	tile.querySelectorAll("[tabindex], a, button, input, video, audio").forEach((x) => {
		x.setAttribute("tabindex", "-1");
		if (x.matches("video, audio")) x.removeAttribute("controls");
	});
	return tile;
}

/** The list of nebulas: each one shows its first cards, and Review. */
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
		head.textContent = `${nebulaTitle(g.notes)} · ${g.notes.length} cards that feel alike`;
		const peek = document.createElement("div");
		peek.className = "nebula__peek";
		peek.setAttribute("aria-hidden", "true");
		for (const n of g.notes.slice(0, 4)) peek.append(previewTile(n));
		const review = document.createElement("button");
		review.type = "button";
		review.className = "btn btn--dark nebula__btn";
		review.textContent = "Review the cards";
		review.addEventListener("click", () => reviewNebula(g));
		item.append(head, peek, review);
		list.append(item);
	}
	showSheet({ title: "Nebulas", text: "Cards that feel alike and aren't in an Index yet. Review one to keep the cards you want in a new Index.", content: list, actions: [{ label: "Done", style: "white" }] });
}

/** One nebula, card by card: tap to leave a card out or take it back, name the Index, make it. */
function reviewNebula(g) {
	const picked = new Set(g.notes.map((n) => n.id));
	const box = document.createElement("div");
	box.className = "nebula-review";
	box.innerHTML = `<label class="nebula-review__label" for="nebula-name">Index name</label>
		<input class="nebula-review__name" id="nebula-name" type="text" maxlength="${MAX_INDEX_NAME}" autocomplete="off" />
		<div class="nebula-review__tools">
			<p class="nebula-review__count" aria-live="polite"></p>
			<button class="nebula-review__all" type="button"></button>
		</div>
		<div class="nebula-review__grid" role="group" aria-label="Cards in this nebula"></div>
		<div class="sheet__actions">
			<button class="btn btn--dark" type="button" data-nebula-make></button>
			<button class="btn btn--white" type="button" data-nebula-back>Back</button>
		</div>`;
	const name = box.querySelector("#nebula-name");
	name.value = freeIndexName(nebulaTitle(g.notes));
	const grid = box.querySelector(".nebula-review__grid");
	const count = box.querySelector(".nebula-review__count");
	const all = box.querySelector(".nebula-review__all");
	const make = box.querySelector("[data-nebula-make]");
	const paint = () => {
		const k = picked.size;
		count.textContent = `${k} of ${g.notes.length} chosen`;
		all.textContent = k === g.notes.length ? "Unselect all" : "Select all";
		make.textContent = k ? `Make an Index with ${k} card${k === 1 ? "" : "s"}` : "Choose some cards";
		make.disabled = !k || !cleanIndexName(name.value);
		grid.querySelectorAll(".nebula-pick").forEach((p) => p.setAttribute("aria-checked", String(picked.has(p.dataset.id))));
	};
	for (const n of g.notes) {
		const pick = document.createElement("div");
		pick.className = "nebula-pick";
		pick.dataset.id = n.id;
		pick.setAttribute("role", "checkbox");
		pick.setAttribute("tabindex", "0");
		pick.setAttribute("aria-label", shortName(n));
		pick.innerHTML = `<span class="nebula-pick__check" aria-hidden="true"><svg class="icon icon--12"><use href="#i-check" /></svg></span>`;
		pick.prepend(previewTile(n));
		const toggle = () => {
			if (picked.has(n.id)) picked.delete(n.id);
			else picked.add(n.id);
			paint();
		};
		pick.addEventListener("click", toggle);
		pick.addEventListener("keydown", (e) => {
			if (e.key === " " || e.key === "Enter") {
				e.preventDefault();
				toggle();
			}
		});
		grid.append(pick);
	}
	all.addEventListener("click", () => {
		if (picked.size === g.notes.length) picked.clear();
		else g.notes.forEach((n) => picked.add(n.id));
		paint();
	});
	name.addEventListener("input", paint);
	make.addEventListener("click", async () => {
		if (!picked.size || !cleanIndexName(name.value)) return;
		make.disabled = true;
		const made = await createIndex({ name: freeIndexName(name.value), noteIds: g.notes.filter((n) => picked.has(n.id)).map((n) => n.id) });
		markDirty({ now: true });
		toast(`Made the ${made.name} Index with ${picked.size} card${picked.size === 1 ? "" : "s"}`);
		renderAi();
		if (nebulas().length) showNebulas();
		else hideSheet();
	});
	box.querySelector("[data-nebula-back]").addEventListener("click", showNebulas);
	paint();
	showSheet({ title: `${g.notes.length} cards feel alike`, text: "Tap a card to leave it out. Tap it again to take it back.", content: box });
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
	$("#space-lost-btn").addEventListener("click", () => openSpaceSearch("is:lost"));
	initAiHistory();
	initFeelings();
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
	import("./whisper.js").then((m) => m.openWhisper(networkOk)).catch(noted("The Whisper settings could not be opened", { part: "Settings" }));
	measure();
	renderAi();
}
