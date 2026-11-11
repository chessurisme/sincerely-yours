// Loaded only when an image needs a copy. PNG is preferred for screenshots;
// a high-quality WebP and then smaller dimensions make oversized images fit.
import { fitImage, IMAGE_MIN_QUALITY, IMAGE_PROFILES, IMAGE_QUALITY } from "../config/images.js";
import { imageInfo } from "./image-info.js";

export async function optimizeImage(blob, { profile = "note", ...overrides } = {}) {
	const { maxBytes, maxDimension } = { ...IMAGE_PROFILES[profile], ...overrides };
	const info = imageInfo(await blob.slice(0, 256 * 1024).arrayBuffer());
	const type = info.type || blob.type;
	const original = type !== blob.type ? new Blob([blob], { type }) : blob;
	if (info.animated || info.animated === null || type === "image/svg+xml" || !type.startsWith("image/")) {
		if (profile === "canvas" && (info.animated || info.animated === null) && blob.size > maxBytes) throw new Error("This animated picture is too large. Use a smaller animated file");
		return original;
	}
	const canKeep = profile !== "canvas" || ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(type);
	if (canKeep && blob.size < Math.min(150_000, maxBytes) && info.width && Math.max(info.width, info.height) <= maxDimension) return original;
	let width = info.width, height = info.height;
	if (!width || !height) {
		const image = new Image(), url = URL.createObjectURL(original);
		try { image.src = url; await image.decode(); width = image.naturalWidth; height = image.naturalHeight; }
		finally { URL.revokeObjectURL(url); }
	}
	if (!width || !height) throw new Error("This picture couldn't be read");
	// An already prepared WebP should survive another paste without another lossy encode.
	if (type === "image/webp" && blob.size <= maxBytes && Math.max(width, height) <= maxDimension) return original;
	let size = fitImage(width, height, maxDimension);
	for (let attempt = 0; attempt < 6; attempt++) {
		const bitmap = await createImageBitmap(original, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high", imageOrientation: "from-image" });
		const canvas = document.createElement("canvas"); canvas.width = size.width; canvas.height = size.height;
		try { canvas.getContext("2d").drawImage(bitmap, 0, 0); } finally { bitmap.close?.(); }
		const encode = (mime, quality) => new Promise(r => canvas.toBlob(r, mime, quality));
		let result;
		if (type === "image/png") {
			result = await encode("image/png");
			if (result && result.size <= maxBytes) return width === size.width && height === size.height && original.size <= result.size ? original : result;
		}
		result = await encode("image/webp", IMAGE_QUALITY);
		if (result?.size > maxBytes) result = await encode("image/webp", IMAGE_MIN_QUALITY);
		if (!result) throw new Error("This browser couldn't make a smaller picture");
		if (result.size <= maxBytes) return canKeep && width === size.width && height === size.height && original.size < result.size && original.size <= maxBytes ? original : result;
		const ratio = Math.min(0.85, Math.sqrt(maxBytes / result.size) * 0.94);
		size = fitImage(size.width, size.height, Math.max(1, Math.floor(Math.max(size.width, size.height) * ratio)));
		await new Promise(r => setTimeout(r, 0));
	}
	throw new Error("This picture couldn't be made small enough to insert");
}
