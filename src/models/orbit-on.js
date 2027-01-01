// Whether Orbit, the helper, is turned on (Settings > Orbit). Off until the person turns it
// on. Apart from models/orbit.js, so the app can ask without loading how Orbit looks.
import { db } from "./db.js";
import { noted } from "./problems.js";

let on = false;

/** As last read: for a menu being drawn, which can't wait. */
export const orbitOn = () => on;

export async function readOrbitOn() {
	on = (await db.getSetting("orbit", null).catch(noted("Whether Orbit is on could not be read", { part: "Settings" }, null)))?.on === true;
	return on;
}
