// "Change Date" sheet: a box to type a date in ("Dec 25", "yesterday 9 pm"),
// a month calendar to tap a day on, and hour + minute wheels for the time.
// Days run from about three years back up to today (a note can't be dated in
// the future). With `future` it picks a day ahead, with no time: tomorrow to
// about three years on (controllers/come-back.js).
import { nextTime } from "../../models/come-back.js";
import { readTypedDateTime } from "../../models/typed-date.js";

const picker = document.getElementById("date-picker");
const backdrop = document.getElementById("sheet-backdrop");
const monthLabel = document.getElementById("cal-month");
const daysGrid = document.getElementById("cal-days");
const prevBtn = document.getElementById("cal-prev");
const nextBtn = document.getElementById("cal-next");
const hoursCol = document.getElementById("wheel-date-hours");
const minsCol = document.getElementById("wheel-date-minutes");
const saveBtn = document.getElementById("date-picker-save");
const cancelBtn = document.getElementById("date-picker-cancel");
const closeBtn = document.getElementById("date-picker-close");
const typed = document.getElementById("date-picker-type");
const typedHint = document.getElementById("date-picker-hint");
const title = document.getElementById("date-picker-title");
const timeRow = picker.querySelector(".cal__time");

const ROW = 20;
const DAYS_BACK = 1095; // ~3 years, and as far ahead with `future`
const EXAMPLE = typed.placeholder;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

let built = false;
let handlers = {};
let future = false;
let chosen = startOfDay(new Date()); // the day picked
let shown = monthOf(chosen); // the first of the month on screen

function startOfDay(d) {
	const x = new Date(d);
	x.setHours(0, 0, 0, 0);
	return x;
}
function monthOf(d) {
	return new Date(d.getFullYear(), d.getMonth(), 1);
}
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function limits() {
	const last = startOfDay(new Date());
	if (future) {
		const first = new Date(last);
		first.setDate(first.getDate() + 1);
		last.setDate(last.getDate() + DAYS_BACK);
		return { first, last };
	}
	const first = new Date(last);
	first.setDate(first.getDate() - DAYS_BACK);
	return { first, last };
}

// ── The calendar ──────────────────────────────────────────────────────────

function renderMonth({ focus = false } = {}) {
	const { first, last } = limits();
	monthLabel.textContent = `${MONTHS[shown.getMonth()]} ${shown.getFullYear()}`;
	prevBtn.disabled = shown <= monthOf(first);
	nextBtn.disabled = shown >= monthOf(last);
	const today = startOfDay(new Date());
	const lead = shown.getDay(); // blank cells before the 1st (weeks start on Sunday)
	const count = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
	const cells = [];
	for (let i = 0; i < lead; i++) cells.push(Object.assign(document.createElement("span"), { className: "cal__blank" }));
	for (let day = 1; day <= count; day++) {
		const d = new Date(shown.getFullYear(), shown.getMonth(), day);
		const b = document.createElement("button");
		b.type = "button";
		b.className = "cal__day";
		b.textContent = String(day);
		b.dataset.day = String(day);
		b.setAttribute("aria-label", d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
		const on = sameDay(d, chosen);
		b.setAttribute("aria-pressed", String(on));
		b.tabIndex = on ? 0 : -1;
		if (sameDay(d, today)) b.classList.add("cal__day--today");
		b.disabled = d < first || d > last;
		cells.push(b);
	}
	daysGrid.replaceChildren(...cells);
	if (focus) (daysGrid.querySelector('[aria-pressed="true"]') || daysGrid.querySelector(".cal__day:not(:disabled)"))?.focus();
}

function choose(d, opts) {
	const { first, last } = limits();
	if (d < first || d > last) return;
	chosen = startOfDay(d);
	shown = monthOf(chosen);
	renderMonth(opts);
}

function step(months) {
	shown = new Date(shown.getFullYear(), shown.getMonth() + months, 1);
	renderMonth();
}

function onDayKey(e) {
	const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
	if (!(e.key in moves)) return;
	e.preventDefault();
	const d = new Date(chosen);
	d.setDate(d.getDate() + moves[e.key]);
	choose(d, { focus: true });
}

// ── Typing a date ─────────────────────────────────────────────────────────

function onTyped() {
	const text = typed.value.trim();
	if (!text) {
		typedHint.textContent = "";
		return;
	}
	const read = readTypedDateTime(text);
	if (!read) {
		typedHint.textContent = `Try a date like Dec 25, 12/25/2026 or ${future ? "tomorrow" : "yesterday"}.`;
		return;
	}
	const { first, last } = limits();
	if (future) read.date = nextTime(read.date, text);
	if (read.date > last) {
		typedHint.textContent = future ? "That's more than three years away." : "A card can't be dated in the future.";
		return;
	}
	if (read.date < first) {
		typedHint.textContent = future ? "Pick a day after today." : "That's more than three years back.";
		return;
	}
	choose(read.date);
	if (read.time && !future) {
		scrollTo(hoursCol, read.time[0], false);
		scrollTo(minsCol, read.time[1], false);
		paint();
	}
	typedHint.textContent = read.date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) + (read.time && !future ? `, ${String(read.time[0]).padStart(2, "0")}:${String(read.time[1]).padStart(2, "0")}` : "");
}

