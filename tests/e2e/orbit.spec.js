// Orbit: picking its look in Settings, its floating face, and the chat (cards,
// answers, notes, the list, deleting). The AI and Google are stood in for.
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";
import { settle } from "./settle.js";

// Answers are there at once with less motion; how they come in has its own test.
test.use({ contextOptions: { reducedMotion: "reduce" } });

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
	// By way of a blank page: the app still open doesn't know these cards, and would leave a card's address for Home.
	await page.goto("http://localhost:8081/__test/blank");
	await page.goto(`http://localhost:8081/${hash}`);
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
	await settle(page);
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
	await expect(panel.locator(".cv-wall .tile")).toHaveAttribute("aria-pressed", "true");
	await panel.getByRole("button", { name: "Done (1)" }).click();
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
	await settle(page);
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
		await panel.getByRole("button", { name: "New chat", exact: true }).click();
		await panel.getByRole("textbox", { name: "Message to Orbit" }).fill(words);
		await panel.getByRole("button", { name: "Send" }).click();
		await expect(panel.locator(".orbit-chat__turn--orbit")).toHaveCount(1);
	}
	await panel.getByRole("button", { name: "All chats" }).click();
	// The newest goes on; the one before it is done, by itself.
	await expect(panel.getByRole("heading", { level: 3 })).toHaveText(["Chats", "Done"]);
	await settle(page);
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("button", { name: "Move to Trash: First subject" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(1);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(2);
	await panel.getByRole("button", { name: "Move to Trash: First subject" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(1);
	await page.reload();
	await face(page).click();
	await panel.getByRole("button", { name: "All chats" }).click();
	await expect(panel.locator(".orbit-chat__row")).toHaveCount(1);
});

test("a message that gets no answer goes back in the box, and Orbit rests when its messages are used up", async ({ page }) => {
	const reply = { status: 502, json: { error: "upstream" } };
	const asked = await open(page, { answer: reply });
	await face(page).click();
	const panel = chat(page);
	const box = panel.getByRole("textbox", { name: "Message to Orbit" });
	await box.fill("Are you there?");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByRole("alert")).toContainText("No answer came");
	await expect(box).toHaveValue("Are you there?");
	await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
	Object.assign(reply, { status: 429, json: { error: "used_up", retryAfter: 60 } });
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByText(/^Resting until/)).toBeVisible();
	await expect(panel.getByRole("button", { name: "Play with Orbit" })).toBeDisabled();
	// Asleep, it sends nothing more, but what it can do by itself still works.
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByRole("alert")).toContainText("can't ask the AI until");
	await expect(box).toHaveValue("Are you there?");
	await box.fill("find my adobo cards");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByText("1 card found")).toBeVisible();
	await expect(panel.getByText(/^Resting until/)).toBeVisible();
	expect(asked).toHaveLength(2);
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

test("an answer's pieces: code to copy, a callout, a note to save, quick replies", async ({ page }) => {
	const asked = await open(page, {
		answer: { status: 200, json: { answer: "*Trip to Baguio* is **close**.\n\n```js\nlet bus = 1;\n```\n\n> [!tip] Go early", actions: [{ do: "create", cards: [], title: "Packing", text: "- [ ] Jacket", words: "" }, { do: "delete", cards: [1], title: "", text: "", words: "" }], replies: ["Tell me more"], notes: [] } },
	});
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("Plan it aaaa1111");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.locator("em").first()).toHaveText("Trip to Baguio");
	await expect(panel.locator(".orbit-code code")).toHaveText("let bus = 1;");
	await expect(panel.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
	await expect(panel.locator(".orbit-callout")).toContainText("Go early");
	await settle(page);
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	// Nothing was made or deleted by the answer itself.
	const titles = () => page.evaluate(() => new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => { r.result.close(); done(q.result.map((n) => n.title).sort()); }; }; }));
	expect(await titles()).toEqual(["Blocked words", "Lola's adobo", "Secret plan", "Trip to Baguio"]);
	await panel.getByRole("button", { name: "Save note" }).click();
	await expect(panel.getByText("Saved", { exact: true })).toBeVisible();
	await expect.poll(titles).toContain("Packing");
	await panel.getByRole("button", { name: "Move to Trash" }).click();
	await expect.poll(titles).not.toContain("Trip to Baguio");
	await page.getByRole("button", { name: "Undo" }).click();
	await expect.poll(titles).toContain("Trip to Baguio");
	await panel.getByRole("button", { name: "Tell me more" }).click();
	await expect.poll(() => asked.length).toBe(2);
	expect(asked[1].body.question).toBe("Tell me more");
});

