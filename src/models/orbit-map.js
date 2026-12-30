// Where things sit in the Orbits view: cards on rings around their Index's shape,
// and the Indexes as galaxies in one sky. Pure numbers, no DOM.
export const PLANET = { w: 60, h: 70 };
const FIRST = 122;
const GAP = 84;
const ALONG = 82; // room a planet takes along its ring
/** Half of what a galaxy takes in the sky of every Index, whatever it holds. */
export const GALAXY = 170;
const STEP = GALAXY * 2 + 40;
/** Cards drawn around one shape. The rest are in List and Masonry. */
export const MOST = 120;

/** How many fit on a ring of radius `r`. */
const holds = (r) => Math.floor((2 * Math.PI * r) / ALONG);

/** A place for each of `n` things, inner rings first: [{ r, a, ring }]. A ring's things sit evenly on it. */
export function ringPlaces(n, first = FIRST) {
	const out = [];
	for (let ring = 0, r = first; out.length < n; ring++, r += GAP) {
		const here = Math.min(holds(r), n - out.length);
		// Each ring starts a little further round, so cards don't line up in spokes.
		for (let i = 0; i < here; i++) out.push({ r, a: -Math.PI / 2 + ring * 0.7 + (i * 2 * Math.PI) / here, ring });
	}
	return out;
}

/** How far a galaxy reaches from its middle: its cards' rings, then a ring for its sections. */
export function galaxyPlan(cards, moons) {
	const cardPlaces = ringPlaces(cards);
	const edge = cards ? cardPlaces[cards - 1].r : 40;
	const moonPlaces = ringPlaces(moons, cards ? edge + GAP + 10 : FIRST).map((p) => ({ ...p, ring: p.ring + 50 }));
	const reach = (moons ? moonPlaces[moons - 1].r : edge) + 52;
	return { cardPlaces, moonPlaces, reach: Math.max(reach, FIRST + 52) };
}

/** The nth free spot from the middle, going round in a spiral of squares. */
export function slot(n) {
	if (!n) return { x: 0, y: 0 };
	const ring = Math.ceil((Math.sqrt(n + 1) - 1) / 2);
	const side = ring * 2;
	const at = n - (side - 1) ** 2;
	const [leg, along] = [Math.floor(at / side), at % side];
	const [x, y] = [
		[ring, 1 - ring + along],
		[ring - 1 - along, ring],
		[-ring, ring - 1 - along],
		[1 - ring + along, -ring],
	][leg];
	// Every other row half a step along, as stars are never in a grid.
	return { x: x * STEP + (y % 2 ? STEP / 2 : 0), y: y * STEP * 0.92 };
}

/**
 * Where each Index floats: where a person put it (`spot`), or its own slot, oldest
 * in the middle. A slot stays its Index's after it is moved, so moving one never
 * shifts the others. A slot someone moved a galaxy onto is passed over.
 */
export function skyPlaces(indexes) {
	const places = new Map();
	for (const x of indexes) if (x.spot) places.set(x.id, { x: x.spot.x, y: x.spot.y });
	const put = [...places.values()];
	const near = (p) => put.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < GALAXY * 1.6);
	const old = [...indexes].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
	let spare = old.length;
	old.forEach((x, i) => {
		if (places.has(x.id)) return;
		let at = slot(i);
		while (near(at)) at = slot(spare++);
		places.set(x.id, at);
	});
	return places;
}
