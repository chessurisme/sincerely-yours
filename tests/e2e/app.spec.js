import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { encodeSmart } from "../../src/models/smart-table.js";
import { settle } from "./settle.js";

const example = (id, body = "Original body") => ({ id, title: "Original", body, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01" });

async function seed(page, notes = [], attachment = false, boxes = []) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async ({ notes, attachment, boxes }) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings", "files"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			if (boxes.length) transaction.objectStore("settings").put({ key: "boxes", value: boxes });
			if (attachment) transaction.objectStore("files").put({ id: "file1", name: attachment.name || "sample.txt", type: attachment.type || "text/plain", blob: new Blob([attachment.bytes ? new Uint8Array(attachment.bytes) : "payload"], { type: attachment.type || "text/plain" }) });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	}, { notes, attachment, boxes });
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
}

// Quick Note starts as a textarea and turns into the rich editor on the first
// point, focus or idle moment (views/editor/rich-box.js). Tests write in the rich one.
async function quickNote(page) {
	const rich = page.locator("#door .door__rich .ProseMirror");
	if (!(await rich.isVisible())) await page.locator("#door-quick-note").hover({ timeout: 2000 }).catch(() => {});
	await expect(rich).toBeVisible({ timeout: 15000 });
	return rich;
}

// Home opens on the doorway and its pinned cards; the thread is Cards, drawn when first opened.
async function cards(page) {
	await page.evaluate(() => { location.hash = "#/cards"; });
	await expect(page.locator("#app")).toHaveClass(/app--cards/);
}

async function stored(page, store, id) {
	return page.evaluate(({ store, id }) => new Promise((resolve, reject) => {
		const request = indexedDB.open("sincerely-yours");
		request.onsuccess = () => { const database = request.result, row = database.transaction(store).objectStore(store).get(id); row.onsuccess = () => { database.close(); resolve(row.result ?? null); }; row.onerror = () => reject(row.error); };
		request.onerror = () => reject(request.error);
	}), { store, id });
}

async function editor(page, id) {
	await page.goto(`http://localhost:8081/#/note/${id}`);
	// A second tab starts the whole app cold before its reader opens: on a
	// two-core CI runner, beside the first tab, that has passed five seconds.
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	// A card is edited in the Notepad with the writing alone (splits are the tabs' now).
	await page.getByRole("button", { name: "Edit in Notepad", exact: true }).click();
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
}

// On a phone the reader's notes drawer is folded out of sight, tabs and all,
// until the info button opens it (views/reader/notes-pane.js: syncNotesAccess).
async function showNotes(page, info) {
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	if (info.project.name === "phone") await page.getByRole("button", { name: "Show details" }).click();
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("Quick Note saves inline and unlocks Surprise Me at 50 cards", async ({ page }) => {
	await seed(page, Array.from({ length: 49 }, (_, i) => example(`saved-${i}`, `Saved card ${i}`)));
	const home = page.locator("#door");
	const field = await quickNote(page);
	await expect(field).toHaveAccessibleName("Quick Note");
	const shortcuts = home.getByRole("group", { name: "Shortcuts" });
	const search = shortcuts.getByRole("button", { name: "Search", exact: true });
	const save = shortcuts.getByRole("button", { name: "Save Quick Note" });
	const surprise = shortcuts.getByRole("button", { name: "Surprise Me" });
	await expect(field).toHaveAttribute("aria-placeholder", "Start typing here...");
	await expect(save).toHaveCount(0);
	await expect(surprise).toHaveCount(0);
	// The Shelf lives in the Index now.
	await expect(shortcuts.getByRole("button", { name: "Index" })).toBeVisible();
	await expect(shortcuts.getByRole("button", { name: "Shelf" })).toHaveCount(0);
	await expect(shortcuts.getByRole("button", { name: "Canvas" })).toHaveCount(0);
	await search.click();
	const palette = page.getByRole("dialog", { name: "Search" });
	await expect(palette.getByRole("searchbox")).toBeFocused();
	await palette.getByRole("button", { name: "Close search" }).click();
	const searchX = (await search.boundingBox()).x;
	await field.fill("A note written right on Home");
	await expect(page.locator("#editor")).not.toHaveClass(/editor--open/);
	await expect(save).toBeEnabled();
	await expect.poll(async () => (await search.boundingBox()).x).toBeLessThan(searchX - 30);
	await save.click();
	await expect(field).toHaveText("");
	await expect(save).toHaveCount(0);
	await expect(surprise).toBeVisible();
	await surprise.click();
	await expect(page.getByRole("dialog", { name: "A card for you" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.locator("#editor")).not.toHaveClass(/editor--open/);
	await shortcuts.getByRole("button", { name: "Cards" }).click();
	await expect(page.locator("#thread-inner .card").first()).toContainText("A note written right on Home");
	await page.reload();
	await expect(page.locator("#thread-inner .card").first()).toContainText("A note written right on Home");
});

test("card 50 says Same Space is open in a toast, only once Surprise Me is closed", async ({ page }) => {
	await seed(page, Array.from({ length: 49 }, (_, i) => example(`saved-${i}`, `Saved card ${i}`)));
	// Counting the cards starts a moment after the app opens.
	await page.waitForTimeout(3000);
	await (await quickNote(page)).fill("Card fifty");
	const shortcuts = page.locator("#door").getByRole("group", { name: "Shortcuts" });
	await shortcuts.getByRole("button", { name: "Save Quick Note" }).click();
	await shortcuts.getByRole("button", { name: "Surprise Me" }).click();
	await expect(page.getByRole("dialog", { name: "A card for you" })).toBeVisible();
	await expect.poll(async () => (await stored(page, "settings", "spaceOpened"))?.value).toBe(true);
	await expect(page.locator("#toast")).toBeHidden({ timeout: 10000 });
	await page.waitForTimeout(1500);
	await expect(page.locator("#toast")).toBeHidden();
	await page.keyboard.press("Escape");
	await expect(page.locator("#toast")).toContainText("Same Space is open");
	await expect(page.locator("#sheet")).toBeHidden();
	await shortcuts.getByRole("button", { name: "Cards" }).click();
	await expect(page.locator("#app")).toHaveClass(/app--cards/);
});

test("the menu opened while the app is starting stays open", async ({ page }, info) => {
	test.skip(info.project.name !== "phone", "the side panel is a drawer on a phone");
	await seed(page, [example("early")]);
	await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.querySelector(".door__menu").click()));
	await page.reload();
	await expect(page.locator("#side-cards [data-card-row]")).toHaveCount(1);
	await expect(page.locator("html")).toHaveClass(/side-open/);
	await page.locator("#side-cards .side__link").click();
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await expect(page.locator("html")).not.toHaveClass(/side-open/);
});

test("Quick Note keeps the same draft in focus mode and expands when it overflows", async ({ page }) => {
	await seed(page);
	const field = page.locator("#door .door__rich .ProseMirror");
	const body = page.locator("#editor-body .ProseMirror");
	const draft = "An unfinished thought";
	await (await quickNote(page)).fill(draft);
	await expect.poll(async () => (await stored(page, "settings", "draft"))?.value?.body).toBe(draft);
	await page.reload();
	await quickNote(page);
	await expect(field).toHaveText(draft);
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await expect(body).toBeFocused();
	await expect(body).toHaveText(draft);
	await page.keyboard.insertText(" in focus mode");
	await page.locator("#editor-close").click();
	await expect(field).toHaveText(`${draft} in focus mode`);

	const longDraft = Array.from({ length: 16 }, (_, i) => `Line ${i + 1}`).join("\n");
	await field.fill(longDraft);
	await expect(body).toBeFocused();
	await expect(body).toContainText("Line 16");
	await page.keyboard.insertText(" continues here");
	await expect(body).toContainText("Line 16 continues here");
});

test("a failed Quick Note save keeps the inline draft", async ({ page }) => {
	await seed(page);
	await page.evaluate(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (...args) { if (this.name === "notes") throw new DOMException("Synthetic quota failure", "QuotaExceededError"); return put.apply(this, args); };
	});
	const draft = "Quick writing to keep";
	const field = await quickNote(page);
	await field.fill(draft);
	const save = page.getByRole("button", { name: "Save Quick Note" });
	await save.click();
	await expect(page.locator("#toast")).toContainText("Could not save");
	await expect(field).toHaveText(draft);
	await expect(save).toBeEnabled();
	await expect.poll(async () => (await stored(page, "settings", "draft"))?.value?.body).toBe(draft);
});

