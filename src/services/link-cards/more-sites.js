// More sites for cards the app already has:
//   GitLab       a repository, like GitHub and Bitbucket (its API answers browsers)
//   GitHub Gist  its files, as a repository card whose text is the code
//   Hacker News  a post and its comments, as a conversation (the free Algolia API)
//   Stack Overflow and the other Stack Exchange sites: a question and its
//                answers, the accepted one first (their API; CC BY-SA, credited)
// And a place from a maps link, read from the link alone (its name and spot).
//
// This file only tells the links apart (and makes the place card, which
// needs no network); the fetchers are in more-sites-fetch.js, loaded when used.
// ── Which link is which (no network) ───────────────────────────────────────

const GITLAB_RE = /^https?:\/\/gitlab\.com\/((?:[\w.-]+\/)+[\w.-]+?)(?:\.git)?(?=\/-\/|[?#]|\/?$)/i;
const GITLAB_RESERVED = /^(explore|help|users|groups|dashboard|projects|search|admin|api|-)(\/|$)/i;
const GIST_RE = /^https?:\/\/gist\.github\.com\/(?:[\w-]+\/)?([0-9a-f]{20,40})(?=[/?#]|$)/i;
const HN_RE = /^https?:\/\/news\.ycombinator\.com\/item\?(?:[^#\s]*&)?id=(\d+)/i;
const STACK_RE = /^https?:\/\/((?:[\w-]+\.)?(?:stackoverflow\.com|stackexchange\.com|superuser\.com|serverfault\.com|askubuntu\.com|mathoverflow\.net|stackapps\.com))\/(?:questions|q)\/(\d+)/i;
// google.com/maps/place/Name/@14.55,121.02,17z · maps.apple.com/?q=Name&ll=14.55,121.02
const GMAPS_RE = /^https?:\/\/(?:www\.)?google\.[a-z.]+\/maps\/place\/([^/@?#]+)(?:\/@(-?\d+\.\d+),(-?\d+\.\d+))?/i;
const AMAPS_RE = /^https?:\/\/maps\.apple\.com\/.*[?&](?:q|address)=([^&#]+)/i;

/** The Stack Exchange API's name for a site: "stackoverflow", "superuser", "cooking"… */
function stackSite(host) {
	const h = host.toLowerCase().replace(/^www\./, "");
	const m = /^([\w-]+)\.stackexchange\.com$/.exec(h);
	return m ? m[1] : h.replace(/\.(com|net)$/, "");
}

/** A link to one of these, as { kind, … }, or null. `url`: a note's lone link. */
export function moreSiteLinkOf(url) {
	let m = GIST_RE.exec(url);
	if (m) return { kind: "gist", id: m[1], url };
	m = GITLAB_RE.exec(url);
	if (m && !GITLAB_RESERVED.test(m[1]) && m[1].includes("/")) return { kind: "gitlab", path: m[1], url };
	m = HN_RE.exec(url);
	if (m) return { kind: "hn", id: m[1], url };
	m = STACK_RE.exec(url);
	if (m) return { kind: "stack", site: stackSite(m[1]), host: m[1].replace(/^www\./, ""), id: m[2], url };
	m = GMAPS_RE.exec(url);
	if (m) return placeLink(m[1], m[2], m[3], url, "Google Maps");
	m = AMAPS_RE.exec(url);
	if (m) {
		const ll = /[?&]ll=(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url);
		return placeLink(m[1], ll && ll[1], ll && ll[2], url, "Apple Maps");
	}
	return null;
}

function placeLink(raw, lat, lng, url, source) {
	let name = "";
	try {
		name = decodeURIComponent(raw.replace(/\+/g, " ")).trim();
	} catch (_) {
		return null;
	}
	// A spot with no name ("14.55,121.02") isn't a place card.
	if (!name || /^-?\d+(\.\d+)?\s*,/.test(name)) return null;
	return { kind: "place", name, lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null, url, source };
}

/** Where each loads from, for "Reading …". */
export const MORE_SOURCES = { gitlab: "GitLab", gist: "GitHub", hn: "Hacker News", stack: "Stack Exchange", place: "the link" };

// ── A place, from its link alone ───────────────────────────────────────────

/** A maps link's place: its name and spot are in the link, so nothing is fetched. */
export function placeFromLink(link) {
	// "Toyo Eatery, Makati" → the name, then the rest as its address.
	const [name, ...rest] = link.name.split(/,\s*/);
	return {
		kind: "web",
		type: "place",
		via: "link",
		source: link.source,
		license: "",
		title: name,
		description: rest.join(", "),
		url: link.url,
		image: "",
		place: { address: rest.join(", "), lat: link.lat, lng: link.lng, rating: null, reviews: null, priceRange: "", hours: [], phone: "", category: "" },
		body: null,
	};
}

