// The phone's menu sheet (views/components/menu-sheet.js): a real phone's
// screen and finger get it; a computer never does, however narrow.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { settle } from "./settle.js";

const card = (id, more = {}) => ({ id, title: `Card ${id}`, body: "Some words", createdAt: "2026-01-01T12:00:00.000Z", updatedAt: "2026-01-01T12:00:00.000Z", dayKey: "2026-01-01", ...more });

async function seed(page, notes) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async (notes) => {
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
		}); database.close();
	}, notes);
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
}

// Screenshots for a person to look at, only when SHOTS names a folder.
async function shot(page, name) {
	if (!process.env.SHOTS) return;
	await page.waitForTimeout(500);
	await page.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png` });
}

async function openCard(page, id) {
	await page.goto(`http://localhost:8081/#/note/${id}`);
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test.describe("on a phone", () => {
	test.skip(({ viewport }) => viewport.width > 640, "the phone project only");
	test.use({ hasTouch: true, isMobile: true });

	test("a card's … opens the sheet: icons on top, More's rows, Share inside it, and Pin works", async ({ page }) => {
		await seed(page, [card("one")]);
		await openCard(page, "one");
		const more = page.locator("#reader-more");
		await more.tap();
		const sheet = page.getByRole("dialog", { name: "Card", exact: true });
		await expect(sheet).toBeVisible();
		await expect(page.locator(".pop")).toHaveCount(0);
		await expect(sheet.locator(".msheet__icon")).toHaveText(["Pin", "Share", "Copy", "Delete"]);
		await expect(sheet.locator("[data-id=download]")).toBeAttached();
		await settle(page);
		const { violations } = await new AxeBuilder({ page }).include(".msheet").analyze();
		expect(violations).toEqual([]);

		await sheet.locator("[data-id=share-as]").tap();
		await expect(sheet.getByRole("heading")).toHaveText("Share");
		await expect(sheet.locator("[data-id=share-link]")).toBeVisible();
		await sheet.getByRole("button", { name: "Back" }).tap();
		await sheet.getByRole("button", { name: "Pin to Home" }).tap();
		await expect(page.locator(".msheet")).toHaveCount(0);
		await expect(more).toHaveAttribute("aria-expanded", "false");
		await more.tap();
		await expect(sheet.locator("[data-id=pin]")).toHaveText("Unpin");
	});

	test("the X, a tap off it, Escape and a pull down each close the sheet; a pull up makes it taller", async ({ page }) => {
		// Short enough that the rows don't all fit at first.
		await page.setViewportSize({ width: 375, height: 640 });
		await seed(page, [card("one")]);
		await openCard(page, "one");
		const more = page.locator("#reader-more");
		const sheet = page.locator(".msheet:not(.is-closing)");
		const open = async () => { await more.tap(); await expect(sheet).toBeVisible(); await settle(page); };
		const pull = async (dy) => {
			const box = await sheet.locator(".msheet__top").boundingBox();
			await page.mouse.move(box.x + box.width / 2, box.y + 10);
			await page.mouse.down();
			await page.mouse.move(box.x + box.width / 2, box.y + 10 + dy, { steps: 6 });
			await page.mouse.up();
		};
		await open();
		await sheet.getByRole("button", { name: "Close" }).tap();
		await expect(sheet).toHaveCount(0);
		await open();
		await page.touchscreen.tap(180, 60);
		await expect(sheet).toHaveCount(0);
		await open();
		await page.keyboard.press("Escape");
		await expect(sheet).toHaveCount(0);
		await open();
		const before = (await sheet.boundingBox()).height;
		await pull(-200);
		await expect.poll(async () => (await sheet.boundingBox()).height).toBeGreaterThan(before + 40);
		await pull(400);
		await expect(sheet).toHaveCount(0);
		await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	});

	test("a held finger on a card in Cards and on Home opens the sheet, and lifting it keeps it open", async ({ page }) => {
		await seed(page, [card("one"), card("two", { pinnedAt: "2026-01-02T12:00:00.000Z" })]);
		const touch = await page.context().newCDPSession(page);
		const sheet = page.locator(".msheet:not(.is-closing)");
		const hold = async (target) => {
			await expect(target).toBeVisible();
			await settle(page);
			const box = await target.boundingBox();
			await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + Math.min(30, box.height / 2) }] });
			await expect(sheet).toBeVisible();
			await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await page.waitForTimeout(400);
			await expect(sheet).toBeVisible();
			await expect(page.locator("#lift")).toBeHidden();
			await expect(page.locator(".pop")).toHaveCount(0);
			await expect(sheet).toHaveAccessibleName("Card");
		};
		await hold(page.locator(".home-pin").first());
		await shot(page, "home-hold");
		await sheet.getByRole("button", { name: "Close" }).tap();
		await expect(sheet).toHaveCount(0);
		await page.evaluate(() => { location.hash = "#/cards"; });
		await hold(page.locator('#thread .card[data-id="one"]'));
		await shot(page, "cards-hold");
		await expect(sheet.locator(".msheet__icon")).toHaveText(["Edit", "Pin", "Share", "Copy", "Delete"]);
		await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "true");
		await sheet.locator("[data-id=pin]").tap();
		await expect(page.locator("#toast")).toContainText("Pinned to Home");
		await expect(page.locator(".card--selected")).toHaveCount(0);
		// A plain tap still opens the card.
		await page.locator('#thread .card[data-id="one"]').tap();
		await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	});

	test("a table's cell menu in the Notepad is the sheet, with its lists inside it", async ({ page }) => {
		await seed(page, [card("table", { body: "| Name | Cost |\n| --- | --- |\n| Milk | 3 |\n| Eggs | 4 |" })]);
		await openCard(page, "table");
		await page.locator("#reader-edit").tap();
		const editor = page.locator("#editor-body .ProseMirror");
		await expect(editor.locator("td", { hasText: "Milk" })).toBeVisible();
		await settle(page);
		const sheet = page.locator(".msheet:not(.is-closing)");
		const open = async (text, name) => {
			await editor.locator("td", { hasText: text }).tap();
			await page.getByRole("button", { name: `${name} options` }).tap();
			await expect(sheet).toHaveAccessibleName(name);
			await expect(page.locator(".pm-table-menu:visible")).toHaveCount(0);
			await page.waitForTimeout(400);
			await expect(sheet).toBeVisible();
		};
		await open("Milk", "Cell");
		await shot(page, "table-cell");
		await sheet.getByRole("button", { name: "Color" }).tap();
		await expect(sheet.getByRole("heading")).toHaveText("Color");
		await sheet.locator(".msheet__row").nth(1).tap();
		await expect(sheet).toHaveCount(0);
		await expect(editor.locator("td", { hasText: "Milk" })).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		await open("Eggs", "Row");
		await sheet.getByRole("button", { name: "Delete row" }).tap();
		await expect(editor.locator("tr")).toHaveCount(2);
		await open("Milk", "Cell");
		await sheet.getByRole("button", { name: "Close" }).tap();
		await expect(sheet).toHaveCount(0);
		await open("Milk", "Cell");
		await sheet.getByRole("button", { name: "Delete table" }).tap();
		await expect(editor.locator("table")).toHaveCount(0);
	});

	test("a held finger on a Canvas thing opens the sheet, and Duplicate and Delete work", async ({ page }) => {
		await seed(page, []);
		await page.evaluate(() => { location.hash = "#/canvas"; });
		await expect(page.locator("#cv-svg")).toBeVisible();
		await page.locator('#cv-tools [data-tool="rectangle"]').tap();
		const board = await page.locator("#cv-svg").boundingBox();
		const at = [board.x + board.width / 2, board.y + board.height * 0.25];
		await page.mouse.move(at[0] - 50, at[1] - 40);
		await page.mouse.down();
		await page.mouse.move(at[0] + 50, at[1] + 40, { steps: 5 });
		await page.mouse.up();
		const things = () => page.evaluate(() => new Promise((done) => {
			const request = indexedDB.open("sincerely-yours");
			request.onsuccess = () => { const row = request.result.transaction("settings").objectStore("settings").get("canvasScratch"); row.onsuccess = () => { request.result.close(); done(row.result?.value?.doc?.pages[0]?.elements?.length || 0); }; };
		}));
		await expect.poll(things).toBe(1);

		const touch = await page.context().newCDPSession(page);
		const hold = async () => {
			await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at[0], y: at[1] }] });
			await expect(sheet).toBeVisible();
			await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			// Lifting the finger that opened it doesn't close it.
			await page.waitForTimeout(400);
			await expect(sheet).toBeVisible();
		};
		const sheet = page.locator(".msheet:not(.is-closing)");
		await hold();
		await expect(page.locator("#cv-pop")).toBeHidden();
		await expect(sheet).toHaveAccessibleName("Shape");
		await expect(sheet.locator(".msheet__icon")).toHaveText(["Copy", "Paste", "Duplicate", "Delete"]);
		await sheet.locator("[data-id='duplicate:1']").tap();
		await expect.poll(things).toBe(2);
		await page.locator("#cv-bar [data-bar=more]").tap();
		await sheet.locator("[data-id=take]").tap();
		await page.locator("#cv-bar [data-bar=more]").tap();
		await sheet.locator("[data-id=put]").tap();
		await expect.poll(things).toBe(3);
		await page.locator("#cv-bar [data-bar=more]").tap();
		await sheet.locator("[data-id='delete:1']").tap();
		await expect.poll(things).toBe(2);
	});
});

test.describe("on a computer", () => {
	test("a small window and a split pane keep the small menu", async ({ page }, info) => {
		await seed(page, [card("one"), card("two")]);
		if (info.project.name === "desktop") {
			await page.setViewportSize({ width: 1100, height: 700 });
			await openCard(page, "one");
			const row = page.locator("[data-card-row=two]");
			for (let i = 0; i < 2; i++) {
				await row.click({ button: "right" });
				await page.locator(".pop [data-id=open-in]").click();
				await page.locator(".pop--sub [data-id=split]").click();
				await expect(page.locator(".pop")).toHaveCount(0);
			}
			await expect(page.locator(":root.panes-narrow")).toHaveCount(1);
		} else await openCard(page, "one");
		await page.locator("#reader-more").click();
		await expect(page.locator(".pop")).toBeVisible();
		await expect(page.locator(".msheet")).toHaveCount(0);
	});
});
