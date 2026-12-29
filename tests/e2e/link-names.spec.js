// A [[link]] to a card made straight from a file shows the whole file name (wiki: links).
import { test, expect } from "@playwright/test";

const at = "2026-11-01T00:00:00.000Z";
const id = (start) => `${start}-1111-4000-8000-000000000001`;
const card = (start, extra) => ({ id: id(start), title: "", body: "", createdAt: at, updatedAt: at, dayKey: "2026-11-01", tags: [], ...extra });
const LONG = "November 2026 travel order for the whole team, signed and stamped (TO-62).pdf";
const FILES = [["533876f5", "November 2026 (S-26).pdf"], ["6b2bc18f", "November 2026 (S-30).pdf"], ["8a300740", LONG]];

async function seed(page) {
	await page.goto("/__test/blank");
	const notes = [
		card("aaaaaaaa", { title: "November 2026", body: "The files:\n\n" + FILES.map(([short], i) => `${i + 1}. [[${short}]]`).join("\n") }),
		...FILES.map(([short, name], i) => card(short, { parentId: id("aaaaaaaa"), childOrder: i, placedAt: at, attachments: [{ id: `f${i}`, name, type: "application/pdf", size: 7 }] })),
	];
	await page.evaluate(async (notes) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings"], "readwrite");
			for (const note of notes) transaction.objectStore("notes").put(note);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.oncomplete = resolve;
			transaction.onerror = () => reject(transaction.error);
		});
		database.close();
	}, notes);
}

/** Every name is there in full, and nothing of it is cut off or past the screen's edge. */
async function wholeNames(page, links) {
	await expect(links).toHaveText(FILES.map(([, name]) => name));
	const cut = await links.evaluateAll((all) => all.filter((a) => {
		const label = a.querySelector(".wikilink__label");
		return label.scrollWidth > label.clientWidth + 1 || a.getBoundingClientRect().right > innerWidth;
	}).length);
	expect(cut).toBe(0);
}

test("links to file cards show whole file names, reading and writing", async ({ page }, info) => {
	await seed(page);
	await page.goto(`/#/note/${id("aaaaaaaa")}`);
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
	await wholeNames(page, page.locator("#reader a.wikilink"));
	await page.getByRole("button", { name: "Edit in Notepad", exact: true }).click();
	await expect(page.locator("#editor-body .ProseMirror")).toBeVisible();
	// The cursor starts on the first line: a link it is in shows as typed.
	await wholeNames(page, page.locator("#editor-body .wikilink--editor"));
});
