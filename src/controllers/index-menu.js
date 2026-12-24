// An Index's "…" menu, and what is in it: pin, rename, describe, delete.
import { cleanIndexName, liveEntries, MAX_INDEX_NAME, MAX_INDEX_NOTE } from "../models/index-rules.js";
import { changeIndex, deleteIndex, findIndex, pinIndex } from "../models/indexes.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { checkIndexes } from "./index-watch.js";
import { shareIndex } from "./index-share.js";
import { go, parseHash } from "./route.js";
import { markDirty } from "./sync.js";
import { hasMusic, isScope, playIndex } from "./index-music.js";
import { changed, countWords, el, indexById, noteById, redraw, sprite } from "./index-parts.js";
import { openSmart } from "./index-smart.js";
import { applySort, sortItems } from "./index-sort.js";

/** An Index's "…", on its row and on its page. */
export function moreButton(index, cls) {
	const more = el("button", cls);
	more.type = "button";
	more.innerHTML = sprite("ellipsis");
	more.setAttribute("aria-label", `More for ${index.name}`);
	more.setAttribute("aria-haspopup", "menu");
	more.title = "More";
	more.addEventListener("click", () => indexMenu(index, { anchor: more }));
	return more;
}

export async function togglePin(index) {
	await pinIndex(index.id);
	changed();
	// A section sits at the top of the Index it is in; a top Index at the top of the list.
	toast(findIndex(index.id)?.pinnedAt ? "Pinned to the top" : "Unpinned");
}

/** An Index's own menu: its "…", and a right-click on it in the list or on its page. */
export function indexMenu(index, { anchor = null, at = null } = {}) {
	anchor?.setAttribute("aria-expanded", "true");
	const music = hasMusic(index);
	openPopMenu({
		items: [
			...(music ? [{ id: "play", label: isScope(index) ? "Stop music" : "Play music", icon: isScope(index) ? "stop" : "play", key: "M" }, "-"] : []),
			{ id: "rename", label: "Rename", quick: "Rename", icon: "pencil", key: "R" },
			{ id: "note", label: index.note ? "Edit description" : "Add description", icon: "notebook-pen", key: "E" },
			{ id: "sort", label: "Sort", icon: "list-sort-descending", key: "O", sub: sortItems(index) },
			{ id: "smart", label: index.follow ? "Smart Indexer (on)…" : "Smart Indexer…", icon: "sparkles", key: "S" },
			{ id: "pin", label: index.pinnedAt ? "Unpin" : "Pin to top", quick: index.pinnedAt ? "Unpin" : "Pin", icon: index.pinnedAt ? "pin-off" : "pin", key: "P" },
			{ id: "share", label: "Share as a file…", quick: "Share", icon: "share-2", key: "F" },
			"-",
			{ id: "delete", label: "Delete Index", quick: "Delete", icon: "trash", key: "D", danger: true },
		],
		anchor,
		at,
		label: index.name,
		onClose: () => anchor?.setAttribute("aria-expanded", "false"),
		onPick: (id) => {
			if (id.startsWith("sort:")) return applySort(index, id);
			const run = { play: playIndex, rename: renameIndex, note: editNote, smart: openSmart, pin: togglePin, share: shareIndex, delete: confirmDelete }[id];
			return run?.(index);
		},
	});
}

export function renameIndex(index) {
	askText({
		title: "Rename Index",
		value: index.name,
		max: MAX_INDEX_NAME,
		label: "Index name",
		save: "Rename",
		onSave: async (v) => {
			const name = cleanIndexName(v);
			if (!name) return;
			await changeIndex(index.id, (x) => ({ ...x, name }));
			changed();
		},
	});
}

function editNote(index) {
	askText({
		title: index.note ? "Edit description" : "Add a description",
		value: index.note || "",
		max: MAX_INDEX_NOTE,
		label: "Description: what this Index is for",
		save: "Save",
		multiline: true,
		onSave: async (v) => {
			const text = v.trim().slice(0, MAX_INDEX_NOTE);
			await changeIndex(index.id, (x) => {
				const { note: _n, ...rest } = x;
				return text ? { ...rest, note: text } : rest;
			});
			changed();
		},
	});
}

function askText({ title, value, max, label, save, multiline = false, onSave }) {
	const input = el(multiline ? "textarea" : "input", "name-input index-create__name");
	if (!multiline) input.type = "text";
	else input.rows = 3;
	input.maxLength = max;
	input.value = value;
	input.setAttribute("aria-label", label);
	const submit = async () => {
		hideSheet(false, true);
		await onSave(input.value);
	};
	if (!multiline)
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				submit();
			}
		});
	showSheet({ title, content: input, actions: [{ label: save, style: "dark", close: false, onClick: submit }, { label: "Cancel", style: "white" }] });
	setTimeout(() => input.focus(), 350);
}

/**
 * An empty Index goes with one tap on Delete; one that points to anything asks
 * for its name to be typed first.
 */
export function confirmDelete(index) {
	const remove = async () => {
		await deleteIndex(index.id);
		markDirty({ now: true });
		checkIndexes();
		toast(live.length ? "Index deleted. Your cards are all still here." : "Index deleted");
		const { path } = parseHash();
		if (path === `index/${index.id}`) go("index", { replace: true });
		else redraw();
	};
	const live = liveEntries(index, noteById(), indexById());
	if (!live.length) {
		showSheet({
			title: "Delete empty Index?",
			text: `Delete “${index.name}”? Nothing is in it.`,
			actions: [
				{ label: "Delete Index", style: "outline-danger", onClick: remove },
				{ label: "Cancel", style: "white" },
			],
		});
		return;
	}
	// Typing the name first keeps an Index from going by a slip of the finger.
	const wrap = el("div", "ask-name");
	const input = el("input", "name-input ask-name__input ask-name__input--danger");
	Object.assign(input, { type: "text", placeholder: index.name, autocomplete: "off", spellcheck: false });
	input.setAttribute("aria-label", `Type ${index.name} to delete it`);
	wrap.append(input);
	const matches = () => cleanIndexName(input.value).toLowerCase() === index.name.toLowerCase();
	const submit = async () => {
		if (!matches()) {
			input.focus();
			return;
		}
		hideSheet();
		await remove();
	};
	showSheet({
		tone: "danger",
		title: "Delete Index",
		text: `“${index.name}” has ${countWords(index)}. Only the Index goes: its cards and sections all stay. Type its name to delete it.`,
		content: wrap,
		actions: [
			{ label: "Delete Index", style: "ghost", close: false, onClick: submit },
			{ label: "Cancel", style: "white" },
		],
	});
	const btn = wrap.parentElement.querySelector(".sheet__actions .btn");
	btn.disabled = true;
	input.addEventListener("input", () => (btn.disabled = !matches()));
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			submit();
		}
	});
	setTimeout(() => input.focus(), 350);
}
