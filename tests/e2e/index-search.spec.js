// Searching inside one Index: only its cards, its sections' and the notes on
// them; narrowed by kind and tag; in List and in Masonry.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { settle } from "./settle.js";
import { mkdirSync } from "node:fs";

const day = (d) => `2026-01-${String(d).padStart(2, "0")}T09:00:00.000Z`;
const card = (id, title, tags, d, more = {}) => ({ id, title, body: `${title}. Words about it.`, tags, createdAt: day(d), updatedAt: day(d), dayKey: day(d).slice(0, 10), ...more });
const link = (id, title, tags, d) => card(id, title, tags, d, { body: `https://example.com/${id}`, article: { kind: "article", type: "article", source: "Example", title, url: `https://example.com/${id}`, summary: `${title}, a guide.` } });
const notes = [
	card("a1a1a1a1-1", "Lisbon food walk", ["travel", "food"], 9),
	card("a2a2a2a2-1", "Kyoto temples", ["travel"], 8),
	card("a3a3a3a3-1", "Packing list", ["travel", "home"], 7),
	link("b1b1b1b1-1", "A weekend in Lisbon", ["travel", "guide"], 6),
	link("b2b2b2b2-1", "Porto by train", ["travel", "guide"], 5),
	card("c1c1c1c1-1", "Lisbon tiles I liked", [], 4, { parentId: "a1a1a1a1-1", childOrder: 1 }),
	card("d1d1d1d1-1", "Lisbon rent, for work", ["work"], 3),
	card("e1e1e1e1-1", "Lisbon secret", ["private"], 2),
];
const at = day(1);
const entry = (kind, id) => ({ kind, id, addedAt: at, by: "you" });
const indexes = [
	{ id: "trips", name: "Trips", entries: [entry("index", "portugal"), ...["a1a1a1a1-1", "a2a2a2a2-1", "a3a3a3a3-1", "e1e1e1e1-1"].map((id) => entry("note", id))], createdAt: at, updatedAt: at, approvedAt: at },
	{ id: "portugal", name: "Portugal", entries: ["b1b1b1b1-1", "b2b2b2b2-1"].map((id) => entry("note", id)), createdAt: at, updatedAt: at, approvedAt: at },
];
const SHOTS = process.env.SHOTS || "";
async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
}
async function axe(page) {
	await page.evaluate(() => document.fonts.ready);
	await settle(page);
	const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, why: n.failureSummary })) }));
}

test.beforeEach(async ({ context, page }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
	await page.goto("/__test/blank");
	await page.evaluate(async ({ notes, indexes }) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.objectStore("settings").put({ key: "indexes", value: indexes });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	}, { notes, indexes });
	await page.goto("/#/index/trips");
	await expect(page.locator("#index-title")).toHaveText("Trips");
});

test("a page just opened never takes the focus from its search box", async ({ page }) => {
	await page.evaluate(() => { location.hash = "#/index"; });
	await expect(page.locator("#index-title")).toBeHidden();
	await page.evaluate(() => { location.hash = "#/index/trips"; });
	await expect(page.locator("#index-title")).toBeVisible();
	const box = page.getByRole("searchbox", { name: "Search in Trips" });
	await box.focus();
	// The page takes the focus itself half a second after opening, for screen readers.
	await page.waitForTimeout(800);
	await expect(box).toBeFocused();
});

