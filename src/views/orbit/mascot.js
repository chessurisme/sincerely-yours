// Orbit, a little Saturn, drawn as SVG in a 200 by 200 box: the ball, its ring, its
// face and what it wears. Each part is drawn for a pose, so alive.js can move it.
// Loaded late, with the floating face or Settings > Orbit.
// What the numbers mean and how it moves: docs/wiki/orbit.md.

const INK = "#000";
const CX = 100;
const CY = 104;
const R = 54; // the ball
// The face: the middle of the eyes, and how far each eye is from it.
const FX = 100;
const FY = 88;
const GAP = 21;
const HOLE = 184; // where it ducks out of sight; in the round button, past the edge instead

const n1 = (v) => v.toFixed(1);
const n2 = (v) => v.toFixed(2);

// ---- Colors ----

function hexToHsl(hex) {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const d = max - min;
	const l = (max + min) / 2;
	const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
	let h = 0;
	if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return [(h * 60 + 360) % 360, s * 100, l * 100];
}
const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const hsl = (h, s, l) => `hsl(${h.toFixed(0)} ${within(s, 0, 100).toFixed(0)}% ${within(l, 0, 100).toFixed(0)}%)`;

/** The ball's shades. Kept light enough for the black face to read on them. */
export function shades(hex) {
	const [h, s, light] = hexToHsl(hex);
	const l = within(light, 60, 86);
	const c = (dl, ds = 0) => hsl(h, s + ds, Math.min(97, l + dl));
	return { hi: c(13), base: c(0), lo: c(-13), deep: c(-26, -8), pale: c(24) };
}

/** An extra's shades: its color as picked, one darker for folds and edges, one lighter. */
export function wornShades(hex) {
	if (!hex) return null;
	const [h, s, l] = hexToHsl(hex);
	return { base: hex, lo: hsl(h, s, l > 90 ? l - 16 : l - 15), hi: hsl(h, s, l < 20 ? l + 22 : l + 11) };
}

// ---- The ring ----
// A pose: turn = the ball's own turn, spin = how far round the ring has gone, roll and
// ry = how the ring tips. Angles in radians, roll in degrees.
export const REST = { turn: 0, spin: 0, roll: -13, ry: 24 };

// The ring is an oval with the ball at its middle: its back half is drawn first, its front half last.
const tilt = (inner, p) => `<g transform="translate(${CX} ${CY}) rotate(${n1(p.roll)})">${inner}</g>`;
function half(front, w, col, p, k = 1, op = 1, cap = "round") {
	const rx = 84 * k;
	return `<path d="M${-rx} 0A${rx} ${n1(p.ry * k)} 0 0 ${front ? 0 : 1} ${rx} 0" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="${cap}" opacity="${op}"/>`;
}
/** A streak of light on the ring from angle a to b (degrees, 90 = nearest to you): it travels when the ring spins. */
function streak(front, a, b, w, col, p, k = 1, op = 1, dy = 0) {
	let out = "";
	let run = "";
	const end = () => {
		if (run.includes("L")) out += `<path d="${run}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`;
		run = "";
	};
	for (let i = 0; i <= 16; i++) {
		const t = ((a + ((b - a) * i) / 16) * Math.PI) / 180 - p.spin;
		const y = Math.sin(t);
		if (y >= 0 === !!front) run += `${run ? "L" : "M"}${n1(84 * k * Math.cos(t))} ${n1(p.ry * k * y + dy)}`;
		else end();
	}
	end();
	return out;
}
/** Things sitting along the ring: make(x, y, size, i) for each one in front, or behind. */
const along = (count, front, make, p, start = 0) =>
	Array.from({ length: count }, (_, i) => {
		const a = ((start + (i * 360) / count) * Math.PI) / 180 - p.spin;
		const y = Math.sin(a);
		return y >= 0 === !!front ? make(84 * Math.cos(a), p.ry * y, 0.84 + 0.2 * y, i) : "";
	}).join("");

