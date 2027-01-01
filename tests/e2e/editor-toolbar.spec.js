// The Notepad's toolbar: one bar over the note on a computer; on a phone a row
// at the bottom whose chevron opens every tool in a panel (views/editor/dock-panel.js).
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { settle } from "./settle.js";

// Screenshots for a person to look at, only when SHOTS names a folder.
async function shot(page, name) {
	if (!process.env.SHOTS) return;
	await page.waitForTimeout(500);
	await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

async function notepad(page) {
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	const note = page.locator("#editor-body .ProseMirror");
	await expect(note).toBeVisible();
	await page.locator("#editor-title").fill("Weekend plan");
	await note.click();
	return note;
}

/** Text size: only the note's words change, the line being written stays in view, and the size is kept. `pick` chooses 140%. */
async function sizesWords(page, pick) {
	const note = await notepad(page);
	for (let i = 1; i <= 40; i++) {
		await page.keyboard.insertText(`Line ${i} of the plan`);
		await page.keyboard.press("Enter");
	}
	await page.keyboard.insertText("The last line");
	const size = (el) => el.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
	const others = [page.locator("#editor-title"), page.locator("#editor-words"), page.locator("body")];
	const words = await size(note);
	const was = await Promise.all(others.map(size));
	const last = note.getByText("The last line");
	await expect(last).toBeInViewport();
	await pick(last);
	await expect(note).toBeFocused();
	await expect(last).toBeInViewport();
	expect(await size(note)).toBeCloseTo(words * 1.4, 1);
	expect(await Promise.all(others.map(size))).toEqual(was);
	await page.reload();
	await expect(page.locator("#editor")).toHaveAttribute("style", /--editor-scale: 1\.4/);
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
});

