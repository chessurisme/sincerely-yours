// Security & Data and Recovery tell the same story about the backup.
import { test, expect } from "@playwright/test";

const SHOTS = process.env.SHOTS || "";
const shot = async (page, name) => {
	if (!SHOTS) return;
	await page.waitForTimeout(700);
	await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize().width >= 900 ? "computer" : "phone"}.png` });
};

test.beforeEach(async ({ context }) => {
	await context.route("**/*", (route) => new URL(route.request().url()).hostname === "localhost" ? route.continue() : route.abort());
});

test("both pages show the same backup status, and it follows the connection", async ({ page, context }) => {
	await page.goto("/__test/blank");
	await page.evaluate(async () => {
		const database = await new Promise((resolve, reject) => {
			const request = indexedDB.open("sincerely-yours", 5);
			request.onupgradeneeded = () => { for (const name of ["notes", "settings", "files", "space", "space-vectors", "safety"]) request.result.createObjectStore(name, { keyPath: name === "settings" ? "key" : "id" }); };
			request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
		});
		await new Promise((resolve, reject) => {
			const transaction = database.transaction("settings", "readwrite"), settings = transaction.objectStore("settings");
			for (const [key, value] of Object.entries({ driveBackup: true, pendingBackup: true, lastBackupAt: new Date(Date.now() - 2 * 3600e3).toISOString(), lastBackupSize: 2 * 1024 * 1024 })) settings.put({ key, value });
			transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
		}); database.close();
	});
	await page.goto("/#/recovery");
	const recovery = page.locator('[data-page="recovery"]'), data = page.locator('[data-page="data"]');
	const status = (on) => on.locator("[data-backup-status]");
	await expect(status(recovery)).toBeVisible();
	await expect(recovery.locator("[data-backup-short]")).not.toHaveText(/Up to date|^$/);
	await expect(recovery.locator("[data-backup-health]")).toHaveText("Last backed up 2 hours ago, about 2.0 MB without pictures and files.");
	await shot(page, "recovery");

	await context.setOffline(true);
	await expect(status(recovery)).toContainText("You're offline. Some changes are waiting");
	await expect(recovery.locator("[data-backup-short]")).toHaveText("Offline");
	const said = await status(recovery).textContent();
	await page.evaluate(() => { location.hash = "#/data"; });
	await expect(status(data)).toBeVisible();
	await expect(status(data)).toHaveText(said);
	await expect(data.locator("[data-backup-health]")).toHaveText("Last backed up 2 hours ago, about 2.0 MB without pictures and files.");
	await status(data).scrollIntoViewIfNeeded();
	await shot(page, "security-data");
	await data.getByRole("button", { name: "About Download what's on this device" }).click();
	await expect(page.getByText("Saves a ZIP file of every card, picture and file on this device.")).toBeVisible();
	await shot(page, "info-this-device");
	await page.getByRole("button", { name: "Got it" }).click();
	await page.evaluate(() => { location.hash = "#/recovery"; });
	await recovery.getByRole("button", { name: "About Download what's on Google Drive" }).click();
	await expect(page.getByText("It only reads Drive")).toBeVisible();
	await shot(page, "info-google-drive");
});
