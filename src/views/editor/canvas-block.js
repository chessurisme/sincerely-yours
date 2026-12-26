// A canvas in a note: a small board inside the text, kept in the note as a
// ```mermaid fence (models/markdown-schema.js: canvas_block). The board is
// laid out from the code each time (models/inline-canvas.js), so the note
// holds nothing but Mermaid.
//
// Tapped, it is picked and its bar shows: tap a box to pick it and change
// its words; Add puts a new box under the picked one, joined to it; Link,
// then a tap on another box, joins the two (or parts them); Delete takes the
// picked box away; Turn lays it across or down; Code shows the Mermaid to
// write by hand. The drawing (views/canvas/inline-canvas.js, with the
// Canvas's renderer) loads with the first canvas.
import { report } from "../../models/problems.js";
import { NodeSelection } from "prosemirror-state";
import { arrowRightIcon, codeIcon, plusIcon, redoDotIcon, trashIcon } from "../icons/lucide.js";

let loading = null;
const loadBoard = () => (loading ||= import("../canvas/inline-canvas.js").catch((e) => ((loading = null), Promise.reject(e))));

function tool(icon, label, onRun) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "canvas-block__btn";
	b.title = label;
	b.setAttribute("aria-label", label);
	b.innerHTML = `${icon}<span>${label}</span>`;
	b.addEventListener("mousedown", (e) => e.preventDefault());
	b.addEventListener("click", (e) => {
		e.preventDefault();
		onRun();
	});
	return b;
}

