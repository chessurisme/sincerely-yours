import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

export default defineConfig({
	testDir: "tests/e2e", timeout: 45000, workers: 1,
	use: { baseURL: "http://localhost:8081", trace: "retain-on-failure", launchOptions: { ...(existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : {}), args: ["--no-sandbox"] } },
	projects: [{ name: "desktop", use: { viewport: { width: 1422, height: 800 } } }, { name: "phone", use: { viewport: { width: 375, height: 800 } } }],
	webServer: { command: "node scripts/serve-test.js", url: "http://localhost:8081/__test/blank", reuseExistingServer: false },
});
