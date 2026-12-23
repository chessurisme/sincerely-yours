// Indexes: suggested from a tag, made only on a yes, kept up by the Smart
// Indexer, corrected with one tap, nested, and ordered by hand in My order.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { settle } from "./settle.js";
import { mkdirSync } from "node:fs";

const day = (d) => `2026-01-${String(d).padStart(2, "0")}T09:00:00.000Z`;
const card = (id, title, tags, d) => ({ id, title, body: `${title}.`, tags, createdAt: day(d), updatedAt: day(d), dayKey: day(d).slice(0, 10) });
const trips = ["Lisbon", "Kyoto", "Oaxaca", "Tallinn", "Hanoi", "Marrakesh", "Reykjavik", "Cusco", "Tbilisi"].map((city, i) => card(`trip-${i}`, `Notes from ${city}`, ["travel"], i + 1));
const SHOTS = process.env.SHOTS || "";
async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
}

// ADA: the Index pages pass the same WCAG A/AA checks as the rest of the app.
async function axe(page) {
	await page.evaluate(() => document.fonts.ready);
	await settle(page);
	const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
	return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, why: n.failureSummary })) }));
}

async function writeNotes(page, notes, fresh = true, settings = {}) {
	await page.evaluate(async ({ notes, fresh, settings }) => {
		const database = await new Promise((resolve, reject) => {
			// A fresh origin makes the stores; later, the app's own version is opened as it is.
			const request = fresh ? indexedDB.open("sincerely-yours", 5) : indexedDB.open("sincerely-yours");
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			for (const [key, value] of Object.entries(settings)) transaction.objectStore("settings").put({ key, value });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	}, { notes, fresh, settings });
}

async function stored(page, id) {
	return page.evaluate((id) => new Promise((resolve, reject) => {
		const request = indexedDB.open("sincerely-yours");
		request.onsuccess = () => { const database = request.result, row = database.transaction("notes").objectStore("notes").get(id); row.onsuccess = () => { database.close(); resolve(row.result ?? null); }; row.onerror = () => reject(row.error); };
		request.onerror = () => reject(request.error);
	}), id);
}

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("a suggested Index is made only on a yes, then kept up and corrected", async ({ page, context }) => {
	test.setTimeout(90000);
	const phone = page.viewportSize().width < 900;
	await page.goto("/__test/blank");
	// The person's own first Index, holding one travel card: suggestions only start after one, and only for related topics.
	const favorites = { id: "favorites", name: "Favorites", entries: [{ kind: "note", id: "trip-0", addedAt: day(1), by: "you" }], createdAt: day(1), updatedAt: day(1), approvedAt: day(1) };
	await writeNotes(page, [...trips, card("soup", "Lentil soup", ["food"], 2)], true, { indexes: [favorites] });
	await page.goto("/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();

	const homeIndex = page.locator(".door__index");
	if (phone) await homeIndex.click();
	else await page.locator('#side [data-nav="index"]').click();
	await expect(page).toHaveURL(/#\/index$/);
	// Ideas are one quiet line under the list, and nothing is made before the person says yes.
	const idea = page.getByRole("button", { name: "1 idea for a new Index" });
	await expect(idea).toBeVisible();
	// The first view is the plain list of Indexes, one row each.
	const listRows = page.locator(".index-list__row");
	await expect(listRows).toHaveCount(1);
	await expect(listRows.first()).toContainText("Favorites");
	await shot(page, "index-suggestion");
	expect(await axe(page), "the Index list").toEqual([]);

	// Edit first, with a name of one's own.
	await idea.click();
	await expect(page.locator(".index-idea")).toContainText("9 cards tagged #travel");
	await shot(page, "index-ideas");
	expect(await axe(page), "the ideas").toEqual([]);
	await page.getByRole("button", { name: "Edit Travel first" }).click();
	await page.locator(".index-create__name").fill("Trips");
	await page.getByRole("button", { name: "Create Index" }).click();
	await expect(page.locator("#index-title")).toHaveText("Trips");
	await page.goto("/#/index");
	await expect(idea).toHaveCount(0);
	await expect(listRows).toHaveCount(2);
	const tripsRow = listRows.filter({ hasText: "Trips" });
	await expect(tripsRow).toContainText("9 cards · follows #travel");

	// Its page: the cards, each with its short ID, as the app's Copy ID gives it.
	await tripsRow.click();
	await expect(page).toHaveURL(/#\/index\/.+/);
	await expect(page.locator("#index-title")).toHaveText("Trips");
	const leaves = page.locator(".index-tree__leaf");
	await expect(leaves).toHaveCount(9);
	await expect(leaves.first()).toContainText("Notes from Tbilisi");
	await expect(leaves.first().locator(".index-tree__id")).toHaveText("trip8");
	await shot(page, "index-tree");

	// The card's "···" removes it from this Index, and only the Index (beside Delete).
	await page.locator(".index-tree").getByRole("button", { name: "More for Notes from Tbilisi" }).click();
	await page.getByRole("menuitem", { name: "Remove in Index" }).click();
	await expect(leaves).toHaveCount(8);
	expect((await stored(page, "trip-8"))?.title).toBe("Notes from Tbilisi");

	// A new travel card arrives (from another tab): the Smart Indexer adds it, and not the one taken off.
	const other = await context.newPage();
	await other.goto("/__test/blank");
	await writeNotes(other, [{ ...card("trip-new", "Notes from Valparaíso", ["travel"], 1), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }], false);
	await other.evaluate(() => new BroadcastChannel("sincerely-yours-data").postMessage({ changed: true }));
	await other.close();
	await expect(leaves).toHaveCount(9, { timeout: 20000 });
	await expect(leaves.first()).toContainText("Notes from Valparaíso");
	await expect(page.locator(".index-tree").getByText("Notes from Tbilisi")).toHaveCount(0);

	// A section inside: an Index in the Index, open where it was made.
	await page.getByRole("button", { name: "Add", exact: true }).click();
	await page.getByRole("menuitem", { name: "New section" }).click();
	await page.locator(".index-create__name").fill("Europe");
	await page.getByRole("button", { name: "Add section" }).click();
	const europe = page.getByRole("button", { name: /^Europe/ });
	await expect(europe).toHaveAttribute("aria-expanded", "true");
	await expect(page.locator(".index-tree__empty")).toBeVisible();
	await page.locator(".index-tree").getByRole("button", { name: "More for Europe" }).click();
	await page.getByRole("menuitem", { name: "Add cards" }).click();
	await page.locator("#sheet-body").getByRole("button", { name: "Notes from Lisbon", exact: true }).click();
	await page.locator("#sheet-body").getByRole("button", { name: "Notes from Tallinn", exact: true }).click();
	await page.getByRole("button", { name: "Done" }).click();
	// Sections come before cards; Lisbon is now in both Trips and Europe.
	await expect(page.locator(".index-tree > li").first()).toContainText("Europe");
	await expect(page.locator(".index-tree__leaf", { hasText: "Notes from Lisbon" })).toHaveCount(2);
	await shot(page, "index-sections");
	expect(await axe(page), "the Index tree").toEqual([]);

	// Folded shut and open again.
	await europe.click();
	await expect(leaves).toHaveCount(9);
	await europe.click();
	await expect(leaves).toHaveCount(11);

	// My order (Sort in the Index's "…"): its top rows get grips to put them in order by hand.
	const rows = page.locator(".index-tree > li");
	await expect(page.locator(".index-tree__grip")).toHaveCount(0);
	await page.locator(".index-info").getByRole("button", { name: "More for Trips" }).click();
	await page.getByRole("menuitem", { name: "Sort" }).click();
	await page.getByRole("menuitemradio", { name: "My order" }).click();
	// The section leads as it did; Valparaíso comes next and steps down one.
	await expect(rows.nth(0)).toContainText("Europe");
	await expect(rows.nth(1)).toContainText("Notes from Valparaíso");
	await page.getByRole("button", { name: /^Move Notes from Valparaíso/ }).press("ArrowDown");
	await expect(rows.nth(2)).toContainText("Notes from Valparaíso");
	expect(await axe(page), "one Index").toEqual([]);

	// Held and dragged onto a section's row, a card moves into that section.
	const tallinn = page.locator(".index-tree > .index-tree__leaf", { hasText: "Notes from Tallinn" }).locator(".index-tree__card");
	const target = page.locator(".index-tree > .index-tree__branch > .index-tree__row");
	const from = await tallinn.boundingBox();
	const to = await target.boundingBox();
	await page.mouse.move(from.x + 40, from.y + from.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(600);
	await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
	await expect(page.locator(".index-drop--into")).toHaveCount(1);
	await page.mouse.up();
	await expect(page.locator(".index-tree > .index-tree__leaf", { hasText: "Notes from Tallinn" })).toHaveCount(0);
	await expect(page.locator(".index-tree__group .index-tree__leaf", { hasText: "Notes from Tallinn" })).toHaveCount(1);

	// An Index with things in it asks for its name before it goes.
	await page.locator(".index-info").getByRole("button", { name: "More for Trips" }).click();
	await page.getByRole("menuitem", { name: "Delete Index" }).click();
	const confirm = page.locator(".sheet__actions").getByRole("button", { name: "Delete Index" });
	await expect(confirm).toBeDisabled();
	await page.getByRole("textbox", { name: "Type Trips to delete it" }).fill("Trips");
	await confirm.click();
	await expect(page).toHaveURL(/#\/index$/);
	await expect(page.locator(".index-list__row", { hasText: "Trips" })).toHaveCount(0);
	// Its section stays, now an Index of its own at the top.
	await expect(page.locator(".index-list__row", { hasText: "Europe" })).toHaveCount(1);
	expect((await stored(page, "trip-1"))?.title).toBe("Notes from Kyoto");
});

test("an Index shared as a file comes back as new cards, private ones left out", async ({ page }, info) => {
	test.setTimeout(60000);
	await page.goto("/__test/blank");
	const beach = card("beach", "Beach day", ["travel"], 3);
	const shells = { ...card("shells", "Shells we found", [], 3), parentId: "beach", childOrder: 1 };
	const secret = card("secret", "Hotel codes", ["private"], 4);
	const trip = { id: "trip", name: "Trip to Hawaii", entries: ["beach", "secret", "trip-1"].map((id) => ({ kind: "note", id, addedAt: day(5), by: "you" })), createdAt: day(5), updatedAt: day(5), approvedAt: day(5) };
	await writeNotes(page, [beach, shells, secret, trips[1]], true, { indexes: [trip] });
	await page.goto("/#/index/trip");
	await expect(page.locator(".index-info__title")).toHaveText("Trip to Hawaii");

	await page.getByRole("button", { name: "More for Trip to Hawaii" }).click();
	await page.getByRole("menuitem", { name: /Share as a file/ }).click();
	const sheet = page.locator("#sheet");
	await expect(sheet).toContainText("1 private card is in this Index");
	await shot(page, "share-index-ask");
	expect(await axe(page), "the share sheet").toEqual([]);
	const saving = page.waitForEvent("download");
	await sheet.getByRole("button", { name: "Save without private cards" }).click();
	const download = await saving;
	expect(download.suggestedFilename()).toBe("Trip to Hawaii.sy-index.zip");
	const file = info.outputPath("trip.sy-index.zip");
	await download.saveAs(file);

	await page.goto("/#/index");
	const picking = page.waitForEvent("filechooser");
	await page.locator("#index-import").click();
	await (await picking).setFiles(file);
	await expect(sheet).toContainText("This adds the Index with 3 cards to your account, as new cards.");
	await shot(page, "share-index-add");
	await sheet.getByRole("button", { name: "Add Index" }).click();
	await expect(page).toHaveURL(/#\/index\/(?!trip$)[\w-]+$/);
	await expect(page.locator(".index-info__title")).toHaveText("Trip to Hawaii");
	await shot(page, "share-index-added");
	// A copy: the old Index and its cards stay as they were, the private card isn't copied.
	await page.goto("/#/index");
	await expect(page.locator(".index-list__row", { hasText: "Trip to Hawaii" })).toHaveCount(2);
	expect((await stored(page, "beach")).title).toBe("Beach day");
	const all = await page.evaluate(() => new Promise((resolve) => {
		const request = indexedDB.open("sincerely-yours");
		request.onsuccess = () => { const row = request.result.transaction("notes").objectStore("notes").getAll(); row.onsuccess = () => resolve(row.result); };
	}));
	expect(all.filter((n) => n.title === "Hotel codes")).toHaveLength(1);
	const newBeach = all.find((n) => n.title === "Beach day" && n.id !== "beach");
	expect(all.find((n) => n.title === "Shells we found" && n.id !== "shells").parentId).toBe(newBeach.id);
});

const entry = (kind, id, d = 5) => ({ kind, id, addedAt: day(d), by: "you" });
const list = (id, name, entries) => ({ id, name, entries, createdAt: day(5), updatedAt: day(5), approvedAt: day(5) });
const song = (id, title, d) => ({ ...card(id, title, [], d), body: "", article: { kind: "music", type: "music", title, source: "Spotify", url: `https://open.spotify.com/track/${id}aaaaaaaaaaaaaaaaaaaa`.slice(0, 53), hook: "", music: { service: "Spotify", artist: "Someone", embed: `https://open.spotify.com/embed/track/${id}${"a".repeat(20)}` } } });

test("Add cards lists only cards, and an Index inside another isn't offered", async ({ page }) => {
	await page.goto("/__test/blank");
	await writeNotes(page, trips.slice(0, 3), true, { indexes: [list("work", "Work", [entry("index", "clients")]), list("clients", "Clients", [entry("note", "trip-0")]), list("home", "House", []), list("garden", "Garden", [])] });
	await page.goto("/#/index/home");
	await page.getByRole("button", { name: "Add", exact: true }).click();
	await page.getByRole("menuitem", { name: "Add cards" }).click();
	const rows = page.locator("#sheet-body .pick__row");
	await expect(rows).toHaveCount(3);
	await expect(rows.filter({ hasText: /Work|Clients|Garden/ })).toHaveCount(0);
	expect(await axe(page), "Add cards").toEqual([]);
	await rows.first().click();
	await expect(rows.first()).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("button", { name: "Done" }).click();
	await expect(page.locator(".index-tree__leaf")).toHaveCount(1);

	await page.getByRole("button", { name: "Add", exact: true }).click();
	await page.getByRole("menuitem", { name: /Put an Index inside/ }).click();
	// Clients sits in Work already; House is the one being filled.
	await expect(rows).toHaveCount(2);
	await expect(rows.filter({ hasText: "Work" })).toHaveCount(1);
	await expect(rows.filter({ hasText: "Garden" })).toHaveCount(1);
	await rows.filter({ hasText: "Garden" }).click();
	await page.getByRole("button", { name: "Done" }).click();
	await expect(page.locator(".index-tree__branch")).toContainText("Garden");
	// A nested Index says where it sits.
	await page.goto("/#/index/clients");
	await expect(page.locator(".index-crumbs")).toHaveText("Index›Work");
});

test("an Index's music plays within it, its sections too", async ({ page }) => {
	await page.goto("/__test/blank");
	await writeNotes(page, [song("s1", "First song", 1), song("s2", "Second song", 2), song("s3", "Outside song", 3), trips[0]], true, { indexes: [list("mix", "Night mix", [entry("index", "calm"), entry("note", "s1"), entry("note", "trip-0")]), list("calm", "Calm", [entry("note", "s2")]), list("quiet", "Quiet", [entry("note", "trip-0")])] });
	await page.goto("/#/index/mix");
	// Play lives in the Index's "…", and only where there is music.
	const more = page.locator(".index-info").getByRole("button", { name: /^More for/ });
	await more.click();
	await page.getByRole("menuitem", { name: /Play music/ }).click();
	const title = page.locator(".player__title");
	// The section's song leads, as on the page; then round again, never to the song outside.
	await expect(title).toHaveText("Second song");
	await expect(page.locator(".player__by")).toContainText("From Night mix");
	await shot(page, "index-music");
	const next = page.locator(".player__btn--next");
	await next.click();
	await expect(title).toHaveText("First song");
	await expect(page.locator(".index-tree__row--playing")).toContainText("First song");
	await next.click();
	await expect(title).toHaveText("Second song");
	expect(await axe(page), "an Index with music").toEqual([]);
	await more.click();
	await page.getByRole("menuitem", { name: /Stop music/ }).click();
	await expect(page.locator(".player__title")).toBeHidden();
	// One song's own Play keeps to the Index as well.
	await page.locator(".index-tree").getByRole("button", { name: "Play First song" }).click();
	await expect(page.locator(".player__by")).toContainText("From Night mix");
	await next.click();
	await expect(title).toHaveText("Second song");
	// An Index with no songs has no Play.
	await page.goto("/#/index/quiet");
	await more.click();
	await expect(page.getByRole("menuitem", { name: /Rename/ })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: /Play music/ })).toHaveCount(0);
});
