// The time as the server tells it. Sync settles who wins by time, so a device
// whose clock runs far ahead (2099) wrote delete markers that beat every later
// edit, everywhere, for good. Deletes are stamped with this instead, and sync
// pulls back any marker later than it (models/merge-guard.js: capMarks).
// The server's time is read by services/clock.js; until then, and when the
// two agree to within a minute, it is the device's own.

/** Closer than this is the Date header's whole seconds and the trip, not a wrong clock. */
const NEAR_MS = 60 * 1000;

let offset = 0;

/**
 * The server said `serverMs` for a request sent at `sentAt` and answered at
 * `receivedAt` (this device's clock): how far this device is off is kept.
 */
export function setServerTime(serverMs, sentAt, receivedAt) {
	if (!Number.isFinite(serverMs) || !Number.isFinite(sentAt) || !Number.isFinite(receivedAt)) return;
	const off = serverMs - (sentAt + receivedAt) / 2;
	offset = Math.abs(off) > NEAR_MS ? off : 0;
}

export function resetServerTime() {
	offset = 0;
}

/** Now, by the server's clock when this device's is known to be off. */
export function trustedNow(deviceNow = Date.now()) {
	return Math.round(deviceNow + offset);
}

/** trustedNow as the ISO text a card or delete marker keeps. */
export function trustedISO(deviceNow = Date.now()) {
	return new Date(trustedNow(deviceNow)).toISOString();
}
