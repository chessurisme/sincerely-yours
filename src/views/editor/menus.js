// Floating UI for the body editor (body-editor.js). Each is a `position: fixed`
// element on <body>: the note sheets animate with transforms, which would trap a
// fixed element inside them. The list of them: docs/wiki/editor.md.
import { noted } from "../../models/problems.js";
import "../../styles/editor/dock.css";
import { toggleMark } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import { liftListItem, sinkListItem } from "prosemirror-schema-list";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { schema } from "../../models/markdown-schema.js";
import { blockAt } from "../../models/editor-block.js";
import { phone } from "../media-queries.js";
import { openPopMenu } from "../components/pop-menu.js";
import { applyBlock } from "./block-switch.js";
import { addLineAfter } from "./line-after.js";
import { singleWord } from "../../services/dictionary.js";
import { downloadImage } from "../../utils/image-compress.js";
import { panelLeftIcon, panelRightIcon, rectangleHorizontalIcon } from "../icons/lucide.js";
import { footnoteIcon, infoIcon, workflowIcon, lightbulbIcon, octagonAlertIcon, radicalIcon, searchIcon, sigmaIcon, subscriptIcon, superscriptIcon, triangleAlertIcon } from "../icons/lucide.js";
import { CALLOUT_PRESETS } from "../../models/callouts.js";
import { DockPanel, followKeyboard } from "./dock-panel.js";
import { openFind } from "./find.js";
import { insertFootnote } from "./footnote.js";
import { insertInlineMath } from "./math.js";
import { botIcon, chevronUpIcon, indentIcon, outdentIcon, paperclipIcon, redoIcon, undoIcon } from "../icons/lucide.js";
import { aLargeSmallIcon, boldIcon, bookAIcon, bulletListIcon, checkIcon, codeIcon, copyIcon, dividerIcon, downloadIcon, h1Icon, h2Icon, h3Icon, h4Icon, h5Icon, h6Icon, highlighterIcon, imageIcon, italicIcon, linkIcon, orderedListIcon, pencilIcon, quoteIcon, removeFormattingIcon, strikethroughIcon, tableIcon, todoListIcon, trashIcon, typeIcon, underlineIcon } from "../icons/lucide.js";
import { reduceMotion, EASE_OUT, MENU_MS } from "../../utils/motion.js";

const { nodes, marks } = schema;
const GAP = 8;

// ── Helpers ───────────────────────────────────────────────────────────────

function el(tag, className, html) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (html != null) node.innerHTML = html;
	return node;
}

function button(icon, label, onRun) {
	const b = el("button", "pm-menu__btn", icon);
	b.type = "button";
	b.title = label;
	b.setAttribute("aria-label", label);
	// Keep the editor's selection: a button press must not take focus.
	b.addEventListener("mousedown", (e) => e.preventDefault());
	b.addEventListener("click", onRun);
	return b;
}

// The text styles Clear formatting takes off; a link stays, it's not a style.
const STYLE_MARKS = ["strong", "em", "strike", "underline", "highlight", "sup", "sub", "code"];

/**
 * Takes the text styles off the selection, or, with nothing selected, off
 * what's typed next. A command: false when there's nothing to take off.
 */
function clearFormatting(state, dispatch) {
	const types = STYLE_MARKS.map((name) => marks[name]).filter(Boolean);
	const { from, to, empty, $from } = state.selection;
	if (empty) {
		const current = state.storedMarks || $from.marks();
		if (!current.some((m) => types.includes(m.type))) return false;
		if (dispatch) dispatch(state.tr.setStoredMarks(current.filter((m) => !types.includes(m.type))));
		return true;
	}
	// Picked table cells: each cell on its own, never the cells between them.
	const ranges = state.selection instanceof CellSelection ? state.selection.ranges.map((r) => [r.$from.pos, r.$to.pos]) : [[from, to]];
	if (!types.some((type) => ranges.some(([a, b]) => state.doc.rangeHasMark(a, b, type)))) return false;
	if (dispatch) {
		const tr = state.tr;
		for (const type of types) for (const [a, b] of ranges) tr.removeMark(a, b, type);
		dispatch(tr);
	}
	return true;
}

// A button in the docked row (menus.js docks the "/" blocks over the editor).
function dockButton(icon, label, onRun) {
	const b = button(icon, label, onRun);
	b.className = "pm-slash__item";
	return b;
}

function markActive(state, type) {
	const { from, to, empty, $from } = state.selection;
	if (empty) return !!type.isInSet(state.storedMarks || $from.marks());
	if (state.selection instanceof CellSelection) return state.selection.ranges.some((r) => state.doc.rangeHasMark(r.$from.pos, r.$to.pos, type));
	return state.doc.rangeHasMark(from, to, type);
}

// The whole link around the cursor: its range and href.
function linkAround(state) {
	const { $from } = state.selection;
	const parent = $from.parent;
	let index = $from.index();
	let mark = index < parent.childCount ? marks.link.isInSet(parent.child(index).marks) : null;
	if (!mark && $from.textOffset === 0 && index > 0) {
		index--;
		mark = marks.link.isInSet(parent.child(index).marks);
	}
	if (!mark) return null;
	let start = index;
	let end = index + 1;
	while (start > 0 && mark.isInSet(parent.child(start - 1).marks)) start--;
	while (end < parent.childCount && mark.isInSet(parent.child(end).marks)) end++;
	let from = $from.start();
	for (let i = 0; i < start; i++) from += parent.child(i).nodeSize;
	let to = from;
	for (let i = start; i < end; i++) to += parent.child(i).nodeSize;
	return { from, to, href: mark.attrs.href };
}

function normalizeHref(raw) {
	const href = raw.trim();
	if (!href) return "";
	if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith("#") || href.startsWith("/")) return href;
	if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(href)) return `mailto:${href}`;
	return `https://${href}`;
}

