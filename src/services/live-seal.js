// Locks and opens one card change for the live line (AES-GCM, 256-bit), so Ably only
// ever carries scrambled text. No DOM, storage or network: the server seals an API
// change with the same code. The key: services/live-key.js.

/** The most a sealed change may be: Ably takes 64 KB a message, wrapping included. */
export const MAX_SEALED = 60_000;
// Bound into each lock, so text sealed for anything else never opens as a change.
const PURPOSE = new TextEncoder().encode("sincerely-yours live change 1");

function b64(bytes) {
	let s = "";
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** A new key's bytes, as text. */
export const newKeyText = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export function readKey(text) {
	const raw = unb64(text);
	if (raw.length !== 32) throw new Error("The live key is not whole");
	return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** The change as sealed text, or "" when it is too big for the line. */
export async function sealChange(cryptoKey, change) {
	const packed = await through(new TextEncoder().encode(JSON.stringify(change)), new CompressionStream("gzip"));
	if (packed.length * 1.4 > MAX_SEALED) return "";
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: PURPOSE }, cryptoKey, packed));
	const out = new Uint8Array(iv.length + locked.length);
	out.set(iv);
	out.set(locked, iv.length);
	return b64(out);
}

/** The change back; throws when the key is wrong or a letter was altered. */
export async function openChange(cryptoKey, sealed) {
	const bytes = unb64(sealed);
	const packed = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: PURPOSE }, cryptoKey, bytes.subarray(12));
	return JSON.parse(new TextDecoder().decode(await through(new Uint8Array(packed), new DecompressionStream("gzip"))));
}
