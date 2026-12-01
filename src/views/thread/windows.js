// Keep card DOM near the viewport. Each small day segment retains its measured
// height when parked, so scrolling back mounts the same notes in the same place.
const windows = new Map();
// The cards behind the Shelf or Canvas aren't drawn (content-visibility:
// hidden), so they all read as off the screen. Taking them down then meant
// building every one again on the way back: they are left as they are.
const behind = () => {
	const app = document.getElementById("app");
	return !!app && (app.classList.contains("app--shelf") || app.classList.contains("app--canvas"));
};

const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
	const leaving = [];
	for (const entry of entries) {
		const row = windows.get(entry.target);
		if (!row || !entry.target.isConnected) continue;
		if (entry.isIntersecting) {
			if (row.mounted) continue;
			row.mounted = true; delete row.cards.dataset.virtual;
			row.mount();
		} else if (row.mounted && !behind()) {
			// The observer reports a boundary crossing once. Waiting for a second,
			// more distant crossing would leave every scrolled-past block mounted.
			if (row.cards.contains(document.activeElement)) continue;
			leaving.push(row);
		}
	}
	// Every height first, then every change: read one after another's change,
	// each made the browser lay the page out again, once per block.
	const heights = leaving.map((row) => row.cards.getBoundingClientRect().height);
	leaving.forEach((row, i) => {
		row.release(); row.cards.replaceChildren(); row.cards.style.height = `${heights[i]}px`;
		row.cards.dataset.virtual = "off"; row.mounted = false;
	});
}, { rootMargin: "1000px 0px" }) : null;

export function windowCards(day, count, columns, mount, release = () => {}) {
	if (!observer) return mount();
	const cards = day.querySelector(".day__cards");
	cards.dataset.virtual = "off";
	cards.style.height = `${Math.max(1, Math.ceil(count / columns)) * 280}px`;
	windows.set(day, { cards, mount, release, mounted: false }); observer.observe(day);
}

export function clearCardWindows(root) {
	for (const [day, row] of windows) if (root.contains(day) || !day.isConnected) {
		observer?.unobserve(day); if (row.mounted) row.release(); windows.delete(day);
	}
}
