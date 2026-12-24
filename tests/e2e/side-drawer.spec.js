// The phone's drawer: the page steps back behind it, a finger pushes it shut,
// and nothing stays scaled once it has closed.
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

const html = (page) => page.locator("html");

/** A finger down at x, moved to each stop, then lifted (unless `hold`). A wait before the lift means no flick. */
async function swipe(page, stops, { hold = false, rest = 0 } = {}) {
	await page.evaluate(async ({ stops, hold, rest }) => {
		const fire = (type, [x, y], on) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: y }));
		const on = document.elementFromPoint(...stops[0]);
		fire("pointerdown", stops[0], on);
		for (const stop of stops.slice(1)) {
			await new Promise((r) => setTimeout(r, 16));
			fire("pointermove", stop, on);
		}
		if (rest) await new Promise((r) => setTimeout(r, rest));
		if (!hold) fire("pointerup", stops.at(-1), on);
	}, { stops, hold, rest });
}

test("the page steps back behind the drawer, and a finger pushes it shut", async ({ page }, info) => {
	test.skip(info.project.name !== "phone", "the side panel is a drawer on a phone");
	await page.goto("http://localhost:8081/");
	const app = page.locator("#app");
	const open = async () => {
		await page.locator(".door__menu").click();
		await expect(app).toHaveCSS("scale", "0.93");
		await expect(page.locator("#side")).toHaveCSS("translate", "0px");
	};
	await open();
	await expect(app).toHaveCSS("border-radius", "24px");

	// Held part way: the drawer and the page follow the finger.
	await swipe(page, [[250, 400], [240, 400], [140, 400]], { hold: true });
	await expect(html(page)).toHaveClass(/side-dragging/);
	const scale = Number(await app.evaluate((el) => getComputedStyle(el).scale));
	expect(scale).toBeGreaterThan(0.94);
	expect(scale).toBeLessThan(0.97);
	await page.evaluate(() => dispatchEvent(new PointerEvent("pointercancel", { pointerId: 7, pointerType: "touch" })));
	await expect(app).toHaveCSS("scale", "0.93");

	// A small push that stops goes back; up and down never drags.
	await swipe(page, [[250, 400], [240, 400], [200, 400]], { rest: 150 });
	await expect(html(page)).toHaveClass(/side-open/);
	await swipe(page, [[250, 400], [248, 380], [180, 300]], { hold: true });
	await expect(html(page)).not.toHaveClass(/side-dragging/);

	// Past the middle it shuts, and the page is a plain page again.
	await swipe(page, [[290, 400], [280, 400], [60, 400]], { rest: 150 });
	await expect(html(page)).not.toHaveClass(/side-open|side-moving|side-dragging/);
	await expect(app).toHaveCSS("scale", "none");
	await expect(page.locator("#side")).toBeHidden();

	// A tap on the page beside it, and Escape, still shut it.
	await open();
	await page.mouse.click(365, 400);
	await expect(page.locator("#side")).toBeHidden();
	await open();
	await page.keyboard.press("Escape");
	await expect(page.locator("#side")).toBeHidden();
});
