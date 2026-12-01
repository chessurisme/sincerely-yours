// A bounded local reading-position repository.
import { db } from "./db.js";
export async function savedPositions() {
 try { return await db.getSetting("pdfPositions", {}) || {}; } catch (_) { return {}; }
}
export async function keepPosition(id, position) {
 const all = await savedPositions();
 const next = { ...all, [id]: { ...position, at: Date.now() } };
 return db.setSetting("pdfPositions", Object.fromEntries(Object.entries(next).sort((a,b) => b[1].at-a[1].at).slice(0,100)));
}
