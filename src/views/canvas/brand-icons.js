// Brand icons from Simple Icons (https://simpleicons.org, CC0). About 3,500
// logos, so they're a chunk of their own, loaded the first time the icon
// picker's Brands tab opens (and kept out of the offline precache: see
// vite.config.js).

let loading = null;

/** Every brand: [{ slug, title, hex, path }], by name. */
export function loadBrands() {
	if (!loading) {
		loading = import("simple-icons").then((m) =>
			Object.values(m)
				.filter((i) => i && typeof i.path === "string" && typeof i.slug === "string")
				.map((i) => ({ slug: i.slug, title: i.title, hex: i.hex, path: i.path }))
				.sort((a, b) => a.title.localeCompare(b.title)),
		);
		loading.catch(() => {
			loading = null;
		});
	}
	return loading;
}
