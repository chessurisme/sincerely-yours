// Files sent through the SY API (pictures, PDFs and sounds): reading a
// multipart upload, and checking what a file really is from its first bytes.
//
// A file is kept as the bytes say, not as the request claims: a PNG sent as
// "application/pdf" is a PNG. A file whose bytes match nothing allowed is
// turned away (415). Size is capped under Vercel's 4.5 MB request limit,
// with room for the rest of the form.

export const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** What a kind of file is kept as: [type, kind]. Anything else is not accepted. */
const KIND = { image: "image", audio: "audio", file: "file" };

/**
 * The type and kind of a file, read from its bytes; null for a file of a type
 * the API doesn't take. `buf` is the whole file (only its start is read).
 */
export function sniff(buf) {
	const head = buf.subarray(0, 32);
	const ascii = (from, to) => head.subarray(from, to).toString("latin1");
	const b = (i) => head[i];
	if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return ["image/png", KIND.image];
	if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return ["image/jpeg", KIND.image];
	if (ascii(0, 4) === "GIF8") return ["image/gif", KIND.image];
	if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return ["image/webp", KIND.image];
	if (ascii(4, 8) === "ftyp") {
		const brand = ascii(8, 12);
		if (["avif", "avis"].includes(brand)) return ["image/avif", KIND.image];
		if (["heic", "heix", "mif1"].includes(brand)) return ["image/heic", KIND.image];
		if (["M4A ", "M4B "].includes(brand)) return ["audio/mp4", KIND.audio];
	}
	if (ascii(0, 5) === "%PDF-") return ["application/pdf", KIND.file];
	if (ascii(0, 3) === "ID3" || (b(0) === 0xff && (b(1) & 0xe6) === 0xe2)) return ["audio/mpeg", KIND.audio];
	if (b(0) === 0xff && (b(1) & 0xf6) === 0xf0) return ["audio/aac", KIND.audio];
	if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return ["audio/wav", KIND.audio];
	if (ascii(0, 4) === "fLaC") return ["audio/flac", KIND.audio];
	if (ascii(0, 4) === "OggS") return ["audio/ogg", KIND.audio];
	if (ascii(0, 4) === "FORM" && ["AIFF", "AIFC"].includes(ascii(8, 12))) return ["audio/aiff", KIND.audio];
	return null;
}

/** A file's name, cleaned: no paths, no control characters, at most 200 letters. */
export function cleanFileName(name) {
	const out = [...String(name || "")]
		.filter((c) => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127 && c !== "/" && c !== "\\")
		.join("")
		.trim()
		.slice(0, 200);
	return out || "file";
}

/** The boundary a multipart request names, or "" when it isn't multipart. */
export function boundaryOf(contentType) {
	const m = /multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(String(contentType || ""));
	return m ? m[1] || m[2] : "";
}

/**
 * A multipart body's parts: { fields: { name: text }, files: { name: { filename, type, data } } }.
 * Null when the body isn't well formed. Binary-safe: a file's bytes are kept as they are.
 */
export function parseMultipart(body, boundary) {
	if (!boundary) return null;
	const delim = Buffer.from(`--${boundary}`);
	const fields = {};
	const files = {};
	let pos = body.indexOf(delim);
	if (pos < 0) return null;
	let count = 0;
	for (;;) {
		pos += delim.length;
		if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break; // "--" ends the form
		if (body[pos] !== 0x0d || body[pos + 1] !== 0x0a) return null;
		pos += 2;
		const next = body.indexOf(delim, pos);
		if (next < 0 || ++count > 10) return null;
		const part = body.subarray(pos, next - 2); // without the CRLF before the next boundary
		const split = part.indexOf("\r\n\r\n");
		if (split < 0) return null;
		const head = part.subarray(0, split).toString("utf8");
		const data = part.subarray(split + 4);
		// "name" must be a parameter of its own: the "name=" inside 'filename="…"' doesn't count.
		const named = /;\s*name="([^"]*)"/i.exec(head.replace(/^[^;\r\n]*/, "")) ;
		if (!named) return null;
		const name = named[1];
		const fileName = /;\s*filename="([^"]*)"/i.exec(head);
		const filename = fileName ? fileName[1] : undefined;
		if (filename !== undefined) {
			const type = /content-type:\s*([^\r\n]+)/i.exec(head);
			files[name] = { filename, type: type ? type[1].trim() : "", data };
		} else fields[name] = data.toString("utf8");
		pos = next;
	}
	return { fields, files };
}
