// Grace starts when a file is first observed unreferenced, not when the file
// was created. A long-lived current volume may have only just been replaced.
export function orphanPlan(files, live, known = {}, now = Date.now(), grace = 86400000) {
	const noticed = {}, remove = [];
	for (const file of files) {
		if (live.has(file.id)) continue;
		const at = Number(known[file.id]) || now; noticed[file.id] = at;
		if (now - at >= grace) remove.push(file);
	}
	return { noticed, remove };
}