// Places a fixed element at `x` (centered on it, or starting there with
// `start`), above `top` — or below `bottom` with `below` or when there's no
// room above — kept inside the viewport.
// A menu that wasn't showing grows out of the spot it points at (from 0.95,
// in 200ms, no bounce); one that's only moving to follow the text doesn't.
function place(node, x, top, bottom, { below = false, start = false } = {}) {
	const wasHidden = node.hidden;
	node.hidden = false;
	const { width, height } = node.getBoundingClientRect();
	const vw = document.documentElement.clientWidth;
	const left = Math.min(Math.max(GAP, start ? x : x - width / 2), vw - width - GAP);
	const above = top - height - GAP;
	const under = below || above < GAP;
	const y = under ? bottom + GAP : above;
	node.style.left = `${Math.round(left)}px`;
	node.style.top = `${Math.round(y)}px`;
	node.style.transformOrigin = `${Math.round(Math.min(Math.max(x - left, 0), width))}px ${under ? "0" : "100%"}`;
	if (wasHidden && !reduceMotion.matches) {
		node.animate(
			[
				{ scale: 0.95, opacity: 0 },
				{ scale: 1, opacity: 1 },
			],
			{ duration: MENU_MS, easing: EASE_OUT },
		);
	}
}

// ── Slash menu items ──────────────────────────────────────────────────────

function slashItems({ toggleTaskItem, pickImages }) {
	// Every block turns the cursor's line into itself (block-switch.js).
	const block = (kind, look) => (view) => applyBlock(view, kind, { toggleTaskItem, pickImages, addLineAfter, look });
	// A callout made from a preset (models/callouts.js): its icon and color.
	const preset = (id) => {
		const p = CALLOUT_PRESETS.find((x) => x.id === id);
		return block("callout", { icon: p.icon, color: p.color });
	};
	return [
		{ group: "Text", label: "Text", kind: "paragraph", icon: typeIcon, run: block("paragraph") },
		...[h1Icon, h2Icon, h3Icon, h4Icon, h5Icon, h6Icon].map((icon, i) => ({
			group: "Text",
			label: `Heading ${i + 1}`,
			keys: `h${i + 1}`,
			kind: `heading${i + 1}`,
			icon,
			run: block(`heading${i + 1}`),
		})),
		{ group: "Text", label: "Callout", kind: "callout", keys: "note box", icon: pencilIcon, run: block("callout") },
		{ group: "Text", label: "Info callout", slashOnly: true, keys: "note box blue", icon: infoIcon, run: preset("info") },
		{ group: "Text", label: "Tip callout", slashOnly: true, keys: "hint idea box green", icon: lightbulbIcon, run: preset("tip") },
		{ group: "Text", label: "Alert callout", slashOnly: true, keys: "warning caution box orange", icon: triangleAlertIcon, run: preset("alert") },
		{ group: "Text", label: "Danger callout", slashOnly: true, keys: "error stop box red", icon: octagonAlertIcon, run: preset("danger") },
		{ group: "Text", label: "Quote", kind: "quote", keys: "blockquote", icon: quoteIcon, run: block("quote") },
		{ group: "Text", label: "Divider", keys: "hr line rule", icon: dividerIcon, run: block("divider") },
		{ group: "List", label: "Bullet list", kind: "bullet", keys: "ul unordered", icon: bulletListIcon, run: block("bullet") },
		{ group: "List", label: "Numbered list", kind: "ordered", keys: "ol ordered", icon: orderedListIcon, run: block("ordered") },
		{ group: "List", label: "Task list", kind: "task", keys: "todo checkbox", icon: todoListIcon, run: block("task") },
		{ group: "Advanced", label: "Image", keys: "picture photo", icon: imageIcon, run: block("image") },
		{ group: "Advanced", label: "Code block", kind: "code", keys: "pre", icon: codeIcon, run: block("code") },
		{ group: "Advanced", label: "Math", kind: "math", keys: "latex tex equation formula katex", icon: sigmaIcon, run: block("math") },
		{ group: "Advanced", label: "Canvas", keys: "mermaid diagram flowchart chart mind map draw board boxes", icon: workflowIcon, run: block("canvas") },
		{ group: "Advanced", label: "Table", keys: "grid", icon: tableIcon, run: block("table") },
	];
}

// The "/query" typed at the start of an otherwise empty paragraph.
function slashMatch(state) {
	const { selection } = state;
	if (!selection.empty || !(selection instanceof TextSelection)) return null;
	const { $from } = selection;
	if ($from.parent.type !== nodes.paragraph || $from.parentOffset !== $from.parent.content.size) return null;
	const m = /^\/([^\s/]*)$/.exec($from.parent.textContent);
	return m ? { from: $from.start(), to: $from.pos, query: m[1].toLowerCase() } : null;
}

// ── Menus ─────────────────────────────────────────────────────────────────

