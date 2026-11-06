// Syncing a song's lyrics by hand, in its Lyrics tab (./lyrics.js): the user
// plays the song and taps Mark as each line begins, or types a line's time
// ("1:02.35"). − and + move a line a tenth of a second; "All" moves every
// line at once (for LRCLIB's timing that's a touch early or late). Tapping a
// timed line's words, while the song plays, jumps the song there to check it.
// Saved, the timing is the note's own (`lyricsSynced`), and the lyrics follow
// the song with it (controllers/reader/lyrics.js saves it).
import { nowPlaying, playingTime } from "../../models/now-playing.js";
import { lineAt, lrcTime, readTime, timedLines, toLrc } from "../../services/lyrics.js";
import { toast } from "../components/sheet.js";
import { $ } from "../dom.js";

const box = $("#lyrics");
const pane = box.closest(".notes-pane") || box.parentElement;

// The lyrics being synced: { id, lines: [{ text, start }], next, onSave, onCancel }, or null.
let editing = null;
let frame = 0;

/** Whether card `id`'s lyrics are being synced (the tab isn't redrawn under the user then). */
export const isSyncing = (id) => !!editing && editing.id === id;

/** Stops syncing, without saving. */
export function stopSyncing() {
	editing = null;
	cancelAnimationFrame(frame);
	frame = 0;
}

/** The lines to sync: the timed ones kept, or else the lyrics' lines, untimed. */
function linesOf(n) {
	const timed = timedLines(n.lyricsSynced);
	if (timed.length) return timed.map((l) => ({ text: l.text, start: l.start }));
	return (n.lyrics || "")
		.split("\n")
		.map((l) => l.replace(/\s+/g, " ").trim())
		.filter(Boolean)
		.map((text) => ({ text, start: NaN }));
}

function smallButton(action, label, text, extra = "") {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `lyrics-sync__nudge${extra}`;
	b.dataset.sync = action;
	b.setAttribute("aria-label", label);
	b.title = label;
	b.textContent = text;
	return b;
}

function button(action, label, icon, primary = false) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `lyrics__btn${primary ? " lyrics__btn--primary" : ""}`;
	b.dataset.sync = action;
	b.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-${icon}" /></svg><span></span>`;
	b.lastElementChild.textContent = label;
	return b;
}

/**
 * Opens the syncing of card `n`'s lyrics in its Lyrics tab. `onSave(lrc)` is
 * given the timed lyrics; `onCancel()` puts the tab back as it was.
 */
export function syncLyrics(n, { onSave, onCancel, canPlay }) {
	const lines = linesOf(n);
	if (!lines.length) return toast("Add the lyrics first");
	const firstUntimed = lines.findIndex((l) => !Number.isFinite(l.start));
	editing = { id: n.id, lines, next: firstUntimed < 0 ? 0 : firstUntimed, onSave, onCancel };

	const help = Object.assign(document.createElement("p"), {
		className: "lyrics__say",
		textContent: "Play the song, and tap Mark as each line begins. Or tap a time to type it, like 1:02.35.",
	});
	const clock = Object.assign(document.createElement("span"), { className: "lyrics-sync__clock", textContent: "--:--.--" });
	clock.setAttribute("aria-live", "off");
	const top = document.createElement("div");
	top.className = "lyrics-sync__top";
	top.append(clock);
	if (canPlay) top.append(button("play", "Play the song", "play"));
	top.append(
		smallButton("all-minus", "Move every line 0.5 seconds earlier", "All −0.5s", " lyrics-sync__nudge--wide"),
		smallButton("all-plus", "Move every line 0.5 seconds later", "All +0.5s", " lyrics-sync__nudge--wide"),
	);

	const list = document.createElement("ol");
	list.className = "lyrics-sync__lines";
	lines.forEach((l, i) => {
		const row = document.createElement("li");
		row.className = "lyrics-sync__line";
		row.dataset.i = String(i);
		const time = document.createElement("input");
		time.className = "lyrics-sync__time";
		time.inputMode = "decimal";
		time.placeholder = "--:--.--";
		time.setAttribute("aria-label", `When line ${i + 1} begins`);
		const words = Object.assign(document.createElement("button"), { type: "button", className: "lyrics-sync__words", textContent: l.text });
		words.dataset.sync = "pick";
		row.append(time, words, smallButton("minus", "0.1 seconds earlier", "−"), smallButton("plus", "0.1 seconds later", "+"));
		list.append(row);
	});

	const foot = document.createElement("div");
	foot.className = "lyrics-sync__foot";
	const marks = document.createElement("div");
	marks.className = "lyrics__btns";
	marks.append(button("mark", "Mark", "check", true), button("undo", "Back a line", "rotate-ccw"));
	const ends = document.createElement("div");
	ends.className = "lyrics__btns";
	ends.append(button("save", "Save timing", "check"), button("cancel", "Cancel", "x"));
	foot.append(marks, ends);

	box.replaceChildren(Object.assign(document.createElement("div"), { className: "lyrics-sync" }));
	box.firstElementChild.append(help, top, list, foot);
	draw();
	pane.scrollTop = 0;
	tick();
}

