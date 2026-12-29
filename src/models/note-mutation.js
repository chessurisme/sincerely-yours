import { allNamed } from "./version-pictures.js";
// Reconcile an editor's base with the durable copy inside the write transaction.
// A title change in a stale editor must not put back an older body.
export const sameData = (a, b) => {
 if (a === b) return true;
 if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
 const keys = Object.keys(a);
 return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]));
};

export function reconcileEdit(base, next, current) {
	if (!base || !current || sameData(base, current)) return next;
	const out = { ...current };
	let conflict = false;
	for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
		if (["id", "updatedAt", "versions"].includes(key) || sameData(base[key], next[key])) continue;
		if (!sameData(current[key], base[key]) && !sameData(current[key], next[key])) conflict = true;
		if (key in next) out[key] = next[key];
		else delete out[key];
	}
	// These collections have stable item ids. Replacing a stale whole array
	// would lose an unrelated page, comment or mark saved in another tab.
	for (const key of ["annotationPages", "comments", "highlights", "bookmarks", "attachments"]) {
		if (sameData(base[key], next[key])) continue;
		const before = new Map((base[key] || []).map((item) => [item.id, item]));
		const incoming = new Map((next[key] || []).map((item) => [item.id, item]));
		const merged = new Map((current[key] || []).map((item) => [item.id, item]));
		for (const [id, value] of incoming) {
			if (sameData(before.get(id), value)) continue;
			const old = merged.get(id), previous = before.get(id);
			let item = value;
			if (old && previous && !sameData(old, previous)) {
				item = { ...old };
				for (const field of Object.keys(value)) if (!sameData(previous[field], value[field])) {
					item[field] = value[field];
					if (["body", "text"].includes(field) && old[field] && value[field] && old[field] !== previous[field] && old[field] !== value[field]) item[field] = `${value[field]}\n\n---\n\n${old[field]}`;
				}
			}
			merged.set(id, item);
		}
		for (const [id, value] of before) if (!incoming.has(id) && sameData(value, merged.get(id))) merged.delete(id);
		if (merged.size) out[key] = [...merged.values()]; else delete out[key];
	}
	if (!sameData(base.tags, next.tags)) {
		const tags = new Set(current.tags || []), before = new Set(base.tags || []), incoming = new Set(next.tags || []);
		for (const tag of incoming) if (!before.has(tag)) tags.add(tag);
		for (const tag of before) if (!incoming.has(tag)) tags.delete(tag);
		if (tags.size) out.tags = [...tags]; else delete out.tags;
	}
	const versions = [...(next.versions || []), ...(current.versions || [])];
	if (conflict) versions.unshift({ title: current.title || "", body: current.body, savedAt: current.updatedAt || current.createdAt });
	const seen = new Set();
	// Told apart with their pictures named: the same version can hold a picture whole in one copy and only its name in the other.
	const names = allNamed(versions);
	out.versions = versions.filter((_, i) => { const key = JSON.stringify(names[i]); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 20);
	if (!out.versions.length) delete out.versions;
	// Preserve both versions of a concurrently edited notes pad as well.
	if (conflict && base.annotation !== next.annotation && base.annotation !== current.annotation && current.annotation && next.annotation && current.annotation !== next.annotation) {
		out.annotation = `${next.annotation}\n\n---\n\n${current.annotation}`;
	}
	out.updatedAt = new Date(Math.max(Date.parse(next.updatedAt) || 0, Date.parse(current.updatedAt) || 0) + 1).toISOString();
	return out;
}

/** Three-way merge for the small shared collection settings. */
export function reconcileSetting(base, next, current) {
 if (base === undefined || current === undefined || sameData(base, current)) return next;
 const array = Array.isArray(next);
 const identity = (row) => row.note?.id || row.id;
 const map = (value) => new Map(array ? (value || []).map((row) => [identity(row), row]) : Object.entries(value || {}));
 const before = map(base), incoming = map(next), out = map(current);
 for (const [key, value] of incoming) if (!sameData(before.get(key), value)) {
  const old = out.get(key);
  const stamp = (v) => typeof v === "string" ? v : v?.trashedAt || v?.updatedAt || "";
  if (!old || sameData(old, before.get(key)) || stamp(value) >= stamp(old)) out.set(key, value);
 }
 for (const [key, value] of before) if (!incoming.has(key) && sameData(value, out.get(key))) out.delete(key);
 return array ? [...out.values()] : Object.fromEntries(out);
}