class Menus {
	constructor(view, options) {
		this.view = view;
		this.options = options;
		this.items = slashItems(options);
		this.linkEdit = null; // { from, to, href } while the link input is open
		this.slashIndex = 0;
		this.slashDismissed = null;

		this.toolbar = el("div", "pm-menu pm-toolbar");
		this.toolbarButtons = [
			[marks.strong, boldIcon, "Bold"],
			[marks.em, italicIcon, "Italic"],
			[marks.strike, strikethroughIcon, "Strikethrough"],
			[marks.underline, underlineIcon, "Underline"],
			[marks.highlight, highlighterIcon, "Highlight"],
			[marks.sup, superscriptIcon, "Superscript"],
			[marks.sub, subscriptIcon, "Subscript"],
		].map(([type, icon, label]) => {
			const b = button(icon, label, () => {
				toggleMark(type)(this.view.state, this.view.dispatch);
				this.view.focus();
			});
			b.markType = type;
			return b;
		});
		this.linkButton = button(linkIcon, "Link", () => this.onLinkButton());
		// Look the word up; only there while a single word is selected.
		this.defineButton = button(bookAIcon, "Define", () => {
			const word = this.selectedWord();
			if (word && options.onDefine) options.onDefine(word);
		});
		// A footnote goes in after the selected words.
		this.footnoteButton = button(footnoteIcon, "Footnote", () => {
			insertFootnote(this.view.state, this.view.dispatch);
			this.view.focus();
		});
		// The selected words become math (LaTeX, views/editor/math.js).
		this.mathButton = button(radicalIcon, "Math", () => {
			insertInlineMath(this.view.state, this.view.dispatch);
			this.view.focus();
		});
		this.toolbar.append(...this.toolbarButtons, this.linkButton, this.mathButton, this.footnoteButton, this.defineButton);

		this.imageBar = el("div", "pm-menu pm-image-bar");
		this.imageBar.append(
			button(downloadIcon, "Download image", () => {
				const img = this.selectedImage();
				if (!img) return;
				// Older notes keep a size ratio ("1.00") in the alt: that's no name.
				const name = (img.node.attrs.title || img.node.attrs.alt || "").replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 60);
				const onFail = noted("A picture could not be made a PNG, so it saved as it was", { level: "warn", part: "Files" });
				downloadImage(img.node.attrs.src, name && !/^[\d.]+$/.test(name) ? name : "image", { onFail }).catch(noted("A picture could not be downloaded", { part: "Files" }));
			}),
			button(typeIcon, "Caption", () => this.openCaptionEdit()),
		);
		// Its layout: full width, or at the left or right with the words beside
		// it (models/picture-layout.js). The one it has is lit; choosing it again
		// puts the picture back as it was, at its own size in the middle.
		this.layoutButtons = [
			["full", rectangleHorizontalIcon, "Full width"],
			["left", panelLeftIcon, "Left, words beside it"],
			["right", panelRightIcon, "Right, words beside it"],
		].map(([layout, icon, label]) => {
			const b = button(icon, label, () => this.setImageLayout(layout));
			b.dataset.layout = layout;
			b.setAttribute("aria-pressed", "false");
			return b;
		});
		this.imageBar.append(...this.layoutButtons);
		this.captionForm = el("form", "pm-menu pm-link-form pm-caption-form");
		this.captionInput = el("input", "pm-link-form__input");
		this.captionInput.type = "text";
		this.captionInput.placeholder = "Write a caption";
		this.captionInput.setAttribute("aria-label", "Image caption");
		const captionDone = el("button", "pm-menu__btn", checkIcon);
		captionDone.type = "submit";
		captionDone.title = "Apply caption";
		this.captionForm.append(this.captionInput, captionDone);
		this.captionForm.addEventListener("submit", (e) => {
			e.preventDefault();
			this.applyCaption();
		});
		this.captionInput.addEventListener("keydown", (e) => {
			if (e.key === "Escape") {
				e.preventDefault();
				this.closeCaptionEdit();
			}
		});
		this.captionInput.addEventListener("blur", () => setTimeout(() => this.update(), 0));
		this.captionEdit = null; // the image's position while its caption is being written

		this.linkTip = el("div", "pm-menu pm-link");
		this.linkHref = el("a", "pm-link__href");
		this.linkHref.target = "_blank";
		this.linkHref.rel = "noopener noreferrer";
		this.linkTip.append(
			this.linkHref,
			button(copyIcon, "Copy link", () => navigator.clipboard?.writeText(this.linkHref.href).catch(noted("A link could not be copied", { part: "Copy" }))),
			button(pencilIcon, "Edit link", () => this.openLinkEdit(linkAround(this.view.state))),
			button(trashIcon, "Remove link", () => {
				const link = linkAround(this.view.state);
				if (link) this.view.dispatch(this.view.state.tr.removeMark(link.from, link.to, marks.link));
				this.view.focus();
			}),
		);