test("cards it finds can be ticked and added to the chat, never a private one", async ({ page }) => {
	const asked = await open(page, { answer: { status: 200, json: { answer: "Looking for it.", actions: [{ do: "find", cards: [], title: "", text: "", words: "bay leaf" }], replies: [], notes: [] } } });
	await settings(page, { notes: Array.from({ length: 9 }, (_, i) => card(`eeee${1000 + i}-0000-4000-8000-000000000001`, { title: `Stew ${i}`, body: "A bay leaf goes in.", tags: i === 8 ? ["private"] : [] })) });
	await page.reload();
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("Which ones have bay leaf?");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByText("9 cards found")).toBeVisible();
	await expect(panel.locator("[data-tick]")).toHaveCount(5);
	await panel.getByRole("button", { name: "Show 4 more" }).click();
	await expect(panel.locator("[data-tick]")).toHaveCount(9);
	await settle(page);
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("checkbox", { name: "Pick Lola's adobo" }).check();
	await panel.getByRole("button", { name: "Add 1 card" }).click();
	// Six more fit; then the boxes that are left can't be ticked.
	await panel.getByRole("button", { name: "Add first 6" }).click();
	await expect(panel.getByText("This chat is full (7 cards)")).toBeVisible();
	await expect(panel.locator("[data-tick]:not(:checked):disabled")).toHaveCount(2);
	await panel.getByRole("button", { name: "Send" }).click();
	await expect.poll(() => asked.length).toBe(2);
	expect(asked[1].body.cards).toHaveLength(7);
});

test("an answer that comes while the chat is closed leaves a red dot until it is seen", async ({ page }) => {
	await open(page);
	let go;
	const wait = new Promise((done) => (go = done));
	await page.route("**/api/summarize", async (route) => { await wait; await route.fulfill({ json: { answer: "Done thinking.", actions: [], replies: [], notes: [] } }); });
	await face(page).click();
	await chat(page).getByRole("textbox", { name: "Message to Orbit" }).fill("Think hard");
	await chat(page).getByRole("button", { name: "Send" }).click();
	await chat(page).getByRole("button", { name: "Close" }).click();
	go();
	await expect(page.getByRole("button", { name: "Chat with Orbit, which has a new answer" })).toBeVisible();
	await page.reload();
	await page.getByRole("button", { name: "Chat with Orbit, which has a new answer" }).click();
	await expect(chat(page).getByText("Done thinking.")).toBeVisible();
	await expect(page.locator("html")).not.toHaveClass(/orbit-unread/);
});

test("the chat is a main tab in Canvas's place, under the name it was given, and the bubble can be hidden", async ({ page }, info) => {
	await open(page, { hash: "#/orbit" });
	await page.getByRole("textbox", { name: "Name" }).fill("Luna");
	await page.getByRole("textbox", { name: "Name" }).press("Enter");
	await page.getByRole("switch", { name: "Show the floating bubble" }).click();
	await page.evaluate(() => { location.hash = "#/cards"; });
	const places = page.getByRole("navigation", { name: "Places" }).filter({ visible: true }).last();
	await expect(places.getByRole("button", { name: "Canvas" })).toBeHidden();
	await places.getByRole("button", { name: "Luna" }).click();
	const panel = page.getByRole("region", { name: "Luna" });
	await expect(panel).toBeVisible();
	await expect(places.getByRole("button", { name: "Luna" })).toHaveAttribute("aria-current", "page");
	await expect(panel.getByRole("button", { name: "Close" })).toBeHidden();
	await settle(page);
	expect((await new AxeBuilder({ page }).include('[data-page="chat"]').analyze()).violations).toEqual([]);
	await panel.getByRole("textbox", { name: "Message to Luna" }).fill("Hello");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.locator(".orbit-chat__turn--orbit")).toHaveCount(1);
	// The tabs stay under it on a phone.
	if (info.project.name === "phone") await expect(places.getByRole("button", { name: "Home" })).toBeInViewport();
	await places.getByRole("button", { name: "Cards" }).click();
	await expect(panel).toBeHidden();
	await expect(page.locator(".orbit-fab")).toBeHidden();
});

