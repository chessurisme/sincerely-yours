// A bounded local reading-position repository.
import { report } from "./problems.js";
import { db } from "./db.js";
export async function savedPositions() {
 try { return await db.getSetting("pdfPositions", {}) || {}; } catch (e) { report("Your places in PDFs could not be read", e, { level: "warn", part: "PDF" }); return {}; }
}
/** The same place to read from: the same page, and within a hair of it (a scroll that settled where it was). */
export const samePosition = (a, b) => !!a && !!b && a.page === b.page && Math.abs((a.offset || 0) - (b.offset || 0)) < 0.02;
export async function keepPosition(id, position) {
 const all = await savedPositions();
 // Unchanged: nothing is written, so nothing waits to go to Drive (pdfPositions syncs).
 if (samePosition(all[id], position)) return;
 const next = { ...all, [id]: { ...position, at: Date.now() } };
 return db.setSetting("pdfPositions", Object.fromEntries(Object.entries(next).sort((a,b) => b[1].at-a[1].at).slice(0,100)));
}