		this.dock = options.dock || null;
		this.slash = el("div", this.dock ? "pm-slash pm-slash--dock" : "pm-menu pm-slash");
		this.slash.setAttribute("role", this.dock ? "toolbar" : "listbox");
		this.slash.setAttribute("aria-label", "Blocks");
		if (this.dock) {
			// The headings, one button in the row that opens their list.
			this.headings = el("div", "pm-menu pm-slash pm-headings");
			this.headings.setAttribute("role", "menu");
			this.headings.setAttribute("aria-label", "Headings");
			this.headings.hidden = true;
			document.body.append(this.headings);
			this.closeHeadings = (e) => {
				if (!this.headings.hidden && !e.target.closest(".pm-headings, .pm-dock__headings")) this.toggleHeadings(false);
			};
			document.addEventListener("pointerdown", this.closeHeadings, true);
			// Docked, the text styles, clear formatting, link and define lead the
			// row, in place of the toolbar over a selection.
			const mark = ([type, icon, label]) => {
				const b = dockButton(icon, label, () => {
					toggleMark(type)(this.view.state, this.view.dispatch);
					this.view.focus();
				});
				b.markType = type;
				return b;
			};
			this.dockMarks = [
				[marks.strong, boldIcon, "Bold"],
				[marks.em, italicIcon, "Italic"],
				[marks.underline, underlineIcon, "Underline"],
				[marks.strike, strikethroughIcon, "Strikethrough"],
				[marks.highlight, highlighterIcon, "Highlight"],
				[marks.sup, superscriptIcon, "Superscript"],
				[marks.sub, subscriptIcon, "Subscript"],
			].map(mark);
			const command = (icon, label, run) => {
				const b = dockButton(icon, label, () => this.run(run));
				// Not `command`: a button already has one of its own (popovers).
				b.pmCommand = run;
				return b;
			};
			this.dockUndo = command(undoIcon, "Undo", undo);
			this.dockRedo = command(redoIcon, "Redo", redo);
			this.dockOutdent = command(outdentIcon, "Move out", liftListItem(nodes.list_item));
			this.dockIndent = command(indentIcon, "Move in", sinkListItem(nodes.list_item));
			this.dockFootnote = dockButton(footnoteIcon, "Footnote", () => {
				insertFootnote(this.view.state, this.view.dispatch);
				this.view.focus();
			});
			this.dockLink = dockButton(linkIcon, "Link", () => {
				const { selection } = this.view.state;
				if (selection.empty) this.openLinkEdit(linkAround(this.view.state));
				else this.onLinkButton();
			});
			this.dockDefine = dockButton(bookAIcon, "Define", () => {
				const word = this.selectedWord();
				if (word && options.onDefine) options.onDefine(word);
			});
			this.dockClear = dockButton(removeFormattingIcon, "Clear formatting", () => {
				clearFormatting(this.view.state, this.view.dispatch);
				this.view.focus();
			});
			this.dockFind = dockButton(searchIcon, "Find and replace", () => openFind(this.view));
			this.dockMath = dockButton(radicalIcon, "Math", () => {
				insertInlineMath(this.view.state, this.view.dispatch);
				this.view.focus();
			});
			if (options.textSize) {
				this.dockSize = dockButton(aLargeSmallIcon, "Text size", () => (this.panel ? this.panel.open(this.sizeTool) : this.openSizes()));
				this.dockSize.setAttribute("aria-haspopup", "menu");
			}
			// The row fades at the side it goes on past, so more tools can be seen to wait there.
			this.syncEdges = () => {
				const { scrollLeft, scrollWidth, clientWidth } = this.slash;
				this.slash.classList.toggle("is-before", scrollLeft > 4);
				this.slash.classList.toggle("is-after", scrollLeft + clientWidth < scrollWidth - 4);
			};
			this.slash.addEventListener("scroll", this.syncEdges, { passive: true });
			// A mouse's wheel only turns one way: over the row it goes sideways.
			this.slash.addEventListener(
				"wheel",
				(e) => {
					if (e.deltaX || e.ctrlKey || this.slash.scrollWidth <= this.slash.clientWidth) return;
					e.preventDefault();
					this.slash.scrollLeft += e.deltaY;
				},
				{ passive: false },
			);
			this.dockWidth = new ResizeObserver(this.syncEdges);
			this.dockWidth.observe(this.slash);
			this.layoutDock = () => this.placeDock();
			if (options.phoneBar) phone.addEventListener("change", this.layoutDock);
		}

