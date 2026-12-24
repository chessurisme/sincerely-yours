// The Notepad's toolbar on a phone, laid out like Word's: one row of buttons
// at the bottom, right over the keyboard, and a chevron at its end that swaps
// the keyboard for a panel of every tool, in large rows (views/editor/menus.js
// makes both). While the panel is open the note keeps its cursor and its
// selection: `inputmode="none"` on the note is what keeps the keyboard down.
import { chevronDownIcon, chevronLeftIcon, chevronRightIcon, checkIcon } from "../icons/lucide.js";
import { reduceMotion, EASE_OUT } from "../../utils/motion.js";

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

/**
 * `tabs` is [{ id, label, groups }]. A group is a list of rows; a row is one
 * tool, or an array of tools shown side by side as icons. A tool:
 *   { label, icon, run, active(state), enabled(state), value(state), sub, leave }
 * `sub` (groups of its own) opens in the panel with a way back; `leave` closes
 * the panel before it runs, for tools that put something in the note or ask
 * for words; `leave: "write"` brings the keyboard back too.
 */
export class DockPanel {
	constructor({ view, tabs, bar, onToggle }) {
		this.view = view;
		this.tabs = tabs;
		this.onToggle = onToggle;
		this.tab = tabs[0];
		this.sub = null;
		this.synced = [];
		this.root = el("div", "pm-panel");
		this.root.id = "pm-panel";
		this.root.setAttribute("role", "region");
		this.root.setAttribute("aria-label", "All tools");
		this.root.hidden = true;
		this.top = el("div", "pm-panel__top");
		this.list = el("div", "pm-panel__list");
		this.root.append(this.top, this.list);
		this.barTools = bar;
		// A title, a sheet or a pop-up took the keyboard: the panel gives way to it.
		this.onFocusIn = (e) => {
			if (!this.root.hidden && !view.dom.contains(e.target) && !this.root.parentElement?.contains(e.target)) this.close();
		};
		// A tap in the note goes back to writing.
		this.onTap = () => this.close({ write: true });
		document.addEventListener("focusin", this.onFocusIn);
		view.dom.addEventListener("click", this.onTap);
	}

	get isOpen() {
		return !this.root.hidden;
	}