test("Ask Orbit has Same Space's place on an open card; Same Space is small beside it", async ({ page }) => {
	await open(page, { hash: `#/note/${CARDS[0].id}` });
	await page.getByRole("button", { name: "Ask Orbit" }).click();
	await expect(chat(page).getByRole("button", { name: "Look at Trip to Baguio" })).toBeVisible();
	await chat(page).getByRole("button", { name: "Close" }).click();
	await expect(page.locator("#reader-space-small .reader__space-btn")).toBeVisible();
	// One it may not read keeps Same Space where it was.
	await page.evaluate((id) => { location.hash = `#/note/${id}`; }, CARDS[3].id);
	await expect(page.locator("#reader-space .reader__space-btn")).toBeVisible();
	await expect(page.getByRole("button", { name: "Ask Orbit" })).toHaveCount(0);
});

const stored = (page, store, key) => page.evaluate(([store, key]) => new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).get(key); q.onsuccess = () => { r.result.close(); done(q.result?.value ?? q.result); }; }; }), [store, key]);
const indexNames = async (page) => ((await stored(page, "settings", "indexes")) || []).map((x) => `${x.name}: ${x.entries.length}`).sort();

test("lost cards get a home with no message sent: the Index that fits, or one picked", async ({ page }) => {
	const asked = await open(page);
	const entry = (n) => ({ kind: "note", id: `eeee${n}-0000-4000-8000-000000000001`, addedAt: at });
	await settings(page, {
		notes: [1000, 1001, 1002].map((n) => card(`eeee${n}-0000-4000-8000-000000000001`, { title: `Tea ${n}`, body: "Leaves.", tags: ["tea"] })),
		settings: [["indexes", [{ id: "ix-tea", name: "Tea shelf", createdAt: at, updatedAt: at, entries: [entry(1000), entry(1001)] }]]],
	});
	await page.reload();
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("button", { name: "Find lost cards" }).click();
	// Tea 1002, the trip and the adobo; the private and the blocked card are never named.
	await expect(panel.getByText("3 cards in no Index")).toBeVisible();
	await expect(panel.locator(".orbit-found__row")).toHaveCount(3);
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("button", { name: "Put in Tea shelf: Tea 1002" }).click();
	await expect(panel.getByText("2 cards in no Index")).toBeVisible();
	await expect(panel.getByText("In Tea shelf")).toBeVisible();
	await expect.poll(() => indexNames(page)).toEqual(["Tea shelf: 3"]);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(panel.getByText("3 cards in no Index")).toBeVisible();
	await expect.poll(() => indexNames(page)).toEqual(["Tea shelf: 2"]);
	await panel.getByRole("button", { name: "Pick an Index for Lola's adobo" }).click();
	await page.locator(".index-pick__row").filter({ hasText: "Tea shelf" }).click();
	await page.getByRole("button", { name: "Done", exact: true }).click();
	await expect(panel.getByText("2 cards in no Index")).toBeVisible();
	await expect(panel).toBeVisible();
	expect(asked).toHaveLength(0);
});

