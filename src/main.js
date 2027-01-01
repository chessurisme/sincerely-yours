import { noted, report } from "./models/problems.js";
import { toast } from "./views/components/sheet.js";
import { initResources } from "./controllers/resources.js";
import { initCrossTab } from "./controllers/cross-tab.js";
// Sincerely Yours: the app's entry point.
//
// The code is split by job:
//   models/       the notes and settings, and the rules about them (no DOM)
//   views/        what's on screen: elements, and functions that draw them
//   controllers/  what happens on a tap, a key or a sync: they change the
//                 models and ask the views to show it
//   services/     the outside world: Google Drive, link cards, the dictionary
//   utils/        small helpers any of them can use
//   config/       fixed values
// Each controller (and a few views) wires its events in an init function;
// they run here in a fixed order, then the app boots.
import { initErrorLog } from "./controllers/error-log.js";
import { maybeNudgeExport } from "./controllers/export-nudge.js";
import { initSettingsSearch } from "./controllers/settings/search.js";
import { initSelectCards } from "./controllers/select-cards.js";
import "./styles/index.css";
import { initAccount, unlinkGoogle } from "./controllers/account.js";
import { markOrbit, markOrbitEarly } from "./views/side.js";
import { orbitName, readOrbitOn } from "./models/orbit-on.js";
import { state } from "./models/state.js";
import { boot, initApp, showBootError } from "./controllers/app.js";
import { preloadEditor } from "./views/editor/lazy-editor.js";
import { initComposerAttachments } from "./controllers/composer/attachments.js";
import { initComposerAi } from "./controllers/composer/ai-mode.js";
import { initComposerCanvas } from "./controllers/composer/canvas-button.js";
import { initComposer } from "./controllers/composer/composer.js";
import { initDownloads } from "./controllers/downloads.js";
import { initDropUpload } from "./controllers/drop-upload.js";
import { initFileRestore } from "./controllers/file-restore.js";
import { initFileViewer } from "./controllers/file-viewer.js";
import { initImageViewer } from "./controllers/image-viewer.js";
import { initKept } from "./controllers/kept.js";
import { initLiftMenu } from "./controllers/lift-menu.js";
import { initShare } from "./controllers/share-entry.js";
import { initLinkCards } from "./controllers/link-cards.js";
import { initLock } from "./controllers/lock.js";
import { initNetwork } from "./controllers/network.js";
import { initNoteLinks } from "./controllers/note-links.js";
import { initOfflineCards } from "./controllers/offline-cards.js";
import { initOfflinePictures } from "./controllers/offline-pictures.js";
import { initPullToSync } from "./controllers/pull-to-sync.js";
import { initLyricsRefresh, refreshSavedLyrics } from "./controllers/lyrics-refresh.js";
import { initFootnotesFold } from "./controllers/footnotes-fold.js";
import { initRouter } from "./controllers/router.js";
import { initReaderLoading } from "./controllers/reader/index.js";
import { initSavedPage } from "./controllers/saved-page.js";
import { initSearchSuggestions } from "./controllers/search-suggestions.js";
import { initSearch } from "./controllers/search.js";
import { initCanvas } from "./controllers/canvas/index.js";
import { initSpaceIndexer } from "./controllers/space-indexer.js";
import { initIndexWatch } from "./controllers/index-watch.js";
import { initSameSpace } from "./controllers/same-space.js";
import { initSettingsData } from "./controllers/settings/data.js";
import { initSettingsDisplay } from "./controllers/settings/display.js";
import { initSettingsImportExport } from "./controllers/settings/import-export.js";
import { initSettingsProfile } from "./controllers/settings/profile.js";
import { initSettingsReminders } from "./controllers/settings/reminders.js";
import { initSettingsUsage } from "./controllers/settings/usage.js";
import { initSettingsAi } from "./controllers/settings/ai.js";
import { initHelp } from "./controllers/help.js";
import { saveSharedNote } from "./controllers/share-target.js";
import { initSync, startLiveSync } from "./controllers/sync.js";
import { initSettingsSync } from "./controllers/settings-sync.js";
import { initThread } from "./controllers/thread.js";
import { initDoor } from "./controllers/door.js";
import { initSide } from "./controllers/side.js";
import { initStrip } from "./controllers/strip.js";
import { initCardMenu } from "./controllers/card-menu.js";
import { initDeveloperGate } from "./controllers/developer-gate.js";
import { initTrash } from "./controllers/trash.js";
import { initDebug } from "./controllers/debug.js";
import { initLucideIcons } from "./views/icons/lucide-set.js";
import { initMotion } from "./utils/motion.js";
import { initNoZoom } from "./controllers/no-zoom.js";

// The styles are in (imported above): the page can show (index.html hides it until now).
document.documentElement.classList.add("styled");