/** Shows each line's time, and which is marked next. */
function draw() {
	if (!editing) return;
	for (const row of box.querySelectorAll(".lyrics-sync__line")) {
		const i = Number(row.dataset.i);
		const l = editing.lines[i];
		const input = row.querySelector(".lyrics-sync__time");
		if (document.activeElement !== input) input.value = Number.isFinite(l.start) ? lrcTime(l.start) : "";
		input.classList.remove("is-wrong");
		row.classList.toggle("is-next", i === editing.next);
	}
}

function keepInView(i) {
	const row = box.querySelector(`.lyrics-sync__line[data-i="${i}"]`);
	if (!row) return;
	const top = row.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
	pane.scrollTo({ top: Math.max(0, top - pane.clientHeight * 0.35), behavior: "smooth" });
}

/** The clock, and the line playing by the times set so far. */
function tick() {
	frame = 0;
	if (!editing || !box.querySelector(".lyrics-sync")) return;
	const t = editing.id === nowPlaying.id ? playingTime() : -1;
	const clock = box.querySelector(".lyrics-sync__clock");
	if (clock) clock.textContent = t >= 0 ? lrcTime(t) : "--:--.--";
	const timed = editing.lines.map((l, i) => ({ ...l, i })).filter((l) => Number.isFinite(l.start)).sort((a, b) => a.start - b.start);
	const withEnds = timed.map((l, k) => ({ ...l, end: timed[k + 1] ? timed[k + 1].start : l.start + 6 }));
	const at = t >= 0 ? lineAt(withEnds, t) : -1;
	const now = at >= 0 ? withEnds[at].i : -1;
	for (const row of box.querySelectorAll(".lyrics-sync__line")) row.classList.toggle("is-now", Number(row.dataset.i) === now);
	frame = requestAnimationFrame(tick);
}

function mark() {
	const t = editing.id === nowPlaying.id ? playingTime() : -1;
	if (t < 0) return toast(nowPlaying.id === editing.id ? "This player doesn't say where the song is. Type the times instead" : "Play the song first");
	if (editing.next >= editing.lines.length) return toast("Every line is marked. Save the timing");
	editing.lines[editing.next].start = t;
	editing.next++;
	draw();
	keepInView(Math.min(editing.next, editing.lines.length - 1));
}

function undo() {
	if (editing.next <= 0) return;
	editing.next--;
	editing.lines[editing.next].start = NaN;
	draw();
	keepInView(editing.next);
}

function save() {
	const { lines } = editing;
	const missing = lines.findIndex((l) => !Number.isFinite(l.start));
	if (missing >= 0) {
		keepInView(missing);
		return toast(`Line ${missing + 1} has no time yet`);
	}
	const early = lines.findIndex((l, i) => i > 0 && l.start < lines[i - 1].start);
	if (early >= 0) {
		keepInView(early);
		box.querySelector(`.lyrics-sync__line[data-i="${early}"] .lyrics-sync__time`)?.classList.add("is-wrong");
		return toast(`Line ${early + 1} begins before the line above it`);
	}
	const { onSave } = editing;
	const lrc = toLrc(lines);
	stopSyncing();
	onSave(lrc);
}

box.addEventListener("click", (e) => {
	const btn = e.target.closest("[data-sync]");
	if (!btn || !editing) return;
	const row = btn.closest(".lyrics-sync__line");
	const i = row ? Number(row.dataset.i) : -1;
	const what = btn.dataset.sync;
	if (what === "mark") mark();
	else if (what === "undo") undo();
	else if (what === "save") save();
	else if (what === "cancel") {
		const { onCancel } = editing;
		stopSyncing();
		onCancel();
	} else if (what === "play") document.dispatchEvent(new CustomEvent("music:play", { detail: { id: editing.id } }));
	else if (what === "minus" || what === "plus") {
		const l = editing.lines[i];
		if (!Number.isFinite(l.start)) return toast("Mark this line first, or type its time");
		l.start = Math.max(0, l.start + (what === "plus" ? 0.1 : -0.1));
		draw();
	} else if (what === "all-minus" || what === "all-plus") {
		const by = what === "all-plus" ? 0.5 : -0.5;
		for (const l of editing.lines) if (Number.isFinite(l.start)) l.start = Math.max(0, l.start + by);
		draw();
	} else if (what === "pick") {
		// The next line to mark; timed, and the song playing, the song goes there to check it.
		editing.next = i;
		const l = editing.lines[i];
		if (Number.isFinite(l.start) && editing.id === nowPlaying.id && playingTime() >= 0) {
			document.dispatchEvent(new CustomEvent("music:seek", { detail: { id: editing.id, seconds: l.start } }));
		}
		draw();
	}
});

// A typed time: kept once it reads as one ("1:02.35", "62.4"); cleared, the line is untimed again.
box.addEventListener("change", (e) => {
	const input = e.target.closest(".lyrics-sync__time");
	if (!input || !editing) return;
	const i = Number(input.closest(".lyrics-sync__line").dataset.i);
	const text = input.value.trim();
	const t = readTime(text);
	if (!text) editing.lines[i].start = NaN;
	else if (Number.isFinite(t)) editing.lines[i].start = t;
	else {
		input.classList.add("is-wrong");
		return toast("Type a time like 1:02.35");
	}
	draw();
});

box.addEventListener("keydown", (e) => {
	const input = e.target.closest(".lyrics-sync__time");
	if (input && e.key === "Enter") {
		e.preventDefault();
		input.blur();
	}
});
