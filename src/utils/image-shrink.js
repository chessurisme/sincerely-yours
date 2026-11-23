// Makes a picture fit its budget: drawn smaller, then encoded (PNG kept for a
// PNG that fits, else a high-quality WebP), smaller again until it fits. The
// same steps run in the encoder's worker (image-encode-worker.js) on an
// OffscreenCanvas, so a big picture never holds up taps, and on the page with
// a <canvas> where a browser has no OffscreenCanvas (utils/image-encode.js).
import { fitImage, IMAGE_MIN_QUALITY, IMAGE_QUALITY } from "../config/images.js";

/**
 * `surface(w, h)` gives { draw(bitmap), encode(mime, quality) → Blob|null }.
 * Resolves the Blob to keep: `original` itself when that is as good.
 */
export async function shrinkImage(original, { width, height, type, maxBytes, maxDimension, canKeep }, surface) {
	let size = fitImage(width, height, maxDimension);
	for (let attempt = 0; attempt < 6; attempt++) {
		const bitmap = await createImageBitmap(original, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high", imageOrientation: "from-image" });
		const s = surface(size.width, size.height);
		try {
			s.draw(bitmap);
		} finally {
			bitmap.close?.();
		}
		let result;
		if (type === "image/png") {
			result = await s.encode("image/png");
			if (result && result.size <= maxBytes) return width === size.width && height === size.height && original.size <= result.size ? original : result;
		}
		result = await s.encode("image/webp", IMAGE_QUALITY);
		if (result?.size > maxBytes) result = await s.encode("image/webp", IMAGE_MIN_QUALITY);
		if (!result) throw new Error("This browser couldn't make a smaller picture");
		if (result.size <= maxBytes) return canKeep && width === size.width && height === size.height && original.size < result.size && original.size <= maxBytes ? original : result;
		const ratio = Math.min(0.85, Math.sqrt(maxBytes / result.size) * 0.94);
		size = fitImage(size.width, size.height, Math.max(1, Math.floor(Math.max(size.width, size.height) * ratio)));
		await new Promise((r) => setTimeout(r, 0));
	}
	throw new Error("This picture couldn't be made small enough to insert");
}

/** A surface on an OffscreenCanvas (a worker, or a page that has one). */
export function offscreenSurface(w, h) {
	const canvas = new OffscreenCanvas(w, h);
	return {
		draw: (bitmap) => canvas.getContext("2d").drawImage(bitmap, 0, 0),
		encode: (mime, quality) => canvas.convertToBlob({ type: mime, quality }).catch(() => null),
	};
}
