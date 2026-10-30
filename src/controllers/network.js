// Whether the app can reach the internet.
//
// navigator.onLine stays true on Wi-Fi with no internet behind it, so a sync
// that can't get through counts too (controllers/sync.js). Everything that
// cares listens for "sy-network" rather than the browser's own events, and
// goes by state.offline.
import { state } from "../models/state.js";
import { paintOffline } from "../views/offline.js";

export function setOffline(offline) {
	if (offline) state.syncStuck = true; // stays until a sync actually lands
	if (state.offline === offline) return;
	state.offline = offline;
	paintOffline();
	window.dispatchEvent(new Event("sy-network"));
}

export function initNetwork() {
	setOffline(!navigator.onLine);
	window.addEventListener("online", () => setOffline(false));
	window.addEventListener("offline", () => setOffline(true));
}
