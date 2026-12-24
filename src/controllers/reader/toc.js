// The reader's Contents button and list.
import { $$ } from "../../views/dom.js";
import { reduceMotion } from "../../views/media-queries.js";
import { readerToc, readerTocBtn, readerTocList } from "../../views/reader/elements.js";
import { closeToc } from "../../views/reader/bar-lists.js";
import { openToc } from "../../views/reader/toc.js";

export function initReaderToc() {
	readerTocBtn.addEventListener("click", () => (readerToc.hidden ? openToc() : closeToc()));
	readerTocList.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-target]");
		if (!btn) return;
		const head = document.getElementById(btn.dataset.target);
		closeToc();
		if (head) head.scrollIntoView({ block: "start", behavior: reduceMotion.matches ? "auto" : "smooth" });
	});
	readerTocList.addEventListener("keydown", (e) => {
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		e.preventDefault();
		const items = $$(".toc__item", readerTocList);
		const at = items.indexOf(document.activeElement);
		items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
	});
	document.addEventListener("pointerdown", (e) => {
		if (!readerToc.hidden && !e.target.closest("#reader-toc, #reader-toc-btn")) closeToc();
	});
}