export class CanvasBlockView {
	constructor(node, view, getPos) {
		this.node = node;
		this.view = view;
		this.getPos = getPos;
		this.m = null; // the drawing module, once in
		this.els = []; // the board as last read well
		this.pic = null;
		this.picked = "";
		this.linking = false;
		this.errors = [];

		this.dom = document.createElement("figure");
		this.dom.className = "canvas-block";
		this.dom.contentEditable = "false";
		this.board = document.createElement("div");
		this.board.className = "canvas-block__board";
		this.board.setAttribute("role", "img");
		this.board.textContent = "Drawing the canvas…";

		this.bar = document.createElement("div");
		this.bar.className = "canvas-block__bar";
		this.words = document.createElement("input");
		this.words.type = "text";
		this.words.className = "canvas-block__words";
		this.words.placeholder = "Words in this box";
		this.words.setAttribute("aria-label", "Words in the picked box");
		this.words.addEventListener("input", () => this.change((els) => this.m.renameBox(els, this.picked, this.words.value)));
		this.words.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				this.add();
			}
		});
		this.addBtn = tool(plusIcon, "Add", () => this.add());
		this.linkBtn = tool(arrowRightIcon, "Link", () => this.startLink());
		this.delBtn = tool(trashIcon, "Delete", () => this.removePicked());
		this.turnBtn = tool(redoDotIcon, "Turn", () => this.commit(this.m.turn(this.node.attrs.code)));
		this.codeBtn = tool(codeIcon, "Code", () => this.toggleCode());
		this.bar.append(this.words, this.addBtn, this.linkBtn, this.delBtn, this.turnBtn, this.codeBtn);

		this.hint = document.createElement("figcaption");
		this.hint.className = "canvas-block__hint";

		this.code = document.createElement("textarea");
		this.code.className = "canvas-block__code";
		this.code.spellcheck = false;
		this.code.setAttribute("autocapitalize", "off");
		this.code.setAttribute("aria-label", "The canvas as Mermaid");
		this.code.hidden = true;
		this.code.addEventListener("input", () => this.commit(this.code.value));
		// Escape in its boxes steps back to the note with this canvas still picked (and doesn't close the note).
		this.dom.addEventListener("keydown", (e) => {
			if (e.key !== "Escape" || !this.dom.contains(e.target)) return;
			e.preventDefault();
			e.stopPropagation();
			this.linking = false;
			this.code.hidden = true;
			this.view.focus();
			this.paintBar();
		});

		this.dom.append(this.board, this.bar, this.code, this.hint);
		this.board.addEventListener("click", (e) => this.tap(e));
		// Leaving its boxes for somewhere else in the note lets it go.
		this.dom.addEventListener("focusout", () =>
			setTimeout(() => {
				if (this.dom.contains(document.activeElement) || !this.dom.classList.contains("is-active")) return;
				const pos = this.getPos();
				const sel = this.view.state.selection;
				if (!(sel instanceof NodeSelection) || sel.from !== pos) this.deselectNode();
			}, 0),
		);

		loadBoard()
			.then((m) => {
				this.m = m;
				this.read();
				this.draw();
			})
			.catch((e) => { report("A canvas in a note could not be drawn", e, { level: "warn", part: "Canvas" }); this.board.textContent = "The canvas couldn't be drawn. Check your connection."; });
	}

	// ── Reading and drawing ──────────────────────────────────────────────

	read() {
		const { els, errors, ok } = this.m.boardOf(this.node.attrs.code);
		if (ok) this.els = els;
		this.errors = ok ? errors : ["This Mermaid can't be read yet"];
		if (this.picked && !this.els.some((e) => e.id === this.picked)) this.picked = "";
	}

	draw() {
		if (!this.m) return;
		this.pic = this.m.drawBoard(this.els, { picked: this.picked });
		if (this.pic) {
			this.board.innerHTML = this.pic.svg;
			const svg = this.board.firstElementChild;
			svg.style.maxWidth = `${Math.ceil(this.pic.w)}px`;
		} else this.board.innerHTML = `<p class="canvas-block__empty">An empty canvas. Tap it, then Add.</p>`;
		this.board.setAttribute("aria-label", this.m.describe(this.els));
		this.paintBar();
	}

	paintBar() {
		const box = this.picked && this.els.find((e) => e.id === this.picked);
		this.dom.classList.toggle("has-pick", !!box);
		this.words.hidden = !box;
		if (box && document.activeElement !== this.words) this.words.value = box.text || "";
		this.linkBtn.disabled = !box;
		this.delBtn.disabled = !box;
		this.linkBtn.classList.toggle("is-on", this.linking);
		this.codeBtn.classList.toggle("is-on", !this.code.hidden);
		this.turnBtn.hidden = !!(this.m && this.m.shapeOf(this.node.attrs.code).mind);
		this.addBtn.title = box ? "Add a box joined to this one" : "Add a box";
		let hint = "";
		if (this.errors.length) hint = this.errors.length === 1 ? String(this.errors[0]) : `${this.errors.length} lines of the code were left out`;
		else if (this.linking) hint = "Tap the box to join it to (or part it from)";
		else if (this.dom.classList.contains("is-active") && !box) hint = "Tap a box to pick it";
		this.hint.textContent = hint;
		this.hint.hidden = !hint;
	}

	// ── Changes ─────────────────────────────────────────────────────────

	/** Writes `code` into the note, keeping this canvas picked. */
	commit(code) {
		const pos = this.getPos();
		if (pos == null || code === this.node.attrs.code) return;
		const tr = this.view.state.tr.setNodeMarkup(pos, null, { code });
		tr.setSelection(NodeSelection.create(tr.doc, pos));
		this.view.dispatch(tr);
	}

	/** A change made on the board, written back as Mermaid. */
	change(edit) {
		if (!this.m) return;
		this.commit(this.m.writeBoard(edit(this.els), this.node.attrs.code));
	}

	add() {
		if (!this.m) return;
		const { mind } = this.m.shapeOf(this.node.attrs.code);
		const { els, id } = this.m.addBox(this.els, { from: this.picked, text: "Idea", mind });
		this.picked = id;
		this.linking = false;
		this.commit(this.m.writeBoard(els, this.node.attrs.code));
		this.focusWords();
	}

	startLink() {
		if (!this.picked) return;
		this.linking = !this.linking;
		this.paintBar();
	}

	removePicked() {
		if (!this.picked) return;
		const id = this.picked;
		this.picked = "";
		this.linking = false;
		this.change((els) => this.m.removeBox(els, id));
	}

	toggleCode() {
		this.code.hidden = !this.code.hidden;
		if (!this.code.hidden) {
			this.code.value = this.node.attrs.code;
			this.code.focus({ preventScroll: true });
		}
		this.paintBar();
	}

	// At once, not a frame later: keys typed straight after would go to the
	// note and write over the picked canvas.
	focusWords() {
		if (this.words.hidden) return;
		this.words.focus({ preventScroll: true });
		this.words.select();
	}

	// ── Taps ────────────────────────────────────────────────────────────

	tap(e) {
		if (!this.view.editable) return;
		const pos = this.getPos();
		if (pos == null) return;
		if (!this.dom.classList.contains("is-active")) {
			this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)));
			this.view.focus();
		}
		if (!this.m || !this.pic) return;
		const svg = this.board.firstElementChild;
		const at = svg && this.m.boardPoint(svg, this.pic, e);
		const box = at && this.m.boxAt(this.els, at.x, at.y);
		if (this.linking) {
			this.linking = false;
			if (box && box.id !== this.picked) {
				const { mind } = this.m.shapeOf(this.node.attrs.code);
				const from = this.picked;
				this.change((els) => this.m.toggleLink(els, from, box.id, { mind }));
				return;
			}
		} else this.picked = box ? box.id : "";
		this.draw();
		if (box && this.picked === box.id) this.focusWords();
	}

	// ── ProseMirror ─────────────────────────────────────────────────────

	update(node) {
		if (node.type !== this.node.type) return false;
		const changed = node.attrs.code !== this.node.attrs.code;
		this.node = node;
		if (changed && this.m) {
			this.read();
			this.draw();
		}
		if (changed && !this.code.hidden && document.activeElement !== this.code) this.code.value = node.attrs.code;
		return true;
	}

	selectNode() {
		this.dom.classList.add("is-active", "ProseMirror-selectednode");
		this.paintBar();
	}

	deselectNode() {
		// Typing in its own boxes moves focus out of the editor, not the selection.
		if (this.dom.contains(document.activeElement)) return;
		this.dom.classList.remove("is-active", "ProseMirror-selectednode");
		this.picked = "";
		this.linking = false;
		this.code.hidden = true;
		this.draw();
	}

	stopEvent(e) {
		// The board, its bar and its code take their own pointer and keys.
		return this.dom.contains(e.target) && e.type !== "dragstart";
	}

	ignoreMutation() {
		return true;
	}

	destroy() {
		this.m = null;
	}
}
