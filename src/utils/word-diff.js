// What changed between two texts, word by word: a list of parts, each
// { type: "same" | "add" | "del", text }, in order. Spaces and line breaks
// stay with the words around them, so joining every part but the deleted
// ones gives back the new text, and every part but the added ones the old.
// Very long texts are compared line by line instead, to stay quick.

const MAX_CELLS = 4_000_000; // words × words compared at most

function tokens(text, byLine) {
	return byLine ? text.split(/(?<=\n)/) : text.split(/(\s+)/).filter(Boolean);
}

/** The longest run of tokens both share, as a table to walk back through. */
function diffTokens(a, b) {
	const n = a.length;
	const m = b.length;
	// Rows of the common-subsequence lengths, from the ends.
	const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
	}
	const out = [];
	const push = (type, text) => {
		const last = out[out.length - 1];
		if (last && last.type === type) last.text += text;
		else out.push({ type, text });
	};
	let i = 0;
	let j = 0;
	while (i < n && j < m) {
		if (a[i] === b[j]) {
			push("same", a[i]);
			i++;
			j++;
		} else if (lcs[i + 1][j] >= lcs[i][j + 1]) push("del", a[i++]);
		else push("add", b[j++]);
	}
	while (i < n) push("del", a[i++]);
	while (j < m) push("add", b[j++]);
	return out;
}

export function diffWords(oldText, newText) {
	const a0 = oldText || "";
	const b0 = newText || "";
	// The same start and end are kept aside, so only the middle is compared.
	let start = 0;
	while (start < a0.length && start < b0.length && a0[start] === b0[start]) start++;
	while (start > 0 && !/\s/.test(a0[start - 1])) start--;
	let endA = a0.length;
	let endB = b0.length;
	while (endA > start && endB > start && a0[endA - 1] === b0[endB - 1]) {
		endA--;
		endB--;
	}
	while (endA < a0.length && !/\s/.test(a0[endA])) {
		endA++;
		endB++;
	}
	const head = a0.slice(0, start);
	const tail = a0.slice(endA);
	const midA = a0.slice(start, endA);
	const midB = b0.slice(start, endB);
	let a = tokens(midA, false);
	let b = tokens(midB, false);
	if (a.length * b.length > MAX_CELLS) {
		a = tokens(midA, true);
		b = tokens(midB, true);
	}
	const parts = a.length * b.length > MAX_CELLS ? [...(midA ? [{ type: "del", text: midA }] : []), ...(midB ? [{ type: "add", text: midB }] : [])] : diffTokens(a, b);
	const out = [];
	for (const p of [...(head ? [{ type: "same", text: head }] : []), ...parts, ...(tail ? [{ type: "same", text: tail }] : [])]) {
		const last = out[out.length - 1];
		if (last && last.type === p.type) last.text += p.text;
		else out.push({ ...p });
	}
	return out;
}
