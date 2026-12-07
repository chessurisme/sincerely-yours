// Find and replace in the note being edited: Ctrl/⌘-F, or the magnifier in
// the editor's toolbar. Every match is marked; the current one more strongly.
// Enter (or ↓) goes to the next, Shift-Enter (or ↑) to the one before; Replace
// changes the current one, All changes every one. Escape closes it.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { chevronDownIcon, chevronUpIcon, xIcon } from "../icons/lucide.js";

const key = new PluginKey("find");

/** Lower case, one character for one: "İ" lowers to two characters, which
 * would put every match after it in the wrong place. */
export function lowerSameLength(text) {
	const lower = text.toLowerCase();
	if (lower.length === text.length) return lower;
	let out = "";
	for (let i = 0; i < text.length; i++) {
		const c = text[i].toLowerCase();
		out += c.length === 1 ? c : text[i];
	}
	return out;
}

/** Every place `query` occurs (any case), as { from, to }, top to bottom. */
export function findAll(doc, query) {
	const out = [];
	if (!query) return out;
	const q = lowerSameLength(query);
	doc.descendants((node, pos) => {
		if (!node.isTextblock) return true;
		// The block's text with where each character sits in the document.
		let text = "";
		const at = [];
		node.forEach((child, offset) => {
			if (child.isText) {
				for (let i = 0; i < child.text.length; i++) at.push(pos + 1 + offset + i);
				text += child.text;
			} else {
				at.push(pos + 1 + offset);
				text += "￼";
			}
		});
		const lower = lowerSameLength(text);
		for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) out.push({ from: at[i], to: at[i + q.length - 1] + 1 });
		return false;
	});
	return out;
}

class FindBar {
	constructor(view) {
		this.view = view;
		this.matches = [];
		this.index = 0;
		this.bar = document.createElement("div");
		this.bar.className = "pm-menu pm-find";
		this.bar.hidden = true;
		this.bar.setAttribute("role", "search");
		this.bar.innerHTML = `
			<input class="pm-find__input" type="search" placeholder="Find" aria-label="Find in note" />
			<span class="pm-find__count" aria-live="polite"></span>
			<button class="pm-menu__btn" type="button" data-find="prev" aria-label="Previous match" title="Previous">${chevronUpIcon}</button>
			<button class="pm-menu__btn" type="button" data-find="next" aria-label="Next match" title="Next">${chevronDownIcon}</button>
			<button class="pm-menu__btn" type="button" data-find="close" aria-label="Close find" title="Close">${xIcon}</button>
			<input class="pm-find__input pm-find__replace" type="text" placeholder="Replace with" aria-label="Replace with" />
			<button class="pm-find__text-btn" type="button" data-find="one">Replace</button>
			<button class="pm-find__text-btn" type="button" data-find="all">All</button>`;
		document.body.append(this.bar);
		this.input = this.bar.querySelector(".pm-find__input");
		this.replace = this.bar.querySelector(".pm-find__replace");
		this.count = this.bar.querySelector(".pm-find__count");
		this.input.addEventListener("input", () => {
			this.index = 0;
			this.refresh(true);
		});
		const keys = (e) => {
			if (e.key === "Escape") {
				e.preventDefault();
				this.close();
			} else if (e.key === "Enter" && e.target === this.input) {
				e.preventDefault();
				this.step(e.shiftKey ? -1 : 1);
			} else if (e.key === "Enter" && e.target === this.replace) {
				e.preventDefault();
				this.replaceOne();
			}
		};
		this.input.addEventListener("keydown", keys);
		this.replace.addEventListener("keydown", keys);
		this.bar.addEventListener("click", (e) => {
			const b = e.target.closest("[data-find]");
			if (!b) return;
			const act = b.dataset.find;
			if (act === "close") this.close();
			if (act === "next") this.step(1);
			if (act === "prev") this.step(-1);
			if (act === "one") this.replaceOne();
			if (act === "all") this.replaceAll();
		});
		this.place = () => this.position();
		window.addEventListener("resize", this.place);
		window.addEventListener("scroll", this.place, true);
	}

	open() {
		const { state } = this.view;
		const { from, to } = state.selection;
		const picked = from !== to ? state.doc.textBetween(from, to, " ") : "";
		if (picked && !picked.includes("\n") && picked.length < 80) this.input.value = picked;
		this.bar.hidden = false;
		this.position();
		this.input.focus();
		this.input.select();
		this.refresh(true);
	}

	close() {
		this.bar.hidden = true;
		this.matches = [];
		this.view.dispatch(this.view.state.tr.setMeta(key, { matches: [], index: 0 }));
		this.view.focus();
	}

