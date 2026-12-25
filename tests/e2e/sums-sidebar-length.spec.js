// Card c570f993: a sum's answer between words, the side panel's line to drag,
// and a video's length in About this card.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { settle } from "./settle.js";

// Screenshots for a person to look at, only when SHOTS names a folder.
async function shot(page, info, name) {
	if (!process.env.SHOTS) return;
	await page.waitForTimeout(500);
	await page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name === "phone" ? "phone" : "computer"}.png` });
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
});

async function notepad(page) {
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.getByRole("button", { name: "Open Quick Note in Notepad" }).click();
	const note = page.locator("#editor-body .ProseMirror");
	await expect(note).toBeVisible();
	await note.click();
	return note;
}

/** Types `text` with the cursor left at the "|" in it. */
async function typeAround(page, text) {
	const [before, after] = text.split("|");
	await page.keyboard.type(before + after);
	for (let i = 0; i < after.length; i++) await page.keyboard.press("ArrowLeft");
}

test("a sum between words shows its answer, and Tab types it in", async ({ page }, info) => {
	const note = await notepad(page);
	const ghost = note.locator(".math-ghost");
	await typeAround(page, "lop 2+2=| qw 2");
	await expect(ghost).toHaveText("4");
	await shot(page, info, "math-between-words");
	// The right arrow only walks on; back at the "=", the answer is there again.
	await page.keyboard.press("ArrowRight");
	await expect(ghost).toHaveCount(0);
	await page.keyboard.press("ArrowLeft");
	await expect(ghost).toHaveText("4");
	await page.keyboard.press("Tab");
	await expect(ghost).toHaveCount(0);
	await expect(note.locator("p").first()).toHaveText("lop 2+2=4 qw 2");
	// The cursor sits after the answer; going back to the "=" offers nothing more.
	await page.keyboard.type("!");
	await expect(note.locator("p").first()).toHaveText("lop 2+2=4! qw 2");
});

test("a callout answers sums too", async ({ page }) => {
	const note = await notepad(page);
	const ghost = note.locator(".math-ghost");
	await page.keyboard.type("> [");
	await expect(note.locator(".callout").first()).toBeVisible();
	await typeAround(page, "Lunch 12*3=| pesos");
	await expect(ghost).toHaveText("36");
	await page.keyboard.press("Tab");
	await expect(note).toContainText("Lunch 12*3=36 pesos");
});

test("in a list, Tab takes the answer first and then indents", async ({ page }) => {
	const note = await notepad(page);
	await page.keyboard.type("- one");
	await page.keyboard.press("Enter");
	await typeAround(page, "two 5+5=| more");
	await expect(note.locator(".math-ghost")).toHaveText("10");
	await page.keyboard.press("Tab");
	await expect(note.locator("li").nth(1)).toHaveText("two 5+5=10 more");
	await expect(note.locator("li li")).toHaveCount(0);
	await page.keyboard.press("Tab");
	await expect(note.locator("li li")).toHaveCount(1);
});

test("in a table, Tab takes the answer first and then moves to the next cell", async ({ page }, info) => {
	const note = await notepad(page);
	await page.keyboard.type("/table");
	await page.locator(".pm-slash, .pm-dock").getByRole("button", { name: /^Table/ }).or(page.getByRole("option", { name: /^Table/ })).first().click();
	const cells = note.locator("th, td");
	await expect(cells.first()).toBeVisible();
	await cells.first().click();
	await typeAround(page, "lop 2+2=| qw 2");
	await expect(cells.first().locator(".math-ghost")).toHaveText("4");
	await shot(page, info, "math-table");
	await page.keyboard.press("Tab");
	await expect(cells.first()).toHaveText("lop 2+2=4 qw 2");
	await page.keyboard.press("Tab");
	await page.keyboard.type("next");
	await expect(cells.nth(1)).toContainText("next");
});

test("the side panel's line drags, takes the keys, and is remembered", async ({ page }, info) => {
	await page.goto("http://localhost:8081/#/cards");
	const line = page.getByRole("separator", { name: "Resize the menu" });
	if (info.project.name === "phone") return expect(line).toBeHidden();
	const side = page.locator("#side");
	const app = page.locator("#app");
	const widths = async (panel, left = panel) => {
		await expect(side).toHaveCSS("width", `${panel}px`);
		expect((await app.boundingBox()).x).toBe(left);
	};
	await widths(260);
	const box = await line.boundingBox();
	const x = box.x + box.width / 2;
	await page.mouse.move(x, 400);
	await page.mouse.down();
	await page.mouse.move(x + 60, 400, { steps: 4 });
	// The page waits until the line is let go.
	await widths(320, 260);
	await page.mouse.move(x + 100, 400);
	await shot(page, info, "sidebar-dragging");
	await page.mouse.up();
	await widths(360);
	await shot(page, info, "sidebar-wide");
	await settle(page);
	expect((await new AxeBuilder({ page }).include("#side").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);

	await page.reload();
	await widths(360);
	await line.focus();
	await page.keyboard.press("ArrowLeft");
	await widths(344);
	await expect(line).toHaveAttribute("aria-valuenow", "344");
	// Neither end goes too far.
	for (const [to, width] of [[20, 200], [1200, 480]]) {
		const at = await line.boundingBox();
		await page.mouse.move(at.x + 4, 400);
		await page.mouse.down();
		await page.mouse.move(to, 400, { steps: 3 });
		await page.mouse.up();
		await widths(width);
		if (width === 200) await shot(page, info, "sidebar-narrow");
	}
	// A smaller window narrows it, and a bigger one gives it back.
	await page.setViewportSize({ width: 1100, height: 800 });
	await widths(440);
	await page.setViewportSize({ width: 1422, height: 800 });
	await widths(480);
	// Folded, the page has all the room; the usual width comes back with a double-click.
	await page.locator("#side-close").click();
	expect((await app.boundingBox()).x).toBe(0);
	await page.locator(".strip [data-side-open]").first().click();
	await widths(480);
	await line.dblclick();
	await widths(260);
});

const youtube = (id, media) => ({
	id, title: "A walk by the sea", body: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01",
	article: { kind: "youtube", type: "video", source: "YouTube", license: "", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", lang: "", title: "A walk by the sea", description: "Sea Walks", image: "", videoId: "dQw4w9WgXcQ", fetchedAt: "2026-01-01T00:00:00.000Z", ...(media ? { media } : {}) },
});

async function seed(page, notes) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async (notes) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.oncomplete = resolve;
			transaction.onerror = () => reject(transaction.error);
		});
		database.close();
	}, notes);
}

test("About this card says how long a video plays, learned from the player when it wasn't known", async ({ page, context }, info) => {
	// A stand-in for YouTube's player: it tells its length, as the real one does.
	await context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: `<script>addEventListener("message", () => parent.postMessage(JSON.stringify({ event: "infoDelivery", info: { duration: 3723.4, currentTime: 0, playerState: 1 } }), "*"))</script>` }));
	await seed(page, [youtube("known", { duration: 212 }), youtube("unknown")]);
	const length = page.locator("#reader-meta dt", { hasText: /^Length$/ }).locator("+ dd");
	const open = async (id) => {
		await page.goto(`http://localhost:8081/#/note/${id}`);
		await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	};
	const details = () => info.project.name === "phone" && page.getByRole("button", { name: "Show details" }).click();

	await open("unknown");
	await expect(page.locator("#reader-meta")).toContainText("Added");
	await expect(length).toHaveCount(0);
	await page.getByRole("button", { name: "Play A walk by the sea" }).click();
	await expect(length).toHaveText("1 hr 2 min");
	// Kept on the card.
	await page.reload();
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	await expect(length).toHaveText("1 hr 2 min");

	await open("known");
	await expect(length).toHaveText("3:32");
	await details();
	await length.scrollIntoViewIfNeeded();
	await shot(page, info, "video-length");
});
