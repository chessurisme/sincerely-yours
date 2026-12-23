// Every way a picture comes in sends it to the AI, and a person's writing
// never goes with it. The AI and Google are stood in for; nothing leaves the test.
import { test, expect } from "@playwright/test";

const ANSWER = { title: "A Red Square", summary: "A plain red square.", plot: "", hook: "", tags: ["red", "square"], vibe: ["bold"], emotions: ["calm"], metadata: [], words: "HELLO", provider: "Test AI" };

async function open(page, { status = () => 200 } = {}) {
	const asked = [];
	await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
	await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "not_enabled" } }));
	await page.route("**/api/summarize", (route) => {
		asked.push(route.request().postDataJSON());
		const code = status(asked.length);
		return route.fulfill({ status: code, json: code === 200 ? { ...ANSWER, captions: (asked.at(-1).pieces || []).map(() => "A small black mark sits on a white page.") } : { error: "upstream" } });
	});
	await page.goto("http://localhost:8081/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	// Signed in and past the age check, as services/ai-gate.js asks.
	await page.evaluate(async () => {
		localStorage.setItem("gd_refresh", "test");
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		await new Promise((done) => { const t = db.transaction("settings", "readwrite"); t.objectStore("settings").put({ key: "ageCheck", value: "ok" }); t.oncomplete = done; });
		db.close();
	});
	return asked;
}

const notes = (page) => page.evaluate(() => new Promise((done) => {
	const r = indexedDB.open("sincerely-yours");
	r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => { r.result.close(); done(q.result); }; };
}));

/** Drops drawn PNGs on the page: see-through, with a mark in the middle. */
async function drop(page, sizes) {
	await page.evaluate(async (sizes) => {
		const data = new DataTransfer();
		for (const [i, [w, h]] of sizes.entries()) {
			const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
			canvas.getContext("2d").fillRect(w / 2, h / 2, 10 + i, 10);
			data.items.add(new File([await new Promise((d) => canvas.toBlob(d))], `drawn-${i}.png`, { type: "image/png" }));
		}
		document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
	}, sizes);
}

test("dropped pictures are looked at, on white, and get all the AI found", async ({ page }) => {
	const asked = await open(page);
	await drop(page, [[120, 80], [100, 900]]);
	await expect.poll(async () => (await notes(page)).filter((n) => n.summary && n.pictureText).length).toBe(2);
	for (const n of await notes(page)) {
		expect(n.title).toBe("A Red Square");
		expect(n.summary).toBe("A plain red square.");
		expect(n.tags).toEqual(["red", "square"]);
		// Its caption came in the same look, kept by its file.
		expect(n.captions).toEqual({ [`file:${n.attachments[0].id}`]: { text: "A small black mark sits on a white page." } });
	}
	expect(asked).toHaveLength(2);
	// The long one goes in pieces.
	expect(asked.map((a) => a.pictures.length).sort()).toEqual([1, 3]);
	const corner = await page.evaluate(async (src) => {
		const img = new Image();
		img.src = src;
		await img.decode();
		const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
		c.drawImage(img, 0, 0);
		return [...c.getImageData(0, 0, 1, 1).data];
	}, asked[0].pictures[0]);
	expect(Math.min(...corner)).toBeGreaterThan(250);
});

test("an uploaded picture goes without the words written beside it; a written note never goes", async ({ page }, info) => {
	const asked = await open(page);
	const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
	await page.evaluate(() => { location.hash = "#/cards"; });
	await expect(page.locator("#app")).toHaveClass(/app--cards/);
	const write = async (words, file) => {
		await page.getByRole("button", { name: info.project.name === "phone" ? "New note" : "New Card", exact: true }).click();
		const body = page.locator("#editor-body .ProseMirror");
		await expect(body).toBeVisible();
		if (words) await body.fill(words);
		// Attaching a file saves the note by itself.
		if (file) await page.locator("#editor-file").setInputFiles({ name: "up.png", mimeType: "image/png", buffer: png });
		else await page.locator("#editor-save").click();
		await expect(page.locator(".editor--open")).toHaveCount(0);
		// Back where it began before the next one opens.
		await expect(page).toHaveURL(/#\/cards$/);
		await expect(page.locator("#app")).toHaveClass(/app--cards/);
	};
	await write("My secret diary words, long enough to be summed up by an AI.", false);
	await write("Other secret words beside a picture, long enough to be summed up.", true);
	await expect.poll(async () => (await notes(page)).filter((n) => n.pictureText === "HELLO").length).toBe(1);
	await write("", true);
	await expect.poll(async () => (await notes(page)).filter((n) => n.summary).length).toBe(1);
	expect(asked).toHaveLength(2);
	expect(JSON.stringify(asked)).not.toContain("secret");
	const mixed = (await notes(page)).find((n) => (n.body || "").includes("Other secret"));
	expect(mixed.summary).toBeUndefined();
	expect(mixed.title).toBe("");
});

test("a picture the AI couldn't answer for is sent again when the app opens", async ({ page }) => {
	test.setTimeout(60000);
	const asked = await open(page, { status: (n) => (n === 1 ? 502 : 200) });
	await drop(page, [[60, 60]]);
	await expect.poll(() => asked.length).toBe(1);
	expect((await notes(page))[0].summary).toBeUndefined();
	await page.reload();
	await expect.poll(async () => (await notes(page))[0].summary, { timeout: 40000 }).toBe("A plain red square.");
	expect(asked).toHaveLength(2);
});
