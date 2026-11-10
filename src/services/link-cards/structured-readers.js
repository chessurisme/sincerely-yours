// More kinds of card a page can say it is in its schema.org JSON-LD, read
// for free like recipes and products (structured.js): an event, a place, a
// home for sale or rent, a podcast episode, an app, a game, a course and a
// job post; and a research paper, from its citation tags. Each reader
// returns { title, description, image, details } or null when the page
// doesn't say enough to be that card; the details are kept on the card under
// the type's own name (article.event, article.place…).
//
// KINDS is the table web.js walks: the first row whose JSON-LD types are on
// the page, and whose reader is satisfied, is the card. No DOM here, so the
// readers are tested with saved page data (tests/kinds.test.js). Loaded only
// when a page is read (web.js), so it isn't part of the app's first load;
// what a card shows of its details is in structured-kinds.js.
import { duration, ldImage as image, ldList as list, ldText as text } from "./structured.js";

const typesOf = (o) => [].concat((o && o["@type"]) || []).map(String);
const num = (v) => {
	const n = typeof v === "number" ? v : parseFloat(String(text(v) || "").replace(/[, ]/g, ""));
	return Number.isFinite(n) ? n : null;
};
const iso = (v) => {
	const s = text(v);
	return s && !isNaN(Date.parse(s)) ? s : "";
};
const images = (v) => [].concat(v || []).map((i) => image(i)).filter(Boolean);

/** A PostalAddress (or plain words) as one line: "12 Rose St, Makati". */
export function addressLine(a) {
	if (!a) return "";
	if (typeof a === "string") return text(a);
	if (Array.isArray(a)) return addressLine(a[0]);
	const parts = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, typeof a.addressCountry === "object" ? a.addressCountry && a.addressCountry.name : a.addressCountry].map(text).filter(Boolean);
	// No repeats ("Makati, Makati").
	return parts.filter((p, i) => parts.indexOf(p) === i).join(", ") || text(a.name);
}

/** The first offer with a price: { price, currency }, both null/"" without one. */
function offerOf(o) {
	const offers = [].concat((o && o.offers) || []);
	const offer = offers.find((x) => x && (x.price != null || x.lowPrice != null)) || offers[0] || {};
	return { price: num(offer.price ?? offer.lowPrice), currency: text(offer.priceCurrency), offer };
}

const rating = (o) => {
	const r = o && o.aggregateRating;
	return r ? { rating: num(r.ratingValue), reviews: num(r.reviewCount ?? r.ratingCount) } : { rating: null, reviews: null };
};

const base = (o) => ({ title: text(o.name || o.headline || o.title), description: text(o.description), image: image(o.image || o.logo || o.thumbnailUrl) });

// ── The readers ────────────────────────────────────────────────────────────

