// The Code panel: the picture as text, and back.
import { report } from "../../models/problems.js";
import { docCode, parseCode } from "../../models/canvas-code.js";
import { currentPage, cv } from "../../models/canvas-session.js";
import { textBox, textWidth } from "../../views/canvas/render.js";
import { toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { boxesMap, change, els, elsById, forgetHistory, notesMap, recenter, saveNow, touchAll } from "./core.js";
import { paintPages } from "./pages.js";
import { closePops, hidePanel } from "./panels.js";
import { fillIcons } from "./place.js";

// The guide and its examples are read only when asked for (How to).
let guideCode = null;
const loadGuide = async () => (guideCode ||= await import("../../views/canvas/code-guide.js"));

// The panel speaks the canvas's own code (every page, nothing left out) or
// one page in Mermaid, D2 or JSON Canvas (models/canvas-langs.js, loaded when
// first asked for).
let codeTimer = 0;
let codeLang = "sy";
let langs = null;
export const loadLangs = async () => (langs ||= await import("../../models/canvas-langs.js"));
/** How wide a new shape's words are, so it is made to fit them. */
export const labelWidth = (s) => textWidth(s, "sans", 20);

const CODE_HINT = {
	sy: "The picture as text: change it, then Apply.",
	mermaid: "This page as a Mermaid flowchart or mind map. Drawings, pictures, icons and comments stay as they are.",
	d2: "This page as D2. Drawings, pictures, icons and comments stay as they are.",
	jsoncanvas: "This page as JSON Canvas, as Obsidian reads it. Drawings, pictures, icons and comments stay as they are.",
};

async function showCode() {
	const lang = codeLang;
	const text = lang === "sy" ? docCode(cv.doc) : (await loadLangs()).pageCode(lang, els(), { notes: notesMap(), boxes: boxesMap() });
	if (lang === codeLang) $("#cv-code-text").value = text;
}
function setCodeLang(lang) {
	codeLang = lang;
	$("#cv-code-lang").value = lang;
	$("#cv-code-hint").textContent = CODE_HINT[lang];
	$("#cv-code-errors").textContent = "";
	return showCode();
}
export function openCode() {
	closePops();
	$("#cv-code").hidden = false;
	setCodeLang(codeLang);
}
export function paintCode() {
	if ($("#cv-code").hidden || document.activeElement === $("#cv-code-text")) return;
	clearTimeout(codeTimer);
	codeTimer = setTimeout(() => {
		if (document.activeElement !== $("#cv-code-text")) showCode();
	}, 250);
}

const showCodeErrors = (errors) => {
	$("#cv-code-errors").textContent = errors.length ? errors.map((e) => `Line ${e.line}: ${e.why}`).join(" · ") : "";
};

/** Mermaid, D2 or JSON Canvas laid over this page: what was here keeps its place, and undo brings it back. */
async function applyLang() {
	const { readCode } = await loadLangs();
	const before = elsById();
	const { elements, errors } = readCode(codeLang, $("#cv-code-text").value, els(), { measure: labelWidth });
	showCodeErrors(errors);
	if (!elements) return toast("That couldn't be read: the page is as it was");
	// Texts that are new, or whose words changed, are measured again.
	fitTexts(elements.filter((e) => e.type === "text" && (!before.get(e.id) || before.get(e.id).text !== e.text)));
	const empty = !els().length;
	change(() => {
		currentPage().elements = elements;
	});
	cv.selected.clear();
	if (empty) requestAnimationFrame(() => recenter());
	toast(errors.length ? `Applied, but ${errors.length} line${errors.length === 1 ? " was" : "s were"} left out` : "Applied");
}

/** Text written as code has no size yet: measured here. */
export function fitTexts(list) {
	for (const el of list) if (el.type === "text") Object.assign(el, textBox(el));
}

function applyCode({ toLast = false } = {}) {
	if (codeLang !== "sy") return applyLang();
	const { doc, errors } = parseCode($("#cv-code-text").value, cv.doc);
	fitTexts(doc.pages.flatMap((p) => p.elements));
	const pageId = currentPage().id;
	const keep = doc.pages.findIndex((p) => p.id === pageId);
	cv.doc = { ...doc, updatedAt: new Date().toISOString() };
	cv.page = toLast ? doc.pages.length - 1 : keep >= 0 ? keep : Math.min(cv.page, doc.pages.length - 1);
	cv.selected.clear();
	forgetHistory();
	touchAll();
	paintPages();
	if (toLast) requestAnimationFrame(() => recenter({ animate: false }));
	cv.unsaved = true;
	saveNow();
	fillIcons(doc.pages.flatMap((p) => p.elements));
	showCodeErrors(errors);
	toast(errors.length ? `Applied, but ${errors.length} line${errors.length === 1 ? " was" : "s were"} left out` : "Applied");
}

/** Hears the Code panel. */
export function initCode() {
	$("#cv-code-close").addEventListener("click", () => hidePanel($("#cv-code")));
	$("#cv-code-apply").addEventListener("click", () => applyCode());
	$("#cv-code-learn").addEventListener("click", async () => {
		const guide = $("#cv-code-guide");
		const open = guide.hidden;
		if (open && !guide.innerHTML) guide.innerHTML = (await loadGuide()).codeGuideHTML();
		guide.hidden = !open;
		$("#cv-code-learn").setAttribute("aria-expanded", String(open));
		$("#cv-code-learn").classList.toggle("cv__code-btn--on", open);
	});
	$("#cv-code-guide").addEventListener("click", async (e) => {
		const b = e.target.closest("[data-example]");
		if (!b) return;
		const ex = (await loadGuide()).EXAMPLES.find((x) => x.id === b.dataset.example);
		if (!ex) return;
		// The example goes on a page of its own, after the others.
		// The examples are canvas code, whatever language the panel was showing.
		codeLang = "sy";
		$("#cv-code-lang").value = "sy";
		$("#cv-code-hint").textContent = CODE_HINT.sy;
		const ta = $("#cv-code-text");
		ta.value = `${docCode(cv.doc).trimEnd()}\n\n${ex.code}\n`;
		applyCode({ toLast: true });
		$("#cv-code-guide").hidden = true;
		$("#cv-code-learn").setAttribute("aria-expanded", "false");
		$("#cv-code-learn").classList.remove("cv__code-btn--on");
		ta.scrollTop = ta.scrollHeight;
	});
	$("#cv-code-lang").addEventListener("change", (e) => setCodeLang(e.target.value));
	$("#cv-code-copy").addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText($("#cv-code-text").value);
			toast("Code copied");
		} catch (e) {
			report("The canvas code could not be copied", e, { level: "warn", part: "Copy" });
			$("#cv-code-text").select();
		}
	});
	$("#cv-code-text").addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Escape") hidePanel($("#cv-code"));
		if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) applyCode();
	});
}
