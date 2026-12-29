// A card of photos: its earlier versions keep each photo once, and still show and restore it whole.
import { test, expect } from "@playwright/test";

const SHOTS = process.env.SHOTS || "";

// The first worker to start reloads the page, which would close the Notepad mid-test.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
});

const stored = (page) =>
	page.evaluate(
		() =>
			new Promise((resolve, reject) => {
				const request = indexedDB.open("sincerely-yours");
				request.onerror = () => reject(request.error);
				request.onsuccess = () => {
					const row = request.result.transaction("notes").objectStore("notes").getAll();
					row.onsuccess = () => (request.result.close(), resolve(row.result[0]));
				};
			}),
	);

test("a photo taken off a card is still whole in its history, and comes back with it", async ({ page }, info) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	const note = page.locator("#editor-body .ProseMirror");
	await expect(note).toBeVisible();
	await page.locator("#editor-title").fill("Mood board");
	await note.click();
	await page.keyboard.type("Aēsop and its tones");
	for (let i = 0; i < 2; i++) {
		await note.evaluate(async (el, i) => {
			const canvas = document.createElement("canvas");
			canvas.width = 640;
			canvas.height = 400;
			const ctx = canvas.getContext("2d");
			for (let x = 0; x < 640; x += 8) for (let y = 0; y < 400; y += 8) (ctx.fillStyle = `hsl(${i * 140 + ((x * y) % 97)} 45% ${45 + ((x + y) % 23)}%)`), ctx.fillRect(x, y, 8, 8);
			const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
			const data = new DataTransfer();
			data.items.add(new File([blob], "photo.png", { type: "image/png" }));
			el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
		}, i);
		await expect(note.locator(".pm-figure img")).toHaveCount(i + 1);
	}
	await page.locator("#editor-save").click();
	await expect.poll(async () => (await stored(page))?.title).toBe("Mood board");
	const first = await stored(page);
	const photos = first.body.match(/data:image\/[^)]+/g);
	expect(photos).toHaveLength(2);

	const edit = async (change, body) => {
		await page.goto(`/#/note/${first.id}`);
		await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
		await page.getByRole("button", { name: "Edit in Notepad", exact: true }).click();
		await expect(note.locator(".pm-figure img").first()).toBeVisible();
		await change();
		await page.locator("#editor-save").click();
		await expect.poll(async () => body((await stored(page)).body)).toBe(true);
	};
	// Words only: the history names both photos and holds neither.
	await edit(async () => { await note.locator("p").first().click(); await page.keyboard.press("End"); await page.keyboard.type(" again"); }, (b) => b.includes("again"));
	let now = await stored(page);
	expect(JSON.stringify(now.versions)).not.toContain(";base64,");
	// The first photo is taken off: the history takes it in.
	await edit(async () => { await note.locator(".pm-figure img").first().click(); await page.keyboard.press("Delete"); }, (b) => !b.includes(photos[0]));
	now = await stored(page);
	expect(JSON.stringify(now.versions).split(photos[0])).toHaveLength(2);

	await page.goto(`/#/note/${first.id}`);
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	await expect(page.locator("#reader-body img")).toHaveCount(1);
	const oldest = (await stored(page)).versions.length - 1;
	await page.evaluate((i) => { document.querySelector("#reader-eyebrow").click(); document.querySelector(`#reader-versions [data-index="${i}"]`).click(); }, oldest);
	await expect(page.locator("#reader-body img")).toHaveCount(2);
	await expect.poll(() => page.locator("#reader-body img").evaluateAll((list) => list.every((img) => img.complete && img.naturalWidth === 640))).toBe(true);
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/version-${info.project.name === "phone" ? "phone" : "computer"}.png` });
	await page.evaluate(() => document.querySelector("#reader-old-diff").click());
	await expect(page.locator(".version-diff")).toContainText("[picture-1]");
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/changes-${info.project.name === "phone" ? "phone" : "computer"}.png` });
	await page.evaluate(() => document.querySelector("#reader-old-restore").click());
	await expect.poll(async () => (await stored(page)).body).toBe(first.body);
});
