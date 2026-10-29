const DEFAULT_APP = "https://sincerely-yours-murex.vercel.app";
const input = document.getElementById("app");
const saved = document.getElementById("saved");

chrome.storage.sync.get("app").then(({ app }) => (input.value = app || DEFAULT_APP));
document.getElementById("save").addEventListener("click", async () => {
	let app = input.value.trim().replace(/\/+$/, "") || DEFAULT_APP;
	try {
		const u = new URL(app);
		if (u.protocol !== "https:" && u.hostname !== "localhost") throw new Error();
		app = u.origin;
	} catch (_) {
		input.setCustomValidity("Use the app's full address, starting with https://");
		return input.reportValidity();
	}
	input.setCustomValidity("");
	input.value = app;
	await chrome.storage.sync.set({ app });
	saved.hidden = false;
	setTimeout(() => (saved.hidden = true), 2000);
});
