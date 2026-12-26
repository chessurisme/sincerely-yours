// "Found in your cards": a row of groups between the cards. And the
// light that passes over the Same Space button.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function seed(page) {
	await page.goto("/__test/blank");
	await page.evaluate(async () => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		const tags = ["marketing", "mindset", "fonts", "recipes"];
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (let i = 0; i < 70; i++) {
				const at = new Date(Date.UTC(2026, i % 3, 1 + (i % 27))).toISOString();
				transaction.objectStore("notes").put({ id: `n${i}`, title: `Card ${i}`, body: `Words of card ${i}.`, tags: [tags[i % 4]], createdAt: at, updatedAt: at, dayKey: at.slice(0, 10) });
			}
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	});
	await page.goto("/#/cards");
	const row = page.getByRole("region", { name: "Found in your cards" }).first();
	await row.scrollIntoViewIfNeeded();
	await expect(row).toBeVisible();
	return row;
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("the groups sit on one small line, and a tap finds the cards", async ({ page }) => {
	const row = await seed(page);
	const tiles = row.getByRole("button");
	const boxes = await tiles.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map((r) => [Math.round(r.top), r.width]));
	expect(boxes.length).toBeGreaterThan(3);
	expect(new Set(boxes.map(([top]) => top)).size).toBe(1);
	expect((await row.boundingBox()).height).toBeLessThan(300);
	// A phone can't fit them all: the row slides, and the page itself doesn't.
	await tiles.last().scrollIntoViewIfNeeded();
	await expect(tiles.last()).toBeInViewport({ ratio: 0.9 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).include(".themes").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	expect(violations).toEqual([]);
	await tiles.first().click();
	await expect(page.getByRole("button", { name: "Make it an Index" })).toBeVisible();
});

test("a light passes over the Same Space button, but not with less motion", async ({ page }) => {
	await seed(page);
	await page.goto("/#/note/n3");
	const button = page.locator(".reader__space-btn");
	await expect(button).toBeVisible();
	const light = () => button.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.animationName === "space-light" && a.playState === "running").length);
	await expect.poll(light).toBe(1);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expect.poll(light).toBe(0);
});
