// The app's state: the notes and settings, loaded at start (controllers/app.js).
import { readCardsFrom } from "./private-cards.js";

export const state = {
	ready: false, // routing waits for local storage to load
	notes: [], // newest first
	trash: [], // deleted cards waiting TRASH_DAYS before they go for good: { trashedAt, note }, newest first (models/trash.js)
	deleted: {}, // id -> deletedAt (ISO); lets a delete win over an older copy on another device (notes and boxes)
	indexes: [], // Indexes: lists that point to cards, made only with the person's yes (models/indexes.js)
	indexDismissed: {}, // suggested Indexes the person said no to: key -> when (models/index-rules.js: suggestIndexes)
	boxes: [], // the shelf: named boxes of cards, newest first (models/shelf.js)
	usageByDevice: {}, // each device's use this month, from the backup (models/usage-share.js)
	shelfSort: "newest", // how the shelf is sorted: newest | name | recent (models/shelf.js)
	loadingNotes: false, // the notes are on their way from Drive and none are here yet: the thread shows placeholder cards
	query: "",
	name: "",
	driveBackup: false,
	pendingBackup: false,
	offline: false, // no internet: the browser says so, or a sync couldn't get through (controllers/network.js)
	syncStuck: false, // changes can't reach Drive right now; set offline and on a failed sync, cleared by a good one
	cardsToCome: 0, // cards Drive holds that the last sync couldn't bring here; 0 after a good one
	syncing: false, // a sync is running (controllers/sync.js)
	syncWaits: "", // a sync that waits for the person: "loss" (many deleted cards) or "locked" (the backup's password); cleared by a good one
	synced: null, // id -> updatedAt as last on Drive (models/sync-status.js); null until the first good sync
	dashNoticeSeen: false, // the dashed edge has been explained, and the explanation stayed open long enough to read
	googleLinked: false, // true after a successful Google sign-in until log out / delete
	needsSignIn: false, // Google can no longer renew access quietly; show the sign-in button
	avatar: "", // Google profile picture (data URL) once signed in; empty shows the &
	biometricEnabled: false,
	bioSupported: false,
	theme: "system", // "system" | "light" | "dark"
	textSize: "1", // "1" | "1.2" | "1.3" | "1.4" | "1.5" (multiplier on base text)
	showDates: true, // false: no day labels, every card in one grid
	editing: null, // note being edited, or null for a new one
	draft: { title: "", body: "", files: [] }, // files: attachment metadata; the blobs are already in IndexedDB
	drafts: [], // drafts put aside, newest first (models/drafts.js)
	readerNotesHidden: false, // reader: the note pane / bar is tucked away
	footnotesHidden: false, // footnotes folded under their "Notes" switch, wherever they show (views/footnotes-fold.js)
	transcriptHidden: false, // reader: the transcript under a video is folded to its bar (views/reader/transcript.js)
	transcriptParagraphs: true, // …its lines read as paragraphs, not one line each
	transcriptTimes: true, // …with their times beside them
	wrap: false, // Display > Wrap tables and code (Alt+Z); off: they keep their lines and scroll sideways
	columns: 3, // Display > Columns on a computer: maximum 3, 4 or 5
	phoneColumns: 1, // Display > Phone columns: 1 or 2
	boardHidden: false, // the cork board on home is folded to a thin strip (views/thread/board.js)
	spaceLostStar: false, // Settings > AI > Lost star on home (controllers/space-indexer.js)
	homeScroll: true, // an old Display setting, kept so older backups and devices still read: the cards are their own view now
	homeBackground: "", // The old single home background, kept for migration
	homeBackgrounds: [], // Display > Home background: saved image file metadata
	homeBackgroundId: "", // The image shown this session
	homeBackgroundUrl: "", // Its object URL, if it is available on this device
	pinsHidden: true, // pins on pictures and PDF pages are hidden in the reader until shown (views/reader/pins.js)
};

// A note on a card is private when its card is (models/private-cards.js).
readCardsFrom(() => state.notes);
