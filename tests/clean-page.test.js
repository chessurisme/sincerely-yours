// A read page loses the site's small print: cookie notices, privacy and terms
// links, copyright lines, but keeps the article's own words about them.
// Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isLegal, trimEdges } from "../src/services/link-cards/clean-page.js";

test("the site's small print is found", () => {
	for (const line of [
		"Privacy Policy",
		"Terms of Service",
		"Terms and Conditions",
		"Privacy · Terms · Cookies",
		"© 2024 Acme Inc. All rights reserved.",
		"We use cookies to improve your experience. By continuing to browse you agree to our use of cookies.",
		"Accept all cookies",
		"Do not sell my personal information",
		"Cookie settings",
	]) assert.ok(isLegal(line), line);
});

test("the article's own sentences stay", () => {
	for (const line of ["Cookies are tasty when baked at 180 degrees.", "The terms of the deal were secret.", "Privacy is a human right, she argued in her essay about the law.", "Help"]) assert.ok(!isLegal(line), line);
});

test("small print at the end of the markdown goes", () => {
	assert.equal(trimEdges("Real body text here.\n\nMore text.\n\n[Privacy Policy](/p) · [Terms](/t)\n\n© 2025 Site Ltd"), "Real body text here.\n\nMore text.");
});
