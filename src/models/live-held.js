// Cards that came over the live line before the device that made them had put them on
// Drive. That device sends them up, so this one leaves it be for two minutes, then
// makes sure Drive has them (the other device may have been closed). Kept in a setting,
// so it is still known after this device was closed too.
import { db } from "./db.js";

export const HELD_WAIT_MS = 2 * 60 * 1000;
const KEY = "liveHeld";

export const holdLive = (now = Date.now()) => db.setSetting(KEY, now);

/** When the last one came in, or 0 for none waiting. */
export const heldSince = () => db.getSetting(KEY, 0);

/** Whether the other device still has time to send it up. */
export const stillTheirs = (since, now = Date.now()) => !!since && Math.abs(now - since) < HELD_WAIT_MS;

/** Drive has everything as of `since`; one that came in later keeps waiting. */
export async function letGo(since) {
	if (since && (await heldSince()) === since) await db.setSetting(KEY, 0);
}
