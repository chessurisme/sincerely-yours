// "Found in your cards": the big sheet of glass between the cards. And the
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

const moving = (row) => row.evaluate((el) => el.querySelector(".themes__glass").getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("the groups are big, their glass moves, and a tap finds the cards", async ({ page }) => {
	const row = await seed(page);
	const tile = row.locator(".theme").first();
	expect((await tile.boundingBox()).width).toBeGreaterThan(240);
	await expect.poll(() => moving(row)).toBe(9);
	const { violations } = await new AxeBuilder({ page }).include(".themes").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	expect(violations).toEqual([]);
	await tile.click();
	await expect(page.getByRole("button", { name: "Make it an Index" })).toBeVisible();
});

test("the groups sit on one line that scrolls to the last one", async ({ page }) => {
	const row = await seed(page);
	const tiles = row.locator(".theme");
	const tops = await tiles.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)));
	expect(tops.length).toBeGreaterThan(3);
	expect(new Set(tops).size).toBe(1);
	const right = row.getByRole("button", { name: "Scroll groups right" });
	const left = row.getByRole("button", { name: "Scroll groups left" });
	await expect(left).toHaveAttribute("aria-disabled", "true");
	await expect(right).toHaveAttribute("aria-disabled", "false");
	for (let i = 0; i < 6 && (await right.getAttribute("aria-disabled")) === "false"; i++) {
		await right.click();
		// The next press waits for this slide to end, however slow the machine: one pressed
		// midway moves on from where the row is then, and six of those fell short of the end.
		await row.locator(".themes__list").evaluate((list) => new Promise((done) => {
			let last = -1, still = 0;
			const look = () => {
				still = list.scrollLeft === last ? still + 1 : 0;
				last = list.scrollLeft;
				if (still > 15) done(); else requestAnimationFrame(look);
			};
			look();
		}));
	}
	await expect(tiles.last()).toBeInViewport({ ratio: 0.9 });
	await expect(left).toHaveAttribute("aria-disabled", "false");
	// The page itself never scrolls sideways.
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the glass is still for someone who asked for less motion", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	const row = await seed(page);
	expect(await moving(row)).toBe(0);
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
