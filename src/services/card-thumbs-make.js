// Makes the small copies of big pictures for their cards, and keeps them
// (services/card-thumbs.js). Loaded only when a copy is wanted, so it isn't
// part of opening the app.

import { noted } from "../models/problems.js";
import { optimizeImage } from "../utils/image-encode.js";

/** A small card copy with its size, or null when the original is already suitable. */
async function makeCopy(src) {
	const blob = await (await fetch(src)).blob();
	const out = await optimizeImage(blob, { profile: "card" });
	if (out === blob || out.size >= blob.size) return null;
	const bitmap = await createImageBitmap(out);
	const size = [bitmap.width, bitmap.height];
	bitmap.close?.();
	return { blob: out, size };
}

/** A copy kept from an earlier visit, as a blob: URL ("" for a picture shown as it is), or null when it's gone. */
export async function readCopy(key, size, { urls, cache, copyPath }) {
	const res = await (await caches.open(cache)).match(copyPath(key, size));
	if (!res) return null;
	const blob = await res.blob();
	const url = blob.size ? URL.createObjectURL(blob) : "";
	urls.set(key, url);
	return url;
}

let pumping = false;
const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 3000 }) : setTimeout(r, 200)));

/** Makes the copies waiting, one at a time while the browser is idle, and puts each on the cards showing its picture. */
export async function pump({ waiting, urls, swapLater, stored, show, cache, copyPath }) {
	if (pumping) return;
	pumping = true;
	try {
		while (waiting.size) {
			await idle();
			const [key, src] = waiting.entries().next().value;
			waiting.delete(key);
			if (urls.has(key)) continue;
			let copy = null;
			try {
				copy = await makeCopy(src);
			} catch (_) {
				copy = null; // can't be read here: shown as it is
			}
			// An empty entry (size 0x0) says "shown as it is", so it isn't tried again.
			const keep = copy ? copy.blob : new Blob([]);
			const size = copy ? copy.size : [0, 0];
			stored.set(key, size);
			caches
				.open(cache)
				.then((c) => c.put(copyPath(key, size), new Response(keep, { headers: { "Content-Type": keep.type || "application/octet-stream", "Content-Length": String(keep.size), "X-SY-At": String(Date.now()) } })))
				.then(() => pruneCopies(cache, stored)).catch(noted("Old small pictures could not be cleaned up", { part: "Files" }));
			const url = keep.size ? URL.createObjectURL(keep) : "";
			urls.set(key, url);
			for (const img of swapLater.get(key) || []) if (url) show(img, key, src, url);
			swapLater.delete(key);
		}
	} finally {
		pumping = false;
	}
}

let pruning = null;
function pruneCopies(name, stored) {
 if (pruning) return pruning;
 pruning = (async () => {
  const cache = await caches.open(name), keys = await cache.keys();
  let bytes = 0; const rows = [];
  for (const key of keys) {
   const response = await cache.match(key);
   const size = Number(response.headers.get("Content-Length")) || (await response.blob()).size;
   const at = Number(response.headers.get("X-SY-At")) || 0;
   rows.push({ key, size, at }); bytes += size;
  }
  rows.sort((a, b) => a.at - b.at);
  let count = rows.length;
  for (const row of rows) {
   if (count <= 512 && bytes <= 64 * 1024 * 1024 && (!row.at || Date.now() - row.at < 90 * 86400000)) continue;
   await cache.delete(row.key); bytes -= row.size; count--;
   stored.delete(new URL(row.key.url).pathname.split("/").at(-2));
  }
 })().finally(() => { pruning = null; });
 return pruning;
}
