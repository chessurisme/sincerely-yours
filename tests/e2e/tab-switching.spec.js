// Switching between the tabs of a split window: words half typed stay, and
// what a pane shows stays as it was when the other one is put in focus.
import { test, expect } from "@playwright/test";
import { settle } from "./settle.js";

const SVG = (color) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="${color}"/></svg>`).toString("base64")}`;
const at = "2026-01-01T00:00:00.000Z";
const lines = (word) => Array.from({ length: 60 }, (_, i) => `${word} line ${i}`).join("\n\n");
const card = (id, title, body, more = {}) => ({ id, title, body, createdAt: at, updatedAt: at, dayKey: "2026-01-01", ...more });
const CARDS = [
	card("left", "Left note", lines("Left")),
	card("right", "Right note", lines("Right")),
	card("red", "Red picture", `![red](${SVG("#a33")})`),
	card("blue", "Blue picture", `![blue](${SVG("#33a")})`),
	card("parent", "Parent card", lines("Parent")),
	card("kid", "Nested note", "Nested words", { parentId: "parent", childOrder: 1, placedAt: at }),
	...Array.from({ length: 40 }, (_, i) => card(`more-${i}`, `More ${i}`, lines(`More ${i}`))),
];

async function open(page, left, right) {
	await page.goto("/__test/blank");
	await page.evaluate(async ({ notes, left, right }) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		});
		database.close();
		localStorage.setItem("sy-tabs", JSON.stringify({ focus: "l", panes: [
			{ id: "l", active: "tab-l", w: 1, list: [{ id: "tab-l", path: left }] },
			{ id: "r", active: "tab-r", w: 1, list: [{ id: "tab-r", path: right }] },
		] }));
	}, { notes: CARDS, left, right });
	await page.goto(`/#/${left}`);
	await expect(page.locator('#strip [data-tab-id="tab-r"]')).toBeVisible({ timeout: 15000 });
}

const tab = (page, side) => page.locator(`#strip [data-tab-id="tab-${side}"] .strip__pick`).click();
const words = (page) => page.locator("#editor-body .ProseMirror");
const edit = (page) => page.getByRole("button", { name: "Edit in Notepad", exact: true }).click();
const bodyOf = (page, id) => page.evaluate((id) => new Promise((resolve) => {
	const request = indexedDB.open("sincerely-yours");
	request.onsuccess = () => { const row = request.result.transaction("notes").objectStore("notes").get(id); row.onsuccess = () => { request.result.close(); resolve(row.result?.body); }; };
}), id);
async function nestedList(page) {
	const list = page.locator("#reader").getByRole("tab", { name: /^Cards/ });
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	if (!(await list.isVisible())) await page.getByRole("button", { name: "Show details" }).click();
	await list.click();
	await expect(page.locator("#pane-cards [data-child-id]")).toHaveCount(1);
}

test.beforeEach(async ({ context }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("words typed for a nested card wait while another tab is in focus", async ({ page }) => {
	await open(page, "note/parent", "note/right");
	await nestedList(page);
	const box = page.locator("#pane-cards .child-compose .ProseMirror");
	await page.locator("#pane-cards .child-compose").hover();
	await expect(box).toBeVisible({ timeout: 15000 });
	await box.fill("Half a thought");
	await tab(page, "r");
	await expect(page.locator("#reader-title")).toHaveText("Right note");
	// The list stays in view in the pane left behind.
	await expect(page.locator(".pane-copy .child-cards__name")).toHaveText("Nested note");
	await tab(page, "l");
	await expect(box).toHaveText("Half a thought");
	await page.locator("#pane-cards .child-compose").getByRole("button", { name: /save/i }).click();
	await expect(page.locator("#pane-cards [data-child-id]")).toHaveCount(2);
	await expect(box).toHaveText("");
});

test("one card edited in both panes keeps the newest words", async ({ page }) => {
	await open(page, "note/left", "note/left");
	await edit(page);
	await words(page).fill("First words");
	await expect.poll(() => bodyOf(page, "left"), { timeout: 10000 }).toContain("First words");
	await tab(page, "r");
	await edit(page);
	await expect(words(page)).toHaveText("First words");
	await words(page).fill("Newer words");
	await expect.poll(() => bodyOf(page, "left"), { timeout: 10000 }).toContain("Newer words");
	await expect(page.locator("#panes .pane-editor-preview .ProseMirror")).toHaveText("Newer words");
	await tab(page, "l");
	await expect(words(page)).toHaveText("Newer words");
	await words(page).press("End");
	await words(page).pressSequentially(" and more");
	await expect.poll(() => bodyOf(page, "left"), { timeout: 10000 }).toContain("Newer words and more");
});

test("a new card in each pane has words of its own", async ({ page }) => {
	await open(page, "note/left", "note/right");
	await page.locator("#tab-notepad").click();
	await words(page).fill("The first new card");
	await tab(page, "r");
	await expect(page.locator("#reader-title")).toHaveText("Right note");
	await page.locator("#tab-notepad").click();
	await expect(words(page)).toBeVisible();
	await expect(words(page)).toHaveText("");
	await words(page).fill("The second new card");
	await tab(page, "l");
	await expect(words(page)).toHaveText("The first new card");
	await page.locator("#editor-save").click();
	await expect(page.locator("#editor")).not.toHaveClass(/editor--open/);
	await tab(page, "r");
	await expect(words(page)).toHaveText("The second new card");
	await page.locator("#editor-save").click();
	await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
		const request = indexedDB.open("sincerely-yours");
		request.onsuccess = () => { const rows = request.result.transaction("notes").objectStore("notes").getAll(); rows.onsuccess = () => { request.result.close(); resolve(rows.result.map((n) => n.body.trim()).filter((b) => /new card$/.test(b)).sort()); }; };
	}))).toEqual(["The first new card", "The second new card"]);
});

