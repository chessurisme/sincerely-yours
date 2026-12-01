// HTML that came from outside, made safe to show. DOMPurify stops anything
// running, but by default it keeps forms; a card can hold words a web page or
// an AI agent wrote, and a form there could show a password box inside the
// app and send what is typed to another site. So no form, button, text box or
// list to pick from stays, and the one input kept is a checklist's tick box.
import DOMPurify from "dompurify";

const FORM_TAGS = ["form", "button", "textarea", "select", "option", "optgroup", "datalist", "fieldset", "output"];

/** Whether an element is part of a form that must not be shown (pure, so it can be tested without a page). */
export function isFormPart(tag, type) {
	const name = String(tag || "").toLowerCase();
	// Not trimmed: a browser reads type="checkbox " as a text box, so it must go.
	if (name === "input") return String(type || "").toLowerCase() !== "checkbox";
	return FORM_TAGS.includes(name);
}

/** DOMPurify.sanitize with `config`, and no form parts left (isFormPart). Returns HTML text. */
export function purify(html, config = {}) {
	const box = DOMPurify.sanitize(html, {
		...config,
		FORBID_TAGS: [...(config.FORBID_TAGS || []), ...FORM_TAGS],
		// An input names a form elsewhere on the page with these.
		FORBID_ATTR: [...(config.FORBID_ATTR || []), "form", "formaction"],
		RETURN_DOM: true,
	});
	for (const input of box.querySelectorAll("input")) if (isFormPart("input", input.getAttribute("type"))) input.remove();
	return box.innerHTML;
}
