// The sheets that list cards to pick from: the search box stays in view however
// many cards there are, and a card is found by its ID.
import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

const at = (i) => new Date(Date.UTC(2026, 0, 1, 9, i)).toISOString();
const CARDS = Array.from({ length: 60 }, (_, i) => ({ id: `${(0x10000000 + i * 0x1234567).toString(16)}-0000-4000-8000-000000000000`, title: `Card number ${i + 1}`, body: "Words.", tags: [], createdAt: at(i), updatedAt: at(i), dayKey: "2026-01-01" }));
const HOME = { id: "home", name: "House", entries: [], createdAt: at(0), updatedAt: at(0), approvedAt: at(0) };
const SHOTS = process.env.SHOTS || "";

async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForTimeout(900);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
}

async function seed(page, { indexes = [HOME], settings = [] } = {}) {
	await page.goto("/__test/blank");
	await page.evaluate(async ({ notes, indexes, settings }) => {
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
			for (const row of settings) transaction.objectStore("settings").put(row);
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		});
		database.close();
	}, { notes: CARDS, indexes, settings });
}

/** The box and the last button are on screen, at the list's end too, and the ID finds one card. */
async function check(page, button, name) {
	const box = page.locator("#sheet-body input[type=search]");
	const rows = page.locator("#sheet-body .pick__row");
	const list = page.locator("#sheet-body .index-pick__list");
	await expect(rows).toHaveCount(40);
	await expect(box).toBeFocused();
	await shot(page, name);
	const size = page.viewportSize();
	for (const height of [size.height, 480]) {
		await page.setViewportSize({ ...size, height });
		await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
		await expect(rows.last()).toBeInViewport();
		for (const part of [page.locator("#sheet-title"), box, page.getByRole("button", { name: button, exact: true })]) await expect(part).toBeInViewport({ ratio: 1 });
	}
	await page.setViewportSize(size);
	const id = CARDS[3].id.slice(0, 8);
	for (const typed of [id, `#${id}`, `[[${id}]]`]) {
		await box.fill(typed);
		await expect(rows).toHaveCount(1);
		await expect(rows).toContainText("Card number 4");
		await expect(rows).toContainText(id);
	}
	await shot(page, `${name}-by-id`);
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

// Straight into the card, never past an Index: the list once had its styles only after one was opened.
test("Add a card in the reader keeps its search box in view and finds an ID", async ({ page }) => {
	await seed(page);
	await page.goto(`/#/note/${CARDS[10].id}`);
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	const tab = page.locator("#reader").getByRole("tab", { name: /^Cards/ });
	if (!(await tab.isVisible())) await page.getByRole("button", { name: "Show details" }).click();
	await tab.click();
	await page.locator("#pane-cards").getByRole("button", { name: "Add a card" }).click();
	await check(page, "Cancel", "add-a-card");
	await page.locator("#sheet-body .pick__row").click();
	await expect(page.locator("#pane-cards [data-child-id]")).toHaveCount(1);
});

test("Add cards in an Index keeps its search box in view and finds an ID", async ({ page }) => {
	await seed(page);
	await page.goto("/#/index/home");
	await page.getByRole("button", { name: "Add", exact: true }).click();
	await page.getByRole("menuitem", { name: "Add cards" }).click();
	await check(page, "Done", "index-add-cards");
	await page.locator("#sheet-body .pick__row").click();
	await expect(page.locator("#sheet-body .pick__row")).toHaveAttribute("aria-pressed", "true");
});

// Straight from Orbit, past no Index page: the sheet once had no styles there and ran off the top of the window.
test("Pick an Index in Orbit's chat keeps its search box in view", async ({ page }) => {
	await seed(page, {
		indexes: Array.from({ length: 40 }, (_, i) => ({ ...HOME, id: `ix${i}`, name: `Index ${i + 1}` })),
		settings: [{ key: "ageCheck", value: "ok" }, { key: "orbit", value: { on: true } }],
	});
	await page.goto("/#/chat");
	await page.getByRole("button", { name: "Find lost cards" }).click();
	await page.getByRole("button", { name: /^Pick an Index for/ }).first().click();
	const box = page.locator("#sheet-body input[type=search]");
	const rows = page.locator("#sheet-body .pick__row");
	await expect(rows).toHaveCount(40);
	await shot(page, "orbit-pick-index");
	for (const part of [page.locator("#sheet-title"), box, page.getByRole("button", { name: "Done", exact: true })]) await expect(part).toBeInViewport({ ratio: 1 });
	await box.fill("Index 40");
	await expect(rows).toHaveCount(1);
	await page.getByRole("button", { name: "New Index" }).click();
	await expect(page.locator(".index-create__note")).toHaveCSS("font-family", /serif/i);
	await shot(page, "orbit-new-index");
});