const gold = (front, p) => half(front, 11, front ? "#ffd57e" : "#f2b950", p) + streak(front, 72, 146, 3, "#fff3d2", p) + streak(front, 250, 316, 3, "#fff3d2", p);
// A tube of clear glass: a soft body, dark hairlines at its edges, bright lines of light.
const glassRing = (front, p, c) =>
	half(front, 15, c.deep, p, 1, 0.28, "butt") + half(front, 13, "#fff", p, 1, 0.44, "butt") + half(front, 8, c.hi, p, 1, 0.5, "butt") +
	streak(front, 70, 172, 3.5, "#fff", p, 1, 1, -3) + streak(front, 28, 52, 3, "#fff", p, 1, 0.8, -3) + streak(front, 228, 292, 2.5, "#fff", p, 1, 0.7, 3);
const two = (front, p) =>
	half(front, 7, front ? "#ffd57e" : "#f2b950", p, 1.05) + streak(front, 72, 140, 2.5, "#fff3d2", p, 1.05) + streak(front, 250, 310, 2.5, "#fff3d2", p, 1.05) +
	half(front, 5, front ? "#ff9d78" : "#e9784f", p, 0.88) + streak(front, 40, 90, 2, "#ffd3c0", p, 0.88) + streak(front, 200, 260, 2, "#ffd3c0", p, 0.88);

const leaf = (x, y, k, r, col) => `<path d="M0 0C4-9 14-11 21-7 17 1 8 5 0 0z" transform="translate(${n1(x)} ${n1(y)}) rotate(${r}) scale(${n2(k)})" fill="${col}"/>`;
const daisy = (x, y, k, col) => `<g transform="translate(${n1(x)} ${n1(y)}) scale(${n2(k)})">${[0, 72, 144, 216, 288].map((a) => `<ellipse cy="-6" rx="4.6" ry="5.8" transform="rotate(${a})" fill="${col}"/>`).join("")}<circle r="3.8" fill="#ffc94d"/></g>`;
const garden = (front, p) =>
	half(front, 4, "#3f9a5c", p) +
	along(16, front, (x, y, k, i) => leaf(x, y, k, i % 2 ? -60 : 30, i % 2 ? "#55b76f" : "#7fd493"), p, 4) +
	along(7, front, (x, y, k, i) => daisy(x, y, k * 1.15, i % 2 ? "#ff8f6b" : "#fff"), p, 12);

const starlet = (x, y, k, col) => `<path d="M0-9L2.700-3.300 9-2.700 4.300 1.600 5.700 8 0 4.700-5.700 8-4.300 1.600-9-2.700-2.700-3.300z" transform="translate(${n1(x)} ${n1(y)}) scale(${n2(k)})" fill="${col}" stroke="${col}" stroke-width="3" stroke-linejoin="round"/>`;
const stars = (front, p) => along(26, front, (x, y, k, i) => (i % 2 ? `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(3 * k)}" fill="#f2b950"/>` : starlet(x, y, k * 0.78, "#ffcf5a")), p, 6);

