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
import { initAccount } from "./controllers/account.js";
import { boot, initApp, showBootError } from "./controllers/app.js";
import { preloadEditor } from "./views/editor/lazy-editor.js";
import { initComposerAttachments } from "./controllers/composer/attachments.js";
import { initComposer } from "./controllers/composer/composer.js";
import { initDownloads } from "./controllers/downloads.js";
import { initDropUpload } from "./controllers/drop-upload.js";
import { initFileRestore } from "./controllers/file-restore.js";
import { initFileViewer } from "./controllers/file-viewer.js";
import { initImageViewer } from "./controllers/image-viewer.js";
import { initKept } from "./controllers/kept.js";
import { initLiftMenu } from "./controllers/lift-menu.js";
import { initLinkCards } from "./controllers/link-cards.js";
import { initLock } from "./controllers/lock.js";
import { initNetwork } from "./controllers/network.js";
import { initNoteLinks } from "./controllers/note-links.js";
import { initOfflineCards } from "./controllers/offline-cards.js";
import { initOfflinePictures } from "./controllers/offline-pictures.js";
import { initPullToSync } from "./controllers/pull-to-sync.js";
import { initReaderAnnotation } from "./controllers/reader/annotation.js";
import { initReaderBookmarks } from "./controllers/reader/bookmarks.js";
import { initReaderChecklist } from "./controllers/reader/checklist.js";
import { initReaderPlainText } from "./controllers/reader/plain-text.js";
import { initReaderComments } from "./controllers/reader/comments.js";
import { initReaderDivider } from "./controllers/reader/divider.js";
import { initReaderEditMode } from "./controllers/reader/edit-mode.js";
import { initReaderExtras } from "./controllers/reader/extras.js";
import { initReaderLyrics } from "./controllers/reader/lyrics.js";
import { initLyricsRefresh, refreshSavedLyrics } from "./controllers/lyrics-refresh.js";
import { initReaderTranscript } from "./controllers/reader/transcript.js";
import { initFootnotesFold } from "./controllers/footnotes-fold.js";
import { initReaderHighlights } from "./controllers/reader/highlights.js";
import { initReaderNotesPane } from "./controllers/reader/notes-pane.js";
import { initReaderPictureColors } from "./controllers/reader/picture-colors.js";
import { initReader } from "./controllers/reader/reader.js";
import { initReaderTags } from "./controllers/reader/tags.js";
import { initReaderToc } from "./controllers/reader/toc.js";
import { initReaderVersions } from "./controllers/reader/versions.js";
import { initRouter } from "./controllers/router.js";
import { initSavedPage } from "./controllers/saved-page.js";
import { initSearchSuggestions } from "./controllers/search-suggestions.js";
import { initSearch } from "./controllers/search.js";
import { initShelf } from "./controllers/shelf.js";
import { initCanvas } from "./controllers/canvas/index.js";
import { initSpaceIndexer } from "./controllers/space-indexer.js";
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
import { initSync } from "./controllers/sync.js";
import { initSettingsSync } from "./controllers/settings-sync.js";
import { initThread } from "./controllers/thread.js";
import { initDoor } from "./controllers/door.js";
import { initDeveloperGate } from "./controllers/developer-gate.js";
import { initTrash } from "./controllers/trash.js";
import { initDebug } from "./controllers/debug.js";
import { initLucideIcons } from "./views/icons/lucide-set.js";
import { initReaderHighlightBar } from "./views/reader/highlight-bar.js";
import { initReaderPeek } from "./views/reader/peek.js";
import { initReaderPins } from "./controllers/reader/pins.js";
import { initMotion } from "./utils/motion.js";

// The styles are in (imported above): the page can show (index.html hides it until now).
document.documentElement.classList.add("styled");

initMotion(); // switches stretch their knobs, everywhere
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
initLiftMenu();
// Before initReader: a tap on a color circle copies it and goes no further.
initReaderPictureColors();
initReaderExtras();
initReaderLyrics();
initReaderTranscript();
initFootnotesFold();
initReaderPeek();
initReaderPins();
initReader();
initReaderChecklist();
initReaderPlainText();
initReaderTags();
initSearchSuggestions();
initReaderEditMode();
initReaderVersions();
initReaderNotesPane();
initReaderComments();
initReaderBookmarks();
initReaderToc();
initReaderDivider();
initReaderAnnotation();
initReaderHighlightBar();
initReaderHighlights();
initDownloads();
initSavedPage();
initImageViewer();
initComposerAttachments();
initComposer();
initLinkCards();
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
initShelf();
initCanvas();
initSpaceIndexer();
initSameSpace();
initLock();
initKept();
initTrash();
initDropUpload();
// The music player's code comes down the first time something asks it to
// play (a card's Play, a box's, the shelf's "Play all"), not with the app:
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

boot().then(() => {
	// The editor (and KaTeX) aren't in the first download (views/editor/lazy-editor.js):
	// fetched once the cards are up and the page is idle, so writing opens with no wait.
	const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
	idle(() => preloadEditor().catch(() => {}), { timeout: 4000 });
	setTimeout(maybeNudgeExport, 4000);
	// Saved songs get their lyrics again from LRCLIB, timed (controllers/lyrics-refresh.js).
	setTimeout(refreshSavedLyrics, 8000);
}).catch(showBootError);
// A page restored from the back/forward cache skips boot; pick up a share there too.
window.addEventListener("pageshow", (e) => {
	if (e.persisted) saveSharedNote();
});
