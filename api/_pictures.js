// The pictures a request sends to the AI, checked: small ones only, as data: addresses.
const MAX_PICTURES = 6; // the same as the app sends (src/services/link-cards/summarize.js)
const MAX_PICTURE = 1024 * 1024; // characters of one picture's data: address

/** [{ mimeType, data (base64) }] from a list of data: addresses; anything else is left out. */
export function readPictures(list) {
	return (Array.isArray(list) ? list : [])
		.slice(0, MAX_PICTURES)
		.map((p) => /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(typeof p === "string" && p.length <= MAX_PICTURE ? p : ""))
		.filter(Boolean)
		.map((m) => ({ mimeType: m[1], data: m[2] }));
}