/** An Event (a concert, a match, a festival…): it must have a name and a start. */
export function eventFromLd(e) {
	const start = e && iso(e.startDate);
	if (!e || !text(e.name) || !start) return null;
	const where = [].concat(e.location || [])[0] || {};
	const online = /Online/i.test(text(e.eventAttendanceMode)) || typesOf(where).includes("VirtualLocation");
	const { price, currency } = offerOf(e);
	return {
		...base(e),
		details: {
			start,
			end: iso(e.endDate),
			venue: typeof where === "string" ? text(where) : text(where.name),
			address: typeof where === "string" ? "" : addressLine(where.address),
			online,
			organizer: text([].concat(e.organizer || e.performer || [])[0]),
			price,
			currency,
			// "EventCancelled", "EventPostponed"… as one word.
			status: text(e.eventStatus).replace(/^https?:\/\/schema\.org\//, "").replace(/^Event/, "").toLowerCase(),
		},
	};
}

/** A Place (a restaurant, a shop, a sight). Many sites name their own office in JSON-LD, so it must have an address and either a spot on the map or a rating. */
export function placeFromLd(p) {
	if (!p || !text(p.name)) return null;
	const address = addressLine(p.address);
	const geo = p.geo || {};
	const lat = num(geo.latitude);
	const lng = num(geo.longitude);
	const r = rating(p);
	if (!address || (lat == null && r.rating == null)) return null;
	return {
		...base(p),
		details: {
			address,
			lat,
			lng,
			...r,
			priceRange: text(p.priceRange),
			hours: list(p.openingHours).slice(0, 7),
			phone: text(p.telephone),
			category: list(p.servesCuisine)[0] || typesOf(p).find((t) => !["Place", "LocalBusiness", "Organization", "Thing"].includes(t)) || "",
		},
	};
}

const AREA_UNITS = { MTK: "m²", FTK: "sq ft", SQM: "m²", SQFT: "sq ft", "sq m": "m²", sqm: "m²", sqft: "sq ft" };
const area = (v) => {
	if (v == null) return { value: null, unit: "" };
	if (typeof v !== "object") return { value: num(v), unit: /ft/i.test(String(v)) ? "sq ft" : /m/i.test(String(v)) ? "m²" : "" };
	const unit = text(v.unitText || v.unitCode);
	return { value: num(v.value), unit: AREA_UNITS[unit] || unit };
};

/** A home (or lot) for sale or rent: it must have a price, or say how many bedrooms. */
export function listingFromLd(l, all = []) {
	if (!l) return null;
	// A RealEstateListing often points at the home itself ("about" / "mainEntity").
	const home = [l.about, l.mainEntity, l.itemOffered].find((x) => x && typeof x === "object") || all.find((o) => o !== l && typesOf(o).some((t) => HOMES.includes(t))) || l;
	const { price, currency, offer } = offerOf(l.offers ? l : home);
	const beds = num(home.numberOfBedrooms ?? home.numberOfRooms);
	if (price == null && beds == null) return null;
	const spec = [].concat((offer && offer.priceSpecification) || [])[0] || {};
	const per = /MON|month/i.test(text(spec.unitText || spec.unitCode || spec.billingDuration)) ? "month" : /WEE|week/i.test(text(spec.unitText || spec.unitCode)) ? "week" : "";
	const rent = !!per || /LeaseOut|rent/i.test(text(offer && offer.businessFunction)) || /\b(for rent|to rent|to let|rental)\b/i.test(`${text(l.name)} ${text(l.url)}`);
	const floor = area(home.floorSize);
	const lot = area(home.lotSize);
	const b = base(l);
	return {
		title: b.title || text(home.name) || addressLine(home.address),
		description: b.description || text(home.description),
		image: b.image || image(home.image),
		details: {
			deal: rent ? "rent" : "sale",
			price,
			currency,
			per: rent ? per || "month" : "",
			beds,
			baths: num(home.numberOfBathroomsTotal ?? home.numberOfFullBathrooms),
			floorArea: floor.value,
			lotArea: lot.value,
			unit: floor.unit || lot.unit,
			address: addressLine(home.address || l.address),
			propertyType: typesOf(home).find((t) => HOMES.includes(t) && t !== "Accommodation" && t !== "Residence") || "",
			agent: text([].concat(l.provider || l.broker || l.seller || (offer && offer.seller) || [])[0]),
			images: [...new Set([...images(l.image), ...images(home.image)])].slice(0, 20),
		},
	};
}
const HOMES = ["Residence", "House", "SingleFamilyResidence", "Apartment", "Accommodation", "ApartmentComplex"];

/** A podcast episode (or a whole show). */
export function podcastFromLd(p) {
	if (!p || !text(p.name)) return null;
	const isShow = typesOf(p).includes("PodcastSeries");
	const media = [].concat(p.associatedMedia || p.audio || [])[0] || {};
	const audio = text(media.contentUrl || media.url);
	return {
		...base(p),
		details: {
			show: isShow ? text(p.name) : text(p.partOfSeries),
			episode: isShow ? "" : text(p.name),
			number: num(p.episodeNumber),
			length: duration(p.timeRequired || p.duration || media.duration),
			publishedAt: iso(p.datePublished),
			audio: /^https:\/\//.test(audio) ? audio : "",
		},
	};
}

/** An app or a game: it must say something only software says (a system, a category, a price). */
export function appFromLd(a) {
	if (!a || !text(a.name)) return null;
	const { price, currency } = offerOf(a);
	const platform = list(a.operatingSystem || a.gamePlatform).join(", ");
	const category = text(a.applicationCategory).replace(/Application$/, "");
	if (!platform && !category && price == null) return null;
	return {
		...base(a),
		details: {
			platform,
			developer: text([].concat(a.author || a.publisher || a.creator || [])[0]),
			price,
			currency,
			...rating(a),
			category,
			genres: list(a.genre).slice(0, 4),
			screenshots: images(a.screenshot).slice(0, 12),
		},
	};
}

/** A course. */
export function courseFromLd(c) {
	if (!c || !text(c.name)) return null;
	const run = [].concat(c.hasCourseInstance || [])[0] || {};
	const { price, currency } = offerOf(c.offers ? c : run);
	return {
		...base(c),
		details: {
			provider: text([].concat(c.provider || [])[0]),
			teacher: list(run.instructor || c.author || c.creator).slice(0, 3).join(", "),
			lessons: num(c.numberOfLessons ?? (Array.isArray(c.syllabusSections) ? c.syllabusSections.length : null)),
			length: duration(c.timeRequired || run.courseWorkload),
			level: list(c.educationalLevel)[0] || "",
			price,
			currency,
		},
	};
}

/** A job post: it must have a title and say who is hiring. */
export function jobFromLd(j) {
	const company = j && text([].concat(j.hiringOrganization || [])[0]);
	if (!j || !text(j.title || j.name) || !company) return null;
	const place = [].concat(j.jobLocation || [])[0] || {};
	const pay = j.baseSalary && typeof j.baseSalary === "object" ? j.baseSalary : {};
	const value = pay.value && typeof pay.value === "object" ? pay.value : { value: pay.value };
	const min = num(value.minValue ?? value.value);
	const max = num(value.maxValue);
	return {
		title: text(j.title || j.name),
		// The post itself, kept as it was written (HTML): web.js turns it into the note's text.
		description: "",
		html: typeof j.description === "string" ? j.description : "",
		image: image((j.hiringOrganization || {}).logo || j.image),
		details: {
			company,
			logo: image((j.hiringOrganization || {}).logo),
			place: addressLine(place.address) || text(place.name),
			remote: /TELECOMMUTE/i.test(text(j.jobLocationType)),
			pay: min,
			payMax: max != null && max > (min ?? 0) ? max : null,
			currency: text(pay.currency),
			per: text(value.unitText).toLowerCase(),
			kind: list(j.employmentType).map((k) => k.replace(/_/g, " ").toLowerCase()).join(", "),
			postedAt: iso(j.datePosted),
			closesAt: iso(j.validThrough),
		},
	};
}

/**
 * The table: each row is a card type, the JSON-LD types that mean it, and
 * its reader. Tried in order, so the surer ones come first (a job post
 * before the "Organization" that posted it, an event before its venue).
 */
export const KINDS = [
	{ type: "job", ld: ["JobPosting"], from: jobFromLd },
	{ type: "event", ld: ["Event", "MusicEvent", "SportsEvent", "TheaterEvent", "Festival", "ComedyEvent", "DanceEvent", "EducationEvent", "ExhibitionEvent", "FoodEvent", "LiteraryEvent", "ScreeningEvent", "SocialEvent", "BusinessEvent", "ChildrensEvent", "VisualArtsEvent"], from: eventFromLd },
	{ type: "listing", ld: ["RealEstateListing", "SingleFamilyResidence", "House", "Apartment", "Residence"], from: listingFromLd },
	{ type: "course", ld: ["Course"], from: courseFromLd },
	{ type: "podcast", ld: ["PodcastEpisode", "PodcastSeries"], from: podcastFromLd },
	{ type: "game", ld: ["VideoGame"], from: appFromLd },
	{ type: "app", ld: ["SoftwareApplication", "MobileApplication", "WebApplication"], from: appFromLd },
	{ type: "place", ld: ["Restaurant", "CafeOrCoffeeShop", "BarOrPub", "Bakery", "FoodEstablishment", "TouristAttraction", "LodgingBusiness", "Hotel", "Museum", "Park", "Store", "LocalBusiness", "Place"], from: placeFromLd },
];

/**
 * The card a page's JSON-LD says it is: { type, title, description, image,
 * html?, details }, or null. `ld`: every JSON-LD object on the page (jsonLd()).
 */
export function kindFromLd(ld) {
	for (const row of KINDS) {
		const o = ld.find((x) => typesOf(x).some((t) => row.ld.includes(t)));
		const got = o && row.from(o, ld);
		if (got && got.title) return { type: row.type, ...got };
	}
	return null;
}

// ── A research paper, from a page's <meta name="citation_…"> tags ──────────

/**
 * A paper from its citation tags (Google Scholar's, which arXiv and most
 * journals carry). `meta(name)` gives one tag's content, `metaAll(name)`
 * every one's. Null without a title and an author.
 */
export function paperFromMeta(meta, metaAll) {
	const title = text(meta("citation_title"));
	const authors = metaAll("citation_author").map(text).filter(Boolean);
	if (!title || !authors.length) return null;
	const pdf = text(meta("citation_pdf_url"));
	const date = text(meta("citation_publication_date") || meta("citation_date") || meta("citation_online_date"));
	return {
		type: "paper",
		title,
		description: text(meta("citation_abstract") || meta("description") || meta("og:description")),
		image: "",
		details: {
			authors: authors.slice(0, 30),
			journal: text(meta("citation_journal_title") || meta("citation_conference_title") || meta("citation_publisher")),
			year: (/\d{4}/.exec(date) || [""])[0],
			doi: text(meta("citation_doi")),
			arxiv: text(meta("citation_arxiv_id")),
			pdf: /^https?:\/\//.test(pdf) ? pdf.replace(/^http:/, "https:") : "",
		},
	};
}
