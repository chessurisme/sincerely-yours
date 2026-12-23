// The card's tools from one checklist: "+" to add tags, feelings and boxes,
// the title typed into in Details, the Notepad's Manual / Block AI choice,
// private cards kept out of sight, and Bring back deleted cards in Developer.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";

const at = "2026-01-01T00:00:00.000Z";
const card = (id, title, body, extra = {}) => ({ id, title, body, createdAt: at, updatedAt: at, dayKey: "2026-01-01", ...extra });
// Screenshots for a person to look at, only when SHOTS names a folder.
const SHOTS = process.env.SHOTS || "";
async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	// Pages and cards fade in: the picture waits for them.
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
}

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

test("Details adds with a plain + and renames in place", async ({ page }) => {
	await seed(page, [card("plus", "Morning pages", "Three pages before coffee.", { tags: ["writing"] })]);
	await page.goto("http://localhost:8081/#/note/plus");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	// A phone opens its folded drawer from the info button; a computer shows the tab.
	if (page.viewportSize().width < 900) await page.getByRole("button", { name: "Show details" }).click();
	else await page.getByRole("tab", { name: "Details" }).click();
	const details = page.getByRole("tabpanel", { name: "Details" });
	// Each "+" has its name for screen readers, and no words on it.
	// Boxes live in the Index now: About this card lists a card's Indexes instead.
	for (const name of ["Add tag", "Add feeling"]) {
		const btn = details.getByRole("button", { name, exact: true });
		await expect(btn).toBeVisible();
		await expect(btn).toHaveText("");
	}
	if (page.viewportSize().width < 900) return shot(page, "plus-buttons");
	// The title is a box to type in, saved without Edit mode.
	const title = page.getByRole("textbox", { name: "Title" }).and(page.locator("#reader-title"));
	await title.click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type("Evening pages");
	await shot(page, "title-typing");
	await page.keyboard.press("Enter");
	await expect.poll(async () => (await stored(page, "plus"))?.title).toBe("Evening pages");
	await expect(page.locator("#reader-title")).toHaveText("Evening pages");
	// Escape puts the old words back and keeps the card open.
	await title.click();
	await page.keyboard.type(" and more");
	await page.keyboard.press("Escape");
	await expect(page.locator("#reader-title")).toHaveText("Evening pages");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await shot(page, "plus-buttons");
});

test("the Notepad's AI choice is kept with the note", async ({ page }) => {
	await seed(page, [card("ai", "Diary", "Only for me.")]);
	await page.goto("http://localhost:8081/#/note/ai");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	await page.getByRole("button", { name: "Edit in Notepad", exact: true }).click();
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
	const ai = page.getByRole("button", { name: "AI: Manual" });
	await expect(ai).toBeVisible();
	await ai.click();
	const menu = page.getByRole("menu", { name: "Send to AI" });
	await expect(menu.getByRole("menuitem", { name: /Manual/ })).toBeVisible();
	await shot(page, "ai-menu");
	await menu.getByRole("menuitem", { name: /Block AI/ }).click();
	await expect(page.getByRole("button", { name: "AI: Block AI" })).toBeVisible();
	// The "?" row says what the choice does.
	await page.getByRole("button", { name: "AI: Block AI" }).click();
	await page.getByRole("menu", { name: "Send to AI" }).getByRole("menuitem", { name: /What does this do/ }).click();
	await expect(page.getByText("To switch later, edit the note")).toBeVisible();
	await shot(page, "ai-help");
	await page.getByRole("button", { name: "Got it" }).click();
	await page.locator("#editor-save").click();
	await expect.poll(async () => (await stored(page, "ai"))?.aiLocked).toBe(true);
});

test("private cards hide until the search asks for them", async ({ page }) => {
	await seed(page, [card("open", "Grocery list", "Milk and eggs"), card("secret", "Passwords", "Bank login", { tags: ["private"] })]);
	await page.evaluate(() => { location.hash = "#/cards"; });
	await expect(page.locator("#app")).toHaveClass(/app--cards/);
	const thread = page.locator("#thread");
	await expect(thread.getByText("Grocery list")).toBeVisible();
	await expect(thread.getByText("Passwords")).toHaveCount(0);
	await shot(page, "private-hidden");
	const search = page.locator("#search");
	await search.fill("private");
	await search.press("Enter");
	await expect(thread.getByText("Passwords")).toBeVisible();
	await expect(thread.getByText("Grocery list")).toHaveCount(0);
	await shot(page, "private-search");
});

