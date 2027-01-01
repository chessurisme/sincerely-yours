// Orbit: picking its look in Settings, its floating face, and the chat (cards,
// answers, notes, the list, deleting). The AI and Google are stood in for.
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

const at = "2026-12-20T08:00:00.000Z";
const card = (id, more) => ({ id, title: "", body: "", createdAt: at, updatedAt: at, dayKey: "2026-12-20", tags: [], ...more });
const CARDS = [
	card("aaaa1111-0000-4000-8000-000000000001", { title: "Trip to Baguio", body: "- [ ] Book the bus\n- [x] Pack a jacket\n\nSee [the guide](https://example.com/guide)" }),
	card("bbbb2222-0000-4000-8000-000000000002", { title: "Lola's adobo", body: "Vinegar, soy sauce, bay leaf." }),
	card("cccc3333-0000-4000-8000-000000000003", { title: "Secret plan", body: "Only for me.", tags: ["private"] }),
	card("dddd4444-0000-4000-8000-000000000004", { title: "Blocked words", body: "Not for an AI.", aiLocked: true }),
];

const settings = (page, entries) =>
	page.evaluate(async (entries) => {
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		await new Promise((done) => { const t = db.transaction(["settings", "notes"], "readwrite"); for (const [key, value] of entries.settings || []) t.objectStore("settings").put({ key, value }); for (const n of entries.notes || []) t.objectStore("notes").put(n); t.oncomplete = done; });
		db.close();
	}, entries);

async function open(page, { answer = {}, hash = "#/cards", on = true } = {}) {
	const asked = [];
	await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
	await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "not_enabled" } }));
	await page.route("**/api/google-token", (route) => route.fulfill({ json: { access_token: "test-access-token", expires_in: 3600 } }));
	await page.route("**/api/summarize", (route) => {
		const body = route.request().postDataJSON();
		asked.push({ body, auth: route.request().headers().authorization });
		const got = { status: 200, json: { answer: "Book the bus.\n- It is the one box left", notes: ["Going to Baguio"] }, ...answer };
		return route.fulfill(got);
	});
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await settings(page, { settings: [["ageCheck", "ok"], ...(on ? [["orbit", { on }]] : [])], notes: CARDS });
	await page.evaluate(() => localStorage.setItem("gd_refresh", "test"));
	await page.goto(`http://localhost:8081/${hash}`);
	await page.reload();
	return asked;
}

const face = (page) => page.getByRole("button", { name: /^Chat with Orbit/ });
const chat = (page) => page.getByRole("dialog", { name: "Orbit" });

test("Settings > Orbit: a look, a color, an extra and its color, kept", async ({ page }) => {
	await open(page, { hash: "#/orbit" });
	const look = page.getByRole("radiogroup", { name: "Looks" });
	await expect(look.getByRole("radio")).toHaveCount(8);
	await expect(page.getByRole("radiogroup", { name: "Extra color" })).toBeHidden();
	await look.getByRole("radio", { name: "Garden" }).click();
	await page.getByRole("radiogroup", { name: "Extra", exact: true }).getByRole("radio", { name: "Nerd Glasses" }).click();
	await page.getByRole("radiogroup", { name: "Extra color" }).getByRole("radio", { name: "Blue" }).click();
	expect((await new AxeBuilder({ page }).include('[data-page="orbit"]').analyze()).violations).toEqual([]);
	await page.reload();
	await expect(look.getByRole("radio", { name: "Garden" })).toBeChecked();
	await expect(page.getByRole("radiogroup", { name: "Extra color" }).getByRole("radio", { name: "Blue" })).toBeChecked();
	// Settings is not one of its places.
	await expect(face(page)).toBeHidden();
});