test("Quick Note returns focus to the draft already open in a split", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await page.addInitScript(() => localStorage.setItem("sy-tabs", JSON.stringify({
		focus: "left",
		panes: [
			{ id: "left", list: [{ id: "home", path: "home" }], active: "home" },
			{ id: "right", list: [{ id: "cards", path: "cards" }], active: "cards" },
		],
	})));
	await seed(page);
	const strip = page.getByRole("navigation", { name: "Open tabs" });
	await strip.getByRole("button", { name: "Cards", exact: true }).click();
	await page.locator("#tab-notepad").click();
	const body = page.locator("#editor-body .ProseMirror");
	await expect(body).toBeFocused();
	await page.keyboard.insertText("One draft across two panes");
	const divider = page.getByRole("separator", { name: "Resize panes" });
	const gap = await divider.boundingBox();
	const editor = page.locator("#editor");
	const editorX = (await editor.boundingBox()).x;

	await strip.getByRole("button", { name: "Home", exact: true }).click();
	const field = await quickNote(page);
	await expect(field).toHaveText("One draft across two panes");
	await expect(field).not.toBeEditable();
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await expect(body).toBeFocused();
	await expect(body).toHaveText("One draft across two panes");
	expect((await editor.boundingBox()).x).toBe(editorX);
	expect(await divider.boundingBox()).toEqual(gap);
});

test("create, reload, search and open a note", async ({ page }, info) => {
	const errors = []; page.on("pageerror", (error) => errors.push(error.message));
	await seed(page);
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await page.locator("#editor-title").fill("Browser regression");
	await page.locator("#editor-body .ProseMirror").fill("Persistent searchable writing");
	await page.locator("#editor-save").click();
	await expect(page.locator("#editor")).not.toHaveClass(/editor--open/);
	await cards(page);
	await expect(page.locator("#thread-inner .card")).toHaveCount(1);
	const savedId = await page.locator("#thread-inner .card").getAttribute("data-id");
	await page.getByRole("button", { name: "New Card", exact: true }).click();
	await page.locator("#editor-title").fill("Browser regression");
	await page.locator("#editor-body .ProseMirror").fill("Persistent searchable writing");
	await page.locator("#editor-save").click();
	await expect(page.locator("#editor")).not.toHaveClass(/editor--open/);
	await expect(page.locator("#thread-inner .card")).toHaveCount(1);
	expect(await page.locator("#thread-inner .card").getAttribute("data-id")).toBe(savedId);
	await page.reload(); await page.locator("#search").fill("searchable");
	await expect(page.locator("#thread-inner .card")).toHaveCount(1);
	await page.locator("#thread-inner .card").click();
	await expect(page.locator("#reader-body")).toContainText("Persistent searchable writing");
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(errors).toEqual([]);
});

test("a failed save retains the editor and its durable draft", async ({ page }) => {
	await seed(page);
	await page.evaluate(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (...args) { if (this.name === "notes") throw new DOMException("Synthetic quota failure", "QuotaExceededError"); return put.apply(this, args); };
	});
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await expect(page.locator("#editor-body .ProseMirror")).toBeFocused();
	await page.keyboard.insertText("Keep this draft after a quota failure");
	await page.locator("#editor-save").click();
	await expect(page.locator("#toast")).toContainText("Could not save");
	await expect(page.locator("#editor-body .ProseMirror")).toContainText("Keep this draft");
	await expect.poll(async () => (await stored(page, "settings", "draft"))?.value?.body).toContain("Keep this draft");
});

test("two stale editors preserve independent changes", async ({ page, context }) => {
	await seed(page, [example("two-tabs")]);
	const other = await context.newPage();
	await editor(page, "two-tabs"); await editor(other, "two-tabs");
	await page.locator("#editor-body .ProseMirror").fill("Body changed in tab A");
	await page.locator("#editor-save").click();
	await expect.poll(async () => (await stored(page, "notes", "two-tabs"))?.body).toBe("Body changed in tab A");
	// Saving goes back to the card's page, showing what was written.
	await expect(page.locator("#reader-body")).toContainText("Body changed in tab A");
	await other.locator("#editor-title").fill("Title changed in tab B");
	await other.locator("#editor-save").click();
	await expect.poll(async () => (await stored(other, "notes", "two-tabs"))?.title).toBe("Title changed in tab B");
	expect((await stored(other, "notes", "two-tabs")).body).toBe("Body changed in tab A");
	await other.close();
});

test("nested modal contains focus and Escape returns to its opener", async ({ page }, info) => {
	// A card with a note on it still asks what happens to the note.
	await seed(page, [example("focus"), { ...example("focus-note"), parentId: "focus", childOrder: 1 }]);
	await page.goto("http://localhost:8081/#/note/focus");
	await showNotes(page, info);
	await page.getByRole("tab", { name: "Details" }).click();
	await page.locator("#reader-more").click();
	await page.getByRole("menuitem", { name: "Delete" }).click();
	await expect(page.locator("#sheet")).toBeVisible();
	for (let i = 0; i < 8; i++) { await page.keyboard.press("Tab"); expect(await page.evaluate(() => !!document.activeElement.closest("#sheet"))).toBe(true); }
	await page.keyboard.press("Escape");
	await expect(page.locator("#sheet")).toBeHidden();
	expect(await page.evaluate(() => document.activeElement.id)).toBe("reader-more");
});

// Forgiveness (docs/wiki/design-laws.md): a delete happens at once, and Undo brings the card back.
test("deleting a card offers Undo, and Undo puts kept notes back on it", async ({ page }, info) => {
	await seed(page, [example("lone"), { ...example("holder"), title: "Holder" }, { ...example("held"), title: "Held", parentId: "holder", childOrder: 1 }]);
	const remove = async (id) => {
		await page.goto(`http://localhost:8081/#/note/${id}`);
		await showNotes(page, info);
		await page.getByRole("tab", { name: "Details" }).click();
		await page.locator("#reader-more").click();
		await page.getByRole("menuitem", { name: "Delete" }).click();
	};
	await remove("lone");
	await expect(page.locator("#toast")).toContainText("Moved to Trash");
	await expect(page.locator("#sheet")).toBeHidden();
	await expect.poll(() => stored(page, "notes", "lone")).toBeNull();
	expect(await axe(page), "the Undo toast").toEqual([]);
	await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
	await expect(page.locator("#toast")).toHaveText("Your card is back");
	await expect.poll(async () => (await stored(page, "notes", "lone"))?.body).toBe("Original body");
	await remove("holder");
	await page.locator("#sheet").getByRole("button", { name: "Keep 1 note as cards" }).click();
	await expect.poll(async () => (await stored(page, "notes", "held"))?.parentId ?? null).toBeNull();
	await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
	await expect.poll(async () => (await stored(page, "notes", "held"))?.parentId).toBe("holder");
	expect(await stored(page, "notes", "holder")).not.toBeNull();
});

// Hick's law: few rows first, the rest under More.
test("a card's menu is short, and More holds the rest", async ({ page }, info) => {
	await seed(page, [example("menu")]);
	await cards(page);
	const card = page.locator("#thread-inner .card").first();
	await expect(card).toBeVisible();
	if (info.project.name === "phone") {
		// A narrow window with a mouse is no phone: a finger there lifts the card (a phone's sheet: menu-sheet.spec.js).
		await card.dispatchEvent("pointerdown", { pointerType: "touch", button: 0, bubbles: true });
		const menu = page.locator("#lift-menu");
		await expect(menu.getByRole("menuitem")).toHaveText(["Edit", "Pin to Home", "Add to Index", "Share", "More", "Delete"]);
		await menu.getByRole("menuitem", { name: "More" }).click();
		await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeVisible();
		await menu.getByRole("menuitem", { name: "Download" }).click();
	} else {
		await card.click({ button: "right" });
		await expect(page.locator(".pop").getByRole("menuitem")).toHaveText([/Open in/, /Edit/, /Pin to Home/, /Add to Index/, /Share/, /More/, /Delete/]);
		await page.locator(".pop [data-id=more]").click();
		await expect(page.locator(".pop--sub [data-id=rename]")).toBeVisible();
		expect(await axe(page), "the More menu").toEqual([]);
		await page.keyboard.press("Escape");
		// A letter still works from the first list, for a row inside More.
		await page.keyboard.press("w");
	}
	await expect(page.locator("#sheet")).toBeVisible();
});

// The generation effect: a saved link asks why, and the answer is a card on it.
test("a saved link asks why, and leaving it alone skips it", async ({ page }) => {
	await seed(page);
	await (await quickNote(page)).fill("https://example.com/a-page");
	await page.getByRole("button", { name: "Save Quick Note" }).click();
	await expect(page.locator("#toast")).toContainText("Why this one?");
	await page.locator("#toast").getByRole("button", { name: "Say why" }).click();
	await expect(page.locator("#sheet-title")).toHaveText("Why did you save this?");
	expect(await axe(page), "the why sheet").toEqual([]);
	await page.getByRole("textbox", { name: "Why did you save this?" }).fill("For the trip");
	await page.locator("#sheet").getByRole("button", { name: "Save", exact: true }).click();
	const all = () => page.evaluate(() => new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => { r.result.close(); done(q.result); }; }; }));
	await expect.poll(async () => (await all()).length).toBe(2);
	const [why, link] = (await all()).sort((a) => (a.parentId ? -1 : 1));
	expect(why).toMatchObject({ title: "Why I saved this", body: "For the trip", parentId: link.id });
	// Words that aren't a link are only saved.
	await (await quickNote(page)).fill("Just a thought");
	await page.getByRole("button", { name: "Save Quick Note" }).click();
	await expect(page.locator("#toast")).toHaveText("Saved to Cards");
});

