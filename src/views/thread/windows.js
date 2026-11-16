// Keep card DOM near the viewport. Each small day segment retains its measured
// height when parked, so scrolling back mounts the same notes in the same place.
const windows = new Map();
const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
	for (const entry of entries) {
		const row = windows.get(entry.target);
		if (!row || !entry.target.isConnected) continue;
		if (entry.isIntersecting) {
			if (row.mounted) continue;
			row.mounted = true; delete row.cards.dataset.virtual;
			row.mount();
		} else if (row.mounted) {
			// The observer reports a boundary crossing once. Waiting for a second,
			// more distant crossing would leave every scrolled-past block mounted.
			if (row.cards.contains(document.activeElement)) continue;
			const height = row.cards.getBoundingClientRect().height;
			row.release(); row.cards.replaceChildren(); row.cards.style.height = `${height}px`;
			row.cards.dataset.virtual = "off"; row.mounted = false;
		}
	}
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