const MOONS = [["#ffd57e", 10, 24], ["#ff8a5c", 8, 148], ["#b9a2f5", 9, 285]];
const moons = (front, p) =>
	half(front, 3.5, "#8fa9b5", p) +
	MOONS.map(([col, r, a]) => along(1, front, (x, y) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}" fill="${col}"/><circle cx="${n1(x - r * 0.3)}" cy="${n1(y - r * 0.35)}" r="${r * 0.28}" fill="#fff" opacity=".7"/>`, p, a)).join("");

// ---- The ball ----

/**
 * Something painted on the ball at (x, y), after the ball has turned: it slides and gets
 * thin toward the edge, then is gone. Through glass it still shows a little.
 */
function on(x, y, turn, svg, glass) {
	const r = Math.sqrt(R * R - (y - CY) ** 2);
	const lon = Math.asin(within((x - CX) / r, -1, 1));
	const z = Math.cos(lon + turn);
	if (!svg || (z < 0.06 && (!glass || z > -0.06))) return "";
	return `<g transform="translate(${n2(CX + r * Math.sin(lon + turn))} 0) scale(${(z / Math.cos(lon)).toFixed(3)} 1) translate(${-x} 0)"${z < 0 ? ' opacity=".2"' : ""}>${svg}</g>`;
}
// [x, y, size, which side]: the last three are on the back, seen when Orbit turns around.
const CRATERS = [[134, 77, 7, 0], [121, 65, 4, 0], [82, 92, 9, Math.PI], [116, 112, 6, Math.PI], [104, 74, 5, Math.PI]];
const craters = (c, p) => CRATERS.map(([x, y, r, side]) => on(x, y, p.turn + side, `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.lo}" opacity=".5"/>`)).join("");

const ball = (c, id, skin = "") =>
	`<circle cx="100" cy="104" r="54" fill="url(#${id})"/>${skin}<path d="M60 68a54 54 0 1 0 91 54 60 60 0 0 1-91-54z" fill="${c.lo}" opacity=".38"/><ellipse cx="70" cy="73" rx="13" ry="7" transform="rotate(-38 70 73)" fill="#fff" opacity=".6"/>`;
const bands = (c, id) =>
	`<defs><clipPath id="${id}s"><circle cx="100" cy="104" r="54"/></clipPath></defs><g clip-path="url(#${id}s)"><g transform="rotate(-13 100 104)" fill="none"><path d="M36 66q64 22 128 0" stroke="${c.pale}" stroke-width="11" opacity=".75"/><path d="M36 122q64 24 128 0" stroke="${c.lo}" stroke-width="9" opacity=".55"/><path d="M36 140q64 24 128 0" stroke="${c.pale}" stroke-width="8" opacity=".7"/></g></g>`;
const glassBall = (c, id) =>
	`<defs><radialGradient id="${id}b"><stop offset="0" stop-color="${c.hi}" stop-opacity=".6"/><stop offset=".66" stop-color="${c.hi}" stop-opacity=".6"/><stop offset=".9" stop-color="${c.base}" stop-opacity=".6"/><stop offset="1" stop-color="${c.lo}" stop-opacity=".85"/></radialGradient><linearGradient id="${id}r" x1=".15" y1="0" x2=".85" y2="1"><stop stop-color="#fff"/><stop offset=".35" stop-color="#fff" stop-opacity=".25"/><stop offset=".65" stop-color="#fff" stop-opacity=".15"/><stop offset="1" stop-color="#fff" stop-opacity=".95"/></linearGradient></defs>` +
	`<circle cx="100" cy="104" r="54" fill="url(#${id}b)"/><circle cx="100" cy="104" r="52.6" fill="none" stroke="url(#${id}r)" stroke-width="2.8"/><path d="M57 101C58 79 74 62 97 59c-17 7-29 20-33 40-1 5-7 6-7 2z" fill="#fff" opacity=".85"/><circle cx="110" cy="60" r="3.4" fill="#fff" opacity=".85"/><path d="M118 149c14-5 24-15 28-28 3 15-10 32-28 28z" fill="#fff" opacity=".5"/>`;

// By the looks' ids in models/orbit.js. ring(front, pose, shades): one half of the ring. spots: craters that turn with the ball.
const KINDS = {
	glass: { glass: true, body: glassBall, ring: glassRing },
	glassring: { spots: true, body: ball, ring: glassRing },
	planet: { spots: true, body: ball, ring: gold },
	two: { spots: true, body: ball, ring: two },
	striped: { body: (c, id) => ball(c, id, bands(c, id)), ring: gold },
	garden: { spots: true, body: ball, ring: garden },
	moons: { spots: true, body: ball, ring: moons },
	stars: { spots: true, body: ball, ring: stars },
};

// ---- The face ----

const eyeShape = (x, y, mood) => {
	const arc = (d) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/>`;
	if (mood === "answer") return arc(`M${x - 8} ${y + 3}q8-11 16 0`);
	if (mood === "rest") return arc(`M${x - 8} ${y}q8 8 16 0`);
	return `<ellipse cx="${x}" cy="${y}" rx="8" ry="9.5" fill="${INK}"/>`;
};

// How a still face sits, when nothing may move. dx, dy: where the eyes look; shut: a
// blink (0 to 1); talk: the mouth (0 to 1); lift: the raised eyebrow.
const STILL = { wait: {}, think: { dx: 4, dy: -4, lift: 2 }, answer: { talk: 0.6 }, rest: {} };

function face(mood, p, glass, high) {
	const { dx = 0, dy = 0, shut = 0, wink = 0, talk = 0, lift = 0 } = p.alive || STILL[mood];
	const my = FY + 11;
	const put = (x, y, svg) => on(x, y, p.turn, svg, glass);
	const line = (d, w) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
	const eye = (s) => {
		const x = FX + s * GAP;
		const closed = s === 1 ? Math.max(shut, wink) : shut;
		return put(x, FY, `<g transform="translate(${n2(dx)} ${n2(dy)}) translate(0 ${FY}) scale(1 ${n2(1 - 0.9 * closed)}) translate(0 ${-FY})">${eyeShape(x, FY, mood)}</g>`);
	};
	const cheek = (s) => {
		const x = FX + s * (GAP + 12);
		return put(x, FY + 12, `<ellipse cx="${x}" cy="${FY + 12}" rx="${mood === "answer" ? 9 : 8}" ry="${mood === "answer" ? 6 : 5}" fill="#ff7f8d" opacity=".55"/>`);
	};
	let mouth;
	let brows = "";
	if (mood === "answer") {
		const h = 5 + 6 * talk;
		mouth = `<path d="M${FX - 9} ${my - 1}h18a9 ${n2(h)} 0 0 1-18 0z" fill="${INK}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/><ellipse cx="${FX}" cy="${n2(my - 1 + h * 0.72)}" rx="4.5" ry="${n2(h * 0.24)}" fill="#ff8f8f"/>`;
	} else if (mood === "think") {
		// Like the thinking emoji: one eyebrow up, one pressed down, and a crooked mouth.
		const up = high ? 5 : 0;
		const [l, r] = [FX - GAP, FX + GAP];
		mouth = line(`M${n2(FX - 6 + dx * 0.5)} ${my + 4}q6-2 12-3`, 3.4);
		brows = put(l, FY - 20, line(`M${l - 9} ${n2(FY - 17 - lift - up)}q8-7 17-3`, 3.8)) + put(r, FY - 16, line(`M${r - 8} ${n2(FY - 14 - up + lift * 0.4)}l16-2`, 3.8));
	} else if (mood === "rest") mouth = `<ellipse cx="${FX}" cy="${my + 3}" rx="${n2(2.6 + talk)}" ry="${n2(2 + 1.6 * talk)}" fill="${INK}"/>`;
	else {
		const w = 6 + 1.6 * talk;
		const h = 5 + 3 * talk;
		mouth = line(`M${n2(FX - w)} ${my}q${n2(w / 2)} ${n2(h)} ${n2(w)} 0q${n2(w / 2)} ${n2(h)} ${n2(w)} 0`, 3.2);
	}
	return `${cheek(-1)}${cheek(1)}${eye(-1)}${eye(1)}${brows}${put(FX, my, mouth)}`;
}

