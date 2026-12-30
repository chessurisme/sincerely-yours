// Same Orbit in a browser: sorting a round, saving it as Indexes, and looking at them
// in Orbits; and Canvas, which moved to the Notepad's toolbar.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { settle } from "./settle.js";

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

const at = (d) => new Date(Date.UTC(2026, 0, d)).toISOString();
const note = (id, d, title = `Card ${id}`) => ({ id, title, body: `Words of ${id}.`, createdAt: at(d), updatedAt: at(d), dayKey: at(d).slice(0, 10) });
const index = (id, name, notes, inside = []) => ({
	id, name, createdAt: at(1), updatedAt: at(1), approvedAt: at(1),
	entries: [...inside.map((i) => ({ kind: "index", id: i })), ...notes.map((n) => ({ kind: "note", id: n }))].map((e) => ({ ...e, addedAt: at(1), by: "you" })),
});

async function seed(page, notes, indexes = []) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async ({ notes, indexes }) => {
		const db = await new Promise((resolve, reject) => {
			const r = indexedDB.open("sincerely-yours", 5);
			r.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) r.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		await new Promise((resolve) => {
			const t = db.transaction(["notes", "settings"], "readwrite");
			for (const n of notes) t.objectStore("notes").put(n);
			t.objectStore("settings").put({ key: "indexes", value: indexes });
			t.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			t.oncomplete = resolve;
		});
		db.close();
	}, { notes, indexes });
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
}
const open = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const saved = (page) => page.evaluate(() => new Promise((done, fail) => {
	const r = indexedDB.open("sincerely-yours");
	r.onerror = () => fail(r.error);
	r.onsuccess = () => {
		const row = r.result.transaction("settings").objectStore("settings").get("indexes");
		row.onsuccess = () => { r.result.close(); done(row.result?.value || []); };
	};
}));
const idsIn = (x) => x.entries.filter((e) => e.kind === "note").map((e) => e.id).sort();
const axe = async (page) => {
	await settle(page);
	return (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }));
};
const shape = (page, name) => page.locator("#orbit-body").getByRole("button", { name });
const card = (page) => page.locator("#orbit-body .so-card");

