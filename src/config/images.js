// Copies for display and sharing; stored attachment originals are never replaced.
export const CANVAS_IMAGE_CHARS = 3 * 1024 * 1024;
export const IMAGE_PROFILES = {
	note: { maxDimension: 2560, maxBytes: 1536 * 1024 },
	canvas: { maxDimension: 2560, maxBytes: Math.floor((CANVAS_IMAGE_CHARS - 128) / 4) * 3 },
	share: { maxDimension: 2560, maxBytes: 2 * 1024 * 1024 },
	card: { maxDimension: 1000, maxBytes: 256 * 1024 },
};
export const IMAGE_QUALITY = 0.92;
export const IMAGE_MIN_QUALITY = 0.88;

export function fitImage(width, height, maxDimension) {
	const scale = Math.min(1, maxDimension / Math.max(width, height));
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
