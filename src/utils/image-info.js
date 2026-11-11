// Image headers let the browser resize during decoding, before a huge bitmap
// is allocated. Animation is checked before anything can flatten its frames.
export function imageInfo(bytes) {
	const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const text = (from, to) => String.fromCharCode(...b.subarray(from, to));
	if (b.length < 12) return {};
	if (text(0, 6).match(/^GIF8[79]a$/)) return { type: "image/gif", animated: true, width: v.getUint16(6, true), height: v.getUint16(8, true) };
	if (b[0] === 137 && text(1, 8) === "PNG\r\n\x1a\n" && b.length >= 33 && text(12, 16) === "IHDR") {
		let animated = null;
		for (let at = 8; at + 12 <= b.length;) {
			const length = v.getUint32(at), kind = text(at + 4, at + 8);
			if (kind === "acTL") { animated = true; break; }
			if (kind === "IDAT" || kind === "IEND") { animated = false; break; }
			at += length + 12;
		}
		return { type: "image/png", width: v.getUint32(16), height: v.getUint32(20), animated };
	}
	if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") {
		if (text(12, 16) === "VP8X" && b.length >= 30) return { type: "image/webp", animated: !!(b[20] & 2), width: 1 + b[24] + (b[25] << 8) + (b[26] << 16), height: 1 + b[27] + (b[28] << 8) + (b[29] << 16) };
		if (text(12, 16) === "VP8 " && b.length >= 30) return { type: "image/webp", animated: false, width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
		if (text(12, 16) === "VP8L" && b.length >= 25) return { type: "image/webp", animated: false, width: 1 + ((b[21] | b[22] << 8) & 0x3fff), height: 1 + ((b[22] >> 6 | b[23] << 2 | b[24] << 10) & 0x3fff) };
		return { type: "image/webp", animated: false };
	}
	if (text(4, 8) === "ftyp" && text(8, 12) === "avis") return { type: "image/avif", animated: true };
	if (b[0] === 255 && b[1] === 216) {
		let width, height, orientation = 1;
		for (let at = 2; at + 4 <= b.length;) {
			if (b[at] !== 255) break;
			const marker = b[at + 1], length = v.getUint16(at + 2), next = at + 2 + length;
			if (length < 2 || next > b.length || marker === 218) break;
			if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 7) { height = v.getUint16(at + 5); width = v.getUint16(at + 7); }
			if (marker === 225 && text(at + 4, at + 10) === "Exif\0\0") {
				const start = at + 10, little = text(start, start + 2) === "II";
				if (start + 8 <= next) {
					const ifd = start + v.getUint32(start + 4, little);
					if (ifd + 2 <= next) for (let i = 0, count = v.getUint16(ifd, little); i < count; i++) {
						const entry = ifd + 2 + i * 12;
						if (entry + 12 > next) break;
						if (v.getUint16(entry, little) === 274) orientation = v.getUint16(entry + 8, little);
					}
				}
			}
			at = next;
		}
		return { type: "image/jpeg", animated: false, width: orientation >= 5 && orientation <= 8 ? height : width, height: orientation >= 5 && orientation <= 8 ? width : height };
	}
	return {};
}
