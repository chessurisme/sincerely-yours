// 24-hour share links, from the app's side: asks api/share.js (which counts
// the 10 links per Google account) and shrinks the card's picture first.
// Loaded the first time someone shares (controllers/share.js), so it isn't
// part of opening the app.
import * as att from "./attachments.js";
import { faceRev, pictureRefOf, SHARE_PICTURE_CHARS, SHARE_PICTURE_PX, shareFace } from "../models/share.js";
import { getAccessToken } from "./google/auth.js";

/** An Error whose message is a short code: needs_sign_in, offline, limit, slow_down, gone, failed. */
function fail(code, cause) {
	return Object.assign(new Error(code, { cause }), { code });
}

async function call(body) {
	let token;
	try {
		token = await getAccessToken();
	} catch (e) {
		throw fail("needs_sign_in", e);
	}
	let res;
	try {
		res = await fetch("/api/share", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
	} catch (e) {
		throw fail("offline", e);
	}
	const data = await res.json().catch(() => ({}));
	if (res.ok) return data;
	if (res.status === 401) throw fail("needs_sign_in");
	if (res.status === 409) throw fail("limit");
	if (res.status === 429) throw fail("slow_down");
	if (res.status === 404) throw fail("gone");
	throw fail("failed", Object.assign(new Error("The sharing server said no"), { status: res.status, reason: data.error }));
}

/** The picture as a Blob: from the card's file, or fetched. Null when the browser can't read it (a site that won't share it). */
async function pictureBlob(ref) {
	try {
		if (ref.startsWith("file:")) return await att.blobFor(ref.slice(5));
		const res = await fetch(ref);
		return res.ok ? await res.blob() : null;
	} catch (_) {
		return null;
	}
}

/** The blob as a small WebP data URL: shrunk until it fits. Null when it can't be drawn. */
async function shrink(blob) {
	let bitmap;
	try {
		bitmap = await createImageBitmap(blob);
	} catch (_) {
		return null;
	}
	try {
		for (const [side, quality] of [[SHARE_PICTURE_PX, 0.8], [SHARE_PICTURE_PX, 0.6], [800, 0.55], [600, 0.5], [420, 0.45]]) {
			const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement("canvas");
			canvas.width = Math.max(1, Math.round(bitmap.width * scale));
			canvas.height = Math.max(1, Math.round(bitmap.height * scale));
			canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			const out = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
			if (!out || out.type !== "image/webp") return null;
			const url = await new Promise((resolve, reject) => {
				const r = new FileReader();
				r.onload = () => resolve(r.result);
				r.onerror = () => reject(r.error);
				r.readAsDataURL(out);
			});
			if (url.length <= SHARE_PICTURE_CHARS) return url;
		}
	} catch (_) {
		return null;
	} finally {
		bitmap.close?.();
	}
	return null;
}

/** What to send for the card's picture: a small copy, or (for a site's own cover the browser can't read) its address. `skipped` is true when a picture was left out. */
export async function preparePicture(note) {
	const ref = pictureRefOf(note);
	if (!ref) return { skipped: false };
	const blob = await pictureBlob(ref);
	const image = blob ? await shrink(blob) : null;
	if (image) return { image, skipped: false };
	if (/^https:\/\//i.test(ref)) return { imageUrl: ref, skipped: false };
	return { skipped: true };
}

/** Makes a link for the card. Returns { id, url, expiresAt, used, limit, skipped }. */
export async function createShare(note, from) {
	const picture = await preparePicture(note);
	const got = await call({ action: "create", noteId: note.id, rev: faceRev(note), face: shareFace(note, { from, image: picture.image, imageUrl: picture.imageUrl }) });
	return { ...got, skipped: picture.skipped };
}

/** Sends the card's face again to the same link. The link still ends when it first would have. */
export async function updateShare(note, id, from) {
	const picture = await preparePicture(note);
	return call({ action: "update", id, rev: faceRev(note), face: shareFace(note, { from, image: picture.image, imageUrl: picture.imageUrl }) });
}

/** The person's live links: { shares: [{ id, url, noteId, rev, expiresAt, title, kind }], limit }. */
export const listShares = () => call({ action: "list" });

/** Ends a link now. */
export const stopShare = (id) => call({ action: "stop", id });