initMotion(); // switches stretch their knobs, everywhere
initNoZoom();
initErrorLog(); // first, so it hears about anything that goes wrong after
initDebug(); // the Debug page starts watching early, so its logs begin at the start
// Which build is running, at the bottom of Settings (vite.config.js stamps it).
{
	const { version, commit, builtAt } = __APP_VERSION__;
	const built = new Date(builtAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	const label = [`v${version}`, commit, import.meta.env.DEV ? "dev" : built].filter(Boolean).join(" · ");
	document.getElementById("app-version").textContent = label;
	console.info(`Sincerely Yours ${label}`);
}

initApp();
// First: its "online" listener runs before anyone else's asks whether we're online.
initNetwork();
initOfflinePictures();
initOfflineCards();
initLucideIcons();
initAccount();
initNoteLinks();
initFileViewer();
initSelectCards(); // before initThread: a tap while picking only picks
initThread();
initDoor(); // home opens on the doorway
initSide(); // the side panel: a drawer on a phone
initStrip(); // the tabs over the app, on a computer
initCardMenu(); // the "…" on a card in the side panel
initLiftMenu();
initShare();
initFootnotesFold();
initSearchSuggestions();
initDownloads();
initSavedPage();
initImageViewer();
initComposerAttachments();
initComposerAi();
initComposerCanvas();
initComposer();
initLinkCards();
initReaderLoading();
initRouter();
initSettingsProfile();
initSettingsReminders();
initSettingsUsage();
initSettingsAi();
initHelp(); // the ⓘ beside settings (config/help.js)
initDeveloperGate(); // hidden until the About logo is tapped five times
initSettingsData();
initSettingsImportExport();
initSettingsDisplay();
initSettingsSearch();
initFileRestore();
initSync();
initCrossTab();
initResources();
initSettingsSync();
initPullToSync();
initSearch();
initCanvas();
initSpaceIndexer();
initIndexWatch(); // the Smart Indexer and Index suggestions, at quiet moments
initSameSpace();
initLock();
initKept();
initTrash();
initDropUpload();
// The music player's code comes down the first time something asks it to
// play (a card's Play, or an Index's), not with the app:
// it then hears that first ask again, and every one after it, itself.
let musicPlayer = null;
for (const ask of ["music:play", "music:toggle", "music:queue"])
	document.addEventListener(ask, (e) => {
		if (musicPlayer) return;
		musicPlayer = import("./controllers/music-player.js").then(
			(m) => {
				m.initMusicPlayer();
				document.dispatchEvent(new CustomEvent(e.type, { detail: e.detail }));
			},
			() => {
				musicPlayer = null; // offline before it was ever used: the next ask tries again
			},
		);
	});
initLyricsRefresh();
// Orbit, the helper, only once it is turned on in Settings: its face comes down once the app is quiet, or at once when a card's menu asks for it.
const orbitFace = () => import("./controllers/orbit/face.js").then(async (m) => (await m.initOrbitFace(), m));
markOrbitEarly();
const orbitIfOn = () => readOrbitOn().then((on) => (markOrbit({ on, name: orbitName() }), document.dispatchEvent(new Event("orbit:changed")), on && orbitFace())).catch(noted("Orbit's face did not load", { part: "App" }));
window.addEventListener("sy-orbit", orbitIfOn);
window.addEventListener("sy-settings-synced", (e) => e.detail?.includes("orbit") && orbitIfOn());
document.addEventListener("orbit:ask", (e) => orbitFace().then((m) => m.openOrbit(e.detail.id)).catch((err) => { report("Orbit could not open", err, { level: "warn", part: "App" }); toast("Orbit needs the internet the first time"); }));

// The reader's mono face (dates, details) was first asked for when a card
// opened, and a font arriving makes the browser measure every word on the
// page again: with Cards drawn, half a second on the first card. Fetched now,
// while the page is small, it costs next to nothing.
document.fonts?.load('400 1em "JetBrains Mono"').catch(() => {});

boot().then(() => {
	// Today's copy of the cards (models/daily-copies.js), taken as soon as they are
	// up, and again when the app comes back on a new day. Loaded late: not needed to open.
	// Not at once: it writes out every card, and the first sync and the cards are busy then.
	const idleLater = (fn) => setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 10000 }) : fn()), 20000);
	const dailyCopy = () => idleLater(() => import("./models/daily-copies.js").then((m) => m.takeDailyCopy()).catch(noted("Today's safety copy of your cards could not be made", { level: "error", part: "Saving" })));
	let copiedOn = new Date().toDateString();
	dailyCopy();
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible" || copiedOn === new Date().toDateString()) return;
		copiedOn = new Date().toDateString();
		dailyCopy();
	});
	// The editor (and KaTeX) aren't in the first download (views/editor/lazy-editor.js):
	// fetched once the cards are up and the page is idle, so writing opens with no wait.
	const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
	idle(() => preloadEditor().catch(noted("The note editor did not load ahead of time", { part: "App" })), { timeout: 4000 });
	idle(orbitIfOn, { timeout: 5000 });
	setTimeout(maybeNudgeExport, 4000);
	// Signed in from before the age check (COPPA): asked once (controllers/age-check.js).
	if (state.googleLinked) setTimeout(() => import("./controllers/age-check.js").then((m) => m.checkSignedInAge(unlinkGoogle)).catch(noted("The age check could not run", { part: "Account" })), 2500);
	// Cards saved on another device show here at once (controllers/live-sync.js), once the cards are up.
	setTimeout(startLiveSync, 1500);
	// Saved songs get their lyrics again from LRCLIB, timed (controllers/lyrics-refresh.js).
	setTimeout(refreshSavedLyrics, 8000);
}).catch(showBootError);
// A page restored from the back/forward cache skips boot; pick up a share there too.
window.addEventListener("pageshow", (e) => {
	if (e.persisted) saveSharedNote();
});