test("Bring back deleted cards is a Developer tool, not Recovery's", async ({ page }) => {
	await seed(page, []);
	await page.evaluate(() => localStorage.setItem("sy-dev-mode", "1"));
	await page.goto("http://localhost:8081/#/recovery");
	const recovery = page.locator('[data-page="recovery"]');
	await expect(recovery.getByRole("button", { name: "Sync now" })).toBeVisible();
	await expect(recovery.getByRole("button", { name: "Bring back deleted cards" })).toHaveCount(0);
	await page.goto("http://localhost:8081/#/developer");
	await expect(page.locator('[data-page="developer"]').getByRole("button", { name: "Bring back deleted cards" })).toBeVisible();
	await shot(page, "developer");
});

test("a picture opened large shows its colors, to copy or keep as a card", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await page.goto("http://localhost:8081/__test/blank");
	const picture = await page.evaluate(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 600; canvas.height = 400;
		const ctx = canvas.getContext("2d");
		["#0e5e63", "#f2a541", "#f3efe0"].forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(0, [0, 200, 340][i], 600, 200); });
		return canvas.toDataURL("image/png");
	});
	// One site shares its pictures, the other won't let them be read.
	await context.route("https://pictures.example/**", (route) => {
		const request = route.request();
		if (request.url().includes("closed") && request.headers()["sec-fetch-mode"] !== "no-cors") return route.abort();
		return route.fulfill({ contentType: "image/png", body: Buffer.from(picture.split(",")[1], "base64"), headers: { "access-control-allow-origin": "*" } });
	});
	await seed(page, [card("pic", "Picture", `![Three bands](${picture})\n\n![](https://pictures.example/open.png)\n\n![](https://pictures.example/closed.png)`), card("other", "Other", "Another card")]);
	await page.goto("http://localhost:8081/#/note/pic");
	const small = page.locator("#reader-body img");
	await expect(small).toHaveCount(3);
	await small.first().click();
	const viewer = page.getByRole("dialog", { name: "Image" });
	const colors = viewer.getByRole("button", { name: "Colors in this picture" });
	await expect(colors).toHaveAttribute("aria-expanded", "false");
	await colors.click();
	const strip = viewer.getByRole("group", { name: "Tap a color to copy it" });
	await expect(strip.getByRole("button", { name: /#0E5E63/ })).toBeVisible();
	await strip.getByRole("button", { name: /#0E5E63/ }).click();
	await expect(viewer.getByText("#0E5E63 copied")).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("#0E5E63");
	// Nothing sits on the picture: not the foot, and not the side panel.
	await expect.poll(() => page.evaluate(() => {
		const box = (s) => document.querySelector(s).getBoundingClientRect();
		const img = box("#viewer-img"), side = box("#side");
		return img.bottom <= box("#viewer-foot").top + 17 && (innerWidth < 1024 || img.left >= side.right);
	})).toBe(true);
	await shot(page, "picture-colors");
	const { violations } = await new AxeBuilder({ page }).include("#viewer").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	expect(violations.map((v) => v.id)).toEqual([]);
	const save = viewer.getByRole("button", { name: "Save as card" });
	await save.click();
	await expect(save).toBeDisabled();
	await expect(page.locator("#toast")).toContainText("Palette card made");
	// The strip stays open for the next picture, and steps aside for one it can't read.
	await page.keyboard.press("ArrowRight");
	await expect(save).toBeEnabled();
	await expect(strip.getByRole("button", { name: /#0E5E63/ })).toBeVisible();
	await page.keyboard.press("ArrowRight");
	await expect(colors).toBeHidden();
	await expect(strip).toBeHidden();
	await page.keyboard.press("Escape");
	await expect(viewer).toBeHidden();
	await expect(page.locator("#reader")).toHaveClass(/reader--open/);
	// Going to another card puts the picture away.
	await small.first().click();
	await expect(viewer).toBeVisible();
	// The strip was open last time: a picture still opens whole, its colors a tap away.
	await expect(colors).toHaveAttribute("aria-expanded", "false");
	await expect(colors).toBeVisible();
	await expect(strip).toBeHidden();
	await page.evaluate(() => { location.hash = "#/note/other"; });
	await expect(page.locator("#reader-title")).toHaveText("Other");
	await expect(viewer).toBeHidden();
});
