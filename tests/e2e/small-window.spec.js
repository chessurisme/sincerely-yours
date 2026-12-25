// A small window on a computer keeps the computer's layout down to 700px; a phone on
// its side never gets it. Also here: a new table as wide as the words, its "+" bars,
// and no zoom from a pinch.
import { test, expect } from "@playwright/test";

async function shot(page, name) {
	if (!process.env.SHOTS) return;
	await page.waitForTimeout(600);
	await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
});

async function notepad(page, touch) {
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.getByRole("button", { name: "Open Quick Note in Notepad" })[touch ? "tap" : "click"]();
	const note = page.locator("#editor-body .ProseMirror");
	await expect(note).toBeVisible();
	await (touch ? note.tap() : note.click());
	return note;
}

async function newTable(page, touch = false) {
	const note = await notepad(page, touch);
	await page.keyboard.type("Some words over the table, long enough to reach the other side of the note and wrap to a second line.");
	await page.keyboard.press("Enter");
	await page.keyboard.type("/table");
	await page.keyboard.press("Enter");
	const table = note.locator("table");
	await expect(table).toBeVisible();
	return { note, table };
}

const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, width: r.width }; });

test.describe("a computer's window", () => {
	test.skip(({ viewport }) => viewport.width < 700, "the computer project only");

	test("at 700px the panel and the tabs are there; at 699px they are not", async ({ page }) => {
		await page.setViewportSize({ width: 700, height: 700 });
		await page.goto("http://localhost:8081/");
		await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
		await expect(page.locator("#strip .strip__tab").first()).toBeVisible();
		await expect(page.locator("#side")).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(700);
		await shot(page, "home-700");
		await page.setViewportSize({ width: 699, height: 700 });
		await expect(page.locator("#strip .strip__tab").first()).toBeHidden();
	});

	test("a new table lines up with the words, and its + bars add by a click and a drag", async ({ page }) => {
		const { note, table } = await newTable(page);
		const words = await box(note.locator("p").first());
		const before = await box(table);
		expect(Math.abs(before.left - words.left)).toBeLessThanOrEqual(1);
		expect(Math.abs(before.right - words.right)).toBeLessThanOrEqual(1);
		await shot(page, "table-computer");
		await page.mouse.move(before.right - 4, before.bottom - 20);
		const bar = page.getByRole("button", { name: "Add column", exact: true });
		await bar.click();
		await expect(table.locator("tr").first().locator("td")).toHaveCount(4);
		const grown = await box(table);
		expect(Math.abs(grown.width - before.width - 120)).toBeLessThanOrEqual(3);
		await page.mouse.move(grown.left + 40, grown.bottom - 20);
		await page.mouse.move(grown.left + 60, grown.bottom - 3);
		const rowBar = await page.getByRole("button", { name: "Add row", exact: true }).boundingBox();
		await page.mouse.move(rowBar.x + 30, rowBar.y + 10);
		await page.mouse.down();
		await page.mouse.move(rowBar.x + 30, rowBar.y + 85, { steps: 5 });
		await page.mouse.up();
		expect(await table.locator("tr").count()).toBeGreaterThan(4);
	});

	test("a touchpad's pinch doesn't zoom; Ctrl and the wheel still may", async ({ page }) => {
		await page.goto("http://localhost:8081/");
		await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
		const stopped = (held) => page.evaluate((held) => {
			if (held) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", ctrlKey: true }));
			const e = new WheelEvent("wheel", { ctrlKey: true, deltaY: -10, cancelable: true, bubbles: true });
			document.body.dispatchEvent(e);
			return e.defaultPrevented;
		}, held);
		expect(await stopped(false)).toBe(true);
		expect(await stopped(true)).toBe(false);
	});
});

test.describe("a finger", () => {
	test.skip(({ viewport }) => viewport.width > 640, "the phone project only");
	test.use({ hasTouch: true, isMobile: true });

	test("a phone on its side keeps the phone's layout", async ({ page }) => {
		await page.setViewportSize({ width: 844, height: 390 });
		await page.goto("http://localhost:8081/");
		await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
		await expect(page.locator("#strip .strip__tab").first()).toBeHidden();
		await expect(page.locator("#side")).not.toBeInViewport();
	});

	test("the + bars show by the cursor's table: a tap adds one, a pull adds more", async ({ page, context }) => {
		const { note, table } = await newTable(page, true);
		const words = await box(note.locator("p").first());
		const start = await box(table);
		expect(Math.abs(start.right - words.right)).toBeLessThanOrEqual(1);
		const addCol = page.getByRole("button", { name: "Add column", exact: true });
		const addRow = page.getByRole("button", { name: "Add row", exact: true });
		await expect(addCol).toBeVisible();
		await shot(page, "table-phone");
		await addRow.tap();
		await expect(table.locator("tr")).toHaveCount(4);
		await addCol.tap();
		await expect(table.locator("tr").first().locator("td")).toHaveCount(4);
		// The new end is in view, with the bar still there.
		await expect(addCol).toBeInViewport();
		// Pulled in from the screen's edge.
		const cdp = await context.newCDPSession(page);
		const pull = async (bar, dx, dy, name) => {
			const b = await bar.boundingBox();
			const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
			await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
			for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x + (dx * i) / 6, y: at.y + (dy * i) / 6 }] });
			await shot(page, name);
			await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		};
		await pull(addCol, -220, 0, "pull-columns-phone");
		await expect(table.locator("tr").first().locator("td")).toHaveCount(6);
		await expect(addRow).toBeVisible();
		await pull(addRow, 0, 80, "pull-rows-phone");
		await expect.poll(() => table.locator("tr").count()).toBeGreaterThan(4);
		await shot(page, "after-pull-phone");
	});

	test("two fingers don't zoom the page", async ({ page, context }) => {
		await page.goto("http://localhost:8081/");
		await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
		const cdp = await context.newCDPSession(page);
		await cdp.send("Input.synthesizePinchGesture", { x: 180, y: 300, scaleFactor: 2.5, gestureSourceType: "touch" });
		expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
	});
});