test("a question goes with the picked card, and the chat, its notes and its cards are kept", async ({ page }) => {
	const asked = await open(page);
	await face(page).click();
	const panel = chat(page);
	await expect(panel).toBeVisible();
	await expect(face(page)).toBeHidden();
	await panel.getByRole("button", { name: "Add cards" }).click();
	// Private and blocked cards can't be picked.
	await expect(panel.locator(".cv-wall .tile")).toHaveCount(2);
	await panel.getByRole("searchbox", { name: "Find a card" }).fill("aaaa11");
	await expect(panel.locator(".cv-wall .tile")).toHaveCount(1);
	await panel.locator(".cv-wall .tile").click();
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("What is left? bbbb2222");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByRole("listitem").filter({ hasText: "It is the one box left" })).toBeVisible();
	expect(asked).toHaveLength(1);
	expect(asked[0].auth).toBe("Bearer test-access-token");
	expect(asked[0].body).toMatchObject({ type: "chat", question: "What is left? bbbb2222", turns: [], notes: [] });
	// The one picked, and the one whose ID was typed. Ticks go along.
	expect(asked[0].body.cards.map((c) => c.title)).toEqual(["Trip to Baguio", "Lola's adobo"]);
	expect(asked[0].body.cards[0].text).toContain("[x] Pack a jacket");
	await expect(panel.getByText("Orbit's notes (1)")).toBeVisible();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);

	// A card can be looked at and ticked; its link goes nowhere.
	await panel.getByRole("button", { name: "Look at Trip to Baguio" }).click();
	const seen = panel.locator(".orbit-chat__card");
	await expect(seen.locator("a[href]")).toHaveCount(0);
	await seen.locator('input[type="checkbox"]').first().click();
	await expect.poll(() => page.evaluate(() => new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").get("aaaa1111-0000-4000-8000-000000000001"); q.onsuccess = () => { r.result.close(); done(q.result.body); }; }; }))).toContain("- [x] Book the bus");
	await panel.getByRole("button", { name: "Back to the chat" }).click();

	// A second message carries the notes and the messages before it.
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("And then?");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect.poll(() => asked.length).toBe(2);
	expect(asked[1].body.notes).toEqual(["Going to Baguio"]);
	expect(asked[1].body.turns.map((t) => t.who)).toEqual(["me", "orbit"]);
	expect(asked[1].body.cards).toHaveLength(2);
	await expect(panel.locator(".orbit-chat__turn--orbit")).toHaveCount(2);

	// Still there after the app is opened again.
	await page.reload();
	await face(page).click();
	await expect(panel.locator(".orbit-chat__turn--orbit")).toHaveCount(2);
});

