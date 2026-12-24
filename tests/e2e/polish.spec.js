// The color picker in the picture viewer, the Trash page's buttons and empty
// state, and how an Index lays out its cards and sections.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";

const SHOTS = process.env.SHOTS || "";
const DARK = process.env.DARK === "1";
const now = new Date().toISOString();
const card = (id, title, body = `${title}.`) => ({ id, title, body, tags: [], createdAt: now, updatedAt: now, dayKey: now.slice(0, 10) });
const isPhone = (page) => page.viewportSize().width < 900;

async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/${name}-${isPhone(page) ? "phone" : "computer"}${DARK ? "-dark" : ""}.png` });
}

async function axe(page, include) {
	await page.waitForTimeout(500);
	const { violations } = await new AxeBuilder({ page }).include(include).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	return violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => [n.target, n.failureSummary]) }));
}

async function seed(page, notes, settings = {}) {
	await page.goto("/__test/blank");
	await page.evaluate(async ({ notes, settings }) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			for (const [key, value] of Object.entries({ lastExportAt: new Date().toISOString(), ...settings })) transaction.objectStore("settings").put({ key, value });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	}, { notes, settings: { ...(DARK ? { theme: "dark" } : {}), ...settings } });
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("the color picker is the app's own, and picks by hand, by arrows and by mouse", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await page.goto("/__test/blank");
	const picture = await page.evaluate(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 600; canvas.height = 600;
		const ctx = canvas.getContext("2d");
		["#0e5e63", "#f2a541"].forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(0, i * 294, 600, 306); });
		return canvas.toDataURL("image/png");
	});
	await seed(page, [card("pic", "Picture", `![Two bands](${picture})`)]);
	await page.goto("/#/note/pic");
	await page.locator("#reader-body img").click();
	const viewer = page.getByRole("dialog", { name: "Image" });
	const dropper = viewer.getByRole("button", { name: "Pick a color from the picture" });
	const loupe = viewer.getByRole("group", { name: "Pick a color" });
	await page.waitForTimeout(400);
	await dropper.click();
	await expect(loupe.locator(".loupe__drop")).toBeVisible();
	await expect(loupe.locator(".loupe__hex")).toHaveText("#f2a541");
	await shot(page, "picker");
	expect(await axe(page, "#viewer")).toEqual([]);
	// The arrows move it a square at a time, over the line between the two colors.
	const up = async () => { for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowUp"); };
	await up();
	await expect(loupe.locator(".loupe__hex")).toHaveText("#0e5e63");
	for (let i = 0; i < 12; i++) await loupe.getByRole("button", { name: "Move down" }).dispatchEvent("click");
	await expect(loupe.locator(".loupe__hex")).toHaveText("#f2a541");
	// Escape puts only the picker away.
	await page.keyboard.press("Escape");
	await expect(loupe).toHaveCount(0);
	await expect(viewer).toBeVisible();
	await expect(dropper).toBeFocused();
	// The check picks and copies.
	await dropper.click();
	await expect(loupe.locator(".loupe__hex")).toHaveText("#f2a541");
	await up();
	await expect(loupe.getByRole("button", { name: "Pick this color" })).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(loupe).toHaveCount(0);
	await expect(page.locator("#viewer-picked")).toContainText("#0e5e63 copied");
	// A finger drags the loupe and leaves it there; the check picks.
	await dropper.click();
	await expect(loupe.locator(".loupe__drop")).toBeVisible();
	const photo = await page.locator("#viewer-img").boundingBox();
	const touch = await context.newCDPSession(page);
	const finger = (type, y) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: y ? [{ x: photo.x + 90, y }] : [] });
	await finger("touchStart", photo.y + photo.height - 30);
	await finger("touchMove", photo.y + 60);
	await finger("touchMove", photo.y + 30);
	await finger("touchEnd");
	await expect(loupe.locator(".loupe__hex")).toHaveText("#0e5e63");
	await expect(loupe).toHaveClass(/loupe--below/);
	await loupe.getByRole("button", { name: "Cancel" }).dispatchEvent("click");
	await expect(loupe).toHaveCount(0);
	// A mouse's click picks where it points, near the edge too.
	await dropper.click();
	await expect(loupe.locator(".loupe__drop")).toBeVisible();
	const box = await page.locator("#viewer-img").boundingBox();
	await page.mouse.move(box.x + 4, box.y + 4);
	await expect(loupe.locator(".loupe__hex")).toHaveText("#0e5e63");
	const drop = await loupe.locator(".loupe__drop").boundingBox();
	expect(drop.x).toBeGreaterThanOrEqual((await viewer.boundingBox()).x);
	await page.mouse.move(box.x + 40, box.y + box.height - 20);
	await page.mouse.down(); await page.mouse.up();
	await expect(loupe).toHaveCount(0);
	await expect(page.locator("#viewer-picked")).toContainText("#f2a541 copied");
	await expect(viewer).toBeVisible();
	// Closing the picture takes the picker with it.
	await dropper.click();
	await viewer.getByRole("button", { name: "Close image" }).click();
	await expect(page.locator(".loupe")).toHaveCount(0);
});

test("the Trash: whole buttons in a line, and a calm empty page", async ({ page }) => {
	await seed(page, [card("stay", "Stays")], { trash: [{ note: card("greece", "Greece"), trashedAt: now }], deleted: { greece: now } });
	await page.goto("/#/trash");
	const restore = page.getByRole("button", { name: "Restore all" });
	const empty = page.getByRole("button", { name: "Empty Trash" });
	await expect(restore).toBeVisible();
	// As with Developer settings on, when all three show.
	await page.evaluate(() => (document.querySelector("#trash-bring-back").hidden = false));
	// Both read at once: the page may still be sliding in.
	const [a, b] = await page.evaluate(() => ["#trash-restore-all", "#trash-empty"].map((id) => { const { y, width } = document.querySelector(id).getBoundingClientRect(); return { y, width }; }));
	expect(a.y).toBe(b.y);
	if (isPhone(page)) expect(Math.abs(a.width - b.width)).toBeLessThan(1);
	for (const button of [restore, empty, page.locator("#trash-bring-back")]) expect(await button.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
	await shot(page, "trash-one");
	expect(await axe(page, ".trash-page")).toEqual([]);
	await restore.click();
	await expect(page.getByRole("heading", { name: "The Trash is empty" })).toBeVisible();
	await expect(restore).toBeHidden();
	await page.locator("#toast").evaluate((el) => (el.hidden = true));
	await shot(page, "trash-empty");
	expect(await axe(page, ".trash-page")).toEqual([]);
});

test("an Index's own cards sit on the page; a section is the box, its line under its chevron", async ({ page }) => {
	const notes = ["Bills", "Bible Reading Schedule", "Capture for this Week", "Tables Expand", "Wishlist in SY", "Deep one"].map((t, i) => card(`card-${i}`, t));
	const entry = (kind, id) => ({ kind, id, addedAt: now, by: "me" });
	const index = (id, name, entries) => ({ id, name, entries, createdAt: now, updatedAt: now, approvedAt: now, sort: { by: "manual", dir: "asc" } });
	await seed(page, notes, { indexes: [
		index("top", "Kyle", [entry("index", "essentials"), entry("index", "shut"), entry("note", "card-3"), entry("note", "card-4")]),
		index("essentials", "Essentials", [entry("index", "inner"), entry("note", "card-0"), entry("note", "card-1"), entry("note", "card-2")]),
		index("inner", "Inner", [entry("note", "card-5")]),
		index("shut", "Congregation Matters", [entry("note", "card-0")]),
	] });
	await page.goto("/#/index/top");
	await page.locator(".index-tree__toggle", { hasText: "Essentials" }).click();
	await page.locator(".index-tree__toggle", { hasText: "Inner" }).click();
	await expect(page.locator(".index-tree__leaf")).toHaveCount(6);
	await expect(page.locator(".index-entries")).toHaveCSS("box-shadow", "none");
	// Each open branch: the line's middle is the chevron's middle, and no row covers it.
	const lines = await page.evaluate(() => [...document.querySelectorAll(".index-tree__group")].map((group) => {
		const chevron = group.parentElement.querySelector(".index-tree__chevron").getBoundingClientRect();
		const line = group.getBoundingClientRect().left + parseFloat(getComputedStyle(group, "::before").left) + 0.5;
		const row = Math.min(...[...group.children].map((li) => li.querySelector(".index-tree__card, .index-tree__toggle").getBoundingClientRect().left));
		return { off: Math.abs(chevron.left + chevron.width / 2 - line), clear: row - line };
	}));
	expect(lines).toHaveLength(2);
	for (const { off, clear } of lines) { expect(off).toBeLessThan(0.6); expect(clear).toBeGreaterThan(2); }
	await shot(page, "index");
	expect(await axe(page, ".index-detail")).toEqual([]);
	await page.getByRole("button", { name: "Masonry" }).click();
	// Every card, the ones in folded sections too, each once, on one wall with no sections.
	const wall = page.locator(".index-masonry");
	await expect(wall).toHaveCount(1);
	await expect(wall.locator(".tile")).toHaveCount(6);
	await expect(page.locator(".index-tree")).toHaveCount(0);
	const boxes = await wall.locator(".tile").evaluateAll((all) => all.map((t) => t.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })));
	for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
	await shot(page, "index-masonry");
	expect(await axe(page, ".index-detail")).toEqual([]);
	await wall.locator(".card").first().focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/#\/note\//);
});

test("rows to pick from reach both edges, and a tick moves nothing", async ({ page }) => {
	const entry = (kind, id) => ({ kind, id, addedAt: now, by: "me" });
	const index = (id, name, entries) => ({ id, name, entries, createdAt: now, updatedAt: now, approvedAt: now });
	const notes = Array.from({ length: 12 }, (_, i) => card(`card-${i}`, `Card ${i}`));
	await seed(page, notes, { indexes: [
		index("top", "Shibani Joshi LLC", [entry("note", "card-0")]),
		index("kyle", "Kyle Angelo Galendez", [entry("index", "sub"), ...notes.slice(0, 11).map((n) => entry("note", n.id))]),
		index("sub", "Sub", []),
		index("app", "App Wishlist", [entry("note", "card-1")]),
	] });
	await page.goto("/#/index/top");
	await page.locator(".index-add").click();
	await page.getByText("Put an Index inside…").click();
	const list = page.locator(".index-pick__list");
	await expect(list.locator(".row")).toHaveCount(2);
	await page.waitForTimeout(500);
	const edges = () => list.evaluate((ul) => [...ul.querySelectorAll(".row")].map((row) => {
		const r = row.getBoundingClientRect();
		const at = (cls) => row.querySelector(cls).getBoundingClientRect();
		return { start: at(".icon").left - r.left, gap: at(".row__label").left - at(".icon").right, sub: r.right - at(".index-pick__sub").right, end: r.right - at(".pick__check").right };
	}));
	const before = await edges();
	for (const e of before) { expect(e).toEqual(before[0]); expect(e.gap).toBeLessThan(16); expect(Math.abs(e.end - e.start)).toBeLessThan(1); }
	await shot(page, "put-inside");
	await list.locator(".row").first().click();
	await expect(list.locator('[aria-pressed="true"]')).toHaveCount(1);
	expect(await edges()).toEqual(before);
	await shot(page, "put-inside-picked");
	expect(await axe(page, ".index-pick")).toEqual([]);
});

test("back to the top shows its arrow in the page's ink", async ({ page }) => {
	await seed(page, Array.from({ length: 60 }, (_, i) => card(`n-${i}`, `Card ${i}`, "Some words to fill a card. ".repeat(12))));
	await page.goto("/#/cards");
	await expect(page.locator("#thread-inner .card").first()).toBeVisible();
	const top = page.locator("#to-top");
	await expect.poll(async () => { await page.mouse.move(600 % page.viewportSize().width, 500); await page.mouse.wheel(0, 1500); return top.isVisible(); }).toBe(true);
	const ink = await page.evaluate(() => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = "var(--ink)"; const c = getComputedStyle(probe).color; probe.remove(); return c; });
	await expect(top).toHaveCSS("color", ink);
	await shot(page, "to-top");
});