test("a round: a shape, a drag, one put off, one deleted, then Save makes Indexes", async ({ page }) => {
	await seed(page, [note("e", 9), note("d", 8), note("c", 7), note("b", 6), note("a", 5), note("in", 2)], [index("trips", "Trips", ["in"])]);
	await open(page, "#/orbit");
	await expect(card(page)).toHaveAccessibleName(/Card e/);
	expect(await axe(page), "a card").toEqual([]);
	// A tap on the card opens it whole, and Back comes back to the round.
	await card(page).click();
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await page.goBack();
	await expect(card(page)).toHaveAccessibleName(/Card e/);

	await page.getByRole("button", { name: "No, new shape" }).click();
	await shape(page, "New shape: leaf").click();
	await expect(card(page)).toHaveAccessibleName(/Card d/);
	// Dragged onto the Index already there.
	const from = await card(page).boundingBox();
	const to = await shape(page, /Put it with Trips/).boundingBox();
	await page.mouse.move(from.x + from.width / 2, from.y + 20);
	await page.mouse.down();
	await page.mouse.move(from.x + from.width / 2 + 12, from.y, { steps: 3 });
	await page.mouse.move(to.x + to.width / 2, to.y + to.height / 3, { steps: 6 });
	await page.mouse.up();
	await expect(card(page)).toHaveAccessibleName(/Card c/);
	await page.getByRole("button", { name: "Not sure yet" }).click();
	await expect(card(page)).toHaveAccessibleName(/Card b/);
	// Undo goes back one card, and it isn't waiting anymore.
	await page.locator("#orbit-body").getByRole("button", { name: "Undo" }).click();
	await expect(card(page)).toHaveAccessibleName(/Card c/);
	await expect(page.locator(".so__waiting")).toBeHidden();
	await page.getByRole("button", { name: "Not sure yet" }).click();
	await expect(card(page)).toHaveAccessibleName(/Card b/);
	await page.locator("#orbit-body").getByRole("button", { name: "Delete" }).click();
	await expect(card(page)).toHaveAccessibleName(/Card a/);
	// Left in the middle, the round is still there after a reload.
	await page.reload();
	await expect(card(page)).toHaveAccessibleName(/Card a/);
	await shape(page, /the leaf, with 1 card/).click();

	await expect(page.getByText("3 cards in 2 orbits.")).toBeVisible();
	expect(await axe(page), "the end").toEqual([]);
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await expect(page.getByText("3 cards found a home.")).toBeVisible();
	const after = await saved(page);
	expect(after.map((x) => [x.name, x.shape, idsIn(x)]).sort()).toEqual([["Trips", undefined, ["d", "in"]], ["Unnamed leaf", "leaf", ["a", "e"]]]);

	// Undo puts the round back as it was.
	await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
	await expect(page.getByText("3 cards in 2 orbits.")).toBeVisible();
	expect((await saved(page)).map((x) => [x.name, idsIn(x)])).toEqual([["Trips", ["in"]]]);
	await page.getByRole("textbox", { name: /A name for the leaf/ }).fill("Soups");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await expect.poll(async () => (await saved(page)).map((x) => x.name).sort()).toEqual(["Soups", "Trips"]);
	// The one put off is the only one left.
	await page.getByRole("button", { name: "Another round" }).click();
	await expect(card(page)).toHaveAccessibleName(/Card c/);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test("with no Index yet the first card picks any shape, and Start over can be undone", async ({ page }) => {
	await seed(page, [note("b", 6), note("a", 5)]);
	await open(page, "#/orbit");
	await expect(page.getByText("Pick any shape for this card.")).toBeVisible();
	await shape(page, "New shape: pebble").click();
	await shape(page, /the pebble/).click();
	await page.getByRole("button", { name: "Start over" }).click();
	await expect(page.getByText("Pick any shape for this card.")).toBeVisible();
	await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
	await expect(page.getByText("2 cards in 1 orbit.")).toBeVisible();
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await expect(page.getByText("Every card has a home now.")).toBeVisible();
	expect(await axe(page), "after saving").toEqual([]);
});

test("the Indexes float in a sky: fly in, open a card, and a galaxy stays where it is dragged", async ({ page }) => {
	const inside = Array.from({ length: 7 }, (_, i) => `n${i}`);
	await seed(page, [...inside.map((id, i) => note(id, i + 1)), note("s", 9)], [index("food", "Food", inside, ["soups"]), index("soups", "Soups", ["s"])]);
	await open(page, "#/index");
	await page.locator("#index-views").getByRole("button", { name: "Orbits" }).click();
	const food = page.locator(".galaxy__core", { has: page.locator("svg") }).first();
	await expect(food).toHaveAccessibleName(/^Food/);
	await expect(page.locator(".galaxy")).toHaveCount(1); // Soups is inside Food, not beside it
	expect(await axe(page), "the sky").toEqual([]);

	const box = await food.boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 - 50, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => !!(await saved(page)).find((x) => x.id === "food").spot).toBe(true);

	await food.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("[data-planet]")).toHaveCount(7);
	await expect(page.getByRole("button", { name: "Open Food" })).toBeVisible();
	await page.getByRole("button", { name: "Open Food" }).click();
	await expect(page.getByRole("heading", { name: "Food" })).toBeVisible();
	await page.locator("#index-detail").getByRole("button", { name: "Orbits" }).click();
	await expect(page.locator("#index-detail [data-planet]")).toHaveCount(7);
	expect(await axe(page), "an Index's orbits").toEqual([]);
	expect((await saved(page)).find((x) => x.id === "food").view).toBe("orbits");
	await page.locator('#index-detail [data-planet="n3"]').focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await page.goBack();
	await page.locator("#index-detail").getByRole("button", { name: /^Open Soups/ }).focus();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("heading", { name: "Soups" })).toBeVisible();
});

test("Canvas is beside Attach files: one in the note, or the full board", async ({ page }) => {
	await seed(page, [note("a", 1)]);
	await expect(page.locator('#side [data-nav="canvas"], #tabbar [data-nav="canvas"]')).toHaveCount(0);
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
	const canvas = page.locator("#editor-canvas");
	await expect(page.locator(".pm-dock").getByRole("button", { name: "Canvas", exact: true })).toHaveCount(1);
	await canvas.click();
	await page.getByText("Put one in this note").click();
	await expect(page.locator("#editor-body .canvas-block")).toHaveCount(1);
	await canvas.click();
	await page.getByText("Open the full Canvas").click();
	await expect(page.locator("#app")).toHaveClass(/app--canvas/);
});