	/** Opens the panel in place of the keyboard, at `sub` (a tool with rows of its own) when given. */
	open(sub = null) {
		if (this.isOpen) return;
		this.show(sub ? this.tabs.find((t) => t.groups.flat(2).includes(sub)) : this.tabs[0], sub);
		this.root.hidden = false;
		this.onToggle(true);
		this.keyboard(false);
		if (!reduceMotion.matches) this.list.animate([{ translate: "0 40px", opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: 220, easing: EASE_OUT });
		// Android's back closes the panel, not the Notepad under it.
		if ("CloseWatcher" in window) {
			this.watcher = new window.CloseWatcher();
			this.watcher.onclose = () => this.close();
		}
		this.keepCursorInView();
	}

	/** `write`: the keyboard comes back, ready to type. */
	close({ write = false } = {}) {
		if (!this.isOpen) return;
		this.root.hidden = true;
		this.onToggle(false);
		if (this.watcher) {
			this.watcher.onclose = null;
			this.watcher.destroy();
			this.watcher = null;
		}
		if (write) this.keyboard(true);
		else this.view.dom.removeAttribute("inputmode");
	}

	// A phone reads `inputmode` only as a box takes focus, so focus leaves and
	// comes back at once. The editor puts its own selection back with it.
	keyboard(on) {
		const { dom } = this.view;
		// A tap just now has to be known as the cursor's place before focus leaves.
		this.view.domObserver?.flush?.();
		if (on) dom.removeAttribute("inputmode");
		else dom.setAttribute("inputmode", "none");
		dom.blur();
		this.view.focus();
	}

	keepCursorInView() {
		requestAnimationFrame(() => {
			if (!this.view.isDestroyed) this.view.dispatch(this.view.state.tr.scrollIntoView());
		});
	}

	show(tab, sub = null) {
		this.tab = tab;
		this.sub = sub;
		this.synced = [];
		const button = (cls, icon, label, onClick) => {
			const b = el("button", cls);
			b.type = "button";
			b.innerHTML = icon;
			b.setAttribute("aria-label", label);
			b.addEventListener("click", onClick);
			return b;
		};
		const names = sub
			? [button("pm-panel__btn", chevronLeftIcon, "Back", () => this.show(tab)), el("span", "pm-panel__title", sub.label)]
			: this.tabs.map((t) => {
					const b = el("button", "pm-panel__tab", t.label);
					b.type = "button";
					b.setAttribute("aria-pressed", String(t === tab));
					b.addEventListener("click", () => this.show(t));
					return b;
				});
		this.top.replaceChildren(
			...names,
			el("span", "pm-panel__space"),
			...this.barTools.map((tool) => this.tool(tool, "pm-panel__btn")),
			button("pm-panel__btn", chevronDownIcon, "Close tools", () => this.close({ write: true })),
		);
		this.list.replaceChildren(
			...(sub ? sub.sub : tab.groups).map((group) => {
				const box = el("div", "pm-panel__group");
				box.append(
					...group.map((row) => {
						if (!Array.isArray(row)) return this.tool(row, "pm-panel__row");
						const grid = el("div", "pm-panel__grid");
						grid.append(...row.map((tool) => this.tool(tool, "pm-panel__cell")));
						return grid;
					}),
				);
				return box;
			}),
		);
		this.list.scrollTop = 0;
		this.sync();
	}

	tool(tool, cls) {
		const b = el("button", cls);
		b.type = "button";
		b.innerHTML = tool.icon || "";
		if (cls === "pm-panel__row") {
			b.append(el("span", "pm-panel__label", tool.label));
			if (tool.value) b.append(el("span", "pm-panel__value"));
			b.insertAdjacentHTML("beforeend", tool.sub ? chevronRightIcon : tool.active ? checkIcon : "");
			if (!tool.sub && tool.active) b.lastElementChild.classList.add("pm-panel__check");
		} else b.setAttribute("aria-label", tool.label);
		b.addEventListener("click", () => {
			if (tool.sub) return this.show(this.tab, tool);
			if (tool.leave) this.close({ write: tool.leave === "write" });
			tool.run();
		});
		this.synced.push([b, tool]);
		return b;
	}

	/** Lights what the cursor's words have, and dims what has nothing to work on. */
	sync() {
		if (!this.synced.length) return;
		const { state } = this.view;
		for (const [b, tool] of this.synced) {
			if (tool.enabled) b.disabled = !tool.enabled(state);
			if (tool.active) {
				const on = !!tool.active(state);
				b.classList.toggle("is-active", on);
				b.setAttribute("aria-pressed", String(on));
			}
			if (tool.value) b.querySelector(".pm-panel__value").textContent = tool.value(state);
		}
	}

	destroy() {
		this.close();
		document.removeEventListener("focusin", this.onFocusIn);
		this.view.dom.removeEventListener("click", this.onTap);
		this.root.remove();
	}
}

/**
 * Keeps the open Notepad inside the part of the screen the keyboard leaves.
 * Android makes the page itself shorter (index.html: interactive-widget); an
 * iPhone lays the keyboard over it, and may slide the page up under it too.
 * `onShrink` runs when the room gets smaller. Returns a function that stops it.
 */
export function followKeyboard(onShrink) {
	const vv = window.visualViewport;
	if (!vv) return () => {};
	const { style } = document.documentElement;
	let height = vv.height;
	const fit = () => {
		// Zoomed with two fingers, the visible part says nothing of the keyboard.
		if (vv.scale > 1.01) return;
		const under = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
		style.setProperty("--kb-top", `${Math.max(0, Math.round(vv.offsetTop))}px`);
		style.setProperty("--kb", `${under}px`);
		// Over a keyboard there is no home bar to keep clear of.
		if (under > 80) style.setProperty("--dock-safe", "0px");
		else style.removeProperty("--dock-safe");
		const smaller = vv.height < height - 40;
		height = vv.height;
		if (smaller) onShrink();
	};
	vv.addEventListener("resize", fit);
	vv.addEventListener("scroll", fit);
	fit();
	return () => {
		vv.removeEventListener("resize", fit);
		vv.removeEventListener("scroll", fit);
		for (const name of ["--kb-top", "--kb", "--dock-safe"]) style.removeProperty(name);
	};
}
