// Every picture the person downloads saves as a PNG: a JPEG, WebP, GIF, SVG,
// AVIF or HEIC the browser can read is drawn on a canvas and saved again as
// PNG. A PNG stays as it is.

// iPhone Safari won't draw a canvas past about 16.7 million pixels (it comes
// out blank), so a bigger picture is drawn just small enough to fit.
const MAX_PIXELS = 16_000_000;
// An SVG with no size of its own still needs one to be drawn.
const SVG_SIZE = 1024;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The same file name, ending in .png. */
export function pngName(name = "") {
	const base = String(name).trim().replace(/\.[a-z0-9]{1,5}$/i, "").trim();
	return `${base || "image"}.png`;
}

/** The size a picture is drawn at: its own, or smaller to stay under MAX_PIXELS. */
export function pngSize(width, height) {
	const w = Math.max(1, Math.round(width) || SVG_SIZE), h = Math.max(1, Math.round(height) || SVG_SIZE);
	const k = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
	return { width: Math.max(1, Math.floor(w * k)), height: Math.max(1, Math.floor(h * k)) };
}

async function isPng(blob) {
	if (blob.type === "image/png") return true;
	// Bytes, not the type: a stored file can come back with no type at all.
	const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
	return PNG_SIGNATURE.every((byte, i) => head[i] === byte);
}

/** The picture as a PNG Blob. Throws when the browser can't read or draw it. */
export async function toPng(blob) {
	if (await isPng(blob)) return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
	const url = URL.createObjectURL(blob);
	try {
		// An <img> reads every kind the browser shows (SVG too, which
		// createImageBitmap won't take) and turns a phone photo the right way up.
		const img = new Image();
		img.decoding = "async";
		img.src = url;
		await img.decode();
		const { width, height } = pngSize(img.naturalWidth, img.naturalHeight);
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		canvas.getContext("2d").drawImage(img, 0, 0, width, height);
		const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
		if (!png) throw new Error("This browser couldn't make a PNG of this picture");
		return png;
	} finally {
		URL.revokeObjectURL(url);
	}
}

/**
 * { blob, name } as a PNG. When the browser can't make one, the picture is
 * still saved as it came, so the person gets their picture either way;
 * `onFail(error)` is told why.
 */
export async function pngFile(blob, name, onFail) {
	try {
		return { blob: await toPng(blob), name: pngName(name) };
	} catch (error) {
		onFail?.(error);
		return { blob, name };
	}
}

/**
 * "photo.jpg" and "photo.webp" both become "photo.png": the second is
 * "photo (2).png", so one doesn't overwrite the other in the ZIP.
 */
export function withOwnNames(files) {
	const seen = new Map();
	return files.map((f) => {
		const key = f.name.toLowerCase();
		const count = (seen.get(key) || 0) + 1;
		seen.set(key, count);
		if (count === 1) return f;
		const dot = f.name.lastIndexOf(".");
		const name = dot > 0 ? `${f.name.slice(0, dot)} (${count})${f.name.slice(dot)}` : `${f.name} (${count})`;
		return { ...f, name };
	});
}
