// Settings > Usage: asks Drive and Firecrawl how much is used, at most once a minute.
import { state } from "../../models/state.js";
import { isNeedsSignIn } from "../../services/drive-sync.js";
import { isSignedIn } from "../../services/google/auth.js";
import * as drive from "../../services/google/drive.js";
import { accountUsage, deviceUsage } from "../../services/link-cards/firecrawl.js";
import { $ } from "../../views/dom.js";
import { driveUsage, paintDriveUsage, paintFirecrawlUsage } from "../../views/settings/usage.js";
import { parseHash } from "../router.js";
import { showSignInNeeded } from "../sync.js";

let usageAt = 0;
let usage = null;

export async function renderDriveUsage() {
	const show = state.driveBackup && !state.needsSignIn && isSignedIn();
	driveUsage.hidden = !show || !usage;
	$("#drive-usage-off").hidden = show;
	if (!show || parseHash().path !== "usage") return;
	if (usage) paintDriveUsage(usage);
	if (Date.now() - usageAt < 60000 || !navigator.onLine) return;
	usageAt = Date.now();
	try {
		const [quota, app] = await Promise.all([drive.storageQuota(), drive.appDataBytes()]);
		usage = { ...quota, app };
		paintDriveUsage(usage);
	} catch (e) {
		usageAt = 0;
		if (isNeedsSignIn(e)) showSignInNeeded();
	}
}
let fcAccount = null;
let fcAt = 0;

export function renderUsage() {
	renderDriveUsage();
	renderFirecrawlUsage();
}

async function renderFirecrawlUsage() {
	if (parseHash().path !== "usage") return;
	paintFirecrawlUsage(await deviceUsage(), fcAccount);
	if (Date.now() - fcAt < 30000 || !navigator.onLine) return;
	fcAt = Date.now();
	try {
		fcAccount = await accountUsage();
	} catch (_) {
		fcAt = 0;
	}
	paintFirecrawlUsage(await deviceUsage(), fcAccount);
}

export function initSettingsUsage() {
	window.addEventListener("sy-firecrawl-usage", () => {
		fcAt = 0; // credits just changed: ask again
		renderFirecrawlUsage();
	});
}
