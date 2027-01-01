// Send to AI on an uploaded video: its words (heard on the device before) and sheets of
// its frames go, never the file, and the times in the summary play it from there. The
// AI, Google and Whisper's site are stood in for; nothing leaves the test.
import { test, expect } from "@playwright/test";

const ANSWER = { title: "Two Colors", summary: "This video goes from red to blue.\n\n### Key Moments\n- 0:00 Red fills the screen\n- 0:01 Blue: it takes over\n- 9:59 A time past the end", plot: "", hook: "", tags: ["color"], vibe: [], emotions: ["calm"], metadata: [], words: "", provider: "Test AI" };

async function openVideo(page, { heard }) {
	const asked = [];
	await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort()));
	await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "not_enabled" } }));
	await page.route("**/api/summarize", (route) => {
		asked.push(route.request().postDataJSON());
		return route.fulfill({ json: ANSWER });
	});
	await page.goto("/");
	await expect(page.getByRole("textbox", { name: "Quick Note" })).toBeEditable();
	await page.evaluate(async (heard) => {
		localStorage.setItem("gd_refresh", "test");
		const c = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
		const ctx = c.getContext("2d");
		const from = performance.now();
		const paint = setInterval(() => { ctx.fillStyle = performance.now() - from < 1200 ? "red" : "blue"; ctx.fillRect(0, 0, 320, 180); }, 50);
		const rec = new MediaRecorder(c.captureStream(20), { mimeType: "video/webm" });
		const parts = [];
		rec.ondataavailable = (e) => parts.push(e.data);
		rec.start();
		await new Promise((done) => setTimeout(done, 2500));
		await new Promise((done) => { rec.onstop = done; rec.stop(); });
		clearInterval(paint);
		const blob = new Blob(parts, { type: "video/webm" });
		const at = new Date().toISOString();
		const note = { id: "video-1", title: "", body: "", createdAt: at, updatedAt: at, dayKey: at.slice(0, 10), tags: [], attachments: [{ id: "clip", name: "clip.webm", type: "video/webm", size: blob.size, kind: "video", w: 320, h: 180, duration: 2.5 }], ...(heard ? { transcript: { cues: [{ start: 0, end: 1, text: "First red." }, { start: 1, end: 2, text: "Then blue." }], from: "device", file: "clip", at } } : {}) };
		const db = await new Promise((done) => { const r = indexedDB.open("sincerely-yours"); r.onsuccess = () => done(r.result); });
		await new Promise((done) => {
			const t = db.transaction(["settings", "notes", "files"], "readwrite");
			t.objectStore("settings").put({ key: "ageCheck", value: "ok" });
			t.objectStore("notes").put(note);
			t.objectStore("files").put({ id: "clip", blob });
			t.oncomplete = done;
		});
		db.close();
	}, heard);
	await page.goto("/#/note/video-1");
	await page.reload();
	const button = page.locator("#reader-ai-btn");
	await expect(button).toHaveAttribute("aria-label", /Send to AI: a summary and tags/);
	expect(asked).toHaveLength(0);
	await button.click();
	return { asked, button };
}

test("a video's words and frames go, and the times in its summary play it", async ({ page }) => {
	const { asked, button } = await openVideo(page, { heard: true });
	await expect(button).toHaveAttribute("data-ai", "sent", { timeout: 25000 });
	expect(asked).toHaveLength(1);
	expect(asked[0]).toMatchObject({ type: "media", kind: "video", text: "What is said, with times:\n[0:00] First red. Then blue." });
	expect(asked[0].pictures).toHaveLength(1);
	const times = page.locator("[data-summary-time]");
	await expect(times).toHaveText(["0:00", "0:01"]);
	await expect(page.locator("#reader-summary-text strong")).toHaveText("Blue:");
	await times.nth(1).click();
	await expect.poll(() => page.locator("#reader-atts video").evaluate((v) => v.currentTime)).toBeGreaterThanOrEqual(1);
});

test("Whisper is asked about before it comes down, and Not now sends nothing", async ({ page }) => {
	const { asked, button } = await openVideo(page, { heard: false });
	await expect(page.getByText("Get Whisper first?")).toBeVisible({ timeout: 10000 });
	await page.getByRole("button", { name: "Not now" }).click();
	await expect(button).toHaveAttribute("data-ai", "send");
	expect(asked).toHaveLength(0);
});
