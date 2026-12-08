// Links between notes: `[[Note title]]` (or `[[note id]]` for a note with no
// title). In the body editor the text stays as typed; a decoration shows it
// as a capsule (paper icon + the note's name) whenever the cursor is outside
// it, and typing `[[` opens a list of notes to pick from, or to create a new
// one with that title. Cards and the reader render the same syntax through
// utils/markdown.js; views/note-links.js resolves it to a note (resolveWikilinks).
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { changedRanges, redoBlocks, textblocksIn } from "./changed-blocks.js";
import { stagger } from "../../utils/motion.js";
import { wikiIcon, wikiProvider } from "./wiki-provider.js";

export { resolveWikilink, setWikiProvider, WIKI_ICON, wikiIcon } from "./wiki-provider.js";

const LINK_RE = /\[\[([^[\]\n]+)\]\]/g;
const OPEN_RE = /\[\[([^[\]\n]{0,60})$/;

// Ctrl (Cmd on a Mac) with a click follows a link while writing; a plain click
// edits it. controllers/note-links.js opens the note, in a new tab on a computer.
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const OPEN_HINT = MAC ? "⌘ + Click to open" : "Ctrl + Click to open";
const wantsOpen = (e) => e.button === 0 && (MAC ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey;
function openLink(from, target) {
	from.dispatchEvent(new CustomEvent("sy-wikilink-open", { bubbles: true, detail: { target } }));
}

function capsule(label, missing, type, target, struck, linkState = "") {
	const span = document.createElement("span");
	span.className = "wikilink wikilink--editor" + (missing ? " wikilink--missing" : "") + (struck ? " wikilink--done" : "") + (linkState === "deleted" || linkState === "private" ? ` wikilink--${linkState}` : "");
	span.contentEditable = "false";
	span.title = OPEN_HINT;
	span.addEventListener("mousedown", (e) => {
		if (!wantsOpen(e)) return;
		e.preventDefault();
		e.stopPropagation();
		openLink(span, target);
	});
	span.innerHTML = wikiIcon(type);
	const text = document.createElement("span");
	text.className = "wikilink__label";
	text.textContent = label;
	span.append(text);
	return span;
}

/** The capsules (or raw text, under the cursor) for the links in one textblock. */
function blockDecorations(block, blockPos, selection) {
	const decos = [];
	block.forEach((node, offset) => {
		if (!node.isText || !node.text.includes("[[")) return;
		const pos = blockPos + 1 + offset;
		// The capsule is a widget beside the text, so a ~~strike~~ on the words has to be passed to it.
		const marked = node.marks.some((m) => m.type.name === "strike");
		for (const m of node.text.matchAll(LINK_RE)) {
			const from = pos + m.index;
			const to = from + m[0].length;
			// The cursor in it: show the raw text, tinted, so it can be edited.
			if (selection.from <= to && selection.to >= from) {
				decos.push(Decoration.inline(from, to, { class: "wikilink-raw" }));
				continue;
			}
			const target = m[1].trim();
			const hit = wikiProvider().resolve(target);
			decos.push(Decoration.inline(from, to, { class: "wikilink-hidden" }));
			const struck = marked || !!hit?.done;
			decos.push(Decoration.widget(from, () => capsule(hit ? hit.label : target, !hit, hit && hit.type, target, struck, hit && hit.state), { side: -1, key: `wl-${target}-${!!hit}-${(hit && hit.type) || ""}-${struck}-${(hit && hit.state) || ""}-${hit ? hit.label : ""}` }));
		}
	});
	return decos;
}

function decorations(doc, selection) {
	const decos = [];
	doc.descendants((node, pos) => {
		if (!node.isTextblock) return true;
		decos.push(...blockDecorations(node, pos, selection));
		return false;
	});
	return DecorationSet.create(doc, decos);
}

/**
 * The decorations after `tr`: only the lines it changed, and the lines the
 * cursor left and went to (a capsule opens or closes there), are done again.
 */
function nextDecorations(tr, old, prev, state) {
	if (tr.getMeta(key)) return decorations(state.doc, state.selection);
	if (!tr.docChanged && !tr.selectionSet) return old;
	const { selection } = state;
	const ranges = tr.docChanged ? changedRanges(tr) : [];
	ranges.push([tr.mapping.map(prev.selection.from, -1), tr.mapping.map(prev.selection.to, 1)], [selection.from, selection.to]);
	const set = tr.docChanged ? old.map(tr.mapping, tr.doc) : old;
	return redoBlocks(set, state.doc, textblocksIn(state.doc, ranges), (node, pos) => blockDecorations(node, pos, selection));
}

// ---- The `[[` picker ----------------------------------------------------------

const key = new PluginKey("wikilinks");

class Picker {
	constructor(view) {
		this.view = view;
		this.el = document.createElement("div");
		this.el.className = "wikipick";
		this.el.setAttribute("role", "listbox");
		this.el.hidden = true;
		this.el.addEventListener("pointerdown", (e) => e.preventDefault()); // keep the editor's focus
		this.el.addEventListener("click", (e) => {
			const item = e.target.closest("[data-i]");
			if (item) this.choose(Number(item.dataset.i));
		});
		document.body.append(this.el);
		// The editor slides in and scrolls: follow the text.
		this.follow = () => this.place();
		window.addEventListener("resize", this.follow);
		document.addEventListener("scroll", this.follow, true);
		document.addEventListener("transitionend", this.follow, true);
		this.items = [];
		this.active = 0;
		this.range = null;
		this.dismissedAt = -1;
	}

	update(view) {
		this.view = view;
		const { state } = view;
		const sel = state.selection;
		if (!sel.empty || !view.hasFocus()) return this.hide();
		const $pos = sel.$from;
		if ($pos.parent.type.spec.code) return this.hide();
		const before = $pos.parent.textBetween(Math.max(0, $pos.parentOffset - 64), $pos.parentOffset, "\n", "\n");
		const m = OPEN_RE.exec(before);
		if (!m) {
			this.dismissedAt = -1;
			return this.hide();
		}
		const from = sel.from - m[0].length;
		if (from === this.dismissedAt) return this.hide();
		// An auto-typed or existing "]]" right after the cursor belongs to the link.
		const after = $pos.parent.textBetween($pos.parentOffset, Math.min($pos.parent.content.size, $pos.parentOffset + 2));
		this.range = { from, to: sel.from + (after === "]]" ? 2 : 0) };
		const opening = this.el.hidden;
		this.render(m[1]);
		this.el.hidden = false;
		// The `[[` stays where it is while its words are typed: measuring where it
		// sits on each key laid the whole note out again. Scrolling places it too.
		if (opening || this.placedAt !== from || this.placedRows !== this.items.length) this.place();
		if (opening) stagger(this.el); // rows arrive 30ms apart, once, as it opens
	}

	/** Under the `[[` (above it when there's no room), kept on screen. */
	place() {
		if (this.el.hidden || !this.range) return;
		let at;
		try {
			at = this.view.coordsAtPos(this.range.from);
		} catch (_) {
			return; // the text moved under us; the next update places it
		}
		this.placedAt = this.range.from;
		this.placedRows = this.items.length;
		const w = this.el.offsetWidth;
		const h = this.el.offsetHeight;
		const left = Math.max(8, Math.min(at.left, window.innerWidth - w - 8));
		const below = at.bottom + 6;
		const top = below + h > window.innerHeight - 8 ? Math.max(8, at.top - h - 6) : below;
		this.el.style.left = `${left}px`;
		this.el.style.top = `${top}px`;
	}

	render(query) {
		const q = query.trim().toLowerCase();
		const notes = wikiProvider().notes();
		// Any change of the editor asks again: the same words over the same notes draw nothing new.
		if (!this.el.hidden && q === this.drawn?.q && notes === this.drawn.notes && this.active === this.drawn.active) return;
		this.drawn = { q, notes, active: this.active };
		// The first 8 that start with the words, then those that hold them, in the list's order
		// (latest first): no sorting of every match.
		const first = [];
		const rest = [];
		const id = q.replace(/^#/, "");
		for (const n of notes) {
			if (first.length >= 8) break;
			const label = n.label.toLowerCase();
			if (q && !label.includes(q) && !(n.title || "").toLowerCase().includes(q) && !n.short.startsWith(id)) continue;
			if (label.startsWith(q)) first.push(n);
			else if (rest.length < 8) rest.push(n);
		}
		const hits = [...first, ...rest].slice(0, 8);
		this.items = hits.map((n) => ({ kind: "note", note: n }));
		const exact = notes.some((n) => (n.title || "").trim().toLowerCase() === q);
		if (q && !exact) this.items.push({ kind: "create", title: query.trim() });
		if (!this.items.length) this.items.push({ kind: "empty" });
		this.active = Math.min(this.active, this.items.length - 1);
		this.el.replaceChildren(
			...this.items.map((it, i) => {
				const row = document.createElement("div");
				row.className = "wikipick__item" + (i === this.active ? " wikipick__item--active" : "");
				row.setAttribute("role", "option");
				row.setAttribute("aria-selected", String(i === this.active));
				if (it.kind === "empty") {
					row.classList.add("wikipick__item--empty");
					row.textContent = "Type a title to link a note";
					return row;
				}
				row.dataset.i = String(i);
				row.innerHTML = wikiIcon(it.kind === "note" && it.note.type);
				const text = document.createElement("span");
				text.className = "wikipick__label";
				if (it.kind === "create") {
					text.textContent = `Create “${it.title}”`;
					row.classList.add("wikipick__item--create");
				} else {
					text.textContent = it.note.label;
					const meta = document.createElement("span");
					meta.className = "wikipick__kind";
					// Every note shows its ID; untitled ones are linked by it.
					meta.textContent = [it.note.kind, `#${it.note.short}`].filter(Boolean).join(" · ");
					row.append(text, meta);
					return row;
				}
				row.append(text);
				return row;
			}),
		);
	}

	move(delta) {
		const n = this.items.length;
		this.active = (this.active + delta + n) % n;
		$$(".wikipick__item", this.el).forEach((row, i) => {
			row.classList.toggle("wikipick__item--active", i === this.active);
			row.setAttribute("aria-selected", String(i === this.active));
			if (i === this.active) row.scrollIntoView({ block: "nearest" });
		});
	}

	async choose(i) {
		const it = this.items[i];
		if (!it || it.kind === "empty" || !this.range) return;
		const range = this.range;
		let target;
		if (it.kind === "create") {
			const made = await wikiProvider().create(it.title);
			if (!made) return;
			target = made.target;
		} else {
			target = it.note.target;
		}
		const { view } = this;
		const tr = view.state.tr.insertText(`[[${target}]]`, range.from, Math.min(range.to, view.state.doc.content.size));
		view.dispatch(tr);
		view.focus();
		this.hide();
	}

	hide() {
		this.drawn = null;
		this.placedAt = -1;
		this.el.hidden = true;
		this.range = null;
		this.active = 0;
	}

	destroy() {
		window.removeEventListener("resize", this.follow);
		document.removeEventListener("scroll", this.follow, true);
		document.removeEventListener("transitionend", this.follow, true);
		this.el.remove();
	}
}

const $$ = (sel, root) => Array.from(root.querySelectorAll(sel));

/** The plugin for one editor (body-editor.js puts it first, so the picker sees Enter and the arrows). */
export function wikilinkPlugin() {
	let picker = null;
	return new Plugin({
		key,
		state: {
			init: (_, state) => decorations(state.doc, state.selection),
			apply: nextDecorations,
		},
		props: {
			decorations: (state) => key.getState(state),
			// Ctrl + Click on a link's words while they show as typed (the cursor in them).
			handleClick(view, pos, e) {
				if (!wantsOpen(e)) return false;
				const $pos = view.state.doc.resolve(pos);
				if (!$pos.parent.isTextblock) return false;
				const text = $pos.parent.textContent;
				for (const m of text.matchAll(LINK_RE)) {
					if ($pos.parentOffset < m.index || $pos.parentOffset > m.index + m[0].length) continue;
					openLink(view.dom, m[1].trim());
					return true;
				}
				return false;
			},
			handleKeyDown(view, e) {
				if (!picker || picker.el.hidden) return false;
				if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					picker.move(e.key === "ArrowDown" ? 1 : -1);
					return true;
				}
				if (e.key === "Enter" || e.key === "Tab") {
					picker.choose(picker.active);
					return true;
				}
				if (e.key === "Escape") {
					picker.dismissedAt = picker.range ? picker.range.from : -1;
					picker.hide();
					e.stopPropagation();
					return true;
				}
				return false;
			},
			handleDOMEvents: {
				blur: () => {
					if (picker) setTimeout(() => picker && !picker.view.hasFocus() && picker.hide(), 120);
					return false;
				},
			},
		},
		view(view) {
			picker = new Picker(view);
			return {
				update: (v) => picker.update(v),
				destroy: () => {
					picker.destroy();
					picker = null;
				},
			};
		},
	});
}
