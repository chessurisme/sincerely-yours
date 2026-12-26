// On a phone: the reader's X always closes the card, a canvas card starts at the
// very top, a long link folds in the Stepping out sheet, and two columns of cards.
import { expect, test } from "@playwright/test";

const at = "2026-01-01T00:00:00.000Z";
const URL_LONG = `https://example.com/${"averylongpathwithnobreaks".repeat(20)}`;
const WORDS = "The river was low this morning, and the stones showed. ".repeat(6);
const shape = (id, x, y, text) => ({ id, type: "shape", shape: "rect", x, y, w: 160, h: 60, text });
const note = (id, more = {}) => ({ id, title: `Card ${id}`, body: WORDS, createdAt: at, updatedAt: at, dayKey: "2026-01-01", tags: [], ...more });
const NOTES = [
	note("long", { body: `${WORDS}\n\n`.repeat(20) }),
	note("link", { body: `[the map](${URL_LONG})` }),
	note("board", { body: "", canvas: { v: 1, pages: [{ id: "p1", name: "Page 1", elements: [shape("a", 0, 0, "Noe"), shape("b", 260, 0, "Sem"), shape("c", 260, 700, "Ham")] }], updatedAt: at } }),
	...["one", "two", "three", "four"].map((id) => note(id)),
];
const INDEX = { id: "trips", name: "Trips", view: "masonry", entries: ["one", "two", "three", "four"].map((id) => ({ kind: "note", id, addedAt: at, by: "you" })), createdAt: at, updatedAt: at, approvedAt: at };

test.use({ hasTouch: true, isMobile: true });
test.beforeEach(async ({ context, page }, info) => {
	test.skip(info.project.name !== "phone", "a phone's layout");
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
	await page.goto("/__test/blank");
	await page.evaluate(async ({ NOTES, INDEX }) => {
		const db = await new Promise((resolve, reject) => {
			const r = indexedDB.open("sincerely-yours", 5);
			r.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) r.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		await new Promise((resolve) => {
			const t = db.transaction(["notes", "settings"], "readwrite");
			for (const n of NOTES) t.objectStore("notes").put(n);
			t.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			t.objectStore("settings").put({ key: "indexes", value: [INDEX] });
			t.oncomplete = resolve;
		});
		db.close();
	}, { NOTES, INDEX });
	await page.goto("/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
});

const visit = (page, path) => page.evaluate((path) => { location.hash = `#/${path}`; }, path);
const isOpen = (page) => expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
const isClosed = (page) => expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "true");
async function openCard(page, id) {
	await visit(page, `note/${id}`);
	await isOpen(page);
}

test("the X closes a card right after a swipe, when the phone sends no click", async ({ page, context }) => {
	const touch = await context.newCDPSession(page);
	const send = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
	for (const id of ["long", "board"]) {
		await openCard(page, id);
		await page.waitForTimeout(400);
		await send("touchStart", [{ x: 180, y: 300 }]);
		for (let i = 1; i <= 4; i++) await send("touchMove", [{ x: 180, y: 300 + i * 60 }]);
		await send("touchEnd", []);
		const box = await page.locator("#reader-close").boundingBox();
		await page.touchscreen.tap(box.x + 20, box.y + 20);
		await isClosed(page);
	}
});

test("the X closes a card that was just edited, and goes back past the Notepad", async ({ page }) => {
	await visit(page, "cards");
	await openCard(page, "one");
	await page.getByRole("button", { name: "Edit in Notepad", exact: true }).tap();
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
	await page.locator("#editor-body .ProseMirror").pressSequentially("Hello ");
	await page.locator("#editor-save").tap();
	await expect(page.locator("#reader-body")).toContainText("Hello");
	await isOpen(page);
	await page.locator("#reader-close").tap();
	await isClosed(page);
	await expect(page).toHaveURL(/#\/cards$/);
});

test("the X closes a card the app opened on, after a step back to it", async ({ page }) => {
	const [popup] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("/#/note/one"); })]);
	await isOpen(popup);
	await popup.locator("#reader-close").tap();
	await isClosed(popup);
	await popup.goBack();
	await isOpen(popup);
	await popup.locator("#reader-close").tap();
	await isClosed(popup);
});

test("a card opened from another card steps back to it", async ({ page }) => {
	await visit(page, "cards");
	await openCard(page, "one");
	await openCard(page, "two");
	await page.locator("#reader-close").tap();
	await expect(page).toHaveURL(/#\/note\/one$/);
	await page.locator("#reader-close").tap();
	await isClosed(page);
});

test("a canvas card starts at the very top, and all of it shows", async ({ page }) => {
	await openCard(page, "board");
	const stage = page.locator(".cv-viewer__stage");
	await expect(stage.getByText("Ham")).toBeVisible();
	const fits = () => page.evaluate(() => {
		const box = (s) => document.querySelector(s).getBoundingClientRect();
		const stage = box(".cv-viewer__stage");
		return { top: Math.round(stage.top - box("#reader").top), left: Math.round(stage.left), wide: Math.round(stage.width) === innerWidth, foot: Math.abs(stage.bottom - box(".reader__quick").top) < 2 };
	});
	await expect.poll(fits).toEqual({ top: 0, left: 0, wide: true, foot: true });
	// Its boxes keep clear of the X above and the buttons below.
	const x = await page.locator("#reader-close").boundingBox();
	const bar = await page.locator(".cv-viewer__bar").boundingBox();
	await expect.poll(async () => (await stage.getByText("Sem").boundingBox()).y).toBeGreaterThan(x.y + x.height);
	const foot = await stage.getByText("Ham").boundingBox();
	expect(foot.y + foot.height).toBeLessThan(bar.y);
});

test("a long link folds inside the Stepping out sheet", async ({ page }) => {
	await openCard(page, "link");
	await page.locator("#reader-body a").tap();
	const words = page.locator("#sheet .sheet__text");
	await expect(words).toContainText("Link:");
	expect(await words.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
});

test("two columns on a phone, on Cards and in an Index's Masonry, once chosen", async ({ page }) => {
	const across = (scope) => page.evaluate((scope) => new Set([...document.querySelectorAll(`${scope} .tile`)].map((t) => Math.round(t.getBoundingClientRect().left))).size, scope);
	await visit(page, "cards");
	await expect.poll(() => across("#thread-inner")).toBe(1);
	await visit(page, "display");
	const choice = page.getByRole("radiogroup", { name: "Phone columns" });
	await expect(choice.getByRole("radio", { name: "1" })).toBeChecked();
	await choice.getByRole("radio", { name: "2" }).tap();
	await expect(choice.getByRole("radio", { name: "2" })).toBeChecked();
	await visit(page, "cards");
	await expect.poll(() => across("#thread-inner")).toBe(2);
	await visit(page, "index/trips");
	await expect.poll(() => across(".index-masonry")).toBe(2);
	await page.goto("/#/cards");
	await page.reload();
	await expect.poll(() => across("#thread-inner")).toBe(2);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
