// Indexes: suggested from a tag, made only on a yes, kept up by the Smart
// Indexer, corrected with one tap, nested, and ordered by hand once pinned.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";

const day = (d) => `2026-01-${String(d).padStart(2, "0")}T09:00:00.000Z`;
const card = (id, title, tags, d) => ({ id, title, body: `${title}.`, tags, createdAt: day(d), updatedAt: day(d), dayKey: day(d).slice(0, 10) });
const trips = ["Lisbon", "Kyoto", "Oaxaca", "Tallinn", "Hanoi", "Marrakesh", "Reykjavik", "Cusco", "Tbilisi"].map((city, i) => card(`trip-${i}`, `Notes from ${city}`, ["travel"], i + 1));
const SHOTS = process.env.SHOTS || "";
async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
}

// ADA: the Index pages pass the same WCAG A/AA checks as the rest of the app.
async function axe(page) {
	await page.evaluate(() => document.fonts.ready);
	await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
	const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
	return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, why: n.failureSummary })) }));
}

async function writeNotes(page, notes, fresh = true) {
	await page.evaluate(async ({ notes, fresh }) => {
		const database = await new Promise((resolve, reject) => {
			// A fresh origin makes the stores; later, the app's own version is opened as it is.
			const request = fresh ? indexedDB.open("sincerely-yours", 5) : indexedDB.open("sincerely-yours");
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	}, { notes, fresh });
}

async function stored(page, id) {
	return page.evaluate((id) => new Promise((resolve, reject) => {
		const request = indexedDB.open("sincerely-yours");
		request.onsuccess = () => { const database = request.result, row = database.transaction("notes").objectStore("notes").get(id); row.onsuccess = () => { database.close(); resolve(row.result ?? null); }; row.onerror = () => reject(row.error); };
		request.onerror = () => reject(request.error);
	}), id);
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("a suggested Index is made only on a yes, then kept up and corrected", async ({ page, context }) => {
	test.setTimeout(90000);
	const phone = page.viewportSize().width < 900;
	await page.goto("/__test/blank");
	await writeNotes(page, [...trips, card("soup", "Lentil soup", ["food"], 2)]);
	await page.goto("/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();

	// A dot, never an Index: nothing is made before the person says yes.
	const homeIndex = page.locator(".door__index");
	await expect(homeIndex.locator("[data-index-dot]")).toBeVisible({ timeout: 20000 });
	await shot(page, "index-home-dot");
	if (phone) await homeIndex.click();
	else await page.locator('#side [data-nav="index"]').click();
	await expect(page).toHaveURL(/#\/index$/);
	const suggestion = page.locator(".index-suggest__card");
	await expect(suggestion).toContainText("You've saved 9 notes about travel. Turn this into an Index?");
	await expect(page.locator(".index-list__row")).toHaveCount(0);
	await shot(page, "index-suggestion");
	expect(await axe(page), "the Index list").toEqual([]);

	// Accept with a name of one's own.
	await suggestion.getByRole("textbox", { name: "Name" }).fill("Trips");
	await suggestion.getByRole("button", { name: "Accept" }).click();
	await expect(page).toHaveURL(/#\/index\/.+/);
	await expect(page.locator("#index-title")).toHaveText("Trips");
	const rows = page.locator(".index-row");
	await expect(rows).toHaveCount(9);
	await expect(rows.first()).toContainText("Notes from Tbilisi");
	await shot(page, "index-detail");

	// One tap takes a card off the Index, and only the Index.
	await page.getByRole("button", { name: "Take Notes from Tbilisi off this Index" }).click();
	await expect(rows).toHaveCount(8);
	expect((await stored(page, "trip-8"))?.title).toBe("Notes from Tbilisi");

	// A new travel card arrives (from another tab): the Smart Indexer adds it, and not the one taken off.
	const other = await context.newPage();
	await other.goto("/__test/blank");
	await writeNotes(other, [{ ...card("trip-new", "Notes from Valparaíso", ["travel"], 1), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }], false);
	await other.evaluate(() => new BroadcastChannel("sincerely-yours-data").postMessage({ changed: true }));
	await other.close();
	await expect(rows).toHaveCount(9, { timeout: 20000 });
	await expect(rows.first()).toContainText("Notes from Valparaíso");
	await expect(rows.first()).toContainText("by the Smart Indexer");
	await expect(page.locator(".index-entries").getByText("Notes from Tbilisi")).toHaveCount(0);

	// Pinned, its order is the person's: the keyboard moves a row down.
	await page.getByRole("button", { name: "Pin to order by hand" }).click();
	await page.getByRole("button", { name: /^Move Notes from Valparaíso/ }).press("ArrowDown");
	await expect(rows.nth(1)).toContainText("Notes from Valparaíso");
	await shot(page, "index-pinned");
	expect(await axe(page), "one Index").toEqual([]);

	// Nesting: a new Index that points to this one.
	await page.locator('[data-page="index/detail"] [data-back]').click();
	await expect(page).toHaveURL(/#\/index$/);
	await page.getByRole("button", { name: "New Index" }).click();
	await page.locator(".index-create__name").fill("Everything");
	await page.getByRole("button", { name: "Create Index" }).click();
	await expect(page.locator("#index-title")).toHaveText("Everything");
	await page.locator(".index-entries__head").getByRole("button", { name: "Add" }).click();
	await page.getByRole("button", { name: "Trips (Index)" }).click();
	await page.getByRole("button", { name: "Done" }).click();
	await expect(page.locator(".index-row")).toHaveCount(1);
	await expect(page.locator(".index-row")).toContainText("Index · 9 cards");
	await page.locator(".index-row__open").click();
	await expect(page.locator("#index-title")).toHaveText("Trips");
	await expect(page.locator(".index-info__parents")).toContainText("Everything");
	await shot(page, "index-nested");
});
