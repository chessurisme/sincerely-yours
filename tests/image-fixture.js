import sharp from "sharp";

// Gradients and fine grain stand in for a large photo without a binary fixture.
export async function photoFixture(width = 2800, height = 1900) {
	const pixels = Buffer.alloc(width * height * 3);
	let seed = 42;
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
		for (let c = 0; c < 3; c++) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
			const value = 70 + 90 * x / width + 30 * Math.sin(y / height * 8 + c) + (seed >>> 24) / 8;
			pixels[(y * width + x) * 3 + c] = Math.round(value);
		}
	}
	return sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
}
