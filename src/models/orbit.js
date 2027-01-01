// How Orbit, the helper, looks: its looks, its colors and what it wears, as
// kept in the "orbit" setting. The drawing itself is views/orbit/mascot.js.

export const LOOKS = [
	{ id: "glass", label: "Liquid glass" },
	{ id: "glassring", label: "Glass ring" },
	{ id: "planet", label: "Classic" },
	{ id: "two", label: "Two rings" },
	{ id: "striped", label: "Striped" },
	{ id: "garden", label: "Garden" },
	{ id: "moons", label: "Moons" },
	{ id: "stars", label: "Stars" },
];

export const COLORS = [
	{ id: "teal", label: "Teal", hex: "#3fb8ad" },
	{ id: "orange", label: "Orange", hex: "#ff8a5c" },
	{ id: "yellow", label: "Yellow", hex: "#ffcf5a" },
	{ id: "pink", label: "Pink", hex: "#ff9fbc" },
	{ id: "lilac", label: "Lilac", hex: "#b9a2f5" },
	{ id: "sky", label: "Sky", hex: "#86c5f7" },
	{ id: "mint", label: "Mint", hex: "#93dba8" },
	{ id: "cream", label: "Cream", hex: "#f6e3c5" },
];

/** What Orbit can wear. `color`: the one it comes in until another is picked. */
export const EXTRAS = [
	{ id: "none", label: "Nothing", color: "" },
	{ id: "bow", label: "Bow", color: "red" },
	{ id: "flower", label: "Flower", color: "white" },
	{ id: "glasses", label: "Glasses", color: "red" },
	{ id: "nerd", label: "Nerd Glasses", color: "black" },
	{ id: "sunglasses", label: "Sunglasses", color: "black" },
	{ id: "phones", label: "Headphones", color: "teal" },
];

export const EXTRA_COLORS = [
	{ id: "red", label: "Red", hex: "#f4593a" },
	{ id: "yellow", label: "Yellow", hex: "#ffc23d" },
	{ id: "pink", label: "Pink", hex: "#ff7fa6" },
	{ id: "purple", label: "Purple", hex: "#8f7bf0" },
	{ id: "blue", label: "Blue", hex: "#3d8fe0" },
	{ id: "teal", label: "Teal", hex: "#0e6e73" },
	{ id: "white", label: "White", hex: "#ffffff" },
	{ id: "black", label: "Black", hex: "#1d2422" },
];

export const ORBIT_NAME = "Orbit";
const MAX_NAME = 20;
/** A name as it is kept: one short line, or "Orbit" when none was typed. */
export const cleanName = (v) => (typeof v === "string" ? [...v.replace(/[\s<>]+/g, " ").trim()].slice(0, MAX_NAME).join("").trim() : "") || ORBIT_NAME;

const one = (list, id) => list.find((x) => x.id === id) || list[0];

/** The setting as it should be, whatever was stored: { on, name, bubble, tell, look, color, extra, extraColors: { bow: "pink" } }.
 * `bubble`: its face floats over the app. `tell`: a notification when an answer comes while the app is away. */
export function cleanOrbit(raw) {
	const r = raw && typeof raw === "object" ? raw : {};
	const picked = r.extraColors && typeof r.extraColors === "object" ? r.extraColors : {};
	const extraColors = {};
	// Each extra keeps its own color, so a pink bow stays pink after the glasses were tried on.
	for (const { id } of EXTRAS) if (EXTRA_COLORS.some((c) => c.id === picked[id])) extraColors[id] = picked[id];
	return { on: r.on === true, name: cleanName(r.name), bubble: r.bubble !== false, tell: r.tell === true, look: one(LOOKS, r.look).id, color: one(COLORS, r.color).id, extra: one(EXTRAS, r.extra).id, extraColors };
}

/** The color the extra is worn in: its id in EXTRA_COLORS, "" when nothing is worn. */
export const extraColorOf = (orbit) => orbit.extraColors[orbit.extra] || one(EXTRAS, orbit.extra).color;

/** What the drawing needs: plain color codes instead of names. */
export function orbitFace(orbit) {
	const worn = extraColorOf(orbit);
	return { kind: orbit.look, color: one(COLORS, orbit.color).hex, extra: orbit.extra, extraColor: worn ? one(EXTRA_COLORS, worn).hex : "" };
}