test("an Index from a chat holds the cards left ticked, and can be undone", async ({ page }) => {
	await open(page, { answer: { status: 200, json: { answer: "Getting your stew cards together.", actions: [{ do: "gather", cards: [], title: "Stews", text: "", words: "bay leaf" }], replies: [], notes: [] } } });
	await settings(page, { notes: Array.from({ length: 9 }, (_, i) => card(`eeee${1000 + i}-0000-4000-8000-000000000001`, { title: `Stew ${i}`, body: "A bay leaf goes in.", tags: i === 8 ? ["private"] : [] })) });
	await page.reload();
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("Which stews would go well in one list?");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.getByRole("button", { name: "Make Index with 9 cards" })).toBeVisible();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	expect(await indexNames(page)).toEqual([]);
	await panel.getByRole("button", { name: "Show 4 more" }).click();
	await panel.getByRole("checkbox", { name: "Pick Lola's adobo" }).uncheck();
	await panel.getByRole("button", { name: "Make Index with 8 cards" }).click();
	await expect(panel.getByText("Added to the Index")).toBeVisible();
	await expect(panel.locator(".orbit-found__row")).toHaveCount(8);
	await expect.poll(() => indexNames(page)).toEqual(["Stews: 8"]);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(panel.getByRole("button", { name: "Make Index with 8 cards" })).toBeVisible();
	await expect.poll(() => indexNames(page)).toEqual([]);
});

test("plain asks are answered on the device, and the AI can be asked instead", async ({ page }) => {
	const asked = await open(page);
	await face(page).click();
	const panel = chat(page);
	const say = async (text) => {
		await panel.getByRole("textbox", { name: "Message to Orbit" }).fill(text);
		await panel.getByRole("button", { name: "Send" }).click();
	};
	await say("Find my adobo cards");
	await expect(panel.getByText("1 card found")).toBeVisible();
	await expect(panel.getByRole("button", { name: "Ask the AI instead" })).toBeVisible();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	// A change still waits for its button.
	await say("tag aaaa1111 as travel");
	await expect(panel.getByText("#travel")).toBeVisible();
	expect((await stored(page, "notes", CARDS[0].id)).tags).toEqual([]);
	await panel.getByRole("button", { name: "Add tags" }).click();
	await expect.poll(async () => (await stored(page, "notes", CARDS[0].id)).tags).toEqual(["travel"]);
	await say("what is left?");
	await expect(panel.getByText("1 of 2 left in")).toBeVisible();
	expect(asked).toHaveLength(0);
	await panel.getByRole("button", { name: "Ask the AI instead" }).last().click();
	await expect(panel.getByText("It is the one box left")).toBeVisible();
	expect(asked).toHaveLength(1);
	expect(asked[0].body).toMatchObject({ question: "what is left?", cards: [{ title: "Trip to Baguio" }] });
	// What the AI answered doesn't offer to ask it.
	await expect(panel.locator(".orbit-chat__acts").last().getByRole("button")).toHaveCount(5);
	// Nothing found here: the AI may know other words for it.
	await say("find my coffee cards");
	await expect.poll(() => asked.length).toBe(2);
});

test("a card comes back on the day asked for, or another one picked", async ({ page }) => {
	const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
	await open(page);
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("Show me this in three days aaaa1111");
	await panel.getByRole("button", { name: "Send" }).click();
	await panel.getByRole("button", { name: "Other day" }).click();
	await page.getByPlaceholder("Dec 25, or tomorrow").fill("tomorrow");
	await page.getByPlaceholder("Dec 25, or tomorrow").press("Enter");
	await expect(panel).toBeVisible();
	await panel.getByRole("button", { name: "Set the day" }).click();
	await expect(panel.getByText("Day set")).toBeVisible();
	await expect.poll(async () => (await stored(page, "notes", CARDS[0].id)).backOn).toBe(day(1));
});

