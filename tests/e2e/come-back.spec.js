import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { settle } from "./settle.js";

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ahead = (days) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days); };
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

const backOn = (page, id) => page.evaluate((id) => new Promise((resolve) => {
	const request = indexedDB.open("sincerely-yours");
	request.onsuccess = () => { const row = request.result.transaction("notes").objectStore("notes").get(id); row.onsuccess = () => { request.result.close(); resolve(row.result?.backOn ?? null); }; };
}), id);

async function axe(page) {
	await settle(page);
	return (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }));
}

async function openCard(page, id, info) {
	await page.evaluate((id) => { location.hash = `#/note/${id}`; }, id);
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	if (info.project.name === "phone") await page.getByRole("button", { name: "Show details" }).click();
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("a card comes back to Home on its day, and leaves when put away", async ({ page }) => {
	await seed(page, [card("due", { backOn: dayKey(ahead(0)) }), card("later", { backOn: dayKey(ahead(1)) }), card("hush", { backOn: dayKey(ahead(-1)), tags: ["private"] })]);
	const back = page.getByRole("main").getByRole("region", { name: "Back for you" });
	await expect(back.getByRole("link")).toHaveCount(1);
	await expect(back).toContainText("Card due");
	expect(await axe(page), "Home with a card back").toEqual([]);
	await back.getByRole("button", { name: "Put away Card due" }).click();
	await expect(back).toBeHidden();
	await expect.poll(() => backOn(page, "due")).toBeNull();
	await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
	await expect(back).toContainText("Card due");
	await back.getByRole("link").click();
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
});

test("the card's menu sets the day, by a tap or typed", async ({ page }, info) => {
	await seed(page, [card("one")]);
	await openCard(page, "one", info);
	const open = async (name) => {
		await page.locator("#reader-more").click();
		await page.locator(".pop [data-id=more]").click();
		await page.locator(".pop--sub").getByRole("menuitem", { name }).click();
		await expect(page.locator("#sheet-title")).toHaveText("Bring this back on…");
	};
	await open("Bring back on…");
	expect(await axe(page), "the sheet of days").toEqual([]);
	await page.locator("#sheet").getByRole("button", { name: /^Tomorrow/ }).click();
	await expect.poll(() => backOn(page, "one")).toBe(dayKey(ahead(1)));
	await expect(page.locator("#reader-meta")).toContainText("Comes back");

	await open(/Comes back/);
	expect(await axe(page), "the sheet once a day is set").toEqual([]);
	await page.locator("#sheet").getByRole("button", { name: "Pick a day" }).click();
	const picker = page.getByRole("dialog", { name: "Bring back on" });
	await expect(picker.locator(".cal__time")).toBeHidden();
	const day = ahead(40);
	await picker.getByRole("textbox", { name: "Type a date" }).fill("yesterday");
	await expect(picker).toContainText("Pick a day after today.");
	// No year typed: the next time that day comes, even past New Year.
	await picker.getByRole("textbox", { name: "Type a date" }).fill(day.toLocaleDateString("en-US", { month: "short", day: "numeric" }));
	await picker.getByRole("button", { name: "Save" }).click();
	await expect.poll(() => backOn(page, "one")).toBe(dayKey(day));

	await open(/Comes back/);
	await page.locator("#sheet").getByRole("button", { name: "Don't bring it back" }).click();
	await expect.poll(() => backOn(page, "one")).toBeNull();
	await expect(page.locator("#reader-meta")).not.toContainText("Comes back");
});

test("the Same Day tab shows that day's cards, and opens the day in Cards", async ({ page }, info) => {
	const at = (h) => ({ createdAt: `2026-01-01T${h}:00:00.000Z` });
	const alone = card("x", { createdAt: "2026-02-02T12:00:00.000Z", dayKey: "2026-02-02" });
	await seed(page, [card("a", at("10")), card("b", { ...at("11"), body: "- [ ] A box to tick" }), card("c", at("12")), card("d", at("13")), card("e", { ...at("14"), tags: ["private"] }), alone]);
	await openCard(page, "a", info);
	const tab = page.getByRole("tab", { name: /Same Day/ });
	await expect(tab).toContainText("3");
	await tab.click();
	const pane = page.locator("#pane-same-day");
	await expect(pane.getByRole("link")).toHaveCount(3);
	expect(await axe(page), "the Same Day tab").toEqual([]);
	await pane.getByRole("link", { name: "Card b" }).click();
	await expect(page.locator("#reader-title")).toHaveText("Card b");
	await page.goBack();
	await expect(page.locator("#reader-title")).toHaveText("Card a");
	if (!(await pane.isVisible())) {
		if (!(await tab.isVisible())) await page.getByRole("button", { name: "Show details" }).click();
		await tab.click();
	}
	await pane.getByRole("button", { name: "See in Cards" }).click();
	await expect(page.locator("#thread-inner .card")).toHaveCount(4);

	// The only card of its day has no such tab.
	await page.evaluate(() => { location.hash = "#/note/x"; });
	await expect(page.locator("#reader-title")).toHaveText("Card x");
	await expect(page.locator("#tab-same-day")).toBeHidden();
});

test("Home counts the cards to Surprise Me, and Settings sits in groups", async ({ page }) => {
	await seed(page, Array.from({ length: 12 }, (_, i) => card(`n${i}`)));
	await expect(page.locator("#door-togo")).toContainText("Surprise Me: 12 of 50 cards");
	await page.evaluate(() => { location.hash = "#/settings"; });
	for (const name of ["General", "Your cards", "AI and tools", "The app"]) await expect(page.getByRole("list", { name, exact: true })).toBeVisible();
	await expect(page.locator("#settings-rows .row")).toHaveCount(11);
	expect(await axe(page), "Settings").toEqual([]);
});