		this.all = [this.toolbar, this.linkTip, ...(this.dock ? [] : [this.slash]), this.imageBar, this.captionForm];
		for (const node of this.all) {
			node.hidden = true;
			document.body.append(node);
		}
		if (this.dock) this.placeDock();
		this.reposition = () => {
			if (this.dock) this.toggleHeadings(false);
			this.update();
		};
		window.addEventListener("scroll", this.reposition, true);
		window.addEventListener("resize", this.reposition);
		this.update();
	}

	/** Runs an editor command and goes on writing. */
	run(command) {
		command(this.view.state, this.view.dispatch);
		this.view.focus();
	}

	/** Puts the docked row together: as a phone's bar with its chevron and panel, or as a plain row. */
	placeDock() {
		const { dock, options } = this;
		this.onPhone = !!options.phoneBar && phone.matches;
		this.panel?.destroy();
		this.panel = null;
		this.unfollow?.();
		this.unfollow = null;
		dock.classList.toggle("pm-dock--phone", this.onPhone);
		dock.classList.remove("pm-dock--panel");
		// Something of the page's own at the very end of the row, after a line
		// (the notes pad's More), kept outside the row's sideways scroll. A phone's
		// bar keeps that place for the chevron, and has it at the end of the row.
		const end = options.dockEnd && !this.onPhone ? [el("span", "pm-dock__sep pm-dock__end-sep"), options.dockEnd] : [];
		dock.classList.toggle("pm-dock--end", !!end.length);
		if (this.onPhone) {
			this.panel = new DockPanel({
				view: this.view,
				...this.panelTools(),
				onToggle: (open) => {
					dock.classList.toggle("pm-dock--panel", open);
					this.dockMore.setAttribute("aria-expanded", String(open));
				},
			});
			this.dockMore = dockButton(chevronUpIcon, "All tools", () => this.panel.open());
			this.dockMore.classList.add("pm-dock__more");
			this.dockMore.setAttribute("aria-expanded", "false");
			this.dockMore.setAttribute("aria-controls", "pm-panel");
			end.push(this.dockMore, this.panel.root);
			// Nothing in the bar takes the cursor out of the note.
			dock.onmousedown = (e) => e.preventDefault();
			this.unfollow = followKeyboard(() => {
				if (!this.view.isDestroyed && this.view.hasFocus()) this.view.dispatch(this.view.state.tr.scrollIntoView());
			});
		} else dock.onmousedown = null;
		dock.replaceChildren(this.slash, ...end);
		this.dockKey = null;
		this.renderDock(null);
	}

	/** The row's buttons in their groups, a line between each two. */
	dockRow() {
		const block = (...labels) => labels.map((label) => this.blockButton(this.items.find((item) => item.label === label)));
		const [bold, italic, underline, strike, highlight, sup, sub] = this.dockMarks;
		const find = [this.dockFind, ...(this.options.onDefine ? [this.dockDefine] : []), ...(this.dockSize ? [this.dockSize] : [])];
		// The Notepad has its own Canvas button, beside Attach files (controllers/composer/canvas-button.js).
		const canvas = this.options.dockEnd?.querySelector("#editor-canvas") ? [] : ["Canvas"];
		const groups = this.onPhone
			? [
					[bold, italic, underline, highlight, strike],
					[...block("Bullet list", "Numbered list", "Task list"), this.dockOutdent, this.dockIndent],
					[this.headingsButton(), ...block("Callout", "Quote")],
					[this.dockLink, ...block("Image", "Table", ...canvas, "Code block", "Divider")],
					[this.dockClear, sup, sub, this.dockMath, ...block("Math"), this.dockFootnote],
					find,
					...(this.options.dockEnd ? [[this.options.dockEnd]] : []),
				]
			: [
					[this.dockUndo, this.dockRedo],
					[this.headingsButton()],
					[bold, italic, underline, strike, highlight, sup, sub, this.dockClear],
					block("Bullet list", "Numbered list", "Task list"),
					block("Callout", "Quote", "Code block", "Divider"),
					[this.dockLink, ...block("Image", "Table", ...canvas)],
					[this.dockMath, ...block("Math"), this.dockFootnote],
					find,
				];
		return groups.flatMap((group, i) => (i ? [el("span", "pm-dock__sep"), ...group] : group));
	}

	blockButton(item) {
		const b = dockButton(item.icon, item.label, () => this.runSlash(item));
		b.block = item.kind;
		return b;
	}

	/** Every tool for the phone's panel (dock-panel.js), in Word's order: Home for the words, Insert for what goes among them. */
	panelTools() {
		const text = (state) => !state.selection.$from.parent.type.spec.code && !(state.selection instanceof NodeSelection);
		const mark = (type, icon, label) => ({ icon, label, run: () => this.run(toggleMark(type)), active: (s) => text(s) && markActive(s, type), enabled: text });
		const command = (run, icon, label) => ({ icon, label, run: () => this.run(run), enabled: (s) => run(s) });
		const item = (label) => this.items.find((i) => i.label === label);
		const block = (label, more = {}) => {
			const { icon, kind, ...found } = item(label);
			const lit = kind && ((s) => Object.values(blockAt(s)).includes(kind));
			return { icon, label, run: () => this.runSlash({ icon, kind, ...found }), ...(lit ? { active: lit } : {}), ...more };
		};
		const insert = (label, more) => ({ ...block(label), active: undefined, leave: "write", ...more });
		// Its button in the row says whether it can be used, and does it.
		const button = (b, icon, label) => ({ icon, label, run: () => b.click(), enabled: () => !b.disabled, leave: true });
		const page = (selector, icon, label) => ({ icon, label, run: () => this.options.dockEnd.querySelector(selector).click(), leave: true });
		const styles = ["Text", "Heading 1", "Heading 2", "Heading 3", "Heading 4", "Heading 5", "Heading 6"];
		this.stylesTool = {
			icon: typeIcon,
			label: "Style",
			value: (s) => this.items.find((i) => i.kind === blockAt(s).text)?.label || "",
			sub: [styles.map((label) => block(label))],
		};
		const { textSize } = this.options;
		this.sizeTool = textSize && {
			icon: aLargeSmallIcon,
			label: "Text size",
			value: () => `${textSize.get()}%`,
			sub: [textSize.sizes.map((size) => ({ label: `${size}%`, run: () => this.setTextSize(size), active: () => textSize.get() === size }))],
		};
		const home = [
			[this.stylesTool, ...(this.sizeTool ? [this.sizeTool] : [])],
			[
				[mark(marks.strong, boldIcon, "Bold"), mark(marks.em, italicIcon, "Italic"), mark(marks.underline, underlineIcon, "Underline"), mark(marks.strike, strikethroughIcon, "Strikethrough")],
				mark(marks.highlight, highlighterIcon, "Highlight"),
				mark(marks.sup, superscriptIcon, "Superscript"),
				mark(marks.sub, subscriptIcon, "Subscript"),
				{ icon: removeFormattingIcon, label: "Clear formatting", run: () => this.run(clearFormatting), enabled: (s) => text(s) && clearFormatting(s) },
			],
			[
				block("Bullet list"),
				block("Numbered list"),
				block("Task list"),
				[command(liftListItem(nodes.list_item), outdentIcon, "Move out"), command(sinkListItem(nodes.list_item), indentIcon, "Move in")],
			],
			[block("Quote"), { icon: pencilIcon, label: "Callout", sub: [["Callout", "Info callout", "Tip callout", "Alert callout", "Danger callout"].map((label) => block(label, { active: undefined }))] }],
			[button(this.dockFind, searchIcon, "Find and replace"), ...(this.options.onDefine ? [button(this.dockDefine, bookAIcon, "Define")] : [])],
		];
		const add = [
			[insert("Image", { leave: true }), button(this.dockLink, linkIcon, "Link"), insert("Table"), ...(this.options.dockEnd?.querySelector("#editor-canvas") ? [] : [insert("Canvas", { leave: true })])],
			[insert("Code block"), insert("Divider"), button(this.dockMath, radicalIcon, "Math in the line"), { ...insert("Math", { leave: true }), label: "Math on its own line" }, { icon: footnoteIcon, label: "Footnote", run: () => this.dockFootnote.click(), leave: "write" }],
			...(this.options.dockEnd ? [[page("#editor-attach", paperclipIcon, "Attach files"), page("#editor-canvas", workflowIcon, "Canvas"), page("#editor-ai", botIcon, "AI choice")]] : []),
		];
		return {
			tabs: [
				{ id: "home", label: "Home", groups: home },
				{ id: "insert", label: "Insert", groups: add },
			],
			bar: [command(undo, undoIcon, "Undo"), command(redo, redoIcon, "Redo")],
		};
	}

	hideAll(except) {
		for (const node of this.all) if (node !== except) node.hidden = true;
	}

	update() {
		const { view } = this;
		if (view.isDestroyed) return;
		const { state } = view;
		if (this.panel?.isOpen) {
			this.syncDockFormat();
			this.panel.sync();
		}

		// While the link pop-up is open the small menus stay out of its way.
		if (this.linkEdit) {
			this.hideAll();
			return;
		}

		if (this.captionEdit != null) {
			this.hideAll(this.captionForm);
			const dom = view.nodeDOM(this.captionEdit);
			if (document.activeElement !== this.captionInput || !dom) {
				this.captionEdit = null;
				this.captionForm.hidden = true;
			} else {
				const rect = dom.getBoundingClientRect();
				place(this.captionForm, (rect.left + rect.right) / 2, rect.top, rect.bottom, { below: true });
			}
			return;
		}

		if (!view.hasFocus()) {
			this.hideAll();
			if (this.dock) {
				this.renderDock(null);
				this.toggleHeadings(false);
			}
			return;
		}

		const img = this.selectedImage();
		if (img) {
			this.hideAll(this.imageBar);
			const dom = view.nodeDOM(img.pos);
			const layout = img.node.attrs.layout || "";
			for (const b of this.layoutButtons) {
				const on = b.dataset.layout === layout;
				b.classList.toggle("is-active", on);
				b.setAttribute("aria-pressed", String(on));
			}
			if (dom) {
				// Inside the picture's top edge, clear of the text above it.
				const rect = dom.getBoundingClientRect();
				this.imageBar.hidden = false;
				place(this.imageBar, (rect.left + rect.right) / 2, rect.top + this.imageBar.offsetHeight + 2 * GAP, rect.bottom);
			}
			return;
		}
		this.imageBar.hidden = true;

		const slash = slashMatch(state);
		if (!slash || slash.from !== this.slashDismissed) this.slashDismissed = null;
		if (this.dock) {
			// The docked row stays; "/" narrows it down while the other menus go on as usual.
			this.renderDock(slash && this.slashDismissed == null ? slash : null);
		} else if (slash && this.slashDismissed == null && this.renderSlash(slash.query)) {
			this.slashRange = slash;
			this.hideAll(this.slash);
			const at = view.coordsAtPos(slash.to);
			place(this.slash, at.left, at.top, at.bottom, { below: true, start: true });
			return;
		} else {
			this.slash.hidden = true;
			this.slashRange = null;
		}

		const { selection } = state;
		const inCode = selection.$from.parent.type.spec.code;
		if (this.dock) this.syncDockFormat();
		// Docked, the row has these buttons: no toolbar pops up over a selection.
		if (!this.dock && !selection.empty && selection instanceof TextSelection && !inCode) {
			this.hideAll(this.toolbar);
			for (const b of this.toolbarButtons) b.classList.toggle("is-active", markActive(state, b.markType));
			this.linkButton.classList.toggle("is-active", markActive(state, marks.link));
			this.defineButton.hidden = !this.options.onDefine || !this.selectedWord();
			const start = view.coordsAtPos(selection.from);
			const end = view.coordsAtPos(selection.to);
			const x = start.top === end.top ? (start.left + end.left) / 2 : start.left;
			place(this.toolbar, x, start.top, end.bottom);
			return;
		}
		this.toolbar.hidden = true;

		const link = selection.empty ? linkAround(state) : null;
		if (link) {
			this.hideAll(this.linkTip);
			this.linkHref.href = link.href;
			this.linkHref.textContent = link.href.replace(/^https?:\/\/(www\.)?/, "");
			const at = view.coordsAtPos(link.from);
			place(this.linkTip, at.left, at.top, at.bottom, { below: true, start: true });
			return;
		}
		this.linkTip.hidden = true;
	}

	renderSlash(query) {
		const matches = this.items.filter((item) => !query || `${item.label} ${item.keys || ""}`.toLowerCase().includes(query));
		if (!matches.length) return false;
		if (this.slashQuery !== query) this.slashIndex = 0;
		this.slashQuery = query;
		this.slashIndex = Math.min(this.slashIndex, matches.length - 1);
		this.slashMatches = matches;
		this.slash.replaceChildren();
		let group = null;
		matches.forEach((item, i) => {
			if (item.group !== group) {
				group = item.group;
				this.slash.append(el("div", "pm-slash__group", group));
			}
			const row = el("button", "pm-slash__item", `${item.icon}<span>${item.label}</span>`);
			row.type = "button";
			row.setAttribute("role", "option");
			row.setAttribute("aria-selected", String(i === this.slashIndex));
			row.addEventListener("mousedown", (e) => e.preventDefault());
			row.addEventListener("click", () => this.runSlash(item));
			this.slash.append(row);
		});
		this.slash.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
		return true;
	}

	/**
	 * The docked row: every block as a button, or those that match the "/"
	 * typed (the one Enter picks marked). Drawn again only when that changes,
	 * so a press isn't lost to a redraw.
	 */
	renderDock(slash) {
		const query = slash ? slash.query : null;
		const matches = slash ? this.items.filter((item) => !query || `${item.label} ${item.keys || ""}`.toLowerCase().includes(query)) : [];
		const typing = slash && matches.length > 0;
		this.slashRange = typing ? slash : null;
		if (typing && this.slashQuery !== query) this.slashIndex = 0;
		this.slashQuery = typing ? query : null;
		this.slashIndex = typing ? Math.min(this.slashIndex, matches.length - 1) : 0;
		this.slashMatches = typing ? matches : null;
		const key = typing ? `${query}|${this.slashIndex}|${matches.length}` : "";
		if (this.dockKey === key) return;
		this.dockKey = key;
		this.slash.classList.toggle("is-typing", !!typing);
		this.slash.setAttribute("role", typing ? "listbox" : "toolbar");
		this.slash.replaceChildren(
			// Every tool, except while "/" narrows the row down to blocks.
			...(!typing ? this.dockRow() : matches.map((item, i) => {
				const b = el("button", "pm-slash__item", item.icon);
				b.type = "button";
				b.title = item.label;
				b.setAttribute("aria-label", item.label);
				b.setAttribute("role", "option");
				b.setAttribute("aria-selected", String(i === this.slashIndex));
				b.addEventListener("mousedown", (e) => e.preventDefault());
				b.addEventListener("click", () => this.runSlash(item));
				return b;
			})),
		);
		this.slash.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
		this.syncDockFormat();
		this.syncEdges();
	}

	/**
	 * The docked text-style buttons, marked for the selection's styles. Link
	 * needs some text selected, or the cursor in a link; Define a single word.
	 */
	syncDockFormat() {
		const { state } = this.view;
		const { selection } = state;
		const inCode = selection.$from.parent.type.spec.code;
		// Picked table cells (a row, a column) take a style in every cell, like Ctrl+B does.
		const cells = selection instanceof CellSelection;
		const text = (selection instanceof TextSelection || cells) && !inCode;
		for (const b of this.dockMarks) {
			b.classList.toggle("is-active", text && markActive(state, b.markType));
			b.disabled = !text;
		}
		this.dockClear.disabled = !text || !clearFormatting(state);
		this.dockLink.classList.toggle("is-active", text && markActive(state, marks.link));
		this.dockLink.disabled = !text || cells || (selection.empty && !linkAround(state));
		this.dockDefine.disabled = !this.selectedWord();
		this.dockMath.disabled = !text || !insertInlineMath(state);
		for (const b of [this.dockUndo, this.dockRedo, this.dockOutdent, this.dockIndent]) b.disabled = !b.pmCommand(state);
		// The line's own kind: its heading on the Heading button, its list or box lit.
		const at = blockAt(state);
		for (const b of this.slash.querySelectorAll(".pm-slash__item")) if (b.block) b.classList.toggle("is-active", b.block !== "paragraph" && Object.values(at).includes(b.block));
		const style = this.items.find((item) => item.kind === at.text) || this.items[0];
		if (this.headingsBtn && this.headingsBtn.block !== style.kind) {
			this.headingsBtn.block = style.kind;
			this.headingsBtn.firstElementChild.outerHTML = style.icon;
		}
	}

	/** The row's "Heading" button: a list of Text and Heading 1 to 6 drops down under it (on a phone, in the panel). */
	headingsButton() {
		const b = el("button", "pm-slash__item pm-dock__headings", `${h1Icon}<svg class="pm-dock__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
		b.type = "button";
		b.title = "Heading";
		b.setAttribute("aria-label", "Heading");
		b.setAttribute("aria-haspopup", "menu");
		b.setAttribute("aria-expanded", "false");
		b.addEventListener("mousedown", (e) => e.preventDefault());
		b.addEventListener("click", () => (this.panel ? this.panel.open(this.stylesTool) : this.toggleHeadings(this.headings.hidden, b)));
		this.headingsBtn = b;
		return b;
	}

	/** The Notepad's own text size, from the row's button on a computer. */
	openSizes() {
		const { textSize } = this.options;
		this.dockSize.setAttribute("aria-expanded", "true");
		openPopMenu({
			anchor: this.dockSize,
			label: "Text size",
			items: [{ head: "Notepad text size" }, ...textSize.sizes.map((size) => ({ id: String(size), label: `${size}%`, checked: textSize.get() === size }))],
			onPick: (id) => this.setTextSize(Number(id)),
			onClose: () => this.dockSize.setAttribute("aria-expanded", "false"),
		});
	}

	/** Sets it with the cursor's line staying where it is on screen, or the top line when the cursor is out of sight. */
	setTextSize(size) {
		const { view } = this;
		const scroller = view.dom.closest(".editor__body");
		const box = scroller.getBoundingClientRect();
		let pos = view.state.selection.head;
		let { top } = view.coordsAtPos(pos);
		if (top < box.top || top > box.bottom) {
			pos = view.posAtCoords({ left: box.left + box.width / 2, top: box.top + 24 })?.pos ?? pos;
			top = view.coordsAtPos(pos).top;
		}
		this.options.textSize.set(size);
		scroller.scrollTop += view.coordsAtPos(pos).top - top;
		// The menus and table handles find their places again.
		view.dispatch(view.state.tr);
	}

	toggleHeadings(open, btn = this.headingsBtn) {
		if (!this.headings) return;
		if (btn) btn.setAttribute("aria-expanded", String(open));
		if (!open) {
			this.headings.hidden = true;
			return;
		}
		this.headings.replaceChildren(
			...this.items
				.filter((item) => /^Heading \d$/.test(item.label) || item.label === "Text")
				.map((item) => {
					const row = el("button", "pm-slash__item", `${item.icon}<span>${item.label}</span>`);
					row.type = "button";
					row.setAttribute("role", "menuitem");
					row.addEventListener("mousedown", (e) => e.preventDefault());
					row.addEventListener("click", () => {
						this.toggleHeadings(false);
						this.runSlash(item);
					});
					return row;
				}),
		);
		const r = btn.getBoundingClientRect();
		place(this.headings, r.left, r.top, r.bottom, { below: true, start: true });
	}

	runSlash(item) {
		const range = this.slashRange;
		// Docked, a button works on the line the cursor is on, "/" typed or not.
		if (!range && !this.dock) return;
		if (range) this.view.dispatch(this.view.state.tr.delete(range.from, range.to));
		item.run(this.view);
		this.view.focus();
	}

	handleKey(event) {
		if (this.dock && !this.slashRange) return false;
		if (this.slash.hidden || !this.slashMatches) return false;
		const count = this.slashMatches.length;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			this.slashIndex = (this.slashIndex + (event.key === "ArrowDown" ? 1 : -1) + count) % count;
			if (this.dock) this.renderDock(this.slashRange);
			else this.renderSlash(this.slashQuery);
			return true;
		}
		if (event.key === "Enter" || event.key === "Tab") {
			this.runSlash(this.slashMatches[this.slashIndex]);
			return true;
		}
		if (event.key === "Escape") {
			this.slashDismissed = this.slashRange?.from ?? null;
			this.update();
			return true;
		}
		return false;
	}

	selectedWord() {
		const { state } = this.view;
		const { from, to, empty } = state.selection;
		return empty ? "" : singleWord(state.doc.textBetween(from, to, " ", " "));
	}

	/** The picture that's selected (tapped), as { node, pos }, or null. */
	selectedImage() {
		const { selection } = this.view.state;
		return selection instanceof NodeSelection && selection.node.type === nodes.image ? { node: selection.node, pos: selection.from } : null;
	}

	/** Sets the selected picture's layout, or takes it off when it already has it. */
	setImageLayout(layout) {
		const img = this.selectedImage();
		if (!img) return;
		const next = img.node.attrs.layout === layout ? "" : layout;
		const tr = this.view.state.tr.setNodeMarkup(img.pos, null, { ...img.node.attrs, layout: next });
		tr.setSelection(NodeSelection.create(tr.doc, img.pos));
		this.view.dispatch(tr);
		this.view.focus();
	}

	openCaptionEdit() {
		const img = this.selectedImage();
		if (!img) return;
		this.captionEdit = img.pos;
		this.captionInput.value = img.node.attrs.title || "";
		this.captionForm.hidden = false;
		this.captionInput.focus();
		this.captionInput.select();
		this.update();
	}

	applyCaption() {
		const pos = this.captionEdit;
		const node = pos != null && this.view.state.doc.nodeAt(pos);
		if (node && node.type === nodes.image) {
			this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...node.attrs, title: this.captionInput.value.trim() }));
		}
		this.closeCaptionEdit();
	}

	closeCaptionEdit() {
		this.captionEdit = null;
		this.captionForm.hidden = true;
		this.view.focus();
		this.update();
	}

	onLinkButton() {
		const { state } = this.view;
		const { from, to } = state.selection;
		if (state.doc.rangeHasMark(from, to, marks.link)) {
			this.view.dispatch(state.tr.removeMark(from, to, marks.link));
			this.view.focus();
			return;
		}
		this.openLinkEdit({ from, to, href: "" });
	}

	/** Opens the link pop-up (views/editor/link-popup.js) on the words and address of `link`. */
	openLinkEdit(link) {
		if (!link || this.linkEdit) return;
		this.linkEdit = link;
		const text = this.view.state.doc.textBetween(link.from, link.to, " ");
		import("./link-popup.js")
			.then(({ openLinkPopup }) =>
				openLinkPopup({
					text,
					href: link.href,
					normalize: normalizeHref,
					onApply: (result) => this.applyLink(link, result),
					onRemove: () => this.removeLink(link),
					onClose: () => {
						this.linkEdit = null;
						this.view.focus();
						this.update();
					},
				}),
			)
			.catch(() => (this.linkEdit = null));
	}

	/** Sets the link: its words may have changed too (no words and no selection: the address itself is shown). */
	applyLink(edit, { text, href: raw }) {
		const href = normalizeHref(raw);
		const { state } = this.view;
		const old = state.doc.textBetween(edit.from, edit.to, " ");
		const words = text.trim() || (old ? "" : href);
		let tr = state.tr;
		let to = edit.to;
		if (words && words !== old) {
			tr = tr.replaceWith(edit.from, edit.to, schema.text(words, state.doc.resolve(edit.from).marks()));
			to = edit.from + words.length;
		}
		tr = tr.removeMark(edit.from, to, marks.link);
		if (href) tr = tr.addMark(edit.from, to, marks.link.create({ href }));
		this.view.dispatch(tr);
	}

	removeLink(edit) {
		this.view.dispatch(this.view.state.tr.removeMark(edit.from, edit.to, marks.link));
	}

	destroy() {
		window.removeEventListener("scroll", this.reposition, true);
		window.removeEventListener("resize", this.reposition);
		for (const node of this.all) node.remove();
		if (this.dock) {
			this.panel?.destroy();
			this.unfollow?.();
			this.dockWidth.disconnect();
			phone.removeEventListener("change", this.layoutDock);
			this.slash.remove();
			this.headings.remove();
			document.removeEventListener("pointerdown", this.closeHeadings, true);
		}
	}
}

const menusKey = new PluginKey("bodyEditorMenus");

export function menusPlugin(options) {
	let menus = null;
	// Focus changes don't produce a transaction, so refresh the menus after
	// the browser has settled where focus went. Returns nothing: a truthy
	// return would mark the event handled and keep it from other plugins.
	const refresh = () => {
		setTimeout(() => menus?.update(), 0);
	};
	return new Plugin({
		key: menusKey,
		view(view) {
			menus = new Menus(view, options);
			return {
				update: () => menus.update(),
				destroy: () => {
					menus.destroy();
					menus = null;
				},
			};
		},
		props: {
			// On a phone the line being written stays clear of the bar and the word count over it.
			...(options.phoneBar && phone.matches ? { scrollThreshold: { top: 5, right: 0, bottom: 36, left: 0 }, scrollMargin: { top: 5, right: 5, bottom: 40, left: 5 } } : {}),
			handleKeyDown: (_view, event) => !!menus?.handleKey(event),
			handleDOMEvents: { focus: refresh, blur: refresh },
		},
	});
}
