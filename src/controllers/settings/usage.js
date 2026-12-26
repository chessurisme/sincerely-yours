// Settings > Usage: asks Drive and Firecrawl how much is used, at most once a
// minute, and shows this device's Gemini summaries and Marker PDF reading.
import { report } from "../../models/problems.js";
import { db } from "../../models/db.js";
import { state } from "../../models/state.js";
import { isNeedsSignIn } from "../../services/drive-sync.js";
import { isSignedIn } from "../../services/google/auth.js";
import * as drive from "../../services/google/drive.js";
import { accountUsage, deviceUsage } from "../../services/link-cards/firecrawl.js";
import { summaryUsage } from "../../services/link-cards/summarize.js";
import { markerUsage } from "../../services/marker-usage.js";
import { $ } from "../../views/dom.js";
import { driveUsage, paintAllDevices, paintDriveUsage, paintFirecrawlUsage, paintMarkerUsage, paintSummaryUsage, usageLoading } from "../../views/settings/usage.js";
import { parseHash } from "../route.js";
import { recordOwnUsage, usageAcrossDevices } from "../../models/usage-share.js";
import { showSignInNeeded } from "../sign-in-needed.js";

let usageAt = 0;
let usage = null;

export async function renderDriveUsage() {
	const show = state.driveBackup && !state.needsSignIn && isSignedIn();
	$("#drive-usage-off").hidden = show;
	if (!show) {
		driveUsage.hidden = true;
		usageLoading(driveUsage, false);
		return;
	}
	const onPage = parseHash().path === "usage";
	const fetching = onPage && !state.offline && Date.now() - usageAt >= 60000;
	// The skeleton shows at once, before anything is read, so the card never
	// pops in late: while the first figures load, and while fresh ones are asked for.
	if (fetching || !usage) {
		driveUsage.hidden = false;
		usageLoading(driveUsage, state.offline ? false : "Measuring…");
	}
	// The last figures are kept, so offline they still show, with their date.
	if (!usage) usage = await db.getSetting("driveUsage", null);
	if (!onPage) return;
	if (!fetching) {
		if (usage) paintDriveUsage(usage);
		else {
			driveUsage.hidden = true;
			usageLoading(driveUsage, false);
		}
		return;
	}
	usageAt = Date.now();
	try {
		const [quota, app] = await Promise.all([drive.storageQuota(), drive.appDataBytes()]);
		usage = { ...quota, app, at: new Date().toISOString() };
		db.setSetting("driveUsage", usage);
		paintDriveUsage(usage);
	} catch (e) {
		report("The space used on Google Drive could not be read", e, { level: "warn", part: "Google Drive" });
		usageAt = 0;
		if (usage) paintDriveUsage(usage);
		else {
			driveUsage.hidden = true;
			usageLoading(driveUsage, false);
		}
		if (isNeedsSignIn(e)) showSignInNeeded();
	}
}
let fcAccount = null;
let fcAt = 0;
let fcFailed = false; // the last ask for credits got no answer

export async function renderUsage() {
	renderDriveUsage();
	renderFirecrawlUsage();
	renderSummaryUsage();
	renderMarkerUsage();
	// This device's figures go into the backup; the page adds up every device's.
	const [s, m, f] = await Promise.all([summaryUsage(), markerUsage(), deviceUsage()]);
	await recordOwnUsage({ summaries: s.cards, markerPages: m.pages, firecrawlCredits: f.credits });
	paintAllDevices(usageAcrossDevices());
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
	if (!fcAccount) fcAccount = await db.getSetting("firecrawlAccount", null);
	paintFirecrawlUsage(await deviceUsage(), fcAccount, fcFailed);
	if (Date.now() - fcAt < 30000 || state.offline) return;
	fcAt = Date.now();
	fcFailed = false;
	try {
		fcAccount = { ...(await accountUsage()), at: new Date().toISOString() };
		db.setSetting("firecrawlAccount", fcAccount);
	} catch (e) {
		report("The Firecrawl credits could not be read", e, { level: "warn", part: "Settings" });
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
