// A small force graph: links act as springs, every node repels its neighbors,
// and a light center force keeps the group in reach. No DOM or animation clock.
export function layoutStars(scores, pairs) {
	const R = 100;
	const n = scores.length;
	const ring = (s) => R * (0.22 + 0.72 * (1 - s));
	const pos = scores.map((s, i) => {
		const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4;
		return { x: Math.cos(a) * ring(s), y: Math.sin(a) * ring(s) };
	});
	if (pairs) {
		for (let step = 0; step < 160; step++) {
			const t = 0.08 * (1 - step / 160);
			for (let i = 0; i < n; i++) {
				for (let j = i + 1; j < n; j++) {
					const dx = pos[j].x - pos[i].x;
					const dy = pos[j].y - pos[i].y;
					const d = Math.hypot(dx, dy) || 0.01;
					const want = R * (1.15 - pairs[i][j]);
					// Too close always pushes apart; far only pulls when they're alike.
					const f = d < 14 ? (d - 14) * 0.5 : pairs[i][j] > 0.35 ? (d - want) * 0.05 : 0;
					const mx = (dx / d) * f * t;
					const my = (dy / d) * f * t;
					pos[i].x += mx;
					pos[i].y += my;
					pos[j].x -= mx;
					pos[j].y -= my;
				}
			}
			// Each stays at its own distance from the middle.
			for (let i = 0; i < n; i++) {
				const d = Math.hypot(pos[i].x, pos[i].y) || 0.01;
				const k = ring(scores[i]) / d;
				pos[i].x *= k;
				pos[i].y *= k;
			}
		}
	}
	return [{ x: 0, y: 0 }, ...pos];
}


// The fastest a star moves in one step. High enough that a held star's
// neighbours can keep up with a quick drag and trail it like a comet's tail,
// instead of falling further and further behind.
const MAX_STEP = 8;

/** Advances one 60 Hz step. A held node still pulls on its neighbors. Returns motion energy. */
export function stepStars(nodes, links, held = null) {
	for (const link of links) {
		const a = nodes[link.a], b = nodes[link.b];
		const dx = b.x - a.x, dy = b.y - a.y;
		const distance = Math.hypot(dx, dy) || 0.01;
		const force = (distance - link.rest) * 0.014 * link.strength;
		const x = dx / distance * force, y = dy / distance * force;
		a.vx += x / a.mass; a.vy += y / a.mass;
		b.vx -= x / b.mass; b.vy -= y / b.mass;
	}
	for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
		const a = nodes[i], b = nodes[j];
		const dx = b.x - a.x || 0.01, dy = b.y - a.y || 0.01;
		const distance = Math.hypot(dx, dy);
		const gap = a.size + b.size + 7;
		const force = 20 / (distance * distance + 16) + Math.max(0, gap - distance) * 0.07;
		const x = dx / distance * force, y = dy / distance * force;
		a.vx -= x / a.mass; a.vy -= y / a.mass;
		b.vx += x / b.mass; b.vy += y / b.mass;
	}
	let energy = 0;
	for (const [i, node] of nodes.entries()) {
		if (node === held) { node.vx = node.vy = 0; continue; }
		const gravity = i ? 0.00035 : 0.003;
		node.vx = Math.max(-MAX_STEP, Math.min(MAX_STEP, (node.vx - node.x * gravity) * 0.88));
		node.vy = Math.max(-MAX_STEP, Math.min(MAX_STEP, (node.vy - node.y * gravity) * 0.88));
		node.x += node.vx; node.y += node.vy;
		energy += node.vx * node.vx + node.vy * node.vy;
	}
	return energy / Math.max(1, nodes.length);
}
