// Repeatable production fixture measurement. Run after npm run build with no
// other work on this runner. This is a synthetic baseline, not field Web Vitals.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";

const server = spawn(process.execPath, ["scripts/serve-test.js"], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve, reject) => { server.stdout.once("data", resolve); server.once("error", reject); server.once("exit", (code) => { if (code) reject(new Error(`Test server exited ${code}`)); }); });
let browser;
try {
	await mkdir("work", { recursive: true });
	browser = await chromium.launch({ ...(existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : {}), args: ["--no-sandbox"] });
	const results = [];
	for (const width of [1422, 375]) {
		const context = await browser.newContext({ viewport: { width, height: 800 } });
		await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
		const page = await context.newPage();
		await page.goto("http://localhost:8081/__test/blank");
		await page.evaluate(async () => {
			const notes = Array.from({ length: 1000 }, (_, i) => ({ id: `fixture-${i}`, title: `Fixture ${i}`, body: `Fixed searchable journal writing needle${i}. A short paragraph without media.`, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", dayKey: "2026-01-01" }));
			await new Promise((resolve, reject) => {
				const request = indexedDB.open("sincerely-yours", 5);
				request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
				request.onerror = () => reject(request.error);
				request.onsuccess = () => { const db = request.result, transaction = db.transaction("notes", "readwrite"); notes.forEach((note) => transaction.objectStore("notes").put(note)); transaction.oncomplete = () => { db.close(); resolve(); }; };
			});
		});
		await page.addInitScript(() => {
			window.fixtureReadings = [];
			window.addEventListener("sy-thread-painted", (event) => window.fixtureReadings.push(event.detail));
		});
		await page.goto("http://localhost:8081/");
		await page.waitForFunction(() => window.fixtureReadings.length > 0);
		await page.evaluate(() => document.fonts.ready);
		const initial = await page.evaluate(() => ({ paint: window.fixtureReadings[0].ms, cards: document.querySelectorAll("#thread-inner .card").length, dom: document.querySelectorAll("*").length }));
		const readings = [];
		for (let i = 0; i < 20; i++) {
			const value = i % 2 ? "needle999" : "searchable";
			readings.push(await page.evaluate((value) => new Promise((resolve, reject) => {
				const deadline = setTimeout(() => { window.removeEventListener("sy-thread-painted", receive); reject(new Error("Search did not paint")); }, 10000);
				const receive = (event) => { if (event.detail.inputMs === null) return; clearTimeout(deadline); window.removeEventListener("sy-thread-painted", receive); resolve(event.detail); };
				window.addEventListener("sy-thread-painted", receive);
				const search = document.getElementById("search"); search.value = value; search.dispatchEvent(new Event("input", { bubbles: true }));
			}), value));
		}
		const sorted = readings.map((reading) => reading.inputMs).sort((a, b) => a - b);
		results.push({ width, fixture: "1000 plain notes, one day, no media", initial, repetitions: 20, searchInputPaintMs: { median: sorted[10], p95: sorted[18], max: sorted[19] }, maxMountedOnSearch: Math.max(...readings.map((reading) => reading.cards)) });
		await page.locator("#search").fill("");
		await page.waitForFunction(() => document.querySelectorAll("#thread-inner .card").length > 1);
		await page.locator("#search").blur();
		await page.evaluate(() => { const scroller = document.getElementById("thread"), day = document.querySelector("#thread-inner .day"); if (day) scroller.scrollTop += day.getBoundingClientRect().top - scroller.getBoundingClientRect().top; });
		await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {}))));
		await page.screenshot({ path: `work/performance-${width}.png` });
		await context.close();
	}
	await mkdir("work", { recursive: true });
	const report = { measuredAt: new Date().toISOString(), browser: browser.version(), node: process.version, cpuThrottling: "none", network: "local HTTP, external requests blocked", cache: "fresh profile; one cold open and alternating warm searches", results };
	await writeFile("work/browser-performance.json", JSON.stringify(report, null, 2) + "\n");
	process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} finally { await browser?.close(); server.kill(); }
