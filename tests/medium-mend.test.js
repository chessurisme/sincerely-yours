import assert from "node:assert/strict";
import { test } from "node:test";
import { mediumPicture, mendMedium, mediumTitle } from "../src/models/medium-mend.js";
import { mediumElsewhere, mediumStory } from "../src/services/link-cards/link-kinds.js";

const PIC = "https://miro.medium.com/v2/resize:fit:1400/1*abc-D_e.png";

test("Freedium's picture addresses, old and new, lead to Medium's own server", () => {
	assert.equal(mediumPicture("/img/700/1*abc-D_e.png"), PIC);
	assert.equal(mediumPicture("/img/medium/700/1*abc-D_e.png"), PIC);
	assert.equal(mediumPicture("https://example.com/a.png"), "https://example.com/a.png");
});

test("a saved story's broken pictures and captions are put right, and nothing else changes", () => {
	const body = 'Words [here](https://a.b "x").\n\n![](https://medium.com/img/medium/700/1*abc-D_e.png "Photo: <a href=\\"https://x.y/\\" rel=\\"nofollow\\">Gab Bonghi<span><svg width=\\"1em\\"><path d=\\"M1 2\\"/></svg></span></a>") ![](https://medium.com/img/medium/700/1*abc-D_e.png)\n\nEnd.';
	assert.equal(mendMedium(body), `Words [here](https://a.b "x").\n\n![](${PIC} "Photo: Gab Bonghi") ![](${PIC})\n\nEnd.`);
	assert.equal(mendMedium("Plain <b>words</b>"), "Plain <b>words</b>");
	assert.equal(mendMedium(mendMedium(body)), mendMedium(body));
});

test("a story on a publication's own address is known by its ID", () => {
	assert.equal(mediumStory("https://uxdesign.cc/five-goals-8404ca3e338e"), null);
	assert.deepEqual(mediumElsewhere("https://uxdesign.cc/five-goals-8404ca3e338e?source=x"), { id: "8404ca3e338e", feed: "https://uxdesign.cc/feed", url: "https://uxdesign.cc/five-goals-8404ca3e338e" });
	assert.equal(mediumElsewhere("https://example.com/about-us"), null);
});

test("a title loses Medium's tail", () => {
	assert.equal(mediumTitle("Why I Walk | by Ana Cruz | Medium"), "Why I Walk");
	assert.equal(mediumTitle("Why I Walk | by Ana Cruz | UX Planet | Medium"), "Why I Walk");
	assert.equal(mediumTitle("Salt | Fat | Acid"), "Salt | Fat | Acid");
});
