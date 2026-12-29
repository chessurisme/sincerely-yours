// The Canvas's "Add a card" drawer: the cards as they look, in two columns, more
// as it is scrolled, found by ID, and put on the board by a tap, a key or a drag.
import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

const at = (i) => new Date(Date.UTC(2026, 0, 1, 9, i)).toISOString();
const WORDS = ["Buy milk and bread.", "A long walk by the river. The light was gold and nobody was in a hurry, not even the dogs. I want to remember how quiet it was.", "- [x] Call Mom\n- [ ] Water the plants\n- [ ] Read ten pages", "> We are what we repeatedly do.\n\nWill Durant"];
const SHOTS = process.env.SHOTS || "";
const COUNT = Number(process.env.CARDS || 60);

async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForTimeout(900);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
}

async function open(page) {
	await page.goto("/__test/blank");
	await page.evaluate(async ({ words, count, start }) => {
		const picture = (i) => {
			const c = Object.assign(document.createElement("canvas"), { width: 300, height: [200, 420, 300][i % 3] });
			const ctx = c.getContext("2d");
			const g = ctx.createLinearGradient(0, 0, 300, c.height);
			g.addColorStop(0, `hsl(${(i * 47) % 360} 60% 72%)`);
			g.addColorStop(1, `hsl(${(i * 47 + 60) % 360} 55% 45%)`);
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, 300, c.height);
			return `![](${c.toDataURL("image/png")})`;
		};
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (let i = 0; i < count; i++) {
				const when = new Date(Date.parse(start) + i * 60000).toISOString();
				transaction.objectStore("notes").put({ id: `${(0x10000000 + i * 0x12345).toString(16)}-0000-4000-8000-000000000000`, title: `Card number ${i + 1}`, body: i % 3 === 1 ? picture(i) : words[i % words.length], tags: [], createdAt: when, updatedAt: when, dayKey: when.slice(0, 10) });
			}
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		});
		database.close();
	}, { words: WORDS, count: COUNT, start: at(0) });
	await page.goto("/#/canvas");
	await expect(page.locator("#cv-svg")).toBeVisible();
	// The board is in the page before its code has loaded: until then no key does a thing.
	await expect(page.locator("html")).toHaveClass(/cv-on/);
	await page.keyboard.press("Alt+c");
	await expect(page.locator("#cv-cards")).toBeVisible();
}

const added = (page) => page.evaluate(() => new Promise((done) => {
	const request = indexedDB.open("sincerely-yours");
	request.onsuccess = () => {
		const row = request.result.transaction("settings").objectStore("settings").get("canvasScratch");
		row.onsuccess = () => { request.result.close(); done((row.result?.value?.doc?.pages[0]?.elements || []).filter((e) => e.type === "card")); };
	};
}));

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("Add a card shows the cards as they look, in two columns, and more on scrolling", async ({ page }) => {
	await open(page);
	const tiles = page.locator("#cv-cards .cv-wall .tile");
	const newest = page.locator("#cv-cards").getByRole("button", { name: `Card number ${COUNT},` });
	await expect(newest).toBeInViewport();
	await shot(page, "add-cards");
	// The two columns are filled evenly, side by side, inside the drawer.
	const cols = await page.locator("#cv-cards .cv-wall__col:not(.cv-wall__new)").evaluateAll((all) => all.map((c) => { const r = c.getBoundingClientRect(); return { x: r.x, right: r.right, h: r.height }; }));
	expect(cols[1].x).toBeGreaterThan(cols[0].right);
	expect(Math.abs(cols[0].h - cols[1].h)).toBeLessThan(420);
	const list = page.locator("#cv-cards-list");
	expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
	expect(await tiles.count()).toBeLessThan(COUNT);
	await expect.poll(async () => { await list.evaluate((el) => (el.scrollTop = el.scrollHeight)); return tiles.count(); }).toBe(COUNT);
	await expect(page.locator("#cv-cards-search")).toBeInViewport({ ratio: 1 });
	await shot(page, "add-cards-end");
});

test("a card is found by its ID and goes on the board by a tap or a key", async ({ page }) => {
	await open(page);
	const box = page.locator("#cv-cards-search");
	const tiles = page.locator("#cv-cards .cv-wall .tile");
	await box.fill((0x10000000 + 3 * 0x12345).toString(16));
	await expect(tiles).toHaveCount(1);
	await expect(tiles).toHaveAccessibleName(/^Card number 4,/);
	await tiles.click();
	await expect.poll(() => added(page).then((all) => all.length)).toBe(1);
	if (await page.locator("#cv-cards").isHidden()) await page.keyboard.press("Alt+c");
	await box.fill("nothing has these words zzqx");
	await expect(page.locator("#cv-cards")).toContainText("No cards found.");
	await box.fill("");
	await tiles.first().focus();
	await page.keyboard.press("Enter");
	await expect.poll(() => added(page).then((all) => all.length)).toBe(2);
	await shot(page, "added");
});

test("cards tapped one after another never land on each other", async ({ page }) => {
	await open(page);
	const drawer = page.locator("#cv-cards");
	for (let i = 0; i < 6; i++) {
		if (await drawer.isHidden()) await page.keyboard.press("Alt+c");
		await page.locator("#cv-cards .cv-wall .tile").nth(i).click();
		await expect.poll(() => added(page).then((all) => all.length)).toBe(i + 1);
	}
	const cards = await added(page);
	cards.forEach((a, i) => cards.slice(i + 1).forEach((b) => expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)));
	if (page.viewportSize().width >= 900) expect(cards[1].y, "the second card sits beside the first").toBe(cards[0].y);
	// The last one is in view, clear of the drawer.
	await page.waitForTimeout(600);
	const last = await page.locator(`#cv-svg [data-ref="${cards[5].noteId}"]`).first().boundingBox();
	const size = page.viewportSize();
	expect(last.y).toBeGreaterThan(0);
	expect(last.y + last.height).toBeLessThan(size.height);
	if (await drawer.isVisible()) expect(last.x + last.width).toBeLessThan((await drawer.boundingBox()).x);
	await shot(page, "side-by-side");
});

test("a card is dragged onto the board, and Compact lists names", async ({ page, viewport }) => {
	await open(page);
	if (viewport.width >= 900) {
		await page.locator("#cv-cards .cv-wall .tile").nth(1).dragTo(page.locator("#cv-svg"), { targetPosition: { x: 300, y: 300 } });
		await expect.poll(() => added(page).then((all) => all.length)).toBe(1);
	}
	await page.locator("#cv-appearance").selectOption("compact");
	await expect(page.locator("#cv-cards .cv-wall")).toHaveCount(0);
	await expect(page.locator("#cv-cards .cv-drawer-item").first()).toContainText(`Card number ${COUNT}`);
	await shot(page, "compact");
});
