// The glass shapes an Index can wear in Same Orbit and in its Orbits view. The
// ids are saved on Indexes (models/index-rules.js): never rename or drop one.
export const SHAPES = [
	{ id: "pebble", color: "#19a69d", art: '<path d="M50 6C78 4 97 24 94 50C92 78 74 97 46 94C20 92 3 74 7 46C10 22 26 8 50 6Z"/>' },
	{ id: "flower", color: "#f0769a", art: '<path d="M27 27a23 23 0 0 1 46 0a23 23 0 0 1 0 46a23 23 0 0 1-46 0a23 23 0 0 1 0-46Z"/>' },
	{ id: "ring", color: "#f0a92c", art: '<path fill-rule="evenodd" d="M50 5a45 45 0 1 0 0 90a45 45 0 1 0 0-90ZM50 32a18 18 0 1 1 0 36a18 18 0 1 1 0-36Z"/>' },
	{ id: "leaf", color: "#6fae45", art: '<path d="M8 92C2 40 40 4 92 8C98 60 60 96 8 92Z"/>' },
	{ id: "arch", color: "#c9a878", art: '<path d="M10 94V50a40 40 0 0 1 80 0V94H64V52a14 14 0 0 0-28 0V94Z"/>' },
	{ id: "spark", color: "#fa4723", art: '<path d="M50 2C54 36 64 46 98 50C64 54 54 64 50 98C46 64 36 54 2 50C36 46 46 36 50 2Z"/>' },
	{ id: "hill", color: "#4b8fe0", art: '<path d="M50 10C60 10 64 18 69 27L92 70C98 82 92 90 80 90H20C8 90 2 82 8 70L31 27C36 18 40 10 50 10Z"/>' },
	{ id: "wave", color: "#9a78e0", art: '<path d="M4 34C20 8 38 8 50 28S80 46 96 20V64C80 90 62 90 50 72S20 54 4 78Z"/>' },
];

const byId = new Map(SHAPES.map((s) => [s.id, s]));
export const isShape = (id) => byId.has(id);

/** The shape an Index wears: its own, or for one made elsewhere always the same one, from its id. */
export function shapeOf(index) {
	if (byId.has(index.shape)) return byId.get(index.shape);
	let h = 0;
	for (const c of String(index.id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
	return SHAPES[h % SHAPES.length];
}
export const shapeById = (id) => byId.get(id) || SHAPES[0];