test("one tap keeps an answer as a note that links its cards", async ({ page }) => {
	await open(page);
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("What should I do first? aaaa1111");
	await panel.getByRole("button", { name: "Send" }).click();
	await panel.getByRole("button", { name: "Save as a note" }).click();
	await expect(panel.getByRole("button", { name: "Open its note" })).toBeVisible();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("button", { name: "Open its note" }).click();
	await expect(page).toHaveURL(/#\/note\//);
	const id = page.url().split("note/")[1];
	expect(await stored(page, "notes", id)).toMatchObject({ title: "What should I do first? aaaa1111", body: "Book the bus.\n- It is the one box left\n\nCards used: [[aaaa1111]]" });
});

test("once a week a new chat starts with a look back, until it is skipped", async ({ page }) => {
	const asked = await open(page);
	const now = new Date().toISOString();
	await settings(page, { notes: [1, 2].map((n) => card(`ffff100${n}-0000-4000-8000-000000000001`, { title: `New tea ${n}`, tags: ["tea"], createdAt: now, updatedAt: now })) });
	await page.reload();
	await face(page).click();
	const panel = chat(page);
	await expect(panel.getByText("2 cards saved")).toBeVisible();
	await expect(panel.getByText("2 of them are tagged tea.")).toBeVisible();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("button", { name: "Give them a home" }).click();
	await expect(panel.locator(".orbit-found__row")).toHaveCount(2);
	await panel.getByRole("button", { name: "New chat", exact: true }).click();
	await panel.getByRole("button", { name: "Skip" }).click();
	await expect(panel.getByText("2 cards saved")).toBeHidden();
	await expect.poll(async () => (await stored(page, "settings", "orbitWeek"))?.skipped).toBe(true);
	await page.reload();
	await face(page).click();
	await panel.getByRole("button", { name: "New chat", exact: true }).click();
	await expect(panel.getByRole("button", { name: "Find lost cards" })).toBeVisible();
	await expect(panel.getByText("2 cards saved")).toBeHidden();
	expect(asked).toHaveLength(0);
});

test("a new answer comes in word by word, then a skeleton, then its box; a tap shows it all", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await open(page, { answer: { status: 200, json: { answer: "Here is a short note for the trip you asked me about.", actions: [{ do: "create", cards: [], title: "Packing", text: "- [ ] Jacket", words: "" }], replies: [], notes: [] } } });
	await face(page).click();
	const panel = chat(page);
	const send = async () => {
		await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("Plan it");
		await panel.getByRole("button", { name: "Send" }).click();
		await expect(panel.locator(".orbit-fade").first()).toBeVisible();
	};
	const save = panel.getByRole("button", { name: "Save note" }).last();
	await send();
	await expect(save).toBeHidden();
	await expect(panel.locator(".orbit-skeleton")).toBeVisible();
	await expect(save).toBeHidden();
	await expect(save).toBeVisible({ timeout: 8000 });
	await expect(panel.locator(".orbit-skeleton")).toBeHidden();
	await send();
	await panel.locator(".orbit-chat__answer").filter({ has: page.locator(".orbit-fade") }).first().click();
	await expect(save).toBeVisible({ timeout: 500 });
	await expect(panel.locator(".orbit-skeleton")).toHaveCount(0);
});

test("an answer on its way can be stopped, and the message comes back", async ({ page }) => {
	await open(page);
	await page.route("**/api/summarize", () => {}); // never answers
	await face(page).click();
	const panel = chat(page);
	const box = panel.getByRole("textbox", { name: "Message to Orbit" });
	await box.fill("Wait, not this");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect(panel.locator(".orbit-chat__dots")).toBeVisible();
	await page.waitForTimeout(700); // sooner, it would be a double click
	await panel.getByRole("button", { name: "Stop" }).click();
	await expect(box).toHaveValue("Wait, not this");
	await expect(panel.locator(".orbit-chat__dots")).toHaveCount(0);
	await expect(panel.getByRole("alert")).toHaveCount(0);
	await expect(panel.getByRole("button", { name: "Send" })).toBeEnabled();
});

