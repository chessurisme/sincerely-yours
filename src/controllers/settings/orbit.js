// Settings > Orbit: turns the helper on and picks how it looks. Loaded when the page is first
// opened (controllers/router.js), with its styles.
import { report } from "../../models/problems.js";
import "../../styles/pages/orbit.css";
import { db } from "../../models/db.js";
import { cleanOrbit } from "../../models/orbit.js";
import { askPermission, permissionState } from "../../services/reminders.js";
import { haptic } from "../../utils/haptics.js";
import { toast } from "../../views/components/sheet.js";
import { buildOrbitPage, paintOrbitPage } from "../../views/settings/orbit.js";

const root = document.getElementById("orbit-page");
let orbit = null;

async function pick(key, id) {
	const before = orbit;
	orbit = cleanOrbit(key === "extraColor" ? { ...orbit, extraColors: { ...orbit.extraColors, [orbit.extra]: id } } : { ...orbit, [key]: id });
	paintOrbitPage(root, orbit);
	haptic("tap");
	try {
		await db.setSetting("orbit", orbit);
		window.dispatchEvent(new CustomEvent("sy-orbit"));
	} catch (e) {
		report("Orbit's settings could not be saved", e, { part: "Settings" });
		orbit = before;
		paintOrbitPage(root, orbit);
		toast("Your change to Orbit was not saved. Please try again.");
	}
}

/** A notification when an answer comes while the app is away. The browser asks the person first. */
async function pickTell() {
	if (orbit.tell) return pick("tell", false);
	if (permissionState() === "unsupported") return toast("This browser can't show notifications");
	if (await askPermission()) return pick("tell", true);
	toast("Notifications are blocked in your browser's settings");
}

function build() {
	buildOrbitPage(root);
	root.addEventListener("click", (e) => {
		if (e.target.closest("[data-orbit-on]")) return pick("on", !orbit.on);
		const s = e.target.closest("[data-orbit-switch]");
		if (s) return s.dataset.orbitSwitch === "tell" ? pickTell() : pick(s.dataset.orbitSwitch, !orbit[s.dataset.orbitSwitch]);
		const b = e.target.closest("[data-orbit]");
		if (b) pick(b.dataset.orbit, b.dataset.id);
	});
	root.querySelector("#orbit-name").addEventListener("change", (e) => {
		pick("name", e.target.value);
		e.target.value = orbit.name === "Orbit" ? "" : orbit.name;
	});
	root.querySelector("#orbit-name").addEventListener("keydown", (e) => e.key === "Enter" && e.target.blur());
	// Arrows move along a group and pick, as in any group of choices.
	root.addEventListener("keydown", (e) => {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
		const b = e.target.closest("[data-orbit]");
		if (!step || !b) return;
		e.preventDefault();
		const all = [...b.parentElement.children];
		const next = all[(all.indexOf(b) + step + all.length) % all.length];
		next.focus();
		pick(next.dataset.orbit, next.dataset.id);
	});
	window.addEventListener("sy-settings-synced", (e) => {
		if (e.detail?.includes("orbit")) openOrbitPage();
	});
}

export async function openOrbitPage() {
	if (!orbit) build();
	orbit = cleanOrbit(await db.getSetting("orbit", null));
	paintOrbitPage(root, orbit);
}
