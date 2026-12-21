// Small API copies never replace Drive's original. Kept briefly in memory so
// show_card's picture link can reuse the copy it just prepared.
import { createHash } from "node:crypto";
import { IMAGE_PROFILES, IMAGE_QUALITY, IMAGE_MIN_QUALITY, fitImage } from "../src/config/images.js";
import { sniff } from "./_api-files.js";
import { imageInfo } from "../src/utils/image-info.js";

export const MAX_IMAGE_SOURCE_BYTES = 32 * 1024 * 1024;
const copies = new Map();
const TTL = 5 * 60 * 1000;
const MAX_COPIES = 8;

export function cachedImage(key) {
	const hit = copies.get(key);
	if (hit && hit.until > Date.now()) return hit.result;
	copies.delete(key);
	return null;
}

/** A smaller copy for sharing, or with `profile` "card" one small enough to sit in a note's words. */
export async function optimizedImage(bytes, type, profile = "share") {
	const { maxBytes, maxDimension } = IMAGE_PROFILES[profile];
	if (bytes.length > MAX_IMAGE_SOURCE_BYTES) throw new Error("This picture is too large to prepare through the API");
	type = sniff(bytes)?.[0] || type;
	const info = imageInfo(bytes.subarray(0, 256 * 1024));
	if (info.animated || info.animated === null) return { bytes, type, optimized: false };
	if ((bytes.length < 150_000 && !["image/avif", "image/heic"].includes(type) && (!info.width || Math.max(info.width, info.height) <= maxDimension)) || !["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic"].includes(type)) return { bytes, type, optimized: false };
	const key = createHash("sha256").update(bytes).update(profile).digest("hex");
	const cached = cachedImage(key);
	if (cached) return { ...cached, key };
	const { default: sharp } = await import("sharp");
	const source = sharp(bytes, { limitInputPixels: 64 * 1024 * 1024 });
	const meta = await source.metadata();
	if (meta.pages > 1) return { bytes, type, optimized: false };
	const upright = meta.autoOrient || meta;
	let size = fitImage(upright.width, upright.height, maxDimension);
	let output;
	if (type === "image/webp" && bytes.length <= maxBytes && size.width === upright.width && size.height === upright.height) return { bytes, type, optimized: false, width: size.width, height: size.height };
	for (let attempt = 0; attempt < 6; attempt++) {
		const image = () => source.clone().rotate().resize({ width: size.width, height: size.height, fit: "inside", withoutEnlargement: true });
		if (type === "image/png") {
			output = await image().png({ compressionLevel: 9 }).toBuffer();
			if (output.length <= maxBytes) { type = "image/png"; break; }
		}
		output = await image().webp({ quality: Math.round(IMAGE_QUALITY * 100), effort: 4 }).toBuffer();
		if (output.length > maxBytes) output = await image().webp({ quality: Math.round(IMAGE_MIN_QUALITY * 100), effort: 4 }).toBuffer();
		if (output.length <= maxBytes) { type = "image/webp"; break; }
		const ratio = Math.min(0.85, Math.sqrt(maxBytes / output.length) * 0.94);
		size = fitImage(size.width, size.height, Math.max(1, Math.floor(Math.max(size.width, size.height) * ratio)));
	}
	if (!output || output.length > maxBytes) throw new Error("This picture couldn't be made small enough to share");
	const smaller = output.length < bytes.length || size.width < upright.width || size.height < upright.height;
	// Sharp can round an inside-fit by one pixel; report the copy's actual shape.
	const actual = smaller ? await sharp(output).metadata() : upright;
	const result = { bytes: smaller ? output : bytes, type: smaller ? type : sniff(bytes)?.[0] || type, width: actual.width, height: actual.height, optimized: smaller };
	for (const [id, item] of copies) if (item.until < Date.now()) copies.delete(id);
	while (copies.size >= MAX_COPIES) copies.delete(copies.keys().next().value);
	copies.set(key, { result, until: Date.now() + TTL });
	return { ...result, key };
}
