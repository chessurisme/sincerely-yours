// The app's own places and tools, found from the search box: typing
// "canvas" offers "Open Canvas", "settings" offers "Open Settings", and so on
// (controllers/search-suggestions.js). `page` opens a page; `action` does
// something (controllers/search-suggestions.js: runTool). `dev`: only with
// Developer settings on.
export const TOOLS = [
	{ words: ["orbit", "same orbit", "sort", "organize", "shapes"], label: "Open Same Orbit", icon: "i-orbit", page: "orbit" },
	{ words: ["canvas", "board", "draw", "whiteboard", "diagram", "sketch"], label: "Open Canvas", icon: "i-grip", page: "canvas" },
	{ words: ["index", "indexes", "list", "lists", "shelf", "box"], label: "Open Index", icon: "i-list-tree", page: "index" },
	{ words: ["settings", "preferences", "options"], label: "Open Settings", icon: "i-menu", page: "settings" },
	{ words: ["notepad", "write", "new", "compose", "editor", "journal"], label: "Open Notepad", icon: "i-notebook-pen", action: "notepad" },
	{ words: ["surprise", "random", "lucky", "shuffle"], label: "Surprise Me", icon: "i-shuffle", action: "surprise" },
	{ words: ["trash", "deleted", "bin"], label: "Open Trash", icon: "i-trash", page: "trash" },
	{ words: ["profile", "account", "name", "sign", "login", "logout"], label: "Open Profile", icon: "i-user-round", page: "profile" },
	{ words: ["display", "columns", "background", "wallpaper", "dates"], label: "Open Display", icon: "i-monitor", page: "display" },
	{ words: ["theme", "dark", "light", "appearance"], label: "Change Theme", icon: "i-paintbrush", page: "display/theme" },
	{ words: ["text", "font", "size"], label: "Change Text Size", icon: "i-a-large-small", page: "display/text-size" },
	{ words: ["notifications", "reminder", "reminders"], label: "Open Notifications", icon: "i-bell", page: "notifications" },
	{ words: ["ai", "gemini", "space", "feelings"], label: "Open AI", icon: "i-galaxy", page: "ai" },
	{ words: ["data", "backup", "security", "export", "import", "drive", "lock"], label: "Open Security & Data", icon: "i-database", page: "data" },
	{ words: ["recovery", "restart", "rescue"], label: "Open Recovery", icon: "i-rotate-ccw", page: "recovery" },
	{ words: ["usage", "limits"], label: "Open Usage", icon: "i-gauge", page: "usage" },
	{ words: ["about", "contact", "version"], label: "Open About", icon: "i-info", page: "about" },
	{ words: ["legal", "privacy", "terms"], label: "Open Legal", icon: "i-shield", page: "legal" },
	{ words: ["debug", "logs", "vitals"], label: "Open Debug", icon: "i-gauge", page: "debug", dev: true },
	{ words: ["developer", "dev", "volumes"], label: "Open Developer", icon: "i-code", page: "developer", dev: true },
];

/**
 * The tools a word being typed asks for: those with a word that starts with
 * it (two letters at least), the closest first, three at most.
 */
export function toolsFor(typed, { dev = false } = {}) {
	const q = (typed || "").trim().toLowerCase();
	if (q.length < 2) return [];
	const found = [];
	for (const t of TOOLS) {
		if (t.dev && !dev) continue;
		const hit = t.words.find((w) => w.startsWith(q));
		if (hit) found.push({ tool: t, exact: hit === q ? 0 : 1, extra: hit.length - q.length });
	}
	return found.sort((a, b) => a.exact - b.exact || a.extra - b.extra).slice(0, 3).map((f) => f.tool);
}