/** Z's that float up, grow and fade, one after another. */
export const sleepZs = (t) =>
	[0, 1, 2]
		.map((i) => {
			const a = (t / 4.2 + i / 3) % 1;
			return `<path d="M-7-7h13L-7 8H6" transform="translate(${n1(148 + 30 * a + 4 * Math.sin(a * 9))} ${n1(58 - 50 * a)}) scale(${n2(0.55 + 0.6 * a)})" opacity="${n2(Math.min(1, Math.sin(Math.PI * a) * 1.6))}"/>`;
		})
		.join("");

/** Notes of a tune that float up by turns, over `t` from 0 to 1: none at its start or its end. */
export const humNotes = (t) =>
	[0, 1, 2, 3]
		.map((i) => {
			const a = (t - i * 0.18) / 0.44;
			if (a <= 0 || a >= 1) return "";
			const right = i % 2 ? -1 : 1;
			return `<g transform="translate(${n1(100 + right * (52 + 18 * a) + 4 * Math.sin(a * 8))} ${n1(56 - 50 * a)}) scale(${n2(0.8 + 0.4 * a)})" opacity="${n2(Math.min(1, Math.sin(Math.PI * a) * 1.8))}"><ellipse cx="-4" cy="8" rx="4" ry="2.8" fill="#7f8fe8" transform="rotate(-20 -4 8)"/><path d="M0 7V-10q1 6 8 7"/></g>`;
		})
		.join("");

