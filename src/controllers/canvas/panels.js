// What the Canvas's panels share: closing what is open, and asking for a name.
import { closeIconFinder } from "../../views/canvas/icon-picker.js";
import { closePopMenu } from "../../views/components/pop-menu.js";
import { hideSheet, showSheet } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { dom } from "./core.js";
import { closePop } from "./toolbar.js";

export function askText({ title, text, value = "", label, action, onDone }) {
	const wrap = document.createElement("div");
	const input = document.createElement("input");
	input.className = "name-input";
	wrap.className = "ask-name";
	input.type = "text";
	input.value = value;
	input.maxLength = 120;
	input.setAttribute("aria-label", label || title);
	wrap.append(input);
	const done = () => {
		const v = input.value.trim();
		if (!v) return;
		hideSheet();
		onDone(v);
	};
	showSheet({ title, text, content: wrap, actions: [{ label: action, style: "dark", close: false, onClick: done }, { label: "Cancel", style: "white" }] });
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			done();
		}
	});
	setTimeout(() => {
		input.focus();
		input.select();
	}, 350);
}

export function closePops() {
	closePop();
	closePopMenu();
	$("#cv-menu-btn").setAttribute("aria-expanded", "false");
	closeIconFinder();
}

/** Hides a panel; if the keys were in it, they come back to the board (so shortcuts work again). */
export function hidePanel(el) {
	const had = el.contains(document.activeElement);
	el.hidden = true;
	if (had) dom.root.focus({ preventScroll: true });
}
