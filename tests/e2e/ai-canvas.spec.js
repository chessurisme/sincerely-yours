// Send to AI on a canvas card: its board is summed up, like a note. The AI and
// Google are stood in for; nothing leaves the test.
import { test, expect } from "@playwright/test";

const ANSWER = { title: "Family", summary: "A family tree from Abraham to Isaac.", plot: "", hook: "", tags: ["genealogy"], vibe: [], emotions: ["calm"], metadata: [], words: "", provider: "Test AI" };

test("a canvas gets a summary and tags from Send to AI", async ({ page }) => {
	const asked = [];
	await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
	await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "not_enabled" } }));
	await page.route("**/api/summarize", (route) => {
		asked.push(route.request().postDataJSON());
		return route.fulfill({ json: ANSWER });
	});
	await page.goto("/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.evaluate(async () => {
		localStorage.setItem("gd_refresh", "test");
		const shape = (id, x, text) => ({ id, type: "shape", shape: "rectangle", x, y: 0, w: 160, h: 80, text });
		const c = Object.assign(document.createElement("canvas"), { width: 60, height: 40 });
		c.getContext("2d").fillRect(0, 0, 30, 40);
		const elements = [shape("a", 0, "Abraham"), shape("b", 300, "Isaac"), { id: "l", type: "arrow", x1: 160, y1: 40, x2: 300, y2: 40, from: { id: "a", side: "r" }, to: { id: "b", side: "l" }, endHead: true }, { id: "i", type: "image", x: 0, y: 120, w: 60, h: 40, iw: 60, ih: 40, src: c.toDataURL() }];
		const at = new Date().toISOString();
		const note = { id: "canvas-1", title: "Genesis 25", body: "Abraham\nIsaac", createdAt: at, updatedAt: at, dayKey: at.slice(0, 10), tags: [], canvas: { v: 1, pages: [{ id: "p1", name: "Page 1", elements }], updatedAt: at } };
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		await new Promise((done) => {
			const t = db.transaction(["settings", "notes"], "readwrite");
			t.objectStore("settings").put({ key: "ageCheck", value: "ok" });
			t.objectStore("notes").put(note);
			t.oncomplete = done;
		});
		db.close();
	});
	await page.goto("/#/note/canvas-1");
	await page.reload();
	const button = page.locator("#reader-ai-btn");
	await expect(button).toHaveAttribute("aria-label", /Send to AI: a summary, tags/);
	// A person's own board never goes without the tap.
	expect(asked).toHaveLength(0);
	await button.click();
	await expect(button).toHaveAttribute("data-ai", "sent", { timeout: 15000 });
	expect(asked).toHaveLength(1);
	expect(asked[0]).toMatchObject({ type: "canvas", title: "Genesis 25", text: "Abraham\nIsaac\nAbraham -> Isaac" });
	expect(asked[0].pictures).toHaveLength(1);
	await expect(page.locator("#reader")).toContainText(ANSWER.summary);
	await button.click();
	await expect(page.getByText(/It has a summary/)).toBeVisible();
	if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${page.viewportSize().width}.png` });
});