test("a search in an Index finds only its cards, and narrows by kind and tag", async ({ page }) => {
	const box = page.getByRole("searchbox", { name: "Search in Trips" });
	const rows = page.locator("#index-detail .index-found .index-tree__leaf");
	const chips = page.getByRole("group", { name: "Narrow by kind or tag" });
	await expect(chips).toBeHidden();
	// The row reads Search, List or Masonry, Add; on a phone the search has the row above to itself.
	const place = (l) => l.boundingBox();
	const [search, views, add] = await Promise.all([place(page.locator(".index-search")), place(page.getByRole("group", { name: "Show entries as" })), place(page.getByRole("button", { name: "Add", exact: true }))]);
	expect(views.x + views.width).toBeLessThan(add.x);
	const row = await place(page.locator(".index-entries__head"));
	expect(Math.abs(add.x + add.width - row.x - row.width)).toBeLessThan(2);
	expect(Math.abs(search.x - row.x)).toBeLessThan(2);
	if (page.viewportSize().width >= 900) expect(views.x - search.x - search.width).toBeLessThan(24);
	else {
		expect(search.width).toBeGreaterThan(row.width - 2);
		expect(search.y).toBeLessThan(add.y);
	}
	await shot(page, "1-index");

	await box.click();
	await expect(chips.getByRole("button", { name: "Articles 2" })).toBeVisible();
	await expect(chips.getByRole("button", { name: "private" })).toHaveCount(0);
	await shot(page, "2-open");
	// Out of the box the suggestions go, and the page is as it was.
	await page.locator("#index-title").click();
	await expect(chips).toBeHidden();

	// Its own card, the note on it, and one in a section; not the card in no Index, nor the private one.
	await box.fill("lisbon");
	await expect(rows).toHaveCount(3);
	await expect(page.getByText("3 cards found")).toBeVisible();
	await expect(rows.filter({ hasText: "A weekend in Lisbon" })).toContainText("in Portugal");
	await expect(rows.filter({ hasText: "Lisbon tiles" })).toContainText("⤷");
	await expect(rows.filter({ hasText: "rent" })).toHaveCount(0);
	await expect(box).toBeFocused();
	await shot(page, "3-found");
	expect(await axe(page), "the results").toEqual([]);

	// A note on a listed card is not the Index's own entry, so it can't be taken off it.
	await rows.filter({ hasText: "Lisbon tiles" }).getByRole("button", { name: /^More for/ }).click();
	await expect(page.getByRole("menuitem", { name: "Delete" }).first()).toBeVisible();
	await expect(page.getByRole("menuitem", { name: "Remove in Index" })).toHaveCount(0);
	await page.keyboard.press("Escape");

	// The menu took the focus out of the search: back in the box, its suggestions are there again.
	await box.click();
	const articles = chips.getByRole("button", { name: /^Articles/ });
	await articles.click();
	await expect(articles).toHaveAttribute("aria-pressed", "true");
	await expect(articles).toBeFocused();
	await expect(rows).toHaveCount(1);
	await shot(page, "4-narrowed");

	// Out of the search, only the picked chip stays: it still narrows what is shown.
	await page.locator("#index-title").click();
	await expect(chips.getByRole("button")).toHaveCount(1);
	await expect(articles).toHaveAttribute("aria-pressed", "true");
	await expect(rows).toHaveCount(1);
	await shot(page, "7-left");

	// A card opened from the results comes back to them.
	await rows.first().locator("[data-open-note]").click();
	await expect(page).toHaveURL(/#\/note\/b1b1b1b1-1/);
	await page.goBack();
	await expect(page).toHaveURL(/#\/index\/trips/);
	await expect(rows).toHaveCount(1);
	await expect(box).toHaveValue("lisbon");

	await page.getByRole("button", { name: "Clear the search" }).click();
	await expect(rows).toHaveCount(0);
	await expect(page.locator("#index-detail [data-tree-toggle]")).toHaveCount(1);

	// An ID, as copied.
	await box.fill("#a2a2a2a2");
	await expect(rows).toHaveCount(1);
	await expect(rows).toContainText("Kyoto temples");

	// Nothing here: the same words can go on to every card.
	await box.fill("rent");
	await expect(page.getByText("Nothing found in Trips.")).toBeVisible();
	const all = page.getByRole("button", { name: "Search all cards" });
	await expect(all).toBeVisible();
	await page.locator("#index-title").click();
	await expect(all).toHaveCount(0);
	await expect(page.getByText("Nothing found in Trips.")).toBeVisible();
	await box.click();
	await expect(all).toBeVisible();
	await box.press("Escape");
	await expect(box).toHaveValue("");
	await box.fill("rent");
	await all.click();
	await expect(page).toHaveURL(/#\/cards/);
	await expect(page.locator("#search")).toHaveValue("rent");
});

test("one press on a card opens it while the suggestions are showing", async ({ page }) => {
	await page.getByRole("searchbox", { name: "Search in Trips" }).click();
	await expect(page.getByRole("group", { name: "Narrow by kind or tag" })).toBeVisible();
	// Pressed slowly: the list must not move up from under the pointer.
	await page.locator("#index-detail [data-open-note]", { hasText: "Kyoto temples" }).click({ delay: 200 });
	await expect(page).toHaveURL(/#\/note\/a2a2a2a2-1/);
});

test("the Cards search shows its x only with something to clear", async ({ page }) => {
	await page.goto("/#/cards");
	const box = page.locator("#search");
	const x = page.locator("#search-clear");
	await box.click();
	await expect(box).toBeFocused();
	await expect(x).toHaveCSS("opacity", "0");
	await shot(page, "8-cards-empty");
	await box.pressSequentially("lisbon");
	await expect(x).toHaveCSS("opacity", "1");
	await box.fill("");
	await expect(box).toBeFocused();
	await expect(x).toHaveCSS("opacity", "0");
	// A chip on its own can be cleared too.
	await box.pressSequentially("#travel ");
	await expect(x).toHaveCSS("opacity", "1");
	await x.click();
	await expect(x).toHaveCSS("opacity", "0");
});

test("Enter turns the words in the Cards search into chips", async ({ page }) => {
	await page.goto("/#/cards");
	const box = page.locator("#search");
	const chips = page.locator("#search-chips .search__chip");
	const found = (title) => page.getByRole("article", { name: `${title}, a note` });
	await box.focus(); // a click lands on a chip on a phone
	await box.pressSequentially("lisbon");
	await expect(chips).toHaveCount(0);
	await box.press("Enter");
	await expect(chips).toHaveText(["lisbon"]);
	await expect(box).toHaveValue("");
	await expect(found("Lisbon food walk")).toBeVisible();
	await expect(found("Kyoto temples")).toHaveCount(0);
	await shot(page, "9-word-chip");
	expect(await axe(page)).toEqual([]);
	// A second word narrows it, and a tap takes it off again.
	await box.focus(); // a click lands on a chip on a phone
	await box.pressSequentially("rent");
	await box.press("Enter");
	await expect(chips).toHaveText(["lisbon", "rent"]);
	await expect(found("Lisbon food walk")).toHaveCount(0);
	await expect(chips.last()).toBeInViewport();
	await shot(page, "10-two-word-chips");
	await page.getByRole("button", { name: "rent. Remove" }).click();
	await expect(chips).toHaveText(["lisbon"]);
	await expect(found("Lisbon food walk")).toBeVisible();
	// Back to every card, then forward: the word is still a chip.
	await page.goBack();
	await expect(chips).toHaveCount(0);
	await expect(found("Kyoto temples")).toBeVisible();
	await page.goForward();
	await expect(chips).toHaveText(["lisbon"]);
	// Backspace in the empty box takes it off.
	await box.focus(); // a click lands on a chip on a phone
	await box.press("Backspace");
	await expect(chips).toHaveCount(0);
	await expect(found("Kyoto temples")).toBeVisible();
	// Picked again from the recent searches, both words come back as chips.
	await box.blur();
	await box.focus();
	await page.locator("[data-suggest-recent='lisbon rent']").click();
	await expect(chips).toHaveText(["lisbon", "rent"]);
	// So does a search from the pop-up.
	await page.goto("/#/");
	await page.locator("#door-search").click();
	await expect(page.locator("input:focus")).toBeVisible(); // its code loads on the tap
	await page.keyboard.type("lisbon tiles");
	await page.keyboard.press("Tab");
	await expect(chips).toHaveText(["lisbon", "tiles"]);
});

test("Quick Note is empty after its words are searched", async ({ page }) => {
	await page.goto("/#/");
	const box = page.locator(".door__rich .ProseMirror");
	await box.click();
	await page.keyboard.type("lisbon");
	await page.locator("#door-search").click();
	await expect(page.getByRole("article", { name: "Lisbon tiles I liked, a note" })).toBeVisible();
	await page.goto("/#/");
	await expect(box).toBeVisible();
	await expect(box).toHaveText("");
	await shot(page, "13-empty-after-search");
	await expect(page.locator("#editor-drafts-count")).toHaveText("");
	// A note of more than one line is kept in Drafts.
	await box.click();
	await page.keyboard.type("lisbon");
	await page.keyboard.press("Enter");
	await page.keyboard.type("tiles");
	await page.locator("#door-search").click();
	await expect(page).toHaveURL(/#\/cards/);
	await page.goto("/#/");
	await expect(box).toHaveText("");
	await expect(page.locator("#editor-drafts-count")).toHaveText("1");
	// And still empty when the app opens again.
	await page.reload();
	await expect(box).toBeVisible();
	await expect(box).toHaveText("");
});

test("the question mark explains searching, and its chips go in the box", async ({ page }) => {
	await page.goto("/#/cards");
	const box = page.locator("#search");
	const chips = page.locator("#search-chips .search__chip");
	const help = page.getByRole("button", { name: "How to search" });
	const card = (title) => page.getByRole("article", { name: `${title}, a note` });
	await box.fill("lisbon");
	await expect(card("Lisbon tiles I liked")).toBeVisible();
	const at = await help.boundingBox();
	const x = await page.locator("#search-clear").boundingBox();
	expect(at.x + at.width).toBeLessThanOrEqual(x.x + 1);
	await help.click();
	const sheet = page.getByRole("dialog", { name: "How to search" });
	await expect(sheet).toBeVisible();
	await shot(page, "11-guide");
	expect(await axe(page)).toEqual([]);
	// The nested card goes, and what was typed is a chip as well.
	await sheet.getByRole("button", { name: "No nested cards" }).click();
	await expect(sheet).toBeHidden();
	await expect(chips).toHaveText(["No nested cards", "lisbon"]);
	await expect(card("Lisbon food walk")).toBeVisible();
	await expect(card("Lisbon tiles I liked")).toHaveCount(0);
	await shot(page, "12-no-nested");
	// Chips or not, there is room left to type the next word.
	const room = await box.evaluate((el) => el.getBoundingClientRect().width - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight));
	expect(room).toBeGreaterThan(48);
	// An example to change waits in the box, ready to type over.
	await page.locator("#search-clear").click();
	await help.click();
	await sheet.getByRole("button", { name: "cats || dogs" }).click();
	await expect(box).toBeFocused();
	await page.keyboard.type("kyoto || packing");
	await page.keyboard.press("Enter");
	await expect(chips).toHaveText(["kyoto or packing"]);
	await expect(card("Kyoto temples")).toBeVisible();
	await expect(card("Packing list")).toBeVisible();
	await expect(card("Lisbon food walk")).toHaveCount(0);
});

test("Masonry shows what a search finds on the wall", async ({ page }) => {
	await page.getByRole("button", { name: "Masonry" }).click();
	const tiles = page.locator("#index-detail .index-masonry .tile");
	await expect(tiles).toHaveCount(6);
	const box = page.getByRole("searchbox", { name: "Search in Trips" });
	await box.fill("lisbon");
	await expect(tiles).toHaveCount(3);
	await shot(page, "6-masonry");
	// Back to List, the search stays.
	await page.getByRole("button", { name: "List", exact: true }).click();
	await expect(page.locator(".index-found .index-tree__leaf")).toHaveCount(3);
	await box.fill("");
	await expect(page.locator("#index-detail [data-tree-toggle]")).toHaveCount(1);
});