test("share fallback runs under production CSP and saves with consent", async ({ page }) => {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(() => { const form = document.createElement("form"); form.method = "POST"; form.action = "/share-target"; const input = document.createElement("input"); input.name = "text"; input.value = "Shared safely under CSP"; form.append(input); document.body.append(form); form.submit(); });
	await expect(page.locator("#sheet-title")).toHaveText("Save what was shared?");
	await page.locator("#sheet").getByRole("button", { name: "Save", exact: true }).click();
	await expect.poll(async () => (await stored(page, "settings", "sharedDraft"))?.value ?? null).toBeNull();
	await cards(page);
	await page.locator("#search").fill("Shared safely");
	await expect(page.locator("#thread-inner .card")).toHaveCount(1);
});

test("a recovery archive restores attachment bytes in a fresh profile", async ({ page, browser }, info) => {
	const note = { ...example("archive"), attachments: [{ id: "file1", name: "sample.txt", type: "text/plain", size: 7, kind: "file" }] };
	await seed(page, [note], true); await page.goto("http://localhost:8081/#/data");
	const downloadEvent = page.waitForEvent("download"); await page.locator("#row-download").click();
	const download = await downloadEvent, file = info.outputPath("recovery.zip"); await download.saveAs(file);
	const fresh = await browser.newContext({ viewport: page.viewportSize() }); const restored = await fresh.newPage();
	await seed(restored); await restored.goto("http://localhost:8081/#/data");
	await restored.locator("#import-file").setInputFiles(file);
	await expect.poll(async () => (await stored(restored, "notes", "archive"))?.body).toBe("Original body");
	const bytes = await restored.evaluate(() => new Promise((resolve) => { const request = indexedDB.open("sincerely-yours"); request.onsuccess = () => { const row = request.result.transaction("files").objectStore("files").get("file1"); row.onsuccess = async () => { resolve(await new Blob([row.result.bytes]).text()); request.result.close(); }; }; }));
	expect(bytes).toBe("payload"); await fresh.close();
});

test("large collections mount nearby cards and all notes remain searchable", async ({ page }) => {
	const notes = Array.from({ length: 1000 }, (_, i) => example(`large-${i}`, `Unique searchable phrase needle${i}`));
	await seed(page, notes);
	await cards(page);
	await expect(page.locator("#thread-inner .card").first()).toBeAttached();
	expect(await page.locator("#thread-inner .card").count()).toBeLessThan(200);
	for (const fraction of [1, 0.5, 0, 1]) {
		await page.evaluate((fraction) => { const scroller = document.getElementById("thread"); scroller.scrollTop = fraction * scroller.scrollHeight; }, fraction);
		await expect.poll(async () => page.locator("#thread-inner .card").count()).toBeLessThan(200);
	}
	await expect(page.locator('#thread-inner .card[data-id="large-999"]')).toBeAttached();
	await page.locator("#search").fill("needle999");
	await expect(page.locator("#thread-inner .card")).toHaveCount(1);
	await expect(page.locator("#thread-inner .card")).toContainText("needle999");
});

test("failed inbound shares remain retryable after reload", async ({ page }) => {
	await seed(page);
	await page.evaluate(async () => {
		const request = indexedDB.open("sincerely-yours");
		await new Promise((resolve) => { request.onsuccess = () => { const transaction = request.result.transaction("settings", "readwrite"); transaction.objectStore("settings").put({ key: "sharedDraft", value: { at: Date.now(), title: "", text: "Retryable shared writing", files: [] } }); transaction.oncomplete = () => { request.result.close(); resolve(); }; }; });
	});
	await page.reload();
	await expect(page.locator("#sheet-title")).toHaveText("Save what was shared?");
	await page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...args) { if (this.name === "notes") throw new DOMException("Synthetic failure", "QuotaExceededError"); return put.apply(this, args); }; });
	await page.locator("#sheet").getByRole("button", { name: "Save", exact: true }).click();
	await expect(page.locator("#toast")).toContainText("Could not save what was shared");
	expect((await stored(page, "settings", "sharedDraft")).value.text).toBe("Retryable shared writing");
	await page.reload(); await expect(page.locator("#sheet-title")).toHaveText("Save what was shared?");
	await page.keyboard.press("Escape");
	expect((await stored(page, "settings", "sharedDraft")).value.text).toBe("Retryable shared writing");
});

