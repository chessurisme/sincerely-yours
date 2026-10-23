// Small DOM helpers.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function autosize(el) {
	el.style.height = "auto";
	el.style.height = el.scrollHeight + "px";
}
