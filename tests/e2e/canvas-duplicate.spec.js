// Ctrl+D on the Canvas repeats the last step while the copy lands on screen, and
// stays beside the original when it would land off it.
import { test, expect } from "@playwright/test";

const shapes = (page) => page.evaluate(() => new Promise((done) => {
	const request = indexedDB.open("sincerely-yours");
	request.onsuccess = () => {
		const row = request.result.transaction("settings").objectStore("settings").get("canvasScratch");
		row.onsuccess = () => { request.result.close(); done((row.result?.value?.doc?.pages[0]?.elements || []).map((e) => ({ x: Math.round(e.x), y: Math.round(e.y) }))); };
	};
}));

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("a duplicate repeats the step on screen, and stays near when the step leaves it", async ({ page }) => {
	await page.goto("/#/canvas");
	await expect(page.locator("#cv-svg")).toBeVisible();
	await page.locator('#cv-tools [data-tool="rectangle"]').click();
	const b = await page.locator("#cv-svg").boundingBox();
	const x = b.x + 80, y = b.y + 90;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + 100, y + 60, { steps: 4 });
	await page.mouse.up();
	await expect.poll(() => shapes(page).then((s) => s.length)).toBe(1);
	const step = async (n) => { await page.keyboard.press("Control+d"); await expect.poll(() => shapes(page).then((s) => s.length)).toBe(n); return (await shapes(page)).slice(-2); };
	await step(2);
	// The copy is carried down: the next one goes as far again, still on screen.
	await page.mouse.move(x + 74, y + 54);
	await page.mouse.down();
	await page.mouse.move(x + 74, y + 54 + 200, { steps: 8 });
	await page.mouse.up();
	await expect.poll(() => shapes(page).then((s) => s[1].y - s[0].y)).toBeGreaterThan(150);
	const [first, second] = await shapes(page);
	const far = second.y - first.y;
	const [c, d] = await step(3);
	expect(d.y - c.y).toBe(far);
	// On and on: every copy is on screen, and past the edge it is a small step.
	const [e, f] = await step(4);
	expect([f.x - e.x, f.y - e.y]).toEqual([24, 24]);
	const at = await page.locator("#cv-svg").evaluate((svg) => ({ h: svg.getBoundingClientRect().height }));
	expect(f.y).toBeLessThan(at.h);
});