// A pinch is stopped, at Kyle's ask (docs/wiki/styles.md); Ctrl with the wheel or + is not.
test("browser magnification with Ctrl is permitted", async ({ page }) => {
	await seed(page);
	expect(await page.evaluate(() => document.querySelector('meta[name="viewport"]').content)).not.toMatch(/user-scalable=no|maximum-scale=1/);
	expect(await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", ctrlKey: true })); const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true }); document.body.dispatchEvent(event); return event.defaultPrevented; })).toBe(false);
});

// The phone's drawer does slide (side-drawer.spec.js); nothing else may.
test("pages and switches do not slide horizontally", async ({ page }) => {
	await seed(page);
	await page.goto("http://localhost:8081/#/display");
	const display = page.locator('[data-page="display"]');
	await expect(display).toBeVisible();
	await expect(display).toHaveCSS("translate", "none");
	const knob = display.locator(".toggle__knob").first();
	await expect(knob).toHaveCSS("transition-property", "all");
	await expect(knob).toHaveCSS("transition-duration", "0s");
});

test("on a phone the folded notes drawer is out of sight until the info button opens it", async ({ page }, info) => {
	test.skip(info.project.name !== "phone", "the drawer folds only on a narrow screen");
	await seed(page, [example("drawer", "Words to read. ".repeat(200))]);
	await page.goto("http://localhost:8081/#/note/drawer");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	const notes = page.locator("#reader-notes");
	await expect(notes).not.toHaveClass(/reader__notes--open/);
	// Folded, none of it shows or can be reached: no Details, Note and Comment tabs at the foot.
	expect(await notes.evaluate((el) => el.inert)).toBe(true);
	await expect(page.locator("#tab-comments")).toBeHidden();
	const info_ = page.getByRole("button", { name: "Show details" });
	await info_.click();
	await expect(notes).toHaveClass(/reader__notes--open/);
	await expect(page.getByRole("tabpanel", { name: "Details" })).toBeVisible();
	await page.locator("#tab-comments").click();
	await expect(page.getByRole("tabpanel", { name: "Comment" })).toBeVisible();
	// The X folds it away again, never tucking the computer's panel away with it.
	await page.locator("#reader-notes-close").click();
	await expect(notes).not.toHaveClass(/reader__notes--open/);
	await expect(page.locator("#reader")).not.toHaveClass(/reader--no-notes/);
	await info_.click();
	await expect(page.getByRole("tabpanel", { name: "Details" })).toBeVisible();
	await info_.click();
	await expect(notes).not.toHaveClass(/reader__notes--open/);
});

test("comments save and open web links and wikilinks", async ({ page }, info) => {
	const note = example("comment-links");
	const comment = { id: "existing-comment", quote: note.body, text: "An existing plain comment.", createdAt: note.createdAt };
	await seed(page, [{ ...note, comments: [comment] }, { ...example("other-card"), title: "Other Card" }]);
	await page.goto("http://localhost:8081/#/note/comment-links");
	await showNotes(page, info);
	await expect(page.getByRole("tab", { name: /Comment/ })).toBeVisible();
	await page.getByRole("tab", { name: /Comment/ }).click();
	const row = page.locator('[data-comment="existing-comment"].comment');
	const input = row.getByRole("textbox");
	await expect(input).toHaveValue(comment.text);
	const text = "See [the guide](https://example.com/guide), https://example.org, and [[Other Card]].\n<b>Literal text</b>";
	await input.fill(text);
	await input.press("Tab");
	await expect(row.getByRole("link", { name: "the guide" })).toHaveAttribute("href", "https://example.com/guide");
	await expect(row.getByRole("link", { name: "https://example.org" })).toBeVisible();
	await expect(row.getByText("<b>Literal text</b>", { exact: false })).toBeVisible();
	await expect(row.locator("b")).toHaveCount(0);
	await row.getByRole("link", { name: "the guide" }).click();
	await expect(page.locator("#sheet-title")).toHaveText("Stepping out!");
	await page.locator("#sheet").getByRole("button", { name: "Cancel" }).click();
	await row.getByRole("button", { name: "Edit comment" }).click();
	await expect(input).toHaveValue(text);
	await input.fill(`${text}\nEdited.`);
	await input.press("Tab");
	await row.getByRole("link", { name: "Linked note: Other Card" }).click();
	await expect(page.locator("#reader-title")).toHaveText("Other Card");
	await expect.poll(async () => (await stored(page, "notes", note.id))?.comments[0].text).toBe(`${text}\nEdited.`);
});

test("a pinned box from before is a pinned Index: it opens from Home and has sidebar options", async ({ page }, info) => {
	const date = "2026-01-01T00:00:00.000Z";
	const box = { id: "project-box", name: "Project box", cards: [], pinnedAt: date, createdAt: date, updatedAt: date };
	await seed(page, [], false, [box]);
	const pins = page.getByRole("main").getByRole("region", { name: "Pinned" });
	const pin = pins.getByRole("button", { name: /Project box/ });
	await pin.click();
	// The Shelf lives in the Index now: a pinned box opens the Index it became.
	await expect(page.locator("#index-title")).toHaveText("Project box");
	await page.goto("http://localhost:8081/");
	if (info.project.name === "phone") await page.locator(".door__menu").click();
	await page.locator("#side-pins").getByRole("button", { name: /Project box/ }).last().click();
	await page.getByRole("menuitem", { name: "Rename" }).click();
	await page.getByRole("textbox", { name: "Index name" }).fill("Renamed project");
	await page.locator("#sheet").getByRole("button", { name: "Rename", exact: true }).click();
	await expect(pins.getByRole("button", { name: /Renamed project/ })).toBeVisible();
});

test("the sidebar resumes a saved draft with its plus button", async ({ page }, info) => {
	await seed(page);
	const openSidebar = async () => {
		if (info.project.name === "phone") await page.locator(".door__menu").click();
	};
	await openSidebar();
	await page.getByRole("button", { name: "New Card", exact: true }).click();
	await expect(page.locator(".pm-dock #editor-attach")).toBeVisible();
	await page.locator("#editor-body .ProseMirror").fill("Work in progress");
	await page.locator("#editor-close").click();
	await expect.poll(async () => (await stored(page, "settings", "draft"))?.value?.body).toContain("Work in progress");
	await page.reload();
	await openSidebar();
	const resume = page.getByRole("button", { name: "Continue", exact: true });
	await expect(resume).toHaveClass(/side__item--draft/);
	await expect(resume.locator("use")).toHaveAttribute("href", "#i-plus");
	await resume.click();
	await expect(page.locator("#editor-body .ProseMirror")).toContainText("Work in progress");
	await page.locator("#editor-save").click();
	await expect(page.locator("#tab-notepad")).toHaveText("New Card");
});

test("the reader's details and bottom controls work together", async ({ page }) => {
	await seed(page, [example("details")]);
	await page.goto("http://localhost:8081/#/note/details");
	// On a phone the drawer is out of sight: the info button opens it.
	if (page.viewportSize().width < 900) await page.getByRole("button", { name: "Show details" }).click();
	else await page.getByRole("tab", { name: "Details" }).click();
	const details = page.getByRole("tabpanel", { name: "Details" });
	await expect(details.getByRole("heading", { name: "About this card" })).toBeVisible();
	await details.getByRole("button", { name: "Add tag" }).click();
	const tag = details.getByRole("combobox", { name: "New tag" });
	await tag.fill("project");
	await tag.press("Enter");
	await expect.poll(async () => (await stored(page, "notes", "details"))?.tags).toEqual(["project"]);
	await tag.press("Escape");
	// With room for the panel the quick buttons live in Details; on a phone they stay in the bottom bar.
	const wide = page.viewportSize().width >= 900;
	const quickRow = wide ? details : page.locator(".reader__quick");
	await expect(quickRow.getByRole("button", { name: /Same Space/ })).toHaveCount(1);
	// Same Space leads the quick buttons; the others sit after it, at the end.
	const space = await quickRow.getByRole("button", { name: /Same Space/ }).boundingBox();
	const edit = await quickRow.getByRole("button", { name: "Edit in Notepad" }).boundingBox();
	expect(space.x).toBeLessThan(edit.x);
	await expect(page.locator("#reader").getByRole("button", { name: "Details", exact: true })).toHaveCount(0);
	await expect(page.locator(".reader__bar")).toHaveCount(0);
	const quick = await page.locator(".reader__quick").boundingBox();
	const doc = await page.locator("#reader-doc").boundingBox();
	// On a phone the drawer is open here, and the quick buttons ride on its top edge.
	if (wide) expect(quick.y).toBeGreaterThanOrEqual(doc.y + doc.height - 1);
	else expect(quick.y + quick.height).toBeLessThanOrEqual((await page.locator("#reader-notes").boundingBox()).y + 1);
	const header = await page.locator(".reader__notes-head").boundingBox();
	const tab = await page.getByRole("tab", { name: "Details" }).boundingBox();
	expect(tab.y - header.y).toBeLessThanOrEqual(12);
	expect(await axe(page), "the Details tab").toEqual([]);
});

test("PDF card mock-ups keep dark ink on light paper when the theme changes", async ({ page }) => {
	const note = { ...example("pdf", ""), attachments: [{ id: "file1", name: "example.pdf", type: "application/pdf", kind: "file", size: 4096 }] };
	await page.emulateMedia({ colorScheme: "light" });
	await seed(page, [note]);
	await cards(page);
	const sheet = page.locator("#thread-inner .doc-card");
	for (const theme of ["light", "dark"]) {
		await page.emulateMedia({ colorScheme: theme });
		await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
		await expect(sheet).toBeVisible();
		await expect(sheet).toHaveCSS("background-color", "rgb(255, 253, 248)");
		await expect(sheet.locator(".doc-card__title")).toHaveText(note.title);
		await expect(sheet.locator(".doc-card__title")).toHaveCSS("color", "rgb(10, 19, 18)");
		await expect(sheet.locator(".doc-card__from")).toHaveCSS("color", "rgb(89, 103, 99)");
	}
});

test("local PDF pages reopen after reader resource cleanup", async ({ page }) => {
	const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
	pdf.addPage([500, 700]).drawText("Offline PDF regression", { x: 40, y: 600, font });
	pdf.addPage([500, 700]).drawText("Second page", { x: 40, y: 600, font });
	const note = { ...example("pdf", ""), attachments: [{ id: "file1", name: "example.pdf", type: "application/pdf", kind: "file" }] };
	await seed(page, [note], { name: "example.pdf", type: "application/pdf", bytes: [...await pdf.save()] });
	await page.goto("http://localhost:8081/#/note/pdf");
	await expect(page.locator(".pdf-page")).toHaveCount(2);
	await expect(page.locator(".textLayer").first()).toContainText("Offline PDF regression");
	await expect(page.locator("#reader").getByRole("button", { name: "Details", exact: true })).toHaveCount(0);
	await cards(page);
	await expect(page.locator("#reader-body")).toBeEmpty();
	await page.goto("http://localhost:8081/#/note/pdf");
	await expect(page.locator(".pdf-page")).toHaveCount(2);
	await expect(page.locator(".textLayer").first()).toContainText("Offline PDF regression");
});

test("core screens have no automated WCAG A/AA violations", async ({ page }) => {
	// Four screens, each scanned whole: slower than one flow on a two-core runner.
	test.setTimeout(90000);
	await seed(page, [example("accessible")]);
	for (const route of ["", "#/cards", "#/note/accessible", "#/data"]) {
		await page.goto(`http://localhost:8081/${route}`);
		await page.evaluate(() => document.fonts.ready);
		// The reader loads when a card first opens: wait for it to open before its fade is measured.
		if (route.startsWith("#/note/")) await page.locator("#reader.reader--open").waitFor();
		await page.waitForTimeout(50);
		await settle(page);
		const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
		expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, why: n.failureSummary })) }))).toEqual([]);
	}
});

test("installed shell opens saved notes and lazy Canvas while offline", async ({ page, context }) => {
	await seed(page, [example("offline", "Writing available without a connection")]);
	await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true })); });
	await context.setOffline(true);
	await page.reload(); await page.goto("http://localhost:8081/#/note/offline");
	await expect(page.locator("#reader-body")).toContainText("Writing available without a connection");
	await page.goto("http://localhost:8081/#/canvas");
	await expect(page.locator("#canvas")).toBeVisible();
	await expect(page.locator("#cv-svg")).toBeVisible();
	await page.locator('#cv-tools [data-tool="rectangle"]').click();
	const board = await page.locator("#cv-svg").boundingBox();
	await page.mouse.move(board.x + board.width * 0.35, board.y + board.height * 0.35);
	await page.mouse.down();
	await page.mouse.move(board.x + board.width * 0.6, board.y + board.height * 0.6, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => (await stored(page, "settings", "canvasScratch"))?.value?.doc?.pages[0]?.elements?.length || 0).toBe(1);
	await page.reload();
	await expect(page.locator("#cv-svg")).toBeVisible();
	const savedShape = (await stored(page, "settings", "canvasScratch")).value.doc.pages[0].elements[0];
	expect(savedShape.type).toBe("shape"); expect(savedShape.shape).toBe("rectangle");
});

