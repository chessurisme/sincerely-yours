// Saved HTML: a page in the file viewer shows its look and never runs, and raw
// HTML inside a note can't change or cover the app around it.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

const PAGE = `<!doctype html><html lang="en"><head><title>Demo</title><meta http-equiv="refresh" content="0;url=https://outside.test/refresh"><link rel="stylesheet" href="https://outside.test/a.css"><style>@import "https://outside.test/b.css"; body{background:rgb(255,240,200);font-family:sans-serif;padding:24px} h1{color:rgb(0,0,120)}</style></head><body><h1 id="h">Trip budget</h1><p>€ 1,200 for ünï week</p><a id="out" href="https://outside.test/link">Out</a> <a id="jump" href="#end">Jump</a><div><template shadowrootmode="open"><a href="https://outside.test/shadow">Shadow</a></template></div><img alt="" src="https://outside.test/pic.png"><svg width="90" height="20"><a><animate attributeName="href" to="https://outside.test/svg" begin="0s" fill="freeze"/><text y="15">Drawn</text></a></svg><form action="https://outside.test/form"><button>Send</button></form><iframe src="https://outside.test/frame"></iframe><p id="end">End</p><script>document.getElementById("h").textContent="RAN";fetch("https://outside.test/fetch")</script></body></html>`;
const APP = `<!doctype html><html><head><style>body{margin:0}</style></head><body><noscript>Turn on JavaScript</noscript><div id="root"></div><script>document.getElementById("root").textContent="RAN"</script></body></html>`;
const note = (more) => ({ id: "n1", title: "Saved", body: "", createdAt: "2026-01-01T12:00:00.000Z", updatedAt: "2026-01-01T12:00:00.000Z", dayKey: "2026-01-01", ...more });

async function seed(page, row, file) {
	await page.goto("http://localhost:8081/__test/blank");
	await page.evaluate(async ({ row, file }) => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction(["notes", "settings", "files"], "readwrite");
			if (file) {
				const blob = new Blob([file], { type: "text/html" });
				transaction.objectStore("files").put({ id: "file1", name: "demo.html", type: "text/html", size: blob.size, blob });
				row.attachments = [{ id: "file1", name: "demo.html", type: "text/html", size: blob.size, kind: "file" }];
			}
			transaction.objectStore("notes").put(row);
			transaction.objectStore("settings").put({ key: "lastExportAt", value: new Date().toISOString() });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	}, { row, file });
	await page.goto("http://localhost:8081/#/note/n1");
	await expect(page.locator("#reader")).toHaveAttribute("aria-hidden", "false", { timeout: 15000 });
}

function outside(page) {
	const asked = [];
	page.on("request", (r) => r.url().includes("outside.test") && asked.push(r.url()));
	// Chromium now and then reports one that the page's own rule stopped ("csp"): it never left.
	page.on("requestfailed", (r) => r.failure()?.errorText === "csp" && asked.includes(r.url()) && asked.splice(asked.indexOf(r.url()), 1));
	return asked;
}

const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` });

test("a saved page shows its look, runs nothing, reaches nothing, and downloads whole", async ({ page }) => {
	const asked = outside(page);
	await seed(page, note(), PAGE);
	await page.locator("#reader .att--file").first().click();
	const frame = page.locator("#fileview iframe");
	await expect(frame).toHaveAttribute("sandbox", "");
	const inside = frame.contentFrame();
	await expect(inside.locator("#h")).toHaveText("Trip budget");
	await expect(inside.locator("body")).toHaveCSS("background-color", "rgb(255, 240, 200)");
	await inside.getByText("Shadow").click();
	await inside.locator("#out").click();
	await inside.getByText("Drawn").click();
	await inside.getByText("Send").click();
	await inside.locator("#jump").click();
	await expect(inside.locator("#h")).toHaveText("Trip budget");
	await expect.poll(() => asked).toEqual([]);
	const axe = await new AxeBuilder({ page }).include("#fileview").exclude("#fileview iframe").withTags(["wcag2a", "wcag2aa"]).analyze();
	expect(axe.violations).toEqual([]);
	await shot(page, "page");
	await page.getByRole("button", { name: "Show code" }).click();
	await expect(frame).toBeHidden();
	await expect(page.locator("#fileview pre")).toHaveText(PAGE);
	await shot(page, "code");
	const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
	expect(download.suggestedFilename()).toBe("demo.html");
	expect(readFileSync(await download.path(), "utf8")).toBe(PAGE);
});

test("a page its own code builds shows that code", async ({ page }) => {
	await seed(page, note(), APP);
	await page.locator("#reader .att--file").first().click();
	await expect(page.locator("#fileview pre")).toBeVisible();
	await expect(page.locator("#fileview iframe")).toHaveCount(0);
	await expect(page.getByText("This page needs its code")).toBeVisible();
	await shot(page, "built");
});

test("raw HTML in a note can't restyle or cover the app", async ({ page }) => {
	await seed(page, note({ body: `Words\n\n<style>body{letter-spacing:9px!important}</style>\n\n<div style="position:fixed;inset:0;z-index:99999">Cover one</div>\n\n<div class="fileview">Cover two</div>\n\n[[Other]] and $x^2$\n\n> [!info|blue]\n> A callout\n\n\`\`\`js\nconst a = 1;\n\`\`\`` }));
	const body = page.locator("#reader-body");
	await expect(body.getByText("Cover one")).toHaveCSS("position", "static");
	await expect(body.getByText("Cover two")).toHaveCSS("position", "static");
	expect(await page.evaluate(() => getComputedStyle(document.body).letterSpacing)).not.toBe("9px");
	// What the app's own Markdown writes keeps its look.
	await expect(body.locator(".wikilink, .wikilink--gone").first()).toBeVisible();
	await expect(body.locator(".math-inline .katex").first()).toBeVisible();
	await expect(body.locator(".callout[data-color=blue]")).toBeVisible();
	await expect(body.locator("pre")).toContainText("const a = 1;");
});