// ---- What it wears ----
// On top of the head (bow, flower), over the ears (phones), or on the face, turning with it.

const onHead = (svg, turn) => `<g transform="translate(100 52) scale(${Math.max(0.3, Math.abs(Math.cos(turn))).toFixed(3)} 1)">${svg}</g>`;

/** Two lenses and the bridge between them, painted on the ball. */
const specs = (lens, bridge, p, glass) => [-1, 1].map((s) => on(FX + s * GAP, FY, p.turn, lens(FX + s * GAP), glass)).join("") + on(FX, FY, p.turn, bridge, glass);

const EXTRA = {
	bow: (w, p) => onHead(`<path d="M0 0C-10-16-30-16-29 0S-10 16 0 0zM0 0C10-16 30-16 29 0S10 16 0 0z" fill="${w.base}"/><path d="M-7-1q-9-5-14-2M7-1q9-5 14-2" stroke="${w.lo}" stroke-width="2.5" stroke-linecap="round" fill="none"/><circle r="7" fill="${w.hi}" stroke="${w.lo}" stroke-width="1"/>`, p.turn),
	flower: (w, p) => onHead(`${Array.from({ length: 5 }, (_, i) => `<ellipse cy="-12" rx="8.5" ry="10.5" transform="rotate(${i * 72})" fill="${w.base}" stroke="${w.lo}" stroke-width="1.5"/>`).join("")}<circle r="7" fill="${w.base === "#ffc23d" ? "#fff6dc" : "#ffc94d"}"/>`, p.turn),
	glasses: (w, p, glass) => {
		const line = `fill="none" stroke="${w.base}" stroke-width="4"`;
		return specs((x) => `<circle cx="${x}" cy="${FY}" r="17" ${line}/>`, `<path d="M${FX - 4} ${FY - 2}q4-5 8 0" ${line}/>`, p, glass);
	},
	// Thick square frames, with the tape that holds them together at the nose.
	nerd: (w, p, glass) =>
		specs(
			(x) => `<rect x="${x - 17}" y="${FY - 15}" width="34" height="30" rx="8" fill="none" stroke="${w.base}" stroke-width="6"/><path d="M${x - 9} ${FY - 5}l6-5" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".9"/>`,
			`<path d="M${FX - 5} ${FY - 2}h10" stroke="${w.base}" stroke-width="6"/><rect x="${FX - 3.5}" y="${FY - 6.5}" width="7" height="9" rx="1.5" fill="#fffaf0" stroke="${INK}" stroke-opacity=".25" stroke-width="1"/>`,
			p,
			glass,
		),
	// Dark lenses. They slide down the nose while Orbit thinks, so its eyes still show.
	sunglasses: (w, p, glass, mood) => {
		const down = mood === "think" ? 15 : 0;
		const y = FY + down;
		return specs(
			(x) => `<path d="M${x - 18} ${y - 12}h36c1 15-4 26-18 26s-19-11-18-26z" fill="#151a19" stroke="${w.base}" stroke-width="4" stroke-linejoin="round"/><path d="M${x - 10} ${y - 5}l7 9M${x - 3} ${y - 6}l4 5" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".55"/>`,
			`<path d="M${FX - 5} ${y - 9}h10" fill="none" stroke="${w.base}" stroke-width="5"/>`,
			p,
			glass,
		);
	},
	phones: (w, p) => {
		const wide = Math.cos(p.turn);
		const band = `M${CX - R * wide} ${FY}A${Math.max(1, Math.abs(R * wide)).toFixed(1)} 41 0 0 ${wide < 0 ? 0 : 1} ${CX + R * wide} ${FY}`;
		const cup = (s) => {
			const x = CX + s * R * wide;
			if (s * Math.sin(p.turn) > 0 && Math.abs(x - CX) < 46) return ""; // behind the head
			return `<g transform="translate(${n1(x)} ${FY})"><rect x="-9" y="-15" width="18" height="31" rx="9" fill="${w.base}" stroke="${w.lo}" stroke-width="1"/><rect x="${n1(-3.5 - s * 5.5 * wide)}" y="-10" width="7" height="21" rx="3.5" fill="${w.hi}"/></g>`;
		};
		return `<path d="${band}" fill="none" stroke="#fffaf0" stroke-width="8"/><path d="${band}" fill="none" stroke="${w.base}" stroke-width="4"/>${cup(-1)}${cup(1)}`;
	},
};
const ON_FACE = ["glasses", "nerd", "sunglasses"];