	position() {
		if (this.bar.hidden || this.view.isDestroyed) return;
		const box = this.view.dom.getBoundingClientRect();
		const width = this.bar.offsetWidth;
		const left = Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8));
		this.bar.style.left = `${Math.round(left)}px`;
		this.bar.style.top = `${Math.round(Math.max(8, box.top + 8))}px`;
	}

	refresh(scroll) {
		this.matches = findAll(this.view.state.doc, this.input.value);
		if (this.index >= this.matches.length) this.index = 0;
		this.count.textContent = this.input.value ? (this.matches.length ? `${this.index + 1} of ${this.matches.length}` : "None") : "";
		const tr = this.view.state.tr.setMeta(key, { matches: this.matches, index: this.index });
		this.view.dispatch(tr);
		if (scroll) this.scrollToCurrent();
	}

	scrollToCurrent() {
		const m = this.matches[this.index];
		if (!m) return;
		const dom = this.view.domAtPos(m.from);
		const el = dom.node.nodeType === 1 ? dom.node : dom.node.parentElement;
		el?.scrollIntoView({ block: "center", behavior: "smooth" });
	}

	step(by) {
		if (!this.matches.length) return;
		this.index = (this.index + by + this.matches.length) % this.matches.length;
		this.refresh(true);
	}

	replaceOne() {
		const m = this.matches[this.index];
		if (!m) return;
		const { state } = this.view;
		const marks = state.doc.resolve(m.from + 1).marks();
		const text = this.replace.value;
		const tr = text ? state.tr.replaceWith(m.from, m.to, state.schema.text(text, marks)) : state.tr.delete(m.from, m.to);
		this.view.dispatch(tr);
		// Go on from just after the new words, so a replacement that holds what
		// was searched for ("a" to "aa") is not found and replaced again.
		const after = tr.mapping.map(m.to);
		this.matches = findAll(this.view.state.doc, this.input.value);
		const next = this.matches.findIndex((x) => x.from >= after);
		this.index = next < 0 ? 0 : next;
		this.refresh(true);
	}

	replaceAll() {
		if (!this.matches.length) return;
		const { state } = this.view;
		const text = this.replace.value;
		const tr = state.tr;
		for (const m of [...this.matches].reverse()) {
			const marks = state.doc.resolve(m.from + 1).marks();
			if (text) tr.replaceWith(m.from, m.to, state.schema.text(text, marks));
			else tr.delete(m.from, m.to);
		}
		const n = this.matches.length;
		this.view.dispatch(tr);
		this.index = 0;
		this.refresh(false);
		this.count.textContent = `Replaced ${n}`;
	}

	update() {
		// The text changed under an open bar: find again.
		if (!this.bar.hidden && this.lastDoc !== this.view.state.doc) {
			this.lastDoc = this.view.state.doc;
			const before = this.matches.length;
			const fresh = findAll(this.view.state.doc, this.input.value);
			if (fresh.length !== before || fresh.some((m, i) => m.from !== this.matches[i]?.from)) {
				this.matches = fresh;
				if (this.index >= fresh.length) this.index = 0;
				queueMicrotask(() => !this.view.isDestroyed && this.view.dispatch(this.view.state.tr.setMeta(key, { matches: this.matches, index: this.index })));
				this.count.textContent = this.input.value ? (fresh.length ? `${this.index + 1} of ${fresh.length}` : "None") : "";
			}
		}
		this.position();
	}

	destroy() {
		window.removeEventListener("resize", this.place);
		window.removeEventListener("scroll", this.place, true);
		this.bar.remove();
	}
}

/** Opens the find bar of the editor `view` (the toolbar's magnifier). */
export function openFind(view) {
	view.dom.findBar?.open();
}

export function findPlugin() {
	let bar = null;
	return new Plugin({
		key,
		state: {
			init: () => ({ decos: DecorationSet.empty, bar: null }),
			apply(tr, prev) {
				const meta = tr.getMeta(key);
				if (meta) {
					const decos = meta.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === meta.index ? "pm-find-match pm-find-match--current" : "pm-find-match" }));
					return { decos: DecorationSet.create(tr.doc, decos), bar };
				}
				return { decos: prev.decos.map(tr.mapping, tr.doc), bar };
			},
		},
		view(view) {
			bar = new FindBar(view);
			view.dom.findBar = bar;
			return bar;
		},
		props: {
			decorations: (state) => key.getState(state).decos,
			handleKeyDown(view, e) {
				if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "f") {
					e.preventDefault();
					bar?.open();
					return true;
				}
				return false;
			},
		},
	});
}
