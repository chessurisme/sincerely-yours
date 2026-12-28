// Long work in the background, a little at a time. Call `breathe()` between two
// pieces: once a slice of work has run for `ms`, taps, scrolling and drawing go first.
//
// setTimeout, not scheduler.yield(), which would come straight back ahead of them.
export function breather(ms = 8) {
	let since = performance.now();
	return async function breathe() {
		if (performance.now() - since < ms) return;
		await new Promise((done) => setTimeout(done, 0));
		since = performance.now();
	};
}
