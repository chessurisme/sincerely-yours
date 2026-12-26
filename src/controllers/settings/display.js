// Settings > Display: theme, text size, dates, wrapping and columns.
import { db } from "../../models/db.js";
import { nestedOpen, setNestedOpen } from "../../models/nested-open.js";
import { state } from "../../models/state.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { prefersDark } from "../../views/media-queries.js";
import { applyBlocks, applyTextSize, applyTheme, renderBlockOptions, renderDatesToggle, renderTextSizeOptions, renderThemeOptions, toggleDates, toggleWrap } from "../../views/settings/display.js";
import { layoutCards, scheduleLayout } from "../../views/thread/masonry.js";
import { renderThread } from "../../views/thread/thread.js";
import { maskedSwap } from "../../utils/motion.js";

export async function setTheme(value) {
	state.theme = value;
	await db.setSetting("theme", value);
	// The new colours spread out through a circle from where it was tapped.
	maskedSwap(() => {
		applyTheme();
		renderThemeOptions();
	});
}

async function setWrap(on) {
	state.wrap = on;
	applyBlocks();
	renderBlockOptions();
	scheduleLayout();
	await db.setSetting("wrap", on);
}

export async function setTextSize(value) {
	state.textSize = value;
	await db.setSetting("textSize", value);
	applyTextSize();
	renderTextSizeOptions();
}

export function initSettingsDisplay() {
	// Only matters while the setting is "system" — light/dark stay put either way.
	prefersDark.addEventListener("change", () => {
		if (state.theme === "system") applyTheme();
	});
	toggleDates.addEventListener("click", async () => {
		state.showDates = !state.showDates;
		renderDatesToggle();
		await db.setSetting("showDates", state.showDates);
		renderThread({ keepScroll: true });
	});

	// The maximum column count for Cards.
	$("#columns-options").addEventListener("click", async (e) => {
		const b = e.target.closest("[data-columns-option]");
		if (!b) return;
		state.columns = Number(b.dataset.columnsOption);
		renderBlockOptions();
		layoutCards();
		await db.setSetting("columns", state.columns);
	});
	$("#columns-options").addEventListener("keydown", (e) => {
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		e.preventDefault();
		const options = [3, 4, 5];
		const step = e.key === "ArrowRight" ? 1 : -1;
		const value = options[(options.indexOf(state.columns) + step + options.length) % options.length];
		const next = $(`#columns-options [data-columns-option="${value}"]`);
		next.click();
		next.focus();
	});

	// One or two columns on a phone: Cards, and Masonry in an Index.
	$("#phone-columns-options").addEventListener("click", async (e) => {
		const b = e.target.closest("[data-phone-columns-option]");
		if (!b) return;
		state.phoneColumns = Number(b.dataset.phoneColumnsOption);
		renderBlockOptions();
		layoutCards();
		await db.setSetting("phoneColumns", state.phoneColumns);
	});
	$("#phone-columns-options").addEventListener("keydown", (e) => {
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		e.preventDefault();
		const next = $(`#phone-columns-options [data-phone-columns-option="${state.phoneColumns === 2 ? 1 : 2}"]`);
		next.click();
		next.focus();
	});

	// Where a card's own card or note opens: a split beside it, or a new tab.
	$("#nested-options").addEventListener("click", (e) => {
		const b = e.target.closest("[data-nested-option]");
		if (!b) return;
		setNestedOpen(b.dataset.nestedOption);
		renderBlockOptions();
	});
	$("#nested-options").addEventListener("keydown", (e) => {
		if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
		e.preventDefault();
		const next = $(`#nested-options [data-nested-option="${nestedOpen() === "tab" ? "split" : "tab"}"]`);
		next.click();
		next.focus();
	});

	toggleWrap.addEventListener("click", () => setWrap(!state.wrap));
	document.addEventListener("keydown", (e) => {
		// e.code, so it's the Z key on any layout (Alt+Z types "Ω" on a Mac).
		if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== "KeyZ") return;
		e.preventDefault();
		setWrap(!state.wrap);
		toast(state.wrap ? "Tables and code wrap" : "Tables and code scroll sideways");
	});
}
