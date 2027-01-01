// Cards show words that came from outside: pages read from the web, notes an
// AI agent wrote through the API. Whatever DOMPurify keeps, nothing in them
// may be a form: a password box inside the app could send what is typed to
// another site. A checklist's tick box is the one input a note has. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isFormPart, ownClasses } from "../src/utils/purify.js";

test("purify: forms and their parts never stay in a card", () => {
	for (const tag of ["form", "button", "textarea", "select", "option", "optgroup", "datalist", "fieldset", "output", "FORM", "Button"]) assert.equal(isFormPart(tag, ""), true, tag);
	for (const type of ["", "text", "password", "email", "submit", "image", "hidden", "file", "Checkbox "]) assert.equal(isFormPart("input", type), true, `input ${type}`);
});

test("purify: a checklist's tick box and ordinary words stay", () => {
	assert.equal(isFormPart("input", "checkbox"), false);
	assert.equal(isFormPart("INPUT", "CHECKBOX"), false);
	for (const tag of ["p", "a", "img", "details", "summary", "label", "table", "code"]) assert.equal(isFormPart(tag, ""), false, tag);
});

test("purify: only the Markdown's own classes stay, never one of the app's", () => {
	assert.equal(ownClasses("wikilink"), "wikilink");
	assert.equal(ownClasses("math-inline"), "math-inline");
	assert.equal(ownClasses("language-c++ fileview"), "language-c++");
	for (const name of ["fileview", "viewer", "sheet", "math-inlined", "my-wikilink", "", null]) assert.equal(ownClasses(name), "", String(name));
});
