// "Change Date" sheet: a date + hour + minute wheel picker.
import { dayShortLabel } from "../../utils/dates.js";

const picker = document.getElementById("date-picker");
const backdrop = document.getElementById("sheet-backdrop");
const dateCol = document.getElementById("wheel-date");
const hoursCol = document.getElementById("wheel-date-hours");
const minsCol = document.getElementById("wheel-date-minutes");
const saveBtn = document.getElementById("date-picker-save");
const cancelBtn = document.getElementById("date-picker-cancel");
const closeBtn = document.getElementById("date-picker-close");

const ROW = 20;
const DAYS_BACK = 1095; // ~3 years
const DAYS_FWD = 0; // Present day is the latest selectable date.

let built = false;
let anchor = startOfDay(new Date());
let handlers = {};

function startOfDay(d) {
	const x = new Date(d);
	x.setHours(0, 0, 0, 0);
	return x;
}

function dateAt(i) {
	const d = new Date(anchor);
	d.setDate(d.getDate() + (i - DAYS_BACK));
	return d;
}

function buildDateCol() {
	dateCol.innerHTML = "";
	const total = DAYS_BACK + DAYS_FWD + 1;
	for (let i = 0; i < total; i++) {
		const d = document.createElement("div");
		d.className = "wheel__item";
		d.textContent = dayShortLabel(dateAt(i));
		dateCol.appendChild(d);
	}
}

function buildNumCol(col, count) {
	col.innerHTML = "";
	for (let i = 0; i < count; i++) {
		const d = document.createElement("div");
		d.className = "wheel__item";
		d.textContent = String(i).padStart(2, "0");
		col.appendChild(d);
	}
}

function indexOf(col) {
	return Math.max(0, Math.min(col.children.length - 1, Math.round(col.scrollTop / ROW)));
}

function paint() {
	[dateCol, hoursCol, minsCol].forEach((col) => {
		const i = indexOf(col);
		Array.from(col.children).forEach((c, k) => c.classList.toggle("wheel__item--on", k === i));
	});
}

function scrollTo(col, i, smooth) {
	col.scrollTo({ top: i * ROW, behavior: smooth ? "smooth" : "auto" });
}

function onScroll() {
	paint();
}

function keyNudge(col) {
	return (e) => {
		if (e.key === "ArrowUp") {
			e.preventDefault();
			scrollTo(col, indexOf(col) - 1, true);
		}
		if (e.key === "ArrowDown") {
			e.preventDefault();
			scrollTo(col, indexOf(col) + 1, true);
		}
	};
}

function currentValue() {
	const d = dateAt(indexOf(dateCol));
	d.setHours(indexOf(hoursCol), indexOf(minsCol), 0, 0);
	return d;
}

function ensureBuilt() {
	if (built) return;
	buildNumCol(hoursCol, 24);
	buildNumCol(minsCol, 60);
	[dateCol, hoursCol, minsCol].forEach((col) => {
		col.addEventListener("scroll", onScroll, { passive: true });
		col.addEventListener("keydown", keyNudge(col));
	});
	saveBtn.addEventListener("click", () => {
		const v = currentValue();
		closeDatePicker({ immediate: true });
		handlers.onSave && handlers.onSave(v);
	});
	cancelBtn.addEventListener("click", () => closeDatePicker());
	closeBtn.addEventListener("click", () => closeDatePicker());
	built = true;
}

let closing = 0;
export function openDatePicker({ date = new Date(), onSave } = {}) {
	ensureBuilt();
	clearTimeout(closing);
	picker.classList.remove("is-closing");
	backdrop.classList.remove("is-closing");
	handlers = { onSave };

	anchor = startOfDay(new Date());
	buildDateCol();
	const dayIndex = Math.round((startOfDay(date) - anchor) / 86400000) + DAYS_BACK;
	const clampedDay = Math.max(0, Math.min(dateCol.children.length - 1, dayIndex));

	picker.hidden = false;
	backdrop.hidden = false;
	backdrop.onclick = () => closeDatePicker();
	// Layout has to exist before scrollTop sticks.
	requestAnimationFrame(() => {
		scrollTo(dateCol, clampedDay, false);
		scrollTo(hoursCol, date.getHours(), false);
		scrollTo(minsCol, date.getMinutes(), false);
		paint();
		dateCol.focus({ preventScroll: true });
	});
}

export function closeDatePicker({ immediate = false } = {}) {
	if (picker.hidden) return;
	backdrop.onclick = null;
	clearTimeout(closing);
	if (immediate) {
		picker.hidden = true;
		backdrop.hidden = true;
		picker.classList.remove("is-closing");
		backdrop.classList.remove("is-closing");
		return;
	}
	picker.classList.add("is-closing");
	backdrop.classList.add("is-closing");
	closing = setTimeout(() => {
		picker.hidden = true;
		backdrop.hidden = true;
		picker.classList.remove("is-closing");
		backdrop.classList.remove("is-closing");
	}, 320);
}

document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && !picker.hidden) closeDatePicker();
});
