// Developer settings: hidden until the logo on the About page is tapped
// five times in a row (controllers/developer.js). Kept on this device only.
const KEY = "sy-dev-mode";

export function devMode() {
	try {
		return localStorage.getItem(KEY) === "1";
	} catch (_) {
		return false;
	}
}

export function setDevMode(on) {
	try {
		if (on) localStorage.setItem(KEY, "1");
		else localStorage.removeItem(KEY);
	} catch (_) {
		/* storage off: it stays hidden */
	}
}
