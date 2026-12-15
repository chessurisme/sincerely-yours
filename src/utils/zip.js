// A ZIP archive of a few files, built in the browser: "stored" entries (no
// compression — pictures are compressed already), CRC-32 checked, UTF-8
// names. Enough for saving a card's pictures as one download.

let crcTable = null;

function crc32(bytes) {
	if (!crcTable) {
		crcTable = new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
			crcTable[n] = c >>> 0;
		}
	}
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date fields for `d`. */
function dosStamp(d) {
	const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
	const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
	return { time, date };
}

/** files: [{ name, blob }] → a Blob of type application/zip. */
export async function zipFiles(files) {
	const enc = new TextEncoder();
	const { time, date } = dosStamp(new Date());
	const parts = [];
	const central = [];
	let offset = 0;
	const used = new Set();
	for (const f of files) {
		// Two pictures can't share a name inside one archive.
		let name = f.name;
		for (let i = 2; used.has(name); i++) name = f.name.replace(/(\.[^.]*)?$/, `-${i}$1`);
		used.add(name);
		const nameBytes = enc.encode(name);
		const data = new Uint8Array(await f.blob.arrayBuffer());
		const crc = crc32(data);
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(4, 20, true); // version needed
		local.setUint16(6, 0x0800, true); // UTF-8 names
		local.setUint16(8, 0, true); // stored
		local.setUint16(10, time, true);
		local.setUint16(12, date, true);
		local.setUint32(14, crc, true);
		local.setUint32(18, data.length, true);
		local.setUint32(22, data.length, true);
		local.setUint16(26, nameBytes.length, true);
		local.setUint16(28, 0, true);
		parts.push(local, nameBytes, data);

		const entry = new DataView(new ArrayBuffer(46));
		entry.setUint32(0, 0x02014b50, true);
		entry.setUint16(4, 20, true);
		entry.setUint16(6, 20, true);
		entry.setUint16(8, 0x0800, true);
		entry.setUint16(10, 0, true);
		entry.setUint16(12, time, true);
		entry.setUint16(14, date, true);
		entry.setUint32(16, crc, true);
		entry.setUint32(20, data.length, true);
		entry.setUint32(24, data.length, true);
		entry.setUint16(28, nameBytes.length, true);
		entry.setUint32(42, offset, true);
		central.push(entry, nameBytes);
		offset += 30 + nameBytes.length + data.length;
	}
	const centralSize = central.reduce((n, p) => n + p.byteLength, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, files.length, true);
	end.setUint16(10, files.length, true);
	end.setUint32(12, centralSize, true);
	end.setUint32(16, offset, true);
	return new Blob([...parts, ...central, end], { type: "application/zip" });
}

/** Read our stored-entry recovery ZIPs without extracting paths to disk. */
export async function readZipFiles(blob) {
	if (blob.size > 1024 * 1024 * 1024) throw new Error("This backup is larger than the 1 GiB import limit");
	const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
	let end = tail.byteLength - 22;
	while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new Error("This is not a complete backup archive");
	const count = tail.getUint16(end + 10, true), offset = tail.getUint32(end + 16, true);
	if (count > 20000 || offset > blob.size) throw new Error("This backup has too many entries");
	const directory = new DataView(await blob.slice(offset, offset + tail.getUint32(end + 12, true)).arrayBuffer());
	const out = new Map(); const decoder = new TextDecoder();
	let cursor = 0;
	for (let i = 0; i < count; i++) {
		if (cursor + 46 > directory.byteLength || directory.getUint32(cursor, true) !== 0x02014b50) throw new Error("The backup directory is damaged");
		const flags = directory.getUint16(cursor + 8, true), method = directory.getUint16(cursor + 10, true);
		const size = directory.getUint32(cursor + 24, true), packed = directory.getUint32(cursor + 20, true);
		const length = directory.getUint16(cursor + 28, true), extra = directory.getUint16(cursor + 30, true), comment = directory.getUint16(cursor + 32, true);
		const localAt = directory.getUint32(cursor + 42, true), crc = directory.getUint32(cursor + 16, true);
		const name = decoder.decode(new Uint8Array(directory.buffer, cursor + 46, length));
		// README.txt and rescue/ come with a rescue download (services/storage-rescue.js),
		// index.json with a shared Index (services/index-share.js).
		if (flags & 1 || method !== 0 || packed !== size || out.has(name) || !/^(?:backup\.json|index\.json|files\/[\w-]{1,100}|README\.txt|rescue\/[\w-]{1,40}\.json)$/.test(name)) throw new Error("Unsupported or unsafe backup entry");
		const local = new DataView(await blob.slice(localAt, localAt + 30).arrayBuffer());
		if (local.byteLength !== 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error("The backup entry is damaged");
		const start = localAt + 30 + local.getUint16(26, true) + local.getUint16(28, true);
		if (start + size > offset) throw new Error("The backup entry is truncated");
		const data = blob.slice(start, start + size);
		if (crc32(new Uint8Array(await data.arrayBuffer())) !== crc) throw new Error("A backup entry failed its checksum");
		out.set(name, data); cursor += 46 + length + extra + comment;
	}
	return out;
}
