// Saving: content.js reads what's on screen (a social post, or the page's
// link) and sends it here. This opens send.html in a hidden tab, which hands
// it to the app (downloading a post's pictures first); the app says when
// it's saved (externally_connectable), and the tab closes. content.js shows
// how it went in a pop-up on the page.

const DEFAULT_APP = "https://sincerely-yours-murex.vercel.app";
const WAIT_MS = 45000; // longer than this, and the tab is shown so the person can see why
const TITLE = "Save this to Sincerely Yours";
const pending = new Map(); // key → { tabId, done(result) }

const appAddress = async () => (await chrome.storage.sync.get("app")).app || DEFAULT_APP;

const flash = (tabId, text, title) => {
	chrome.action.setTitle({ title, tabId });
	chrome.action.setBadgeBackgroundColor({ color: "#b3261e", tabId });
	chrome.action.setBadgeText({ text, tabId });
	setTimeout(() => {
		chrome.action.setBadgeText({ text: "", tabId });
		chrome.action.setTitle({ title: TITLE, tabId });
	}, 4000);
};

/** Saves a post or a page in a hidden tab; resolves with { ok, already, noteId } or { error }. */
async function save(item, from) {
	const key = `item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	await chrome.storage.session.set({ [key]: item });
	const tab = await chrome.tabs.create({ url: chrome.runtime.getURL(`send.html#${key}`), active: false, index: from.index + 1, openerTabId: from.id });
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			pending.delete(key);
			// Still not saved: show the tab, which says what's going on.
			chrome.tabs.update(tab.id, { active: true }).catch(() => {});
			resolve({ error: "This is taking a while. Have a look at the tab that opened." });
		}, WAIT_MS);
		pending.set(key, {
			tabId: tab.id,
			done(result) {
				clearTimeout(timer);
				pending.delete(key);
				chrome.tabs.remove(tab.id).catch(() => {});
				resolve(result);
			},
		});
	});
}

// The toolbar button and Alt+Shift+S: save what's on screen.
chrome.action.onClicked.addListener(async (tab) => {
	if (!/^https?:\/\//.test(tab.url || "")) return flash(tab.id, "—", "Open a web page first");
	const app = await appAddress();
	if ((tab.url || "").startsWith(app)) return flash(tab.id, "—", "This is Sincerely Yours itself");
	try {
		await chrome.tabs.sendMessage(tab.id, { type: "save-on-screen" });
	} catch (_) {
		// The tab was open before the extension: add content.js to it now.
		try {
			await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["sites.js", "content.js"] });
			await chrome.tabs.sendMessage(tab.id, { type: "save-on-screen" });
		} catch (_) {
			flash(tab.id, "↻", "Reload this tab, then try again");
		}
	}
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
	if (msg.type === "save" && sender.tab) {
		save(msg.item, sender.tab).then(reply);
		return true;
	}
	if (msg.type === "failed" && pending.has(msg.key)) pending.get(msg.key).done({ error: msg.error });
	if (msg.type === "open") {
		// Cards, where the saved card waits at the top, never Home.
		appAddress().then((app) => chrome.tabs.create({ url: `${app}/#/cards`, index: sender.tab ? sender.tab.index + 1 : undefined }));
	}
});

// The app, in the hidden tab: did this extension really send what came in?
// Any website can post to the app's share door, so the app asks before it
// saves without a question. Only a save that's waiting here, in that same
// tab, is ours.
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
	if (!msg || msg.type !== "check") return;
	const p = pending.get(String(msg.key || ""));
	reply({ mine: !!(p && sender.tab && sender.tab.id === p.tabId) });
});

// The app, in the hidden tab: it's saved (or it couldn't be).
chrome.runtime.onMessageExternal.addListener((msg, sender) => {
	if (!msg || msg.type !== "saved" || !pending.has(msg.key)) return;
	const p = pending.get(msg.key);
	if (sender.tab && sender.tab.id !== p.tabId) return;
	p.done(msg.ok ? { ok: true, already: !!msg.already, noteId: String(msg.noteId || "") } : { error: "The app couldn't save it" });
});