test("old messages have their day, the newest is one tap away, and a chat can be found by its words", async ({ page }) => {
	await open(page);
	const day = (d) => new Date(Date.now() - d * 864e5).toISOString();
	const made = (id, d, text) => ({ id, changedAt: day(d), title: `Chat ${id}`, notes: [], turns: [{ id: `${id}q`, who: "me", text: "Hm", at: day(d) }, { id: `${id}a`, who: "orbit", text, at: day(d) }] });
	const long = made("one", 0, "Words of an answer. ".repeat(200));
	long.turns.unshift({ id: "old", who: "me", text: "Before", at: day(1) });
	await settings(page, { settings: [["orbitChats", { chats: [long, ...[2, 3, 4, 5, 6].map((d) => made(`n${d}`, d, d === 4 ? "Oolong is best" : "Hi"))], gone: {} }]] });
	await page.reload();
	await face(page).click();
	const panel = chat(page);
	await expect(panel.locator(".orbit-chat__day")).toHaveText(["Yesterday", "Today"]);
	await expect(panel.locator(".orbit-chat__mood")).toHaveText("Chat one");
	await panel.getByRole("button", { name: "Go to the newest message" }).click();
	await expect(panel.getByRole("button", { name: "Save as a note" })).toBeInViewport();
	await expect(panel.getByRole("button", { name: "Go to the newest message" })).toBeHidden();
	await panel.getByRole("button", { name: "All chats" }).click();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await panel.getByRole("searchbox", { name: "Find a chat" }).fill("oolong");
	await expect(panel.locator(".orbit-chat__row:visible")).toHaveCount(1);
	await panel.getByRole("searchbox", { name: "Find a chat" }).fill("zzz");
	await expect(panel.getByText("No chat says that.")).toBeVisible();
});

test("an answer can be given a heart, and found again in the list of hearts", async ({ page }) => {
	await open(page);
	const at = new Date().toISOString();
	const turns = Array.from({ length: 80 }, (_, i) => ({ id: `t${i}`, who: i % 2 ? "orbit" : "me", text: i === 1 ? "**Oolong** is best" : `Words ${i}`, at }));
	await settings(page, { settings: [["orbitChats", { chats: [{ id: "one", changedAt: at, title: "Teas", notes: [], turns }], gone: {} }]] });
	await page.reload();
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("button", { name: "Show older messages" }).click();
	await panel.getByRole("button", { name: "Show older messages" }).click();
	await panel.getByRole("button", { name: "Heart", exact: true }).first().click();
	await expect(panel.getByRole("button", { name: "Take the heart off" })).toHaveAttribute("aria-pressed", "true");
	await page.reload();
	await face(page).click();
	await panel.getByRole("button", { name: "All chats" }).click();
	await panel.getByRole("button", { name: "Hearts (1)" }).click();
	await expect(panel.getByText("Oolong is best")).toBeVisible();
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	// A tap goes to it, far back in its chat.
	await panel.getByText("Oolong is best").click();
	await expect(panel.locator('.orbit-chat__turn[data-turn="t1"]')).toBeInViewport();
	await panel.getByRole("button", { name: "All chats" }).click();
	await panel.getByRole("button", { name: "Hearts (1)" }).click();
	await panel.getByRole("button", { name: "Take the heart off" }).click();
	await expect(panel.getByText("No hearts yet")).toBeVisible();
});

test("a reply carries the answer it is about, here or in a new chat", async ({ page }) => {
	const asked = await open(page);
	await face(page).click();
	const panel = chat(page);
	const box = panel.getByRole("textbox", { name: "Message to Orbit" });
	await box.fill("Plan it");
	await panel.getByRole("button", { name: "Send" }).click();
	await panel.getByRole("button", { name: "Reply", exact: true }).click();
	await expect(box).toBeFocused();
	await expect(panel.locator(".orbit-chat__quoting")).toContainText("Book the bus.");
	// Even an ask it knows by itself is about the answer now.
	await box.fill("summarize this");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect.poll(() => asked.length).toBe(2);
	expect(asked[1].body).toMatchObject({ question: "summarize this", about: "Book the bus.\n- It is the one box left" });
	await expect(panel.locator(".orbit-chat__quoting")).toBeHidden();
	await expect(panel.locator(".orbit-chat__quote")).toContainText("Book the bus.");
	await panel.getByRole("button", { name: "New chat with this answer" }).last().click();
	await expect(panel.locator(".orbit-chat__turn")).toHaveCount(0);
	await expect(panel.locator(".orbit-chat__quoting")).toBeVisible();
	await box.fill("Go on");
	await panel.getByRole("button", { name: "Send" }).click();
	await expect.poll(() => asked.length).toBe(3);
	expect(asked[2].body).toMatchObject({ turns: [], about: "Book the bus.\n- It is the one box left" });
});

