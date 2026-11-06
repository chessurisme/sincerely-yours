// Links between notes: `[[Note title]]` (or `[[note id]]` for a note with no
// title). In the body editor the text stays as typed; a decoration shows it
// as a capsule (paper icon + the note's name) whenever the cursor is outside
// it, and typing `[[` opens a list of notes to pick from, or to create a new
// one with that title. Cards and the reader render the same syntax through
// utils/markdown.js; views/note-links.js resolves it to a note (resolveWikilinks).
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { typeIcon } from "../../models/card-types.js";
import { changedRanges, redoBlocks, textblocksIn } from "./changed-blocks.js";
import { stagger } from "../../utils/motion.js";

// What controllers/note-links.js plugs in: the notes that can be linked, and how to make one.
let provider = {
	notes: () => [], // [{ id, title, label, kind, type }]
	create: async () => null, // (title) -> { id, title, label } | null
	resolve: () => null, // (target) -> { id, label, type } | null
};

export function setWikiProvider(p) {
	provider = { ...provider, ...p };
}

export function resolveWikilink(target) {
	return provider.resolve(target);
}

// Paper in a rounded box: Lucide "file-text" inside the capsule.
export const WIKI_ICON = `<svg class="wikilink__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`;

/** The capsule's icon: the paper for a note, the card type's own icon for a link card. */
export function wikiIcon(type) {
	return type ? typeIcon(type, "wikilink__icon") : WIKI_ICON;
}

const LINK_RE = /\[\[([^[\]\n]+)\]\]/g;
const OPEN_RE = /\[\[([^[\]\n]{0,60})$/;

function capsule(label, missing, type) {
	const span = document.createElement("span");
	span.className = "wikilink wikilink--editor" + (missing ? " wikilink--missing" : "");
	span.contentEditable = "false";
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
		for (const m of node.text.matchAll(LINK_RE)) {
			const from = pos + m.index;
			const to = from + m[0].length;
			// The cursor in it: show the raw text, tinted, so it can be edited.
			if (selection.from <= to && selection.to >= from) {
				decos.push(Decoration.inline(from, to, { class: "wikilink-raw" }));
				continue;
			}
			const target = m[1].trim();
			const hit = provider.resolve(target);
			decos.push(Decoration.inline(from, to, { class: "wikilink-hidden" }));
			decos.push(Decoration.widget(from, () => capsule(hit ? hit.label : target, !hit, hit && hit.type), { side: -1, key: `wl-${target}-${!!hit}-${(hit && hit.type) || ""}` }));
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
		this.place();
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
		const notes = provider.notes();
		const hits = notes
			.filter((n) => !q || n.label.toLowerCase().includes(q) || (n.title || "").toLowerCase().includes(q) || n.short.startsWith(q.replace(/^#/, "")))
			.sort((a, b) => {
				const as = a.label.toLowerCase().startsWith(q) ? 0 : 1;
				const bs = b.label.toLowerCase().startsWith(q) ? 0 : 1;
				return as - bs;
			})
			.slice(0, 8);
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
			const made = await provider.create(it.title);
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