// ADA: the views, pages and panels a person moves through, each checked by axe
// with the same WCAG A/AA rules as the core screens.
async function axe(page) {
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(50);
	await settle(page);
	const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, why: n.failureSummary })) }));
}

test("every view, page and panel has no automated WCAG A/AA violations", async ({ page }, info) => {
	// A dozen screens, each scanned whole by axe.
	test.setTimeout(120000);
	await seed(page, [{ ...example("pinned"), pinnedAt: "2026-01-02T00:00:00.000Z" }, example("plain")]);
	for (const route of ["#/index", "#/canvas", "#/settings", "#/display", "#/profile", "#/about", "#/legal", "#/privacy", "#/trash"]) {
		await page.goto(`http://localhost:8081/${route}`);
		expect(await axe(page), route).toEqual([]);
	}
	// Cards with a search under way.
	await page.goto("http://localhost:8081/#/cards");
	await page.locator("#search").fill("Original");
	await expect(page.locator("#thread-inner .card").first()).toBeVisible();
	expect(await axe(page), "a search").toEqual([]);
	// The editor, open.
	await page.goto("http://localhost:8081/");
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
	expect(await axe(page), "the editor").toEqual([]);
	// The side panel as a phone's drawer.
	if (info.project.name === "phone") {
		await page.goto("http://localhost:8081/");
		await page.locator(".door__menu").click();
		await expect(page.locator("#side")).toBeVisible();
		expect(await axe(page), "the drawer").toEqual([]);
	}
});

// COPPA: Google sign-in is the app's sign-up. It asks the birth month and year
// first; under 13 it stops, keeps only "under" (never the date), and stays stopped.
test("sign-in asks for age first and stops anyone under 13", async ({ page }) => {
	await seed(page);
	const leaving = []; page.on("request", (r) => { if (r.url().includes("accounts.google.com")) leaving.push(r.url()); });
	await page.goto("http://localhost:8081/#/profile");
	await page.locator("#profile-login").click();
	await expect(page.locator("#sheet-title")).toHaveText("Before you sign in");
	expect(await axe(page), "the age question").toEqual([]);
	await page.getByLabel("Birth month").selectOption("1");
	await page.getByLabel("Birth year").selectOption(String(new Date().getFullYear() - 8));
	await page.locator("#sheet").getByRole("button", { name: "Continue", exact: true }).click();
	await expect(page.locator("#sheet-title")).toHaveText("Sign-in isn't available");
	expect((await stored(page, "settings", "ageCheck"))?.value).toBe("under");
	await page.locator("#sheet").getByRole("button", { name: "OK", exact: true }).click();
	// Asked again on this device, it stays stopped without a second chance to answer.
	await page.locator("#profile-login").click();
	await expect(page.locator("#sheet-title")).toHaveText("Sign-in isn't available");
	expect(leaving).toEqual([]);
	expect(page.url()).toContain("localhost:8081");
});

// The side panel's cards (views/side-cards.js), their "…" menu, and panes side
// by side (models/tabs.js): a card split right reads in its own pane, a click on
// that pane brings it into focus, and Rename types in the row itself.
test("cards in the side panel open in panes and rename in place", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await seed(page, [example("one", "First card's words"), { ...example("two", "Second card's words"), title: "Second" }]);
	await page.goto("http://localhost:8081/#/note/one");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	const row = page.locator('#side-cards [data-card-row="two"]');
	await row.hover();
	await row.locator("[data-card-more]").click();
	expect(await axe(page), "the card menu").toEqual([]);
	await page.locator(".pop [data-id=open-in]").click();
	await page.locator(".pop--sub [data-id=split]").click();
	await expect(page.locator("#panes .pane")).toHaveCount(1);
	await expect(page.locator("#panes .pane")).toContainText("Second card's words");
	expect(await axe(page), "two panes").toEqual([]);
	// Drag the line between the panes: the one on the right grows, and stays so.
	const before = (await page.locator("#panes .pane").boundingBox()).width;
	const gap = await page.locator("#panes .pane-gap").boundingBox();
	await page.mouse.move(gap.x + gap.width / 2, 300);
	await page.mouse.down();
	await page.mouse.move(gap.x - 150, 300, { steps: 6 });
	await page.mouse.up();
	await expect.poll(async () => (await page.locator("#panes .pane").boundingBox()).width).toBeGreaterThan(before + 100);
	await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sy-tabs")).panes[1].w > JSON.parse(localStorage.getItem("sy-tabs")).panes[0].w)).toBe(true);
	await page.locator("#panes .pane").click({ position: { x: 30, y: 200 } });
	await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/note/two");
	await expect(page.locator("#panes .pane")).toContainText("First card's words");
	// Rename: R in the menu, then type in the row.
	await row.click({ button: "right" });
	await page.keyboard.press("r");
	await page.locator(".side__rename").fill("Renamed here");
	await page.keyboard.press("Enter");
	await expect.poll(async () => (await stored(page, "notes", "two"))?.title).toBe("Renamed here");
	// A tab's menu: Close this pane.
	await page.locator(".strip__pane").first().locator(".strip__tab").first().click({ button: "right" });
	await page.locator(".pop [data-id=pane]").click();
	await expect(page.locator(".strip__pane")).toHaveCount(1);
});

test("splitting a tab keeps Home in view and lines up the tab strips with the panes", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await seed(page, [{ ...example("pinned", "Words on the right"), title: "Pinned card", pinnedAt: "2026-01-02T00:00:00.000Z" }]);
	// A new card tab comes to the front. Return to Home before dragging it out.
	await page.locator("#side-pins").getByRole("button", { name: "Pinned card", exact: true }).click({ modifiers: ["Control"] });
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await page.locator("#strip").getByRole("button", { name: "Home", exact: true }).click();
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "true");
	// Give Home overflow at both widths and reserve space for overlaid window controls.
	await page.addStyleTag({ content: ".door__hero { min-height: 100%; } .strip__pane:last-child { padding-right: 232px; }" });
	const door = page.locator("#door");
	await expect.poll(() => door.evaluate((el) => {
		el.scrollTop = 120;
		return el.scrollTop;
	})).toBe(120);
	const tab = await page.locator("#strip").getByRole("button", { name: "Pinned card", exact: true }).boundingBox();
	await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2);
	await page.mouse.down();
	await page.mouse.move(1320, 250, { steps: 8 });
	await page.mouse.up();
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await expect(page.locator("#reader")).toContainText("Words on the right");
	await expect(door).toBeVisible();
	expect(await door.evaluate((el) => el.scrollTop)).toBe(120);
	expect((await door.boundingBox()).x).toBeLessThan((await page.locator("#reader").boundingBox()).x);

	const rightEdge = async () => {
		const row = await page.locator(".strip__pane").last().boundingBox();
		const reader = await page.locator("#reader").boundingBox();
		return Math.abs(row.x - reader.x);
	};
	await expect.poll(rightEdge).toBeLessThan(1);
	const gap = page.getByRole("separator", { name: "Resize panes" });
	const before = await gap.boundingBox();
	await page.mouse.move(before.x + before.width / 2, 260);
	await page.mouse.down();
	await page.mouse.move(before.x - 100, 260, { steps: 4 });
	await page.mouse.up();
	expect((await gap.boundingBox()).x).toBeLessThan(before.x);
	await expect.poll(rightEdge).toBeLessThan(1);
	await door.click({ position: { x: 24, y: 20 } });
	await expect(page.locator("#strip").getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false");
	await expect(page.locator("#reader")).toContainText("Words on the right");
	expect(await door.evaluate((el) => el.scrollTop)).toBe(120);
});

test("card tabs use the sidebar’s type icons and update after a type change", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "app tabs are available on a computer");
	await seed(page, [
		{ ...example("table-icon", "| Name | Value |\n| --- | --- |\n| A | 1 |"), title: "Table card" },
		{ ...example("list-icon", "- [ ] Milk\n- [x] Eggs"), title: "Checklist card" },
		{ ...example("note-icon", "Things to buy"), title: "Shopping card" },
	]);
	const strip = page.getByRole("navigation", { name: "Open tabs" });
	const sidebar = page.locator("#side-cards");
	const sidebarIcon = (id) => sidebar.locator(`[data-card-row="${id}"] svg.side__kind`);
	const tabIcon = (name) => strip.getByRole("button", { name, exact: true }).locator("svg").first();
	await expect(strip.getByRole("button", { name: "Home", exact: true }).locator("use")).toHaveAttribute("href", "#i-house");
	for (const [id, name] of [["table-icon", "Table card"], ["list-icon", "Checklist card"], ["note-icon", "Shopping card"]]) {
		await sidebar.getByRole("button", { name, exact: true }).click({ modifiers: ["Control"] });
		await expect(tabIcon(name)).toBeVisible();
		expect(await tabIcon(name).innerHTML()).toBe(await sidebarIcon(id).innerHTML());
	}
	const oldIcon = await tabIcon("Shopping card").innerHTML();
	await strip.getByRole("button", { name: "Shopping card", exact: true }).click({ button: "right" });
	await page.locator(".pop [data-id=pin]").click();
	const pinned = tabIcon("Pinned tab: Shopping card");
	await expect(pinned).toBeVisible();
	expect(await pinned.innerHTML()).toBe(oldIcon);

	await page.getByRole("button", { name: "Edit in Notepad" }).click();
	const editor = page.locator("#editor-body .ProseMirror");
	await editor.fill("");
	await page.keyboard.type("[ ] Milk");
	await expect(editor.locator(".task-item")).toHaveText("Milk");
	await page.locator("#editor-save").click();
	// The tab wears the Notepad's icon until the Notepad has closed.
	const listIcon = await sidebarIcon("list-icon").innerHTML();
	expect(listIcon).not.toBe(oldIcon);
	await expect.poll(() => pinned.innerHTML()).toBe(listIcon);
});

