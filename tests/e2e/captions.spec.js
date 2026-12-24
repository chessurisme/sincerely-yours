// The caption under a picture in the viewer: asked for once, kept, written over
// by hand, and never asked for on a private card. The AI and Google are stood in for.
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

const TOUCAN = "A toco toucan stares ahead, window panes reflected in its blue-ringed eye.";
const FILE = "d195b5b3932c79ab9327625bcc54a773.jpg";

async function open(page, { tags = [], signedIn = true, hold } = {}) {
	const asked = [];
	await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
	await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "not_enabled" } }));
	await page.route("**/api/summarize", async (route) => {
		asked.push(route.request().postDataJSON());
		await hold;
		return route.fulfill({ json: { captions: [TOUCAN], provider: "Test AI" } });
	});
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.evaluate(async ({ tags, signedIn, FILE }) => {
		if (signedIn) localStorage.setItem("gd_refresh", "test");
		const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 400 });
		const ctx = canvas.getContext("2d");
		ctx.fillStyle = "#d97a0e";
		ctx.fillRect(0, 0, 300, 400);
		const blob = await new Promise((d) => canvas.toBlob(d, "image/jpeg"));
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		await new Promise((done, fail) => {
			const t = db.transaction(["settings", "notes", "files"], "readwrite");
			t.objectStore("settings").put({ key: "ageCheck", value: "ok" });
			t.objectStore("files").put({ id: "pic-toucan", name: FILE, type: "image/jpeg", size: blob.size, blob });
			// An old card, already looked at before captions were made.
			t.objectStore("notes").put({ id: "toucan-card", title: "Bird", body: "", summary: "A bird.", pictureTextFor: "x", createdAt: "2026-01-05T10:00:00.000Z", updatedAt: "2026-01-05T10:00:00.000Z", dayKey: "2026-01-05", tags, attachments: [{ id: "pic-toucan", name: FILE, type: "image/jpeg", size: blob.size, kind: "image", w: 300, h: 400 }] });
			t.oncomplete = done;
			t.onerror = () => fail(t.error);
		});
		db.close();
	}, { tags, signedIn, FILE });
	// By way of a blank page: the open app doesn't know the card yet, and going
	// straight there sent it Home, sometimes before the reload.
	await page.goto("http://localhost:8081/__test/blank");
	await page.goto("http://localhost:8081/#/note/toucan-card");
	return asked;
}

const viewer = (page) => page.getByRole("dialog", { name: "Image" });
const picture = (page) => page.locator("#reader-atts img, .reader .att--image img").first();
const saved = (page) => page.evaluate(() => new Promise((done) => {
	const r = indexedDB.open("sincerely-yours");
	r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").get("toucan-card"); q.onsuccess = () => { r.result.close(); done(q.result); }; };
}));

test("an old picture gets its caption when opened, once, and it can be written over", async ({ page }) => {
	let answer;
	const asked = await open(page, { hold: new Promise((d) => { answer = d; }) });
	await expect(picture(page)).toHaveAttribute("alt", "Picture");
	await picture(page).click();
	await expect(viewer(page).getByRole("button", { name: "Writing a caption" })).toBeVisible();
	await expect(viewer(page)).not.toContainText(FILE);
	answer();
	const pill = viewer(page).getByRole("button", { name: `Edit the caption: ${TOUCAN}` });
	await expect(pill).toBeVisible();
	expect(asked).toHaveLength(1);
	expect(Object.keys(asked[0]).sort()).toEqual(["pictures", "pieces", "type"]);
	// Kept, and the card isn't edited today for it.
	const n = await saved(page);
	expect(n.captions).toEqual({ "file:pic-toucan": { text: TOUCAN } });
	expect(n.updatedAt).toBe("2026-01-05T10:00:00.001Z");
	const { violations } = await new AxeBuilder({ page }).include("#viewer").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	expect(violations).toEqual([]);
	// Written over; Escape closes only the box.
	await pill.click();
	const box = viewer(page).getByRole("textbox", { name: "Caption" });
	await expect(box).toBeFocused();
	await box.press("Escape");
	await expect(viewer(page)).toBeVisible();
	await pill.click();
	await box.fill("Our friend at the bird park");
	await viewer(page).getByRole("button", { name: "Save" }).last().click();
	await expect(viewer(page).getByRole("button", { name: "Edit the caption: Our friend at the bird park" })).toBeVisible();
	await page.reload();
	await expect(picture(page)).toHaveAttribute("alt", "Our friend at the bird park");
	await picture(page).click();
	await expect(viewer(page).getByRole("button", { name: "Edit the caption: Our friend at the bird park" })).toBeVisible();
	expect(asked).toHaveLength(1);
});

test("a private card's picture is never sent, and takes a caption by hand; one left half-written is kept", async ({ page }) => {
	const asked = await open(page, { tags: ["private"] });
	await picture(page).click();
	await viewer(page).getByRole("button", { name: "Add caption" }).click();
	await viewer(page).getByRole("textbox", { name: "Caption" }).fill("Only for me");
	await viewer(page).getByRole("button", { name: "Close image" }).click();
	await expect.poll(async () => (await saved(page)).captions).toEqual({ "file:pic-toucan": { text: "Only for me", byHand: true } });
	expect(asked).toHaveLength(0);
});

test("signed out, nothing is sent and the pill offers a caption by hand", async ({ page }) => {
	const asked = await open(page, { signedIn: false });
	await picture(page).click();
	await expect(viewer(page).getByRole("button", { name: "Add caption" })).toBeVisible();
	expect(asked).toHaveLength(0);
});
