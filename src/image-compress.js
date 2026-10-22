// Compresses images dropped/pasted/uploaded into a note before they're stored
// as base64 data URLs in the note's markdown — IndexedDB has room, but an
// uncompressed phone photo can be several MB and base64 adds ~33% on top.
//
// PNGs stay PNG (re-encoded, which usually shrinks it) since they're often
// used for transparency or flat graphics where lossy WebP can look worse.
// Everything else re-encodes to WebP, which beats JPEG at the same quality.
// GIFs and SVGs pass through untouched: canvas rasterization would freeze an
// animated GIF on its first frame and rasterize an SVG's vector data.
const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 0.85;

export async function fileToDataURL(file) {
	if (!file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") {
		return readAsDataURL(file);
	}
	try {
		const compressed = await compressImage(file);
		return compressed || readAsDataURL(file);
	} catch (_) {
		return readAsDataURL(file);
	}
}

async function compressImage(file) {
	const bitmap = await createImageBitmap(file);
	let { width, height } = bitmap;
	if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
		const scale = MAX_DIMENSION / Math.max(width, height);
		width = Math.round(width * scale);
		height = Math.round(height * scale);
	}

	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	ctx.drawImage(bitmap, 0, 0, width, height);
	bitmap.close?.();

	const isPng = file.type === "image/png";
	const mime = isPng ? "image/png" : "image/webp";
	const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, isPng ? undefined : WEBP_QUALITY));
	// Small source images can come out larger once re-encoded/containered —
	// only keep the compressed version when it actually won.
	if (!blob || blob.size >= file.size) return null;
	return readAsDataURL(blob);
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

/** Save an image (data:, blob: or https:) as an image file, not text. */
export async function downloadImage(src, base = "image") {
	const { blob, ext } = await imageBlob(src);
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `${base}.${ext}`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
}
