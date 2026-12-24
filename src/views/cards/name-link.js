/**
 * A link with nothing to read out (an empty [](url), or a picture with no
 * alt text) is named after where it goes, so a screen reader doesn't just say "link".
 */
export function nameLink(a) {
	if (a.textContent.trim() || a.getAttribute("aria-label") || a.querySelector("img[alt]:not([alt=''])")) return;
	let where = a.getAttribute("href") || "";
	try {
		where = new URL(where, location.href).hostname.replace(/^www\./, "") || where;
	} catch {
		/* not a full address: keep it as written */
	}
	a.setAttribute("aria-label", where ? `Link to ${where}` : "Link");
}