test("switching app tabs preserves unfinished card edits independently", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "app tabs are available on a computer");
	await seed(page, [{ ...example("first-edit"), title: "First card" }, { ...example("second-edit"), title: "Second card" }]);
	await page.goto("http://localhost:8081/#/note/first-edit");
	const tabs = page.locator("#strip");
	// Switching tabs autosaves an edit, so a tab takes its card's new title: found by how it starts.
	const first = tabs.getByRole("button", { name: /^First / });
	await expect(first).toBeVisible();
	await page.locator('#side-cards [data-card-row="second-edit"] .side__link').click({ modifiers: ["Control"] });
	const second = tabs.getByRole("button", { name: /^Second / });
	await first.click();
	const edit = page.getByRole("button", { name: "Edit in Notepad" });
	const body = page.locator("#editor-body .ProseMirror");
	await edit.click();
	await page.locator("#editor-title").fill("First edited title");
	await body.fill("Unsaved first edit");
	await second.click();
	await expect(page.locator("#reader-title")).toHaveText("Second card");
	await edit.click();
	await body.fill("Unsaved second edit");
	await first.click();
	await expect(page.locator("#editor-title")).toHaveValue("First edited title");
	await expect(body).toHaveText("Unsaved first edit");
	await page.locator("#editor-save").click();
	await expect(page.locator("#reader-title")).toHaveText("First edited title");
	await second.click();
	await expect(body).toHaveText("Unsaved second edit");
});

async function splitNotes(page) {
	await seed(page, [
		{ ...example("left-note", "Left reader paragraph.\n\n".repeat(75)), title: "Left note" },
		{ ...example("right-note", "Right Notepad paragraph.\n\n".repeat(75)), title: "Right note" },
	]);
	await page.goto("/__test/blank");
	await page.evaluate(() => localStorage.setItem("sy-tabs", JSON.stringify({
		focus: "right",
		panes: [
			{ id: "left", active: "left-tab", w: 2, list: [{ id: "left-tab", path: "note/left-note" }] },
			{ id: "right", active: "right-tab", w: 3, list: [{ id: "right-tab", path: "note/right-note" }] },
		],
	})));
	await page.goto("/#/note/right-note");
	await expect(page.locator("#reader-title")).toHaveText("Right note");
}

test("reader and Notepad stay mounted in their split panes when focus changes", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await splitNotes(page);
	const strip = page.getByRole("navigation", { name: "Open tabs" });
	const left = strip.getByRole("button", { name: "Left note", exact: true });
	const right = strip.getByRole("button", { name: "Right note", exact: true });
	const divider = page.getByRole("separator", { name: "Resize panes" });
	const gap = await divider.boundingBox();
	await page.getByRole("button", { name: "Edit in Notepad" }).click();
	const editor = page.locator("#editor");
	const editorBody = page.locator("#editor-body");
	const title = page.locator("#editor-title");
	await title.fill("Unsaved right title");
	await expect(editorBody.locator(".ProseMirror")).toBeVisible();
	const editX = (await editor.boundingBox()).x;
	await editorBody.evaluate((el) => { el.scrollTop = 220; });
	await left.click();
	await expect(left).toHaveAttribute("aria-current", "page");
	await expect(page.locator("#reader-title")).toHaveText("Left note");
	await expect(editor).toHaveClass(/editor--open/);
	await expect(title).toHaveValue("Unsaved right title");
	expect((await editor.boundingBox()).x).toBe(editX);
	expect(await editorBody.evaluate((el) => el.scrollTop)).toBe(220);
	const doc = page.locator("#reader-doc");
	await doc.evaluate((el) => { el.scrollTop = 340; });
	const readerX = (await page.locator("#reader").boundingBox()).x;

	await title.click();
	await expect(title).toBeFocused();
	await expect(right).toHaveAttribute("aria-current", "page");
	await expect(page.locator("#reader-title")).toHaveText("Left note");
	expect((await page.locator("#reader").boundingBox()).x).toBe(readerX);
	expect(await doc.evaluate((el) => el.scrollTop)).toBe(340);
	expect(await divider.boundingBox()).toEqual(gap);

	await page.goBack();
	await expect(left).toHaveAttribute("aria-current", "page");
	await page.goForward();
	await expect(right).toHaveAttribute("aria-current", "page");
	await left.click();
	await expect(left).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(editor).toHaveClass(/editor--open/);
	await right.click();
	await expect(title).toHaveValue("Unsaved right title");
	expect(await divider.boundingBox()).toEqual(gap);
});

test("a reading tab restores its scroll position when refocused", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await splitNotes(page);
	const doc = page.locator("#reader-doc");
	await doc.evaluate((el) => { el.scrollTop = 350; });
	const strip = page.getByRole("navigation", { name: "Open tabs" });
	await strip.getByRole("button", { name: "Left note", exact: true }).click();
	await expect(page.locator("#reader-title")).toHaveText("Left note");
	await strip.getByRole("button", { name: "Right note", exact: true }).click();
	await expect(page.locator("#reader-title")).toHaveText("Right note");
	expect(await doc.evaluate((el) => el.scrollTop)).toBe(350);
});

test("two split edits stay with their own tabs", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	await splitNotes(page);
	const strip = page.getByRole("navigation", { name: "Open tabs" });
	const edit = page.getByRole("button", { name: "Edit in Notepad" });
	const title = page.locator("#editor-title");
	await edit.click();
	await title.fill("Right unsaved");
	await strip.getByRole("button", { name: "Left note", exact: true }).click();
	await edit.click();
	await title.fill("Left unsaved");
	const otherEditor = page.locator("#panes .pane-editor-preview");
	await expect(otherEditor.locator(".editor__title")).toHaveValue("Right unsaved");
	// Leaving it autosaved the edit, so its tab now has the new title.
	await strip.getByRole("button", { name: /^Right / }).click();
	await expect(title).toHaveValue("Right unsaved");
	await expect(otherEditor.locator(".editor__title")).toHaveValue("Left unsaved");
});

