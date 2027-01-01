// A summary with points: drawn, ticked, written over and asked for again. The
// AI and Google are stood in for; nothing leaves the test.
import { test, expect } from "@playwright/test";

const OLD = "This note explains how to ship an app.";
const NEW = "Seven checks stop others from copying your app.\n\n### Checklist Items\n- [ ] Logic on the server\n- [ ] Source maps off ![x](https://tracker.test/a.png)";

const kept = (page) =>
	page.evaluate(async () => {
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		const note = await new Promise((done) => { const r = db.transaction("notes").objectStore("notes").get("sum-1"); r.onsuccess = () => done(r.result); });
		db.close();
		return { summary: note.summary, byHand: !!note.summaryByHand };
	});

test("a summary's points can be ticked, edited and made again", async ({ page }) => {
	const outside = [];
	await page.route("**/*", (route) => {
		const { hostname } = new URL(route.request().url());
		if (hostname === "localhost") return route.continue();
		outside.push(hostname);
		return route.abort();
	});
	await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "not_enabled" } }));
	await page.route("**/api/summarize", (route) => route.fulfill({ json: { title: "", summary: NEW, plot: "", hook: "", tags: ["security"], vibe: [], emotions: ["calm"], metadata: [], words: "", provider: "Test AI" } }));
	await page.goto("/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.evaluate(async (summary) => {
		localStorage.setItem("gd_refresh", "test");
		const at = new Date().toISOString();
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		await new Promise((done) => {
			const t = db.transaction(["settings", "notes"], "readwrite");
			t.objectStore("settings").put({ key: "ageCheck", value: "ok" });
			t.objectStore("notes").put({ id: "sum-1", title: "Before launch", body: "Everything to check before the app goes out to people.", summary, createdAt: at, updatedAt: at, dayKey: at.slice(0, 10), tags: [] });
			t.oncomplete = done;
		});
		db.close();
	}, OLD);
	await page.goto("/#/note/sum-1");
	await page.reload();
	const box = page.locator("#reader-summary");
	const again = async () => {
		await page.locator("#reader-more").click();
		await page.getByRole("menuitem", { name: /Generate Summary Again/ }).click();
	};
	// An old summary still shows, and is made again from the card's menu.
	await expect(box).toContainText(OLD);
	await again();
	await expect(box.getByRole("heading", { name: "Checklist Items" })).toBeVisible();
	expect(outside).not.toContain("tracker.test");
	// Ticked in place, and now the person's.
	await box.getByRole("checkbox", { name: "Source maps off" }).check();
	await expect.poll(async () => (await kept(page)).summary).toContain("- [x] Source maps off");
	expect((await kept(page)).byHand).toBe(true);
	if (process.env.SHOT) {
		await box.scrollIntoViewIfNeeded();
		await page.waitForTimeout(3500);
		await page.screenshot({ path: `${process.env.SHOT}-${page.viewportSize().width}.png` });
	}
	// Written over, with the buttons and Enter.
	await box.getByRole("button", { name: "Edit the summary" }).click();
	const input = box.getByRole("textbox", { name: "Summary" });
	await input.fill("Pack for the trip.\n\n");
	await input.press("Control+End");
	await box.getByRole("button", { name: "Numbered list" }).click();
	await input.pressSequentially("Passport");
	await input.press("Enter");
	await input.pressSequentially("Charger");
	await input.press("Enter");
	await expect(input).toHaveValue("Pack for the trip.\n\n1. Passport\n2. Charger\n3. ");
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-edit-${page.viewportSize().width}.png` });
	await box.getByRole("button", { name: "Save" }).click();
	await expect(box.getByRole("listitem")).toHaveText(["Passport", "Charger"]);
	expect((await kept(page)).summary).toBe("Pack for the trip.\n\n1. Passport\n2. Charger");
	// The person's own words are only replaced after the sheet says so.
	await again();
	await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
});
