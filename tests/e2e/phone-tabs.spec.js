// A phone's tabs at the foot, holding a table's line to size a column, the
// reader's X that steps off the words, sheets in dark mode, and math that moves
// between a line of its own and the words around it.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

const WORDS = "The river was low this morning, and the stones showed. ".repeat(12);
const NOTES = {
	long: `${`${WORDS}\n\n`.repeat(8)}[the map](https://example.com/map)`,
	table: "| Name | Price | Notes |\n| --- | --- | --- |\n| Bread | 12 | from the corner shop |\n| Milk | 4 | two bottles |\n\nWords after.",
	math: "The area is $\\frac{a}{b}$ of the whole.\n\n$$\nx^2 % squared\n+ 1\n$$\n\nThe end.",
	heading: "Words.\n\n## Area $x^2$",
};

async function seed(page) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async (NOTES) => {
		const db = await new Promise((resolve, reject) => {
			const r = indexedDB.open("sincerely-yours", 5);
			r.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) r.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		await new Promise((resolve) => {
			const t = db.transaction(["notes", "settings"], "readwrite");
			const at = "2026-01-01T00:00:00.000Z";
			for (const [id, body] of Object.entries(NOTES)) t.objectStore("notes").put({ id, title: `Card ${id}`, body, createdAt: at, updatedAt: at, dayKey: "2026-01-01" });
			t.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			t.oncomplete = resolve;
		});
		db.close();
	}, NOTES);
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
}

async function openNote(page, id) {
	await page.evaluate((id) => { location.hash = `#/note/${id}`; }, id);
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
}
async function edit(page, id) {
	await openNote(page, id);
	const pencil = page.getByRole("button", { name: "Edit in Notepad", exact: true });
	// A click is a mouse, and would turn the finger's ways off.
	await (await page.evaluate(() => navigator.maxTouchPoints > 0) ? pencil.tap() : pencil.click());
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
}

test("a computer keeps its places in the side panel, with no tabs at the foot", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "a computer's layout");
	await seed(page);
	await expect(page.locator("#tabbar")).toBeHidden();
	await expect(page.locator('#side [data-nav="cards"]')).toBeVisible();
	await page.locator('#side [data-nav="index"]').click();
	await expect(page.locator('.page[data-page="index"] [data-side-open]')).toBeHidden();
});