test.describe("on a phone", () => {
	test.skip(({ viewport }) => viewport.width > 640, "the phone project only");
	test.use({ isMobile: true, hasTouch: true, ...(process.env.SHOTS ? { deviceScaleFactor: 2 } : {}) });

	test("the row sits at the bottom and its chevron opens every tool", async ({ page }) => {
		const note = await notepad(page);
		const bar = page.locator("#editor .pm-dock");
		await page.keyboard.type("Pack the tent");
		const box = await bar.boundingBox();
		expect(Math.round(box.y + box.height)).toBe(page.viewportSize().height);
		expect(box.height).toBeLessThan(70);
		await shot(page, "1-typing-phone");

		// The panel opens with the cursor still in the note, and no keyboard asked for.
		await page.getByRole("button", { name: "All tools" }).tap();
		const panel = page.getByRole("region", { name: "All tools" });
		await expect(panel).toBeVisible();
		await expect(note).toBeFocused();
		await expect(note).toHaveAttribute("inputmode", "none");
		await expect(note).toBeInViewport();
		await settle(page);
		await shot(page, "2-panel-phone");
		expect((await new AxeBuilder({ page }).include("#editor").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);

		// Tools work one after another, and light up.
		await page.keyboard.press("Control+a");
		await panel.getByRole("button", { name: "Bold" }).tap();
		await expect(panel.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
		await panel.getByRole("button", { name: "Bullet list" }).tap();
		await expect(panel.getByRole("button", { name: "Bullet list" })).toHaveAttribute("aria-pressed", "true");
		await expect(note.locator("ul li strong")).toHaveText("Pack the tent");
		await panel.getByRole("button", { name: "Undo" }).tap();
		await expect(note.locator("ul")).toHaveCount(0);
		await panel.getByRole("button", { name: /^Style/ }).tap();
		await panel.getByRole("button", { name: "Heading 2" }).tap();
		await expect(note.locator("h2")).toHaveText("Pack the tent");
		await shot(page, "3-styles-phone");
		await panel.getByRole("button", { name: "Back" }).tap();
		await expect(panel.getByRole("button", { name: /^Style/ })).toContainText("Heading 2");
		await panel.locator(".pm-panel__list").evaluate((list) => list.scrollTo(0, 330));
		await shot(page, "4-panel-lists-phone");

		// A tap in the note goes back to writing.
		await note.tap();
		await expect(panel).toBeHidden();
		await expect(note).toBeFocused();
		await expect(note).not.toHaveAttribute("inputmode", "none");

		// Insert puts a thing in and goes back to writing.
		await page.getByRole("button", { name: "All tools" }).tap();
		await panel.getByRole("button", { name: "Insert" }).tap();
		await shot(page, "5-insert-phone");
		await panel.getByRole("button", { name: "Table" }).tap();
		await expect(note.locator("table")).toHaveCount(1);
		await expect(panel).toBeHidden();

		// Something else taking the keyboard closes the panel.
		await page.getByRole("button", { name: "All tools" }).tap();
		await page.locator("#editor-title").tap();
		await expect(panel).toBeHidden();
		await expect(page.locator("#editor-title")).toBeFocused();
	});

	test("the Heading button opens the styles, and / narrows the row over the keyboard", async ({ page }) => {
		const note = await notepad(page);
		await page.getByRole("button", { name: "Heading", exact: true }).tap();
		const panel = page.getByRole("region", { name: "All tools" });
		await panel.getByRole("button", { name: "Heading 1" }).tap();
		await panel.getByRole("button", { name: "Close tools" }).tap();
		await expect(panel).toBeHidden();
		await page.keyboard.type("Trip");
		await expect(note.locator("h1")).toHaveText("Trip");
		await page.keyboard.press("Enter");
		await page.keyboard.type("/quote");
		await expect(page.getByRole("option", { name: "Quote" })).toBeInViewport();
		await page.keyboard.press("Enter");
		await expect(note.locator("blockquote")).toHaveCount(1);
		// Attach files, Canvas and the AI choice are at the end of the row, and in the panel.
		await expect(page.locator(".pm-dock :is(#editor-attach, #editor-canvas, #editor-ai)")).toHaveCount(3);
		await page.getByRole("button", { name: "All tools" }).tap();
		await panel.getByRole("button", { name: "Insert" }).tap();
		await panel.getByRole("button", { name: "AI choice" }).tap();
		await expect(page.locator(".msheet")).toBeVisible();
		await expect(panel).toBeHidden();
	});

	test("Text size opens in the panel and changes only the note's words", async ({ page }) => {
		await sizesWords(page, async () => {
			await page.getByRole("button", { name: "Text size", exact: true }).tap();
			const panel = page.getByRole("region", { name: "All tools" });
			await panel.getByRole("button", { name: "140%" }).tap();
			await expect(panel.getByRole("button", { name: "140%" })).toHaveAttribute("aria-pressed", "true");
			await shot(page, "6-text-size-phone");
			await panel.getByRole("button", { name: "Back" }).tap();
			await expect(panel.getByRole("button", { name: /^Text size/ })).toContainText("140%");
			await shot(page, "7-panel-text-size-phone");
		});
	});

	test("over an iPhone's keyboard the Notepad fits the part of the screen that shows", async ({ page }) => {
		await notepad(page);
		// An iPhone keeps the page's height and shortens only what shows of it.
		await page.evaluate(() => {
			Object.defineProperty(visualViewport, "height", { configurable: true, get: () => 460 });
			Object.defineProperty(visualViewport, "offsetTop", { configurable: true, get: () => 40 });
			visualViewport.dispatchEvent(new Event("resize"));
		});
		const box = await page.locator("#editor").boundingBox();
		expect([Math.round(box.y), Math.round(box.height)]).toEqual([40, 460]);
	});
});

test("on a computer the toolbar is one bar with no gap, over the note", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "a computer's toolbar");
	const note = await notepad(page);
	const bar = page.locator("#editor .pm-dock");
	await expect(page.getByRole("button", { name: "All tools" })).toHaveCount(0);
	await page.keyboard.type("Pack the tent");
	await shot(page, "1-toolbar-computer");
	// No two buttons in it are far apart, and it sits in the middle, over the words.
	const gaps = await bar.evaluate((el) => {
		const at = [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
		return at.slice(1).map((r, i) => r.left - at[i].right);
	});
	expect(Math.max(...gaps)).toBeLessThan(20);
	expect((await bar.boundingBox()).y).toBeLessThan((await note.boundingBox()).y);
	await bar.getByRole("button", { name: "Bullet list" }).click();
	await expect(bar.getByRole("button", { name: "Bullet list" })).toHaveClass(/is-active/);
	await bar.getByRole("button", { name: "Undo" }).click();
	await expect(note.locator("ul")).toHaveCount(0);
	await bar.getByRole("button", { name: "Heading", exact: true }).click();
	await page.getByRole("menuitem", { name: "Heading 2" }).click();
	await expect(note.locator("h2")).toHaveText("Pack the tent");
	// In a small window it scrolls sideways, and fades where it goes on.
	await page.setViewportSize({ width: 1024, height: 700 });
	await expect(bar.locator(".pm-slash--dock")).toHaveClass(/is-after/);
	await shot(page, "2-toolbar-small-window");
	await bar.locator(".pm-slash--dock").hover();
	await page.mouse.wheel(0, 2000);
	await expect(bar.getByRole("button", { name: "Find and replace" })).toBeInViewport();
});

test("on a computer Text size changes only the note's words", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "a computer's toolbar");
	await sizesWords(page, async (last) => {
		const before = (await last.boundingBox()).y;
		await page.getByRole("button", { name: "Text size", exact: true }).click();
		await shot(page, "3-text-size-computer");
		await page.getByRole("menuitemradio", { name: "140%" }).click();
		// The line being written stays where it was.
		expect(Math.abs((await last.boundingBox()).y - before)).toBeLessThan(12);
		await shot(page, "4-text-size-140-computer");
	});
});
