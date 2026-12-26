// Settings > Display: theme, text size, dates, wrapping and columns.
import { nestedOpen } from "../../models/nested-open.js";
import { state } from "../../models/state.js";
import { $, $$ } from "../dom.js";
import { prefersDark } from "../media-queries.js";

const metaThemeColors = $$('meta[name="theme-color"]');

function resolvedTheme() {
	return state.theme === "system" ? (prefersDark.matches ? "dark" : "light") : state.theme;
}

export function applyTheme() {
	const resolved = resolvedTheme();
	document.documentElement.dataset.theme = resolved;
	const color = resolved === "dark" ? "#0d1413" : "#f3f7f6";
	metaThemeColors.forEach((el) => el.setAttribute("content", color));
}

export function renderThemeOptions() {
	$$("#theme-options [data-theme-option]").forEach((el) => {
		el.setAttribute("aria-checked", String(el.dataset.themeOption === state.theme));
	});
}

export function applyTextSize() {
	document.documentElement.dataset.textSize = state.textSize;
}

export const toggleDates = $("#toggle-dates");
export function renderDatesToggle() {
	toggleDates.setAttribute("aria-checked", String(state.showDates));
}

// Display > Wrap tables and code (Alt+Z anywhere): an attribute on <html> the
// card and reader CSS reads. Off by default: wide tables and code keep their
// lines and scroll sideways.
export const toggleWrap = $("#toggle-wrap");

export function applyBlocks() {
	document.documentElement.dataset.wrap = state.wrap ? "on" : "off";
}

export function renderBlockOptions() {
	toggleWrap.setAttribute("aria-checked", String(state.wrap));
	const nested = nestedOpen();
	$$("#nested-options [data-nested-option]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.nestedOption === nested)));
	$$("#phone-columns-options [data-phone-columns-option]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.phoneColumnsOption) === state.phoneColumns)));
	$$("#columns-options [data-columns-option]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.columnsOption) === state.columns)));
}

export function renderTextSizeOptions() {
	$$("#text-size-options [data-text-size-option]").forEach((el) => {
		el.setAttribute("aria-checked", String(el.dataset.textSizeOption === state.textSize));
	});
}