test.describe("a phone", () => {
	test.use({ hasTouch: true, isMobile: true });
	test.beforeEach(({ page: _ }, info) => test.skip(info.project.name !== "phone", "a phone's layout"));

	test("the places are tabs at the foot, out of the drawer", async ({ page }) => {
		await seed(page);
		const bar = page.getByRole("navigation", { name: "Places" }).and(page.locator("#tabbar"));
		const lit = () => bar.locator("[aria-current=page]");
		await expect(lit()).toHaveAccessibleName("Home");
		await bar.getByRole("button", { name: "Cards" }).tap();
		await expect(page.locator("#app")).toHaveClass(/app--cards/);
		await expect(lit()).toHaveAccessibleName("Cards");
		await bar.getByRole("button", { name: "Index" }).tap();
		await expect(page.locator('.page[data-page="index"]')).toHaveClass(/page--open/);
		await expect(lit()).toHaveAccessibleName("Index");
		expect((await new AxeBuilder({ page }).include("#tabbar").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
		await bar.getByRole("button", { name: "Same Orbit" }).tap();
		await expect(page.locator('.page[data-page="orbit"]')).toHaveClass(/page--open/);
		await expect(lit()).toHaveAccessibleName("Same Orbit");
		await bar.getByRole("button", { name: "Cards" }).tap();
		// The drawer keeps the cards, not the places.
		await page.locator("#btn-menu").tap();
		await expect(page.locator("#side-cards")).toBeVisible();
		await expect(page.locator('#side [data-nav="cards"]')).toBeHidden();
		await page.keyboard.press("Escape");
		// An open card covers the tabs, and they can't be reached under it.
		await openNote(page, "long");
		await expect(bar).toHaveJSProperty("inert", true);
		await page.locator("#reader-close").tap();
		await expect(bar).toHaveJSProperty("inert", false);
		await expect(lit()).toHaveAccessibleName("Cards");
	});

	test("the tabs go while the keyboard is up", async ({ page }) => {
		await seed(page);
		await page.getByRole("textbox", { name: "Quick Note" }).first().tap();
		await page.setViewportSize({ width: 375, height: 430 });
		await expect(page.locator("#tabbar")).toBeHidden();
		await page.setViewportSize({ width: 375, height: 800 });
		await expect(page.locator("#tabbar")).toBeVisible();
	});

	test("a table's column is sized only by a held finger", async ({ page }) => {
		await seed(page);
		await edit(page, "table");
		// Not the first cell: the cursor starts there, and its own handle sits on that line.
		const cell = page.locator("#editor-body .ProseMirror tr").last().locator("td").first();
		const width = async () => Math.round((await cell.boundingBox()).width);
		const cdp = await page.context().newCDPSession(page);
		const drag = async (hold) => {
			const box = await cell.boundingBox();
			const at = { x: box.x + box.width - 4, y: box.y + box.height / 2 };
			await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
			if (hold) await page.waitForTimeout(450);
			for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x + 10 * i, y: at.y }] });
			await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		};
		const before = await width();
		await drag(false);
		await page.waitForTimeout(500);
		expect(await width()).toBe(before);
		await drag(true);
		await expect.poll(width).toBeGreaterThan(before + 40);
		// Let go, a quick swipe leaves it alone again.
		const after = await width();
		await drag(false);
		await page.waitForTimeout(500);
		expect(await width()).toBe(after);
	});

	test("the reader's X steps off the words on the way down", async ({ page }) => {
		await seed(page);
		await openNote(page, "long");
		const x = page.locator("#reader-close");
		const to = (top) => page.evaluate((top) => document.querySelector("#reader .reader__doc").scrollTo(0, top), top);
		// Focus is on the X as the card opens; a key's ring would keep it, a finger's doesn't.
		await page.evaluate(() => document.activeElement.blur());
		await to(500);
		await expect(x).toHaveCSS("opacity", "0");
		await to(440);
		await expect(x).toHaveCSS("opacity", "1");
		await to(900);
		await expect(x).toHaveCSS("opacity", "0");
		await to(0);
		await expect(x).toHaveCSS("opacity", "1");
	});

	test("the Stepping out sheet and plain sheets read well in dark mode", async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem("theme", "dark"));
		await seed(page);
		await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
		await openNote(page, "long");
		await page.evaluate(() => document.querySelector("#reader-body a").click());
		const sheet = page.locator("#sheet");
		await expect(sheet).toContainText("Stepping out!");
		await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		await expect(sheet.getByRole("button", { name: "Visit link" })).toHaveCSS("color", "rgb(23, 33, 31)");
		expect((await new AxeBuilder({ page }).include("#sheet").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
	});
});

test("Professional and Linear move math, in the note and as saved", async ({ page }) => {
	await seed(page);
	await edit(page, "math");
	const body = page.locator("#editor-body .ProseMirror");
	const popup = page.getByRole("dialog", { name: "Equation" });
	await expect(body.locator(".math-inline .katex")).toBeVisible();
	const press = async (spot) => {
		const box = await spot.boundingBox();
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	};
	await press(body.locator(".math-inline .mathnormal").first());
	await expect(popup).toContainText("small, in line with your words");
	await popup.getByRole("button", { name: "Professional" }).click();
	await expect(popup).toContainText("big, on a line of its own");
	await popup.getByRole("button", { name: "Done" }).click();
	await expect(body.locator(".math-inline")).toHaveCount(0);
	await expect(body.locator(".math-block")).toHaveCount(2);
	await expect(body.locator("p").first()).toHaveText(/^The area is/);
	await expect(body.locator("p").nth(1)).toHaveText(/^of the whole\.$/);
	// Two steps to undo, not one: the editor joins changes made within half a second.
	await page.waitForTimeout(600);
	// The other way: its comment goes and its lines run together.
	await press(body.locator(".math-block__math").nth(1));
	await popup.getByRole("button", { name: "Linear" }).click();
	await popup.getByRole("button", { name: "Done" }).click();
	await expect(body.locator(".math-block")).toHaveCount(1);
	await expect(body.locator(".math-inline")).toHaveAttribute("data-tex", "x^2 + 1");
	await body.press("Control+z");
	await expect(body.locator(".math-block")).toHaveCount(2);
});

test("a heading has room only for Linear math", async ({ page }) => {
	await seed(page);
	await edit(page, "heading");
	const math = page.locator("#editor-body h2 .math-inline .mathnormal").first();
	await expect(math).toBeVisible();
	const box = await math.boundingBox();
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	const popup = page.getByRole("dialog", { name: "Equation" });
	await expect(popup.getByRole("button", { name: "Professional" })).toBeDisabled();
	await expect(popup).toContainText("no room for a line of its own");
});
