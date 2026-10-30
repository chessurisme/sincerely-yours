// Settings > Usage: asks Drive and Firecrawl how much is used, at most once a
// minute, and shows this device's Gemini summaries and Marker PDF reading.
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";
import { isNeedsSignIn } from "../../services/drive-sync.js";
import { isSignedIn } from "../../services/google/auth.js";
import * as drive from "../../services/google/drive.js";
import { accountUsage, deviceUsage } from "../../services/link-cards/firecrawl.js";
import { summaryUsage } from "../../services/link-cards/summarize.js";
import { markerUsage } from "../../services/marker-usage.js";
import { $ } from "../../views/dom.js";
import { driveUsage, paintDriveUsage, paintFirecrawlUsage, paintMarkerUsage, paintSummaryUsage, usageLoading } from "../../views/settings/usage.js";
import { parseHash } from "../router.js";
import { showSignInNeeded } from "../sync.js";

let usageAt = 0;
let usage = null;

export async function renderDriveUsage() {
	const show = state.driveBackup && !state.needsSignIn && isSignedIn();
	// The last figures are kept, so offline they still show, with their date.
	if (show && !usage) usage = await db.getSetting("driveUsage", null);
	const waiting = show && !usage && !state.offline;
	driveUsage.hidden = !show || (!usage && !waiting);
	usageLoading(driveUsage, waiting && "Measuring…");
	$("#drive-usage-off").hidden = show;
	if (!show || parseHash().path !== "usage") return;
	if (usage) paintDriveUsage(usage);
	if (Date.now() - usageAt < 60000 || state.offline) return;
	usageAt = Date.now();
	try {
		const [quota, app] = await Promise.all([drive.storageQuota(), drive.appDataBytes()]);
		usage = { ...quota, app, at: new Date().toISOString() };
		db.setSetting("driveUsage", usage);
		paintDriveUsage(usage);
	} catch (e) {
		usageAt = 0;
		if (!usage) {
			driveUsage.hidden = true;
			usageLoading(driveUsage, false);
		}
		if (isNeedsSignIn(e)) showSignInNeeded();
	}
}
let fcAccount = null;
let fcAt = 0;
let fcFailed = false; // the last ask for credits got no answer

export function renderUsage() {
	renderDriveUsage();
	renderFirecrawlUsage();
	renderSummaryUsage();
	renderMarkerUsage();
}

async function renderMarkerUsage() {
	if (parseHash().path !== "usage") return;
	paintMarkerUsage(await markerUsage());
}

async function renderSummaryUsage() {
	if (parseHash().path !== "usage") return;
	paintSummaryUsage(await summaryUsage());
}

async function renderFirecrawlUsage() {
	if (parseHash().path !== "usage") return;
	if (!fcAccount) fcAccount = await db.getSetting("firecrawlUsage", null);
	paintFirecrawlUsage(await deviceUsage(), fcAccount, fcFailed);
	if (Date.now() - fcAt < 30000 || state.offline) return;
	fcAt = Date.now();
	fcFailed = false;
	try {
		fcAccount = { ...(await accountUsage()), at: new Date().toISOString() };
		db.setSetting("firecrawlUsage", fcAccount);
	} catch (_) {
		fcAt = 0;
		fcFailed = true;
	}
	paintFirecrawlUsage(await deviceUsage(), fcAccount, fcFailed);
}

export function initSettingsUsage() {
	window.addEventListener("sy-firecrawl-usage", () => {
		fcAt = 0; // credits just changed: ask again
		renderFirecrawlUsage();
	});
	window.addEventListener("sy-summary-usage", renderSummaryUsage);
	window.addEventListener("sy-marker-usage", renderMarkerUsage);
}
