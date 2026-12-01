// Quick settings: a tap on the avatar (the side panel's, Home's corner, the
// cards' bar) opens a short menu beside it, not the Profile page: your name
// on top, then the places you go most in Settings, a Theme you can change
// right there, and Log out when signed in. It is the small menu of the card
// and tab menus (views/components/pop-menu.js), with icons.
import { state } from "../models/state.js";
import { openPopMenu } from "../views/components/pop-menu.js";
import { go } from "./router.js";
import { setTheme } from "./settings/display.js";

const THEMES = [
	["light", "Light"],
	["dark", "Dark"],
	["system", "Same as device"],
];

/** Opens the quick settings menu from `button`. */
export function openQuickSettings(button) {
	const items = [
		{ head: state.name || "Profile" },
		{ id: "profile", label: "Profile", icon: "user-round", key: "P" },
		{ id: "settings", label: "Settings", icon: "settings", key: "S" },
		{ id: "theme", label: "Theme", icon: "paintbrush", sub: THEMES.map(([id, label]) => ({ id: `theme:${id}`, label, value: state.theme === id ? "✓" : "" })) },
		{ id: "display", label: "Display", icon: "monitor", key: "D" },
		"-",
		{ id: "usage", label: "Usage", icon: "gauge", key: "U" },
		{ id: "data", label: "Security & Data", icon: "database", key: "A" },
		{ id: "trash", label: "Trash", icon: "trash", key: "T" },
		{ id: "extensions", label: "Extensions (API)", icon: "code", key: "E" },
		{ id: "about", label: "About", icon: "info", key: "B" },
	];
	if (state.googleLinked) items.push("-", { id: "profile/logout", label: "Log out", icon: "lock", key: "L" });
	button.setAttribute("aria-expanded", "true");
	openPopMenu({
		items,
		anchor: button,
		label: "Quick settings",
		onPick: (id) => {
			if (id.startsWith("theme:")) setTheme(id.slice(6));
			else if (id === "profile") go("profile", { from: "home" });
			else go(id);
		},
		onClose: () => button.setAttribute("aria-expanded", "false"),
	});
}
