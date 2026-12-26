// A cleared device signs in with Google while Drive is having a bad moment.
import { test, expect } from "@playwright/test";

const SHOTS = process.env.SHOTS || "";
const AT = "2026-01-01T00:00:00.000Z";
const card = (n) => ({ id: `card-${n}`, title: `Card ${n}`, body: `Words of card ${n}`, createdAt: AT, updatedAt: AT, dayKey: "2026-01-01", tags: [] });

test("the cards that came down stay, and the rest come on the next try", async ({ page, context }) => {
	const volumes = [1, 2].map((n) => ({ app: "sincerely-yours", kind: "volume", n, notes: [card(n)] }));
	const backup = { app: "sincerely-yours", version: 2, name: "Ada", notes: [], boxes: [], indexes: [], trash: [], deleted: {}, settings: {}, usage: {}, volumes: volumes.map((v) => ({ n: v.n, ids: v.notes.map((c) => c.id), rev: "", bytes: 1, fileId: `volume-${v.n}` })) };
	let broken = true;
	const writes = [];
	await context.route("**/*", (route) => {
		const request = route.request(), url = new URL(request.url());
		const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" }, body: JSON.stringify(value) });
		if (url.pathname === "/api/google-token") return json({ access_token: "synthetic", refresh_token: "synthetic", expires_in: 3600 });
		if (url.hostname === "localhost") return route.continue();
		if (url.hostname !== "www.googleapis.com") return route.abort();
		if (request.method() === "OPTIONS") return json({});
		if (request.method() !== "GET") { writes.push(`${request.method()} ${url.pathname}`); return json({ id: "written", modifiedTime: AT, modifiedDate: AT }); }
		if (url.pathname === "/drive/v3/files") return json({ files: (url.searchParams.get("q") || "").includes("sincerely-yours-backup") ? [{ id: "backup", name: "sincerely-yours-backup.json", modifiedTime: AT }] : [] });
		if (url.pathname === "/drive/v2/files/backup") return json({ id: "backup", modifiedDate: AT, etag: '"v1"' });
		if (url.pathname === "/drive/v3/files/backup") return json(backup);
		if (url.pathname === "/drive/v3/files/volume-1") return json(volumes[0]);
		if (url.pathname === "/drive/v3/files/volume-2") return broken ? json({}, 404) : json(volumes[1]);
		return json({});
	});
	await page.goto("/__test/blank");
	await page.evaluate(() => sessionStorage.setItem("gd_oauth_pending", JSON.stringify({ state: "s", verifier: "v" })));
	await page.goto("/?code=c&state=s#/cards");

	const sheet = page.locator("#sheet");
	await expect(sheet).toContainText("1 card still to come");
	await expect(sheet).toContainText("1 card is here. Nothing is lost.");
	await expect(sheet.getByRole("button", { name: "Try again now" })).toBeVisible();
	if (SHOTS) { await page.waitForTimeout(900); await page.screenshot({ path: `${SHOTS}/modal-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` }); }
	await expect(page.getByText("Words of card 1").first()).toBeVisible();
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/part-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
	expect(writes).toEqual([]);
	// Still not there: it says so again, instead of going quiet.
	await sheet.getByRole("button", { name: "Try again now" }).click();
	await expect(sheet).toContainText("1 card still to come");
	await sheet.getByRole("button", { name: "Close", exact: true }).last().click();
	await expect(sheet).toBeHidden();
	await page.evaluate(() => { location.hash = "#/recovery"; });
	const recovery = page.locator('[data-page="recovery"]');
	await expect(recovery.locator("[data-backup-short]")).toHaveText("1 to come");
	if (SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${SHOTS}/status-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` }); }

	broken = false;
	await page.locator("#dev-sync").click();
	await expect(recovery.locator("[data-backup-short]")).not.toHaveText("1 to come");
	await expect(page.locator("#toast")).toContainText(/All your cards are here|Synced/);
	await page.evaluate(() => { location.hash = "#/cards"; });
	await expect(page.getByText("Words of card 2").first()).toBeVisible();
});