test("an open picture stays open, and pictures keep their size and place", async ({ page }) => {
	await open(page, "note/red", "note/blue");
	const picture = page.locator("#reader-body img");
	await expect(picture).toBeVisible({ timeout: 15000 });
	// Once the card has slid in.
	await settle(page);
	const place = await picture.boundingBox();
	await tab(page, "r");
	await expect(page.locator("#reader-title")).toHaveText("Blue picture");
	expect(await page.locator(".pane-copy .reader__body img").boundingBox()).toEqual(place);
	await tab(page, "l");
	await expect(page.locator("#reader-title")).toHaveText("Red picture");
	await picture.click();
	await expect(page.locator("#viewer")).toBeVisible();
	await tab(page, "r");
	await expect(page.locator(".pane-viewer")).toBeVisible();
	await expect(page.locator("#viewer")).toBeHidden();
	await tab(page, "l");
	await expect(page.locator("#viewer")).toBeVisible();
});

test("Cards keeps its look and place while Home is in focus", async ({ page }) => {
	await open(page, "cards", "home");
	const thread = page.locator("#thread");
	await expect(page.locator("#thread .tile").first()).toBeVisible({ timeout: 15000 });
	await thread.evaluate((el) => { el.scrollTop = 700; });
	await expect.poll(() => thread.evaluate((el) => el.scrollTop)).toBe(700);
	const look = () => page.evaluate(() => {
		const tile = document.elementFromPoint(document.querySelector("#thread").getBoundingClientRect().x + 150, 400)?.closest(".tile");
		return tile && { words: tile.innerText.slice(0, 40), y: Math.round(tile.getBoundingClientRect().y) };
	});
	// The days are placed once more when every card is in, so a card can still move: read it once it rests.
	let seen = null;
	await expect.poll(async () => {
		const before = seen;
		seen = await look();
		return !!seen && JSON.stringify(seen) === JSON.stringify(before);
	}, { intervals: [600] }).toBe(true);
	await tab(page, "r");
	await expect(page.locator("#door")).toBeVisible();
	const copy = await page.evaluate(() => {
		const pane = document.querySelector(".pane-cards");
		return [...pane.querySelectorAll(".tile")].map((tile) => ({ words: tile.innerText.slice(0, 40), y: Math.round(tile.getBoundingClientRect().y) }));
	});
	expect(copy).toContainEqual(seen);
	await tab(page, "l");
	await expect.poll(() => thread.evaluate((el) => el.scrollTop)).toBe(700);
});

test("an Index keeps its look and place while Home or another Index is in focus", async ({ page }) => {
	const entries = (ids) => ids.map((id) => ({ kind: "note", id, addedAt: at, by: "person" }));
	const index = (id, name, ids) => ({ id, name, note: "", createdAt: at, updatedAt: at, approvedAt: at, entries: entries(ids) });
	await open(page, "note/left", "note/right");
	for (const right of ["home", "index/work"]) {
		await page.evaluate(({ indexes, right }) => new Promise((resolve) => {
			const tabs = JSON.parse(localStorage.getItem("sy-tabs"));
			tabs.panes[0].list[0].path = "index/trip";
			tabs.panes[1].list[0].path = right;
			tabs.focus = "l";
			const request = indexedDB.open("sincerely-yours");
			request.onsuccess = () => {
				const transaction = request.result.transaction("settings", "readwrite");
				transaction.objectStore("settings").put({ key: "indexes", value: indexes });
				transaction.oncomplete = () => { request.result.close(); localStorage.setItem("sy-tabs", JSON.stringify(tabs)); resolve(); };
			};
		}), { right, indexes: [index("trip", "Trip plan", CARDS.filter((c) => c.id.startsWith("more")).map((c) => c.id)), index("work", "Work list", ["left"])] });
		await page.goto("/__test/blank");
		await page.goto("/#/index/trip");
		const live = page.locator('#app .page[data-page="index/detail"]');
		await expect(live).toContainText("Trip plan", { timeout: 15000 });
		await expect(live).toContainText("More 39");
		await live.evaluate((el) => { el.scrollTop = 400; });
		expect(await live.evaluate((el) => el.scrollTop)).toBe(400);
		await tab(page, "r");
		await expect(right === "home" ? page.locator("#door") : live).toBeVisible();
		if (right !== "home") await expect(live).toContainText("Work list");
		const copy = page.locator(".pane-index .page");
		await expect(copy).toContainText("Trip plan");
		expect(await copy.evaluate((el) => el.scrollTop)).toBe(400);
		await tab(page, "l");
		await expect(live).toContainText("Trip plan");
		await expect.poll(() => live.evaluate((el) => el.scrollTop)).toBe(400);
	}
});
