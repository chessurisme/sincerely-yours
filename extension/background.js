// The toolbar button: asks the Instagram tab for the post it shows
// (content.js), then opens send.html, which takes it to the app.

const flash = (tabId, text) => {
	chrome.action.setBadgeBackgroundColor({ color: "#b3261e", tabId });
	chrome.action.setBadgeText({ text, tabId });
	setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }), 4000);
};

chrome.action.onClicked.addListener(async (tab) => {
	if (!/^https:\/\/www\.instagram\.com\//.test(tab.url || "")) {
		chrome.action.setTitle({ title: "Open a post on instagram.com first", tabId: tab.id });
		return flash(tab.id, "IG?");
	}
	let post;
	try {
		post = await chrome.tabs.sendMessage(tab.id, { type: "read-post" });
	} catch (_) {
		// The tab was open before the extension: it needs a reload to have content.js.
		chrome.action.setTitle({ title: "Reload the Instagram tab, then try again", tabId: tab.id });
		return flash(tab.id, "↻");
	}
	if (!post || post.error) {
		chrome.action.setTitle({ title: (post && post.error) || "No post found on this page", tabId: tab.id });
		return flash(tab.id, "!");
	}
	const key = `post-${Date.now()}`;
	await chrome.storage.session.set({ [key]: post });
	chrome.tabs.create({ url: chrome.runtime.getURL(`send.html#${key}`), index: tab.index + 1 });
});