test("the split divider stays visible and the workspace stays beside the Notepad", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "panes are a computer's");
	const box = { id: "reading", name: "Reading box", cards: ["in-box"], createdAt: "2026-01-01T00:00:00.000Z" };
	await seed(page, [example("note", "Edit on the right"), example("in-box", "Box contents on the left")], false, [box]);
	for (const path of ["home", "index"]) {
		await page.goto("/__test/blank");
		await page.evaluate((left) => localStorage.setItem("sy-tabs", JSON.stringify({
			focus: "right",
			panes: [
				{ id: "left", active: "workspace", w: 1, list: [{ id: "workspace", path: left }] },
				{ id: "right", active: "note", w: 1, list: [{ id: "note", path: "note/note" }] },
			],
		})), path);
		await page.goto("/#/note/note");
		await page.getByRole("button", { name: "Edit in Notepad" }).click();
		const notepad = page.locator("#editor-body .ProseMirror");
		await expect(notepad).toHaveText("Edit on the right");
		const workspace = page.locator(path === "home" ? "#door" : '[data-page="index"]');
		await expect(workspace).toBeVisible();
		const gap = page.getByRole("separator", { name: "Resize panes" });
		// At rest the seam is the panes' own 1px line (the Notepad's edge here);
		// pointed at, the handle's 2px line shows where to drag.
		expect(await page.locator("#editor").evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
		await gap.hover();
		await expect.poll(() => gap.evaluate((el) => getComputedStyle(el, "::after").backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
		await page.mouse.move(0, 0);
		const boundary = await gap.boundingBox();
		const editorBox = await page.locator("#editor").boundingBox();
		expect(Math.abs(editorBox.x - boundary.x - boundary.width / 2)).toBeLessThan(1);
		expect((await workspace.boundingBox()).x).toBeLessThan(editorBox.x);
		await notepad.click();
		await expect(page.locator("#editor")).toHaveClass(/editor--open/);
	}
	await page.locator("#strip").getByRole("button", { name: "Index", exact: true }).click();
	await expect(page.locator('[data-page="index"]')).toBeVisible();
});

test("merged table cells sit in the reader where they sit in the editor", async ({ page }) => {
	const rows = "| Animal | Main | Questions |  |\n| --- | --- | --- | --- |\n|  |  | **Kids** | **Parents** |\n| Bird | One | Two | Three |\n| Deer | Four | Five |  |\n|  | Six |  |  |";
	const merges = ".merge-0-0-2-1 .merge-0-1-2-1 .merge-0-2-1-2 .merge-3-0-2-1 .merge-3-2-2-2";
	const smart = encodeSmart({ cols: [{ type: "text" }, { type: "text" }, { type: "text" }, { type: "text" }] });
	await seed(page, [example("merged", `${rows}\n\n{: ${merges}}`), example("merged-pinned", `${rows}\n\n{: .pin-row ${merges}}`), example("merged-smart", `${rows}\n\n{: ${merges} smart=${smart}}`)]);
	// The grid lines each cell starts and ends on, found from where it is drawn.
	const places = (table) => table.evaluate((el) => {
		const cells = [...el.querySelectorAll("th, td")].filter((cell) => cell.textContent.trim());
		const boxes = cells.map((cell) => cell.getBoundingClientRect());
		const lines = (side, size) => boxes.flatMap((b) => [b[side], b[side] + b[size]]).sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > 3);
		const xs = lines("left", "width"), ys = lines("top", "height");
		const at = (all, v) => all.findIndex((line) => Math.abs(line - v) <= 3);
		return cells.map((cell, i) => [cell.textContent.trim(), at(ys, boxes[i].top), at(xs, boxes[i].left), at(ys, boxes[i].bottom), at(xs, boxes[i].right)].join(" "));
	});
	const want = ["Animal 0 0 2 1", "Main 0 1 2 2", "Questions 0 2 1 4", "Kids 1 2 2 3", "Parents 1 3 2 4", "Bird 2 0 3 1", "One 2 1 3 2", "Two 2 2 3 3", "Three 2 3 3 4", "Deer 3 0 5 1", "Four 3 1 4 2", "Five 3 2 5 4", "Six 4 1 5 2"];
	for (const id of ["merged", "merged-pinned", "merged-smart"]) {
		await page.goto(`/#/note/${id}`);
		const table = page.locator("#reader-body table");
		await expect(table).toContainText("Six");
		await expect.poll(() => places(table)).toEqual(want);
	}
	await editor(page, "merged");
	expect(await places(page.locator("#editor-body .ProseMirror table"))).toEqual(want);
});

test("plain and smart table cells keep typed lists and pasted Markdown in the reader and Cards", async ({ page }) => {
	const rows = "| Detail | Source |\n| --- | --- |\n| **Start** | [Original link](https://example.com/original) |\n| Another row | https://example.com/bare |";
	const smart = encodeSmart({ cols: [{ type: "text" }, { type: "url" }] });
	await seed(page, [example("plain-table", rows), example("smart-table", `${rows}\n\n{: smart=${smart}}`)]);
	for (const id of ["plain-table", "smart-table"]) {
		await page.goto(`/#/note/${id}`);
		const reader = page.locator("#reader-body");
		await expect(reader.locator('td a[href="https://example.com/original"]')).toHaveText("Original link");
		if (id === "smart-table") await expect(reader.locator('td a.sm-link[href="https://example.com/bare"]')).toBeVisible();
		await page.getByRole("button", { name: "Edit in Notepad" }).click();
		const text = page.locator("#editor-body .ProseMirror td").first();
		await expect(text.locator("strong")).toHaveText("Start");
		await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "true");
		// Focus and cursor apart, as a tap does: just after a focus the editor puts its own
		// cursor back over one it hasn't heard of. Bold lights once it is in "Start".
		await text.click();
		await text.locator("strong").evaluate((word) => getSelection().collapse(word.firstChild, word.textContent.length));
		await expect(page.locator(".pm-dock").getByRole("button", { name: /^Bold/ })).toHaveClass(/is-active/);
		await page.keyboard.press("Enter");
		if (id === "smart-table") {
			await page.keyboard.type("/bullet");
			await expect(page.locator(".pm-slash__item").first()).toBeVisible();
			await page.keyboard.press("Enter");
		} else await page.keyboard.type("- ");
		await page.keyboard.type("First item");
		await expect(text.locator("ul li")).toHaveText("First item");
		await page.keyboard.press("Enter");
		await text.evaluate((cell) => {
			const data = new DataTransfer();
			data.setData("text/plain", "**Pasted** [link](https://example.com/pasted)");
			cell.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
		});
		await expect(text.locator("li strong")).toHaveText("Pasted");
		await page.locator("#editor-save").click();
		await expect(reader.locator("td li")).toHaveText(["First item", "Pasted link"]);
		await page.reload();
		await expect(reader.locator("td li a")).toHaveAttribute("href", "https://example.com/pasted");
		await cards(page);
		const preview = page.locator(`#thread .card[data-id="${id}"]`);
		await expect(preview.locator("td li strong")).toHaveText("Pasted");
		await expect(preview.locator("td li a")).toHaveAttribute("href", "https://example.com/pasted");
	}
});

test("reader checkboxes save smart cells and plain tasks, and Cards shows their states", async ({ page }) => {
	const smart = encodeSmart({ cols: [{ type: "text" }, { type: "checkbox", calc: "checked" }] });
	const table = `| Item | Done |\n| --- | --- |\n| Rent | \\[x\\] |\n| Food | \\[ \\] |\n| Supplies | \\[ \\] |\n\n{: smart=${smart}}`;
	const plain = "- [ ] Shopping\n\n  Another line\n\n1. [x] Ordered task";
	await seed(page, [example("smart", table), example("plain", plain)]);
	await cards(page);
	const smartCard = page.locator('#thread .card[data-id="smart"]');
	await expect(smartCard.locator(".sm-check")).toHaveCount(3);
	await expect(smartCard.locator(".sm-check").first()).toHaveAttribute("data-checked", "true");
	await expect(page.locator('#thread .card[data-id="plain"] li > input[type="checkbox"]')).toHaveCount(2);
	await smartCard.click();
	const reader = page.locator("#reader-body");
	const rent = reader.getByRole("checkbox", { name: "Done for Rent" });
	const food = reader.getByRole("checkbox", { name: "Done for Food" });
	const supplies = reader.getByRole("checkbox", { name: "Done for Supplies" });
	await expect(rent).toBeChecked();
	await rent.focus();
	await page.keyboard.press("Space");
	await expect(rent).toBeFocused();
	await food.check();
	await supplies.check();
	await expect(reader.locator(".sm-calc__value")).toHaveText("2");
	const expected = table.replace("Rent | \\[x\\]", "Rent | \\[ \\]").replace("Food | \\[ \\]", "Food | \\[x\\]").replace("Supplies | \\[ \\]", "Supplies | \\[x\\]");
	await expect.poll(async () => (await stored(page, "notes", "smart")).body).toBe(expected);
	await page.reload();
	await expect(rent).not.toBeChecked();
	await expect(food).toBeChecked();
	await cards(page);
	await expect(smartCard.locator(".sm-check").first()).toHaveAttribute("data-checked", "false");
	await page.locator('#thread .card[data-id="plain"]').click();
	await reader.getByRole("checkbox", { name: "Shopping" }).check();
	await reader.getByRole("checkbox", { name: "Ordered task" }).uncheck();
	await expect.poll(async () => (await stored(page, "notes", "plain")).body).toBe("- [x] Shopping\n\n  Another line\n\n1. [ ] Ordered task");
});

// A callout holds lists, checkboxes and pictures like the rest of a note: the
// "/" menu puts them inside it, and a tick on a box in it reaches that box.
test("lists, checkboxes and pictures stay inside a callout", async ({ page }) => {
	await seed(page);
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	await page.locator("#editor-title").fill("Callout lists");
	await page.locator("#editor-body .ProseMirror").click();
	const type = (s) => page.keyboard.type(s, { delay: 10 });
	const slash = async (word) => { await type(`/${word}`); await expect(page.locator(".pm-slash__item").first()).toBeVisible(); await page.keyboard.press("Enter"); };
	await type("> ");
	await expect(page.locator("#editor-body blockquote")).toHaveCount(1);
	await type("[!info|blue]");
	await expect(page.locator("#editor-body .callout")).toHaveAttribute("data-color", "blue");
	await type("Intro"); await page.keyboard.press("Enter");
	await slash("bullet"); await type("dot"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
	await slash("task"); await type("box one"); await page.keyboard.press("Enter"); await type("box two");
	// One callout holding it all (and the empty line kept after it); no list outside it.
	await expect(page.locator("#editor-body .ProseMirror > .callout")).toHaveCount(1);
	await expect(page.locator("#editor-body .ProseMirror > ul, #editor-body .ProseMirror > ol")).toHaveCount(0);
	await expect(page.locator("#editor-body .callout .task-item")).toHaveCount(2);
	await page.locator("#editor-save").click();
	await expect(page.locator("#editor")).not.toHaveClass(/editor--open/);
	const id = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => res(q.result[0].id); }; }));
	expect((await stored(page, "notes", id)).body).toContain("> - [ ] box two");
	await page.goto(`http://localhost:8081/#/note/${id}`);
	await page.locator("#reader-body .callout input[type=checkbox]").nth(1).click();
	await expect.poll(async () => (await stored(page, "notes", id)).body).toContain("> - [x] box two");
	expect((await stored(page, "notes", id)).body).toContain("> - [ ] box one");
});

