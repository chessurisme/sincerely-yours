// Settings > AI: the Same Space model (download, its bar, done), placing
// the cards (the second bar), and the settings under them.
import { SPACE_IMAGE_MB, SPACE_MIN_CARDS, SPACE_TEXT_MB } from "../../config/constants.js";
import { cardsToGo, spaceReady } from "../../models/space.js";
import { downloadProgress, expectedMB, models } from "../../services/space/index.js";
import { $ } from "../dom.js";

const mb = (bytes) => Math.round(bytes / 1e6);
const fmt = (n) => n.toLocaleString();

/** "About 1 minute left", from the speed so far. */
function timeLeft(p) {
	const secs = (Date.now() - p.startedAt) / 1000;
	if (secs < 3 || !p.loaded) return "";
	const left = ((p.total - p.loaded) / (p.loaded / secs)) | 0;
	if (left < 10) return "Almost done";
	if (left < 60) return "Less than a minute left";
	const m = Math.round(left / 60);
	return m === 1 ? "About 1 minute left" : `About ${m} minutes left`;
}

function setBar(bar, fill, frac) {
	const pct = Math.max(0, Math.min(100, Math.round(frac * 100)));
	fill.style.width = `${pct}%`;
	bar.setAttribute("aria-valuenow", String(pct));
}

/**
 * Paints the page. `info`: { cards, placed, total, wantPicture, wifiOnly,
 * lostStar, nebulas, bytes, waiting }.
 */
export function renderAiPage(info) {
	const d = models.download;
	const p = downloadProgress();
	const ready = models.text && (!info.wantPicture || models.picture);
	$("#space-model-size").textContent = ready && info.bytes ? `${mb(info.bytes)} MB` : `~${expectedMB(info.wantPicture)} MB`;

	// Which models, so nobody has to guess what reads their cards.
	$("#space-model-names").textContent = `Words: all-MiniLM-L6-v2 (${SPACE_TEXT_MB} MB). Pictures: MobileCLIP S0 by Apple (${SPACE_IMAGE_MB} MB). Downloaded once from Hugging Face, then they work offline.`;

	const count = $("#space-model-count");
	count.hidden = spaceReady(info.cards);
	count.textContent = `Same Space opens at ${SPACE_MIN_CARDS} cards (you have ${fmt(info.cards)}). ${cardsToGo(info.cards) === 1 ? "One more to go." : `${cardsToGo(info.cards)} more to go.`} You can download it now; it'll be ready.`;

	$("#space-download").hidden = !d;
	if (d && p) {
		setBar($("#space-download-bar"), $("#space-download-fill"), p.loaded / p.total);
		$("#space-download-text").textContent = info.waiting ? "Waiting for a connection…" : `${mb(p.loaded)} of ${mb(p.total)} MB`;
		$("#space-download-time").textContent = info.waiting ? "" : timeLeft(p);
	}
	const done = $("#space-model-done");
	done.hidden = !!d || !models.text;
	$("#space-model-done-text").textContent = models.picture ? `Downloaded${info.bytes ? ` · ${mb(info.bytes)} MB` : ""}` : `Text model downloaded${info.bytes ? ` · ${mb(info.bytes)} MB` : ""}. The picture model comes once you have picture cards.`;
	const err = $("#space-model-error");
	err.hidden = !models.error || !!d;
	err.textContent = models.error;

	const dl = $("#space-download-btn");
	dl.hidden = !!d || ready;
	dl.textContent = models.text ? "Download the picture model" : models.error ? "Try again" : "Download";
	$("#space-cancel-btn").hidden = !d;

	// The second bar: cards placed.
	const placing = $("#space-placing");
	placing.hidden = !models.text || !info.total;
	if (!placing.hidden) {
		const all = info.placed >= info.total;
		$("#space-placing-total").textContent = `${fmt(info.placed)} of ${fmt(info.total)}`;
		setBar($("#space-placing-bar"), $("#space-placing-fill"), info.placed / info.total);
		$("#space-placing-text").textContent = all ? "Every card is placed." : "Same Space works for a card as soon as it's placed. This goes on while the app is open and idle.";
	}

	$("#toggle-space-wifi").setAttribute("aria-checked", String(info.wifiOnly));
	$("#toggle-space-star").setAttribute("aria-checked", String(info.lostStar));
	$("#space-nebulas-value").textContent = info.nebulas ? `${info.nebulas}` : "";
	$("#space-nebulas-btn").setAttribute("aria-disabled", String(!info.nebulas));
	$("#space-rebuild-btn").setAttribute("aria-disabled", String(!models.text || !!d));
	$("#space-delete-btn").setAttribute("aria-disabled", String(!models.text && !info.bytes));
	$("#space-delete-value").textContent = info.bytes ? `frees ${mb(info.bytes)} MB` : "";

	// The row on the Settings list: a small sign while the download runs.
	$("#ai-row-value").textContent = d && p ? `${Math.round((p.loaded / p.total) * 100)}%` : models.text ? "" : "Off";
}