// ---- All of it ----

/** The half of the ring behind the ball. */
export const drawBehind = (o, p) => tilt(KINDS[o.kind].ring(0, p, o.shades), p);
/** The half in front of it. */
export const drawFront = (o, p) => tilt(KINDS[o.kind].ring(1, p, o.shades), p);
/** The face and what is worn. */
export function drawFace(o, p, mood = o.mood) {
	const { glass, spots } = KINDS[o.kind];
	const worn = EXTRA[o.extra] ? EXTRA[o.extra](o.worn, p, glass, mood) : "";
	const first = o.extra === "phones"; // the band goes behind the eyes
	return `${spots ? craters(o.shades, p) : ""}${first ? worn : ""}${face(mood, p, glass, ON_FACE.includes(o.extra) && o.extra !== "sunglasses")}${first ? "" : worn}`;
}

let uid = 0;

/**
 * One Orbit, still: { o, svg }, the drawing's facts and its markup. `round` is for the
 * small round button: the ball alone, with no ring and no shadow, and it ducks past the button's edge. mood: wait, think, answer or rest.
 */
export function drawOrbit({ kind, color, extra, extraColor, mood = "wait", round = false }) {
	const o = { kind, extra, mood, round, shades: shades(color), worn: wornShades(extraColor), id: `orbit${++uid}` };
	const c = o.shades;
	const air =
		mood === "think"
			? `<g fill="#fff" stroke="${INK}" stroke-opacity=".18" stroke-width="2"><circle cx="160" cy="34" r="6"/><circle cx="176" cy="24" r="7"/><circle cx="148" cy="46" r="4"/></g>`
			: mood === "rest"
			? `<g class="orbit__air" fill="none" stroke="#7f8fe8" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">${sleepZs(1.1)}</g>`
			: `<g class="orbit__air" fill="none" stroke="#7f8fe8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"></g>`;
	const hole = round ? "M34 102a66 66 0 0 1 132 0 66 66 0 0 1-132 0z" : `M-150-150H350V${HOLE}H192A92 9 0 0 1 8 ${HOLE}H-150z`;
	const svg =
		`<svg class="orbit" viewBox="${round ? "34 36 132 132" : "0 0 200 200"}" overflow="visible" aria-hidden="true" focusable="false"><defs><radialGradient id="${o.id}" gradientUnits="userSpaceOnUse" cx="76" cy="66" r="120"><stop offset="0" stop-color="${c.hi}"/><stop offset=".62" stop-color="${c.base}"/><stop offset="1" stop-color="${c.lo}"/></radialGradient><clipPath id="${o.id}h"><path d="${hole}"/></clipPath></defs>` +
		`${round ? "" : `<ellipse class="orbit__shade" cx="100" cy="${HOLE}" rx="50" ry="7" fill="#0b2a2b" opacity=".16"/>`}<g class="orbit__well"><g class="orbit__lift"><g class="orbit__behind">${round ? "" : drawBehind(o, REST)}</g>${KINDS[kind].body(c, o.id)}<g class="orbit__face">${drawFace(o, REST)}</g><g class="orbit__front">${round ? "" : drawFront(o, REST)}</g>${air}</g></g></svg>`;
	return { o, svg };
}
