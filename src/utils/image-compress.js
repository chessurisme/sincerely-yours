// Compresses images dropped/pasted/uploaded into a note before they're stored
// as base64 data URLs in the note's markdown — IndexedDB has room, but an
// uncompressed phone photo can be several MB and base64 adds ~33% on top.
//
// Screenshots keep lossless PNG when it fits. Oversized pictures use a high
// quality WebP, retaining transparency, and shrink further to fit their budget.
// Animations and vectors pass through without being flattened. Canvas handles
// vectors separately and reports animations that cannot fit without losing motion.
import { pngFile } from "./png.js";

export async function fileToDataURL(file, options = {}) {
	try {
		const { optimizeImage } = await import("./image-encode.js");
		return readAsDataURL(await optimizeImage(file, options));
	} catch (error) {
		if (options.profile === "canvas") throw error;
		return readAsDataURL(file);
	}
}

function readAsDataURL(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

const EXT = { "image/jpeg": "jpg", "image/svg+xml": "svg", "image/x-icon": "ico" };

/** An image's type and extension, from a data URL or the fetched blob. */
export async function imageBlob(src) {
	const res = await fetch(src);
	const blob = await res.blob();
	const type = blob.type || (/^data:([^;,]+)/.exec(src) || [])[1] || "image/png";
	return { blob, type, ext: EXT[type] || type.split("/")[1] || "png" };
}

/**
 * Save an image (data:, blob: or https:) as a PNG file, not text. When the
 * browser can't make a PNG of it, it saves as it came and `onFail` hears why.
 */
export async function downloadImage(src, base = "image", { onFail } = {}) {
	const { blob: raw, ext } = await imageBlob(src);
	const { blob, name } = await pngFile(raw, `${base}.${ext}`, onFail);
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
}
