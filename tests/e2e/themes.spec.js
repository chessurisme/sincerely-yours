// "Found in your cards": the big sheet of glass between the cards.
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

const moving = (row) => row.evaluate((el) => el.querySelector(".themes__glass").getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("the groups are big, their glass moves, and a tap finds the cards", async ({ page }) => {
	const row = await seed(page);
	const tile = row.getByRole("button").first();
	expect((await tile.boundingBox()).width).toBeGreaterThan(240);
	await expect.poll(() => moving(row)).toBe(9);
	const { violations } = await new AxeBuilder({ page }).include(".themes").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	expect(violations).toEqual([]);
	await tile.click();
	await expect(page.getByRole("button", { name: "Make it an Index" })).toBeVisible();
});

test("the glass is still for someone who asked for less motion", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	const row = await seed(page);
	expect(await moving(row)).toBe(0);
});
