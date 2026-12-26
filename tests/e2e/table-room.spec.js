// A table edited with a finger: narrow columns for ticks and numbers, and room past
// both ends of a table wider than the screen (views/editor/smart-table-view.js).
import { test, expect } from "@playwright/test";
import { encodeSmart } from "../../src/models/smart-table.js";

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
});

async function shot(page, name) {
	if (!process.env.SHOTS) return;
	await page.waitForTimeout(600);
	await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

const smart = encodeSmart({ cols: [{ type: "checkbox", calc: "checked" }, { type: "text" }, { type: "number", format: "currency", currency: "PHP", decimals: 2, calc: "sum" }, { type: "date" }] });
const ROWS = ["Food Allowance | 500", "Subscription - Midjourney | 640", "Subscription - YT Music | 200"];
const BODY = `Tick a row when you take that money out.\n\n|  | Name | Amount | Date of reimbursement |\n| --- | --- | --- | --- |\n${ROWS.map((r) => `| \\[ \\] | ${r} | 2026-12-28 |`).join("\n")}\n\n{: smart=${smart}}\n\nEnd line`;

async function openTable(page, touch) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async (body) => {
		const db = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const tx = db.transaction(["notes", "settings"], "readwrite");
			tx.objectStore("notes").put({ id: "money", title: "Reimbursements", body, tags: [], dayKey: "2026-12-26", createdAt: "2026-12-26T00:00:00.000Z", updatedAt: "2026-12-26T00:00:00.000Z" });
			tx.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			tx.oncomplete = resolve;
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	}, BODY);
	await page.goto("http://localhost:8081/#/note/money");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	await page.getByRole("button", { name: "Edit in Notepad", exact: true })[touch ? "tap" : "click"]();
	const table = page.locator("#editor-body .ProseMirror table");
	await expect(table).toBeVisible();
	return table;
}

const rect = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, width: r.width, height: r.height }; });
const headWidths = (table) => table.locator("th").evaluateAll((cells) => cells.map((c) => Math.round(c.getBoundingClientRect().width)));

test.describe("a finger", () => {
	test.skip(({ viewport }) => viewport.width > 640, "the phone project only");
	test.use({ hasTouch: true, isMobile: true });

	test("a wide table reaches the screen's edges, with room past both ends", async ({ page }) => {
		const table = await openTable(page, true);
		const box = page.locator("#editor-body .tableWrapper");
		const words = await rect(page.locator("#editor-body .ProseMirror > p").first());
		await expect(box).toHaveClass(/tableWrapper--wide/);
		// It starts in line with the words.
		expect(Math.abs((await rect(table)).left - words.left)).toBeLessThanOrEqual(1);
		expect((await rect(box)).right).toBeGreaterThanOrEqual(words.right + 15);
		await table.locator("tbody td").nth(1).tap();
		await shot(page, "start");
		await box.evaluate((el) => (el.scrollLeft = 0));
		expect((await rect(table)).left).toBeGreaterThanOrEqual(words.left + 40);
		await shot(page, "left");
		await box.evaluate((el) => (el.scrollLeft = el.scrollWidth));
		expect((await rect(table)).right).toBeLessThanOrEqual(words.right - 40);
		// The + bar is beside the last column, not over it.
		const bar = page.getByRole("button", { name: "Add column", exact: true });
		await expect(bar).toBeVisible();
		await expect.poll(async () => (await rect(bar)).left - (await rect(table)).right).toBeGreaterThanOrEqual(0);
		await shot(page, "right");
		expect(await page.locator("#editor-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
	});

	test("a checkbox column is dragged down to its box, which a tap still ticks", async ({ page, context }) => {
		const table = await openTable(page, true);
		const cell = table.locator("tbody td").first();
		const start = await headWidths(table);
		const b = await cell.boundingBox();
		const cdp = await context.newCDPSession(page);
		const at = { x: b.x + b.width - 3, y: b.y + b.height / 2 };
		await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
		// Held until the line is grabbed (table-touch-resize.js: HOLD_MS); a swipe only scrolls.
		await page.waitForTimeout(450);
		for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x - 20 * i, y: at.y }] });
		await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await expect.poll(() => headWidths(table)).toEqual([36, ...start.slice(1)]);
		const tick = cell.locator(".sm-check");
		const inside = await cell.evaluate((el) => { const c = el.getBoundingClientRect(), t = el.querySelector(".sm-check").getBoundingClientRect(); return t.left >= c.left && t.right <= c.right; });
		expect(inside).toBe(true);
		await tick.tap();
		await expect(tick).toHaveAttribute("data-checked", "true");
		await shot(page, "narrow");
		await page.getByRole("button", { name: "Save", exact: true }).tap();
		const read = page.locator("#reader .table-wrap table");
		await expect(read).toBeVisible();
		expect(Math.round((await rect(read.locator("th").first())).width)).toBe(36);
		// Its other columns, sized too now, keep their words to themselves.
		expect(await read.locator("td").evaluateAll((cells) => cells.filter((c) => c.scrollWidth > c.clientWidth + 1).length)).toBe(0);
		await shot(page, "narrow-read");
	});
});

test("a double click fits a checkbox column to its box", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "With a mouse.");
	const table = await openTable(page, false);
	await expect(page.locator("#editor-body .tableWrapper")).not.toHaveClass(/tableWrapper--wide/);
	const b = await table.locator("tbody td").first().boundingBox();
	const line = [b.x + b.width - 1, b.y + b.height / 2];
	await page.mouse.move(line[0] - 40, line[1]);
	await page.mouse.move(...line, { steps: 3 });
	await page.mouse.dblclick(...line);
	await expect.poll(async () => (await headWidths(table))[0]).toBeLessThanOrEqual(40);
	await shot(page, "computer");
});