test("a chat can be deleted from the list, and brought back", async ({ page }) => {
	await open(page);
	await face(page).click();
	const panel = chat(page);
	for (const words of ["First subject", "Second subject"]) {
		await panel.getByRole("button", { name: "New chat" }).click();
		await panel.getByRole("textbox", { name: "Message to Orbit" }).fill(words);
		await panel.getByRole("button", { name: "Send" }).click();
		await expect(panel.locator(".orbit-chat__turn--orbit")).toHaveCount(1);
	}
	await panel.getByRole("button", { name: "All chats" }).click();
	// The newest goes on; the one before it is done, by itself.
	await expect(panel.getByRole("heading", { level: 3 })).toHaveText(["Chats", "Done"]);
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("button", { name: "Delete First subject" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(1);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(2);
	await panel.getByRole("button", { name: "Delete First subject" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(1);
	await page.reload();
	await face(page).click();
	await panel.getByRole("button", { name: "All chats" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(1);
});

test("a message that gets no answer goes back in the box, and Orbit rests when the day's are used", async ({ page }) => {
	const reply = { status: 502, json: { error: "upstream" } };
	await open(page, { answer: reply });
	await face(page).click();
	const panel = chat(page);
	const box = panel.getByRole("textbox", { name: "Message to Orbit" });
	await box.fill("Are you there?");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByRole("alert")).toContainText("couldn't answer");
	await expect(box).toHaveValue("Are you there?");
	Object.assign(reply, { status: 429, json: { error: "daily_limit", retryAfter: 60 } });
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByText(/^Resting until/)).toBeVisible();
	await expect(panel.getByRole("button", { name: "Send" })).toBeDisabled();
	await expect(panel.getByRole("button", { name: "Play with Orbit" })).toBeDisabled();
});

test("the face is on Home, Cards and Index only; outside the chat or Escape closes it", async ({ page }, info) => {
	await open(page);
	for (const [hash, on] of [["#/index", true], ["#/canvas", false], ["#/settings", false], ["#/", true], [`#/note/${CARDS[0].id}`, false], ["#/cards", true]]) {
		await page.evaluate((h) => { location.hash = h; }, hash);
		await expect(face(page)).toBeVisible({ visible: on });
	}
	await face(page).click();
	await chat(page).getByRole("textbox", { name: "Message to Orbit" }).fill("Half a thou");
	if (info.project.name === "desktop") await page.mouse.click(1200, 400);
	else await page.keyboard.press("Escape");
	await expect(chat(page)).toBeHidden();
	await face(page).click();
	await expect(chat(page).getByRole("textbox", { name: "Message to Orbit" })).toHaveValue("Half a thou");
});

test("Ask Orbit on a card starts a chat with it; private and blocked cards don't have it", async ({ page }, info) => {
	test.skip(info.project.name === "phone", "The same rows, in the phone's sheet: menu-sheet.spec.js.");
	await open(page);
	const more = async (title) => {
		await page.locator(".cards .tile, .thread .tile, .tile").filter({ hasText: title }).first().click({ button: "right" });
		await page.locator(".pop").getByRole("menuitem", { name: "More" }).click();
	};
	await more("Blocked words");
	await expect(page.getByRole("menuitem", { name: /Copy ID/ })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: /Ask Orbit/ })).toHaveCount(0);
	await page.keyboard.press("Escape");
	await page.keyboard.press("Escape");
	await more("Lola's adobo");
	await page.getByRole("menuitem", { name: /Ask Orbit/ }).click();
	await expect(chat(page)).toBeVisible();
	await expect(chat(page).getByRole("button", { name: "Look at Lola's adobo" })).toBeVisible();
});

test("a long chat opens with its newest messages, and older ones come when asked for", async ({ page }) => {
	await open(page);
	const turns = Array.from({ length: 80 }, (_, i) => ({ id: `t${i}`, who: i % 2 ? "orbit" : "me", text: `Message ${i}` + (i % 2 ? `\n${"Words of an answer. ".repeat(30)}` : ""), at: new Date().toISOString() }));
	await settings(page, { settings: [["orbitChats", { chats: [{ id: "long", changedAt: new Date().toISOString(), title: "Long", notes: [], turns }], gone: {} }]] });
	await page.reload();
	await face(page).click();
	const rows = chat(page).locator(".orbit-chat__turn");
	await expect(rows).toHaveCount(30);
	// Its top stays in place, with Orbit in it.
	await expect(chat(page).getByRole("button", { name: "Play with Orbit" })).toBeInViewport({ ratio: 1 });
	expect(await chat(page).evaluate((el) => el.scrollTop)).toBe(0);
	await expect(chat(page).getByText("Message 79", { exact: true })).toBeInViewport();
	await chat(page).getByRole("button", { name: "Show older messages" }).click();
	await expect(rows).toHaveCount(60);
	await chat(page).getByRole("button", { name: "Show older messages" }).click();
	await expect(rows).toHaveCount(80);
	await expect(chat(page).getByRole("button", { name: "Show older messages" })).toHaveCount(0);
});

test("Orbit is off until it is turned on, and goes away when turned off", async ({ page }) => {
	await open(page, { on: false, hash: "#/orbit" });
	const toggle = page.getByRole("switch", { name: "Turn on Orbit" });
	await expect(toggle).not.toBeChecked();
	await expect(page.getByRole("radiogroup", { name: "Looks" })).toBeHidden();
	await page.evaluate(() => { location.hash = "#/cards"; });
	await page.waitForTimeout(1500); // longer than the app waits before it brings the face
	await expect(face(page)).toHaveCount(0);
	await page.evaluate(() => { location.hash = "#/orbit"; });
	await toggle.click();
	await expect(page.getByRole("radiogroup", { name: "Looks" })).toBeVisible();
	await page.evaluate(() => { location.hash = "#/cards"; });
	await expect(face(page)).toBeVisible();
	await page.evaluate(() => { location.hash = "#/orbit"; });
	await toggle.click();
	await page.evaluate(() => { location.hash = "#/cards"; });
	await expect(face(page)).toBeHidden();
});
