// The search box at the top of Settings: finds a setting by name or by the
// words people use for it, and goes straight to its page.

const SETTINGS = [
	{ label: "Your name", path: "profile/name", where: "Profile", keys: "name profile" },
	{ label: "Profile picture", path: "profile/picture", where: "Profile", keys: "photo avatar picture" },
	{ label: "Log out", path: "profile/logout", where: "Profile", keys: "sign out logout account" },
	{ label: "Delete account", path: "profile/delete", where: "Profile", keys: "remove erase account wipe" },
	{ label: "Daily reminder", path: "notifications", where: "Notifications", keys: "reminder notification alarm bell time" },
	{ label: "Theme", path: "display/theme", where: "Display", keys: "dark light mode color appearance" },
	{ label: "Text size", path: "display/text-size", where: "Display", keys: "font size bigger smaller zoom" },
	{ label: "Columns and dates", path: "display", where: "Display", keys: "columns layout dates wrap tables blocks" },
	{ label: "AI · Same Space", path: "ai", where: "AI", keys: "ai model download same space galaxy similar vibes nebulas lost star lost cards rebuild wifi" },
	{ label: "AI · Whisper", path: "ai", where: "AI", keys: "ai whisper model download delete audio video recording voice speech talking transcript words listen" },
	{ label: "Sent to AI", path: "ai", where: "AI", keys: "ai history sent gemini google privacy log what was shared summary" },
	{ label: "Orbit", path: "orbit", where: "Orbit", keys: "orbit chat chatbot helper mascot looks color extra bow flower glasses nerd sunglasses headphones" },
	{ label: "Biometric credentials", path: "data", where: "Security & Data", keys: "face fingerprint lock security" },
	{ label: "Google Drive backup", path: "data", where: "Security & Data", keys: "backup sync drive cloud google" },
	{ label: "Lock backup with a password", path: "data", where: "Security & Data", keys: "encrypt password private lock backup" },
	{ label: "Delete Google Drive backup", path: "data", where: "Security & Data", keys: "remove backup drive" },
	{ label: "Download what's on this device", path: "data", where: "Security & Data", keys: "export download my data save json" },
	{ label: "Import data", path: "data", where: "Security & Data", keys: "import restore upload json" },
	{ label: "Shared links", path: "data", where: "Security & Data", keys: "share sharing link links public 24 hours stop revoke manage" },
	{ label: "Recovery", path: "recovery", where: "Recovery", keys: "restart sync now download drive bring back deleted rescue trash upload volumes lay out fix broken" },
	{ label: "Usage", path: "usage", where: "Usage", keys: "firecrawl gemini marker credits storage limits" },
	{ label: "Legal", path: "legal", where: "Legal", keys: "legal privacy terms conditions policy rules shield" },
	{ label: "Privacy Policy", path: "privacy", where: "Legal", keys: "privacy data policy" },
	{ label: "Terms and Conditions", path: "terms", where: "Legal", keys: "terms conditions rules agreement tos" },
	{ label: "About", path: "about", where: "About", keys: "about contact developer error log" },
];

export function initSettingsSearch() {
	const input = document.getElementById("settings-search");
	const results = document.getElementById("settings-results");
	const rows = document.getElementById("settings-rows");
	if (!input) return;
	input.addEventListener("input", () => {
		const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
		results.hidden = !words.length;
		rows.hidden = !!words.length;
		if (!words.length) return;
		const found = SETTINGS.filter((s) => words.every((w) => `${s.label} ${s.where} ${s.keys}`.toLowerCase().includes(w)));
		results.replaceChildren(
			...(found.length
				? found.map((s) => {
						const li = document.createElement("li");
						const b = document.createElement("button");
						b.type = "button";
						b.className = "row";
						b.dataset.nav = s.path;
						const label = document.createElement("span");
						label.className = "row__label";
						label.textContent = s.label;
						const where = document.createElement("span");
						where.className = "row__value";
						where.textContent = s.where;
						b.append(label, where);
						li.append(b);
						return li;
					})
				: [Object.assign(document.createElement("li"), { className: "settings-results__none", textContent: "No setting by that name." })]),
		);
	});
	// Coming back to Settings starts with the full list again.
	window.addEventListener("hashchange", () => {
		if (!/^#\/settings$/.test(location.hash) || !input.value) return;
		input.value = "";
		results.hidden = true;
		rows.hidden = false;
	});
}