test("a mouse drag over cells picks only that box; each handle has its own menu", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "A mouse drag; a finger holds and slides instead.");
	const table = "| Item | Cost | Day |\n| --- | --- | --- |\n| Rent | 330 | Mon |\n| Food | 677 | Tue |\n| Gas | 50 | Wed |";
	await seed(page, [example("drag-table", `Above\n\n${table}\n\nBelow`)]);
	await editor(page, "drag-table");
	const cells = page.locator("#editor-body .ProseMirror td");
	const picked = () => page.locator("#editor-body .selectedCell").allInnerTexts();
	const to = async (i, dx = 30) => { const b = await cells.nth(i).boundingBox(); return [b.x + dx, b.y + b.height / 2]; };
	await page.mouse.move(...await to(0));
	await page.mouse.down();
	await page.mouse.move(...await to(0, 34));
	await page.mouse.move(...await to(4), { steps: 8 });
	// Live, before the button is let go, and no words marked in the cells.
	await expect.poll(picked).toEqual(["Rent", "330", "Food", "677"]);
	await page.mouse.up();
	await page.waitForTimeout(100);
	expect(await picked()).toEqual(["Rent", "330", "Food", "677"]);

	const items = page.locator(".pm-table-menu__item:visible");
	const labels = async () => (await items.allInnerTexts()).map((x) => x.split("\n")[0]);
	await cells.nth(4).click();
	// The cell's handle sits on its right wall.
	const wall = await cells.nth(4).boundingBox();
	const grip = await page.getByRole("button", { name: "Cell options" }).boundingBox();
	expect(Math.abs(grip.x + grip.width / 2 - (wall.x + wall.width))).toBeLessThan(2);
	await page.getByRole("button", { name: "Cell options" }).click();
	expect(await labels()).toEqual(["Paste", "Insert", "Clear contents", "Color", "Align", "Convert to smart", "Delete row", "Delete table"]);
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Column options" }).click();
	expect(await labels()).toEqual(["Paste", "Insert", "Duplicate", "Color", "Sort", "Align", "More", "Convert to smart", "Delete column", "Delete table"]);
	// A switch inside More flips with both lists left open; the search box finds what More holds.
	await items.filter({ hasText: "More" }).click();
	const heads = items.filter({ hasText: /^\s*Header column/ });
	await heads.click();
	await expect(heads).toHaveAttribute("aria-checked", "true");
	await expect(page.locator("#editor-body .ProseMirror tbody th")).toHaveCount(6);
	await heads.click();
	await page.getByRole("searchbox", { name: "Search actions" }).fill("insert");
	expect(await labels()).toEqual(["Paste", "Insert left", "Insert right"]);
	await page.getByRole("searchbox", { name: "Search actions" }).fill("");
	await expect.poll(picked).toEqual(["Cost", "330", "677", "50"]);
	await items.filter({ hasText: "Delete column" }).click();
	await expect(page.locator("#editor-body .ProseMirror th")).toHaveCount(2);
});

test("a column is sized and fitted alone, and dragging the plus bar adds columns", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "With a mouse.");
	await seed(page, [example("size-table", "| Item | Cost |\n| --- | --- |\n| Rent | 330 |")]);
	await editor(page, "size-table");
	const cells = page.locator("#editor-body .ProseMirror td");
	const widths = async () => { const out = []; for (const c of await page.locator("#editor-body .ProseMirror th").all()) out.push(Math.round((await c.boundingBox()).width)); return out; };
	const start = await widths();
	let b = await cells.first().boundingBox();
	const line = [b.x + b.width - 1, b.y + b.height / 2];
	await page.mouse.move(line[0] - 40, line[1]);
	await page.mouse.move(...line, { steps: 3 });
	await expect(page.locator(".column-resize-handle").first()).toBeVisible();
	await page.mouse.down();
	await page.mouse.move(line[0] + 80, line[1], { steps: 5 });
	await page.mouse.up();
	await expect.poll(widths).toEqual([start[0] + 80, start[1]]);
	await page.mouse.dblclick(line[0] + 80, line[1]);
	await expect.poll(async () => (await widths())[0]).toBeLessThan(start[0]);
	expect((await widths())[1]).toBe(start[1]);
	b = await cells.last().boundingBox();
	await page.mouse.move(b.x + 20, b.y + 10);
	await page.mouse.move(b.x + b.width + 14, b.y + 10, { steps: 4 });
	await expect(page.getByRole("button", { name: "Add column" })).toBeVisible();
	await page.mouse.down();
	await page.mouse.move(b.x + b.width + 14 + 240, b.y + 10, { steps: 6 });
	await expect(page.locator(".pm-table-ghost:visible")).toHaveAttribute("data-label", "+2 columns");
	await page.mouse.up();
	await expect(page.locator("#editor-body .ProseMirror th")).toHaveCount(4);
});

test("smart cells paste whole in another table, and words with a table are cut together", async ({ page, context }, info) => {
	test.skip(info.project.name === "phone", "With a mouse and a keyboard.");
	await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://localhost:8081" });
	const smart = encodeSmart({ cols: [{ type: "text" }, { type: "number", format: "currency", currency: "USD" }, { type: "checkbox" }] });
	await seed(page, [example("paste-table", `Top line\n\n| Item | Cost | Paid |\n| --- | --- | --- |\n| **Rent** | 1200 | \\[x\\] |\n\n{: .cell-1-0-yellow smart=${smart}}\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nEnd line`)]);
	await editor(page, "paste-table");
	const tables = page.locator("#editor-body .ProseMirror table");
	const drag = async (from, to, x = 30) => {
		const [a, z] = [await from.boundingBox(), await to.boundingBox()];
		await page.mouse.move(a.x + x, a.y + 10);
		await page.mouse.down();
		await page.mouse.move(a.x + x + 4, a.y + 10);
		await page.mouse.move(z.x + 30, z.y + 10, { steps: 6 });
		await page.mouse.up();
		await page.waitForTimeout(150);
	};
	await drag(tables.first().locator("tbody td").first(), tables.first().locator("tbody td").nth(2));
	await page.keyboard.press("Control+c");
	await tables.nth(1).locator("td").first().click();
	await page.waitForTimeout(250);
	await page.keyboard.press("Control+v");
	const landed = tables.nth(1).locator("td");
	await expect(landed).toHaveText(["Rent", "$1,200.00", "Yes"]);
	await expect(landed.first().locator("strong")).toHaveText("Rent");
	await expect(landed.first()).toHaveAttribute("data-color", "yellow");

	await drag(page.locator("#editor-body .ProseMirror > p").first(), tables.first().locator("tbody td").nth(1), 40);
	await expect(page.locator("#editor-body .table-in-pick")).toHaveCount(1);
	await page.keyboard.press("Control+x");
	await expect(tables).toHaveCount(1);
	await page.locator("#editor-body .ProseMirror > p").last().click();
	await page.waitForTimeout(250);
	await page.keyboard.press("End");
	await page.keyboard.press("Control+v");
	await expect(tables).toHaveCount(2);
	await expect(tables.nth(1)).toHaveClass(/table--smart/);
});

test("About this card has no Length for a picture, and only the playing time for a video or music", async ({ page }, info) => {
	const link = (id, article) => ({ ...example(id, "Some words that came with it"), article: { url: `https://example.com/${id}`, source: "example.com", ...article } });
	await seed(page, [
		link("pic", { type: "image" }),
		link("vid", { type: "video", media: { provider: "Vimeo", duration: 95 } }),
		link("song", { type: "music", music: { service: "Deezer", artist: "Someone", tracks: [{ n: 1, title: "Song", duration: 225 }] } }),
		example("words", "Four words of text"), // and its title
	]);
	const rows = async (id) => {
		await page.goto(`http://localhost:8081/#/note/${id}`);
		await page.reload();
		await showNotes(page, info);
		await expect(page.locator("#reader-meta")).toContainText("Added");
		return page.locator("#reader-meta").innerText();
	};
	expect(await rows("pic")).not.toContain("Length");
	const video = await rows("vid");
	expect(video).toMatch(/Length\s+1:35/);
	expect(video).not.toMatch(/words|min read/);
	const song = await rows("song");
	expect(song).toContain("3:45");
	expect(song.match(/Length/g)).toHaveLength(1);
	expect(song).not.toMatch(/words|min read/);
	expect(await rows("words")).toContain("5 words");
});
