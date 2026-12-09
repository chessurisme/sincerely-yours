// A new table row guesses each cell from the rows above it: what stays the
// same is copied, and a number or a date that steps the same way each row
// takes its next step ("Week 1", "Week 2" → "Week 3"; 2026-12-01, 2026-12-08
// → 2026-12-15). Anything it can't see a pattern in is left empty.
// Used by views/editor/table-controls.js when a row is added under others.

const DATE_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const NUM_RE = /-?\d+(?:\.\d+)?/g;

/** A value cut into its words and its numbers: { skeleton, nums } (each number marked by a private-use letter in the skeleton). */
function split(text, re) {
	const nums = [];
	const skeleton = text.replace(re, (m) => {
		nums.push(m);
		return "\uE001";
	});
	return { skeleton, nums };
}

const dayOf = (m) => Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, +m.slice(8, 10));
function dayText(t) {
	const d = new Date(t);
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** The next number after `a`, `b`, as `b` is written (its decimal places, its leading zeros). */
function stepNumber(a, b) {
	const places = Math.max((a.split(".")[1] || "").length, (b.split(".")[1] || "").length);
	const next = Number(b) + (Number(b) - Number(a));
	let out = next.toFixed(places);
	// "007" stays three digits: "008".
	const width = b.replace(/^-/, "").split(".")[0].length;
	if (/^-?0\d/.test(b) && next >= 0) out = out.padStart(width + (places ? places + 1 : 0), "0");
	return out;
}

/**
 * What the cell under `values` (the column's cells above it, oldest first)
 * should hold. Two or more rows show the pattern; with one there is nothing
 * to tell a pattern from a one-off, so it stays empty.
 */
export function nextCellText(values) {
	const list = (values || []).map((v) => String(v ?? "").trim());
	if (list.length < 2) return "";
	const [a, b] = list.slice(-2);
	if (!b) return "";
	if (a === b) return b;
	// Dates first: their parts are numbers too, and step by days, not one by one.
	const da = split(a, DATE_RE);
	const db = split(b, DATE_RE);
	if (db.nums.length && da.skeleton === db.skeleton && da.nums.length === db.nums.length) {
		let i = 0;
		const dates = db.nums.map((m, k) => dayText(dayOf(m) + (dayOf(m) - dayOf(da.nums[k]))));
		return db.skeleton.replace(/\uE001/g, () => dates[i++]);
	}
	const na = split(a, NUM_RE);
	const nb = split(b, NUM_RE);
	if (!nb.nums.length || na.skeleton !== nb.skeleton || na.nums.length !== nb.nums.length) return "";
	// A third row, when there is one, must agree with the step, or it is no pattern.
	if (list.length >= 3) {
		const n0 = split(list.at(-3), NUM_RE);
		if (n0.skeleton === nb.skeleton && n0.nums.length === nb.nums.length) {
			const agrees = n0.nums.every((x, k) => Math.abs(Number(na.nums[k]) - Number(x) - (Number(nb.nums[k]) - Number(na.nums[k]))) < 1e-9);
			if (!agrees) return "";
		}
	}
	let i = 0;
	const steps = nb.nums.map((x, k) => stepNumber(na.nums[k], x));
	return nb.skeleton.replace(/\uE001/g, () => steps[i++]);
}