// ── The time wheels ───────────────────────────────────────────────────────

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
	[hoursCol, minsCol].forEach((col) => {
		const i = indexOf(col);
		Array.from(col.children).forEach((c, k) => c.classList.toggle("wheel__item--on", k === i));
	});
}

function scrollTo(col, i, smooth) {
	col.scrollTo({ top: i * ROW, behavior: smooth ? "smooth" : "auto" });
}

function keyNudge(col) {
	return (e) => {
		if (e.key === "ArrowUp" || e.key === "ArrowDown") {
			e.preventDefault();
			scrollTo(col, indexOf(col) + (e.key === "ArrowUp" ? -1 : 1), true);
		}
	};
}

function currentValue() {
	const d = new Date(chosen);
	d.setHours(indexOf(hoursCol), indexOf(minsCol), 0, 0);
	return d;
}

function ensureBuilt() {
	if (built) return;
	buildNumCol(hoursCol, 24);
	buildNumCol(minsCol, 60);
	[hoursCol, minsCol].forEach((col) => {
		col.addEventListener("scroll", paint, { passive: true });
		col.addEventListener("keydown", keyNudge(col));
	});
	daysGrid.addEventListener("click", (e) => {
		const b = e.target.closest(".cal__day");
		if (b && !b.disabled) choose(new Date(shown.getFullYear(), shown.getMonth(), Number(b.dataset.day)), { focus: true });
	});
	daysGrid.addEventListener("keydown", onDayKey);
	prevBtn.addEventListener("click", () => step(-1));
	nextBtn.addEventListener("click", () => step(1));
	saveBtn.addEventListener("click", () => {
		const v = currentValue();
		closeDatePicker({ immediate: true });
		handlers.onSave && handlers.onSave(v);
	});
	typed.addEventListener("input", onTyped);
	typed.addEventListener("keydown", (e) => {
		if (e.key !== "Enter") return;
		e.preventDefault();
		onTyped();
		if (readTypedDateTime(typed.value) || !typed.value.trim()) saveBtn.click();
	});
	cancelBtn.addEventListener("click", () => closeDatePicker());
	closeBtn.addEventListener("click", () => closeDatePicker());
	built = true;
}

let closing = 0;
export function openDatePicker({ date = new Date(), future: ahead = false, onSave } = {}) {
	ensureBuilt();
	clearTimeout(closing);
	picker.classList.remove("is-closing");
	backdrop.classList.remove("is-closing");
	handlers = { onSave };
	future = ahead;
	title.textContent = future ? "Bring back on" : "Change Date";
	timeRow.hidden = future;
	typed.placeholder = future ? "Dec 25, or tomorrow" : EXAMPLE;

	const { first, last } = limits();
	const day = startOfDay(date);
	chosen = day < first ? first : day > last ? last : day;
	shown = monthOf(chosen);
	renderMonth();
	typed.value = "";
	typedHint.textContent = "";

	picker.hidden = false;
	backdrop.hidden = false;
	backdrop.onclick = () => closeDatePicker();
	// Layout has to exist before scrollTop sticks.
	requestAnimationFrame(() => {
		scrollTo(hoursCol, date.getHours(), false);
		scrollTo(minsCol, date.getMinutes(), false);
		paint();
		daysGrid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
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