test("long pieces can be made short, Copy stays with long code, and the chat can fill the screen", async ({ page }, info) => {
	const code = Array.from({ length: 90 }, (_, i) => `line ${i}`).join("\n");
	const text = Array.from({ length: 14 }, (_, i) => `Step ${i}`).join("\n");
	await open(page, { answer: { status: 200, json: { answer: `${text.replace(/^/gm, "- ")}\n\n\`\`\`js\n${code}\n\`\`\``, actions: [{ do: "create", cards: [], title: "Steps", text, words: "" }], replies: [], notes: [] } } });
	await face(page).click();
	const panel = chat(page);
	await panel.getByRole("textbox", { name: "Message to Orbit" }).fill("Plan it");
	await panel.getByRole("button", { name: "Send" }).click();
	const list = panel.locator(".orbit-chat__answer > .orbit-fold");
	const tall = async (l) => (await l.boundingBox()).height;
	const before = await tall(list);
	await list.getByRole("button", { name: "Show less" }).click();
	expect(await tall(list)).toBeLessThan(before - 100);
	// The note to save begins short; code is never cut.
	await expect(panel.locator(".orbit-box").getByRole("button", { name: "Show more" })).toBeVisible();
	await expect(panel.locator(".orbit-code").getByRole("button", { name: /^Show/ })).toHaveCount(0);
	await panel.locator(".orbit-chat__talk").evaluate((t) => { t.scrollTop = t.querySelector(".orbit-code").offsetTop + 900; });
	await expect(panel.locator(".orbit-code__copy")).toBeInViewport({ ratio: 1 });
	const full = panel.getByRole("button", { name: "Full screen" });
	if (info.project.name === "phone") return expect(full).toBeHidden();
	await full.click();
	await expect.poll(() => panel.boundingBox()).toEqual({ x: 0, y: 0, width: 1422, height: 800 });
	expect((await new AxeBuilder({ page }).include("#orbit-chat").analyze()).violations).toEqual([]);
	await page.keyboard.press("Escape");
	await expect(panel).toBeVisible();
	await expect.poll(async () => (await panel.boundingBox()).width).toBe(400);
});

test("Orbit gets the pictures inside an article, from sites that don't share them with a page", async ({ page }) => {
	const asked = await open(page);
	const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
	const files = [];
	await page.route("**/api/article", (route) => {
		const { url, mode } = route.request().postDataJSON();
		files.push(`${mode} ${url}`);
		return url.endsWith("gone.png") ? route.fulfill({ status: 404, json: {} }) : route.fulfill({ contentType: "image/png", body: png });
	});
	const at = "2026-12-20T08:00:00.000Z";
	const article = { url: "https://news.test/tea", link: "https://news.test/tea", title: "All about tea", source: "news.test", type: "article", status: "ok" };
	await settings(page, { notes: [{ id: "art11111-0000-4000-8000-000000000001", title: "", body: "Hello\n\n![Gone](https://news.test/gone.png)\n\n![A cup](https://news.test/cup.png)\n\nBye", createdAt: at, updatedAt: at, dayKey: "2026-12-20", tags: [], article }] });
	await page.reload();
	await face(page).click();
	const box = chat(page).getByRole("textbox", { name: "Message to Orbit" });
	await box.fill("What color is the cup? art11111");
	await chat(page).getByRole("button", { name: "Send" }).click();
	await expect.poll(() => asked.length).toBe(1);
	expect(files).toEqual(["file https://news.test/gone.png", "file https://news.test/cup.png"]);
	expect(asked[0].body.pictures).toHaveLength(1);
	expect(asked[0].body.pictures[0]).toMatch(/^data:image\/jpeg;base64,/);
	expect(asked[0].body.pictureCards).toEqual([1]);
	expect(asked[0].body.cards[0].text).toContain("[Picture 1: A cup]");
	expect(asked[0].body.cards[0].text).toContain("[A picture you were not given: Gone]");
});
