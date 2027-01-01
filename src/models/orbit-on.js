// Whether Orbit, the helper, is turned on (Settings > Orbit), and what the person calls it.
// Off until the person turns it on. Apart from models/orbit.js, so the app can ask without
// loading how Orbit looks.
import { db } from "./db.js";
import { noted } from "./problems.js";

let now = { on: false, name: "Orbit" };

/** As last read: for a menu being drawn, which can't wait. */
export const orbitOn = () => now.on;
export const orbitName = () => now.name;

/** As it was when the app was last open (views/side.js: markOrbitEarly), until it is read. */
export const assumeOrbit = (name) => (now = { on: true, name });

/** Reads it again. Resolves whether it is on. */
export async function readOrbitOn() {
	const kept = await db.getSetting("orbit", null).catch(noted("Whether Orbit is on could not be read", { part: "Settings" }, null));
	now = { on: kept?.on === true, name: (typeof kept?.name === "string" && kept.name) || "Orbit" };
	return now.on;
}
