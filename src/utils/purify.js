// HTML that came from outside, made safe to show. DOMPurify stops anything
// running, but by default it keeps forms; a card can hold words a web page or
// an AI agent wrote, and a form there could show a password box inside the
// app and send what is typed to another site. So no form, button, text box or
// list to pick from stays, and the one input kept is a checklist's tick box.
//
// It also keeps styles, which reach past the card: a <style> changes the whole
// app, and a box fixed over the screen can hide it or pass for a part of it. So
// no <style>, no style="", and no class that isn't one the app's own Markdown
// writes (a class of the app's, such as the file viewer's, covers the screen too).
import DOMPurify from "dompurify";

const FORM_TAGS = ["form", "button", "textarea", "select", "option", "optgroup", "datalist", "fieldset", "output"];

/** Whether an element is part of a form that must not be shown (pure, so it can be tested without a page). */
export function isFormPart(tag, type) {
	const name = String(tag || "").toLowerCase();
	// Not trimmed: a browser reads type="checkbox " as a text box, so it must go.
	if (name === "input") return String(type || "").toLowerCase() !== "checkbox";
	return FORM_TAGS.includes(name);
}

// What utils/markdown.js writes before the cleaning: links between notes, math, a code block's language.
const OWN_CLASS = /^(?:wikilink|math-(?:inline|block)|language-\S+)$/;

/** The classes of outside HTML that may stay, as one string (pure, so it can be tested without a page). */
export function ownClasses(list) {
	return String(list || "").split(/\s+/).filter((name) => OWN_CLASS.test(name)).join(" ");
}

/** DOMPurify.sanitize with `config`, and no form parts (isFormPart), styles or borrowed classes left. Returns HTML text. */
export function purify(html, config = {}) {
	const box = DOMPurify.sanitize(html, {
		...config,
		FORBID_TAGS: [...(config.FORBID_TAGS || []), ...FORM_TAGS, "style", "dialog"],
		// An input names a form elsewhere on the page with these.
		FORBID_ATTR: [...(config.FORBID_ATTR || []), "form", "formaction", "style"],
		RETURN_DOM: true,
	});
	for (const input of box.querySelectorAll("input")) if (isFormPart("input", input.getAttribute("type"))) input.remove();
	for (const el of box.querySelectorAll("[class]")) {
		const kept = ownClasses(el.getAttribute("class"));
		if (kept) el.setAttribute("class", kept);
		else el.removeAttribute("class");
	}
	return box.innerHTML;
}
