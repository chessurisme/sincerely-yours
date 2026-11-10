// The cards a page says it is in its JSON-LD (or citation tags): each reader
// with saved page data, and no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { eventCountdown, jobPay, kindFacts, listingPrice } from "../src/services/link-cards/structured-kinds.js";
import { addressLine, appFromLd, courseFromLd, eventFromLd, jobFromLd, kindFromLd, listingFromLd, paperFromMeta, placeFromLd, podcastFromLd } from "../src/services/link-cards/structured-readers.js";

const S = "https://schema.org/";

test("an address reads as one line, without repeats", () => {
	assert.equal(addressLine({ "@type": "PostalAddress", streetAddress: "12 Rose St", addressLocality: "Makati", addressRegion: "Makati", addressCountry: { name: "Philippines" } }), "12 Rose St, Makati, Philippines");
	assert.equal(addressLine("  5 Main Road "), "5 Main Road");
	assert.equal(addressLine(null), "");
});

test("an event needs a name and a start", () => {
	const e = eventFromLd({ "@type": "MusicEvent", name: "Ben&Ben Live", startDate: "2026-12-20T19:00:00+08:00", endDate: "2026-12-20T22:00:00+08:00", location: { "@type": "Place", name: "Smart Araneta", address: { addressLocality: "Quezon City" } }, offers: [{ price: "1500", priceCurrency: "PHP" }], eventStatus: `${S}EventCancelled`, organizer: { name: "Live Nation" } });
	assert.equal(e.title, "Ben&Ben Live");
	assert.equal(e.details.venue, "Smart Araneta");
	assert.equal(e.details.address, "Quezon City");
	assert.equal(e.details.price, 1500);
	assert.equal(e.details.status, "cancelled");
	assert.equal(e.details.online, false);
	assert.equal(eventFromLd({ "@type": "Event", name: "No date" }), null);
	assert.equal(eventFromLd({ "@type": "Event", name: "Talk", startDate: "2026-03-01", eventAttendanceMode: `${S}OnlineEventAttendanceMode` }).details.online, true);
});

test("how far off an event is", () => {
	const now = new Date(2026, 11, 8, 10);
	assert.equal(eventCountdown({ start: "2026-12-20T19:00:00" }, now), "In 12 days");
	assert.equal(eventCountdown({ start: "2026-12-08T23:00:00" }, now), "Today");
	assert.match(eventCountdown({ start: "2026-12-01T19:00:00" }, now), /^Was on /);
});

test("a place needs an address and a spot or a rating: a company's own footer is not a place", () => {
	const p = placeFromLd({ "@type": "Restaurant", name: "Toyo Eatery", address: { streetAddress: "2316 Chino Roces Ave", addressLocality: "Makati" }, geo: { latitude: "14.54", longitude: 121.01 }, aggregateRating: { ratingValue: "4.7", reviewCount: 812 }, priceRange: "₱₱₱", servesCuisine: ["Filipino"], telephone: "+63 2 1234" });
	assert.equal(p.details.lat, 14.54);
	assert.equal(p.details.rating, 4.7);
	assert.equal(p.details.category, "Filipino");
	assert.equal(placeFromLd({ "@type": "LocalBusiness", name: "Acme Inc", address: { addressLocality: "Austin" } }), null);
	assert.equal(placeFromLd({ "@type": "Place", name: "Nowhere" }), null);
});

test("a home for rent, with its price by the month and its size as given", () => {
	const l = listingFromLd({ "@type": "RealEstateListing", name: "2BR condo for rent in BGC", image: ["https://x.test/1.jpg", "https://x.test/2.jpg"], offers: { price: 25000, priceCurrency: "PHP", priceSpecification: { unitText: "MONTH" } }, about: { "@type": "Apartment", numberOfBedrooms: 2, numberOfBathroomsTotal: 1, floorSize: { value: 54, unitCode: "MTK" }, address: { addressLocality: "Taguig" } } });
	assert.equal(l.details.deal, "rent");
	assert.equal(l.details.per, "month");
	assert.equal(l.details.beds, 2);
	assert.equal(l.details.floorArea, 54);
	assert.equal(l.details.unit, "m²");
	assert.equal(l.details.propertyType, "Apartment");
	assert.equal(l.details.images.length, 2);
	assert.match(listingPrice(l.details), /25,000\/mo$/);
	// For sale, in square feet, kept as given.
	const s = listingFromLd({ "@type": "SingleFamilyResidence", name: "12 Oak Lane", numberOfRooms: 4, floorSize: { value: 2100, unitText: "sqft" }, offers: { price: 850000, priceCurrency: "USD" } });
	assert.equal(s.details.deal, "sale");
	assert.equal(s.details.unit, "sq ft");
	assert.equal(listingFromLd({ "@type": "House", name: "No facts" }), null);
});

test("a podcast episode, an app, a game and a course", () => {
	const pod = podcastFromLd({ "@type": "PodcastEpisode", name: "On Rest", episodeNumber: 42, timeRequired: "PT1H5M", partOfSeries: { name: "Slow Hours" }, associatedMedia: { contentUrl: "https://cdn.test/ep42.mp3" } });
	assert.deepEqual([pod.details.show, pod.details.number, pod.details.length, pod.details.audio], ["Slow Hours", 42, "1 hr 5 min", "https://cdn.test/ep42.mp3"]);
	const app = appFromLd({ "@type": "MobileApplication", name: "Bear", operatingSystem: "iOS", applicationCategory: "ProductivityApplication", offers: { price: 0, priceCurrency: "USD" }, author: { name: "Shiny Frog" }, aggregateRating: { ratingValue: 4.6, ratingCount: 1000 } });
	assert.deepEqual([app.details.platform, app.details.category, app.details.price, app.details.developer], ["iOS", "Productivity", 0, "Shiny Frog"]);
	// A page that only names itself isn't an app.
	assert.equal(appFromLd({ "@type": "SoftwareApplication", name: "Our product" }), null);
	const course = courseFromLd({ "@type": "Course", name: "Learning How to Learn", provider: { name: "Coursera" }, numberOfLessons: 12, timeRequired: "PT6H", educationalLevel: "Beginner" });
	assert.deepEqual([course.details.provider, course.details.lessons, course.details.length, course.details.level], ["Coursera", 12, "6 hr", "Beginner"]);
});

test("a job post needs a title and who is hiring", () => {
	const j = jobFromLd({ "@type": "JobPosting", title: "Product Designer", description: "<p>Design things.</p>", hiringOrganization: { name: "Canva", logo: "https://x.test/logo.png" }, jobLocationType: "TELECOMMUTE", employmentType: "FULL_TIME", baseSalary: { currency: "PHP", value: { minValue: 60000, maxValue: 80000, unitText: "MONTH" } }, validThrough: "2026-12-01" });
	assert.equal(j.details.company, "Canva");
	assert.equal(j.details.remote, true);
	assert.equal(j.details.kind, "full time");
	assert.match(jobPay(j.details), /60,000.+80,000\/month$/);
	assert.equal(j.html, "<p>Design things.</p>");
	assert.equal(jobFromLd({ "@type": "JobPosting", title: "Ghost job" }), null);
});

test("the surest kind on a page wins, and a plain page is none", () => {
	const ld = [
		{ "@type": "Organization", name: "Acme" },
		{ "@type": "LocalBusiness", name: "Acme HQ", address: { addressLocality: "Austin" }, aggregateRating: { ratingValue: 4 } },
		{ "@type": "JobPosting", title: "Engineer", hiringOrganization: { name: "Acme" } },
	];
	assert.equal(kindFromLd(ld).type, "job");
	assert.equal(kindFromLd([{ "@type": "Article", headline: "Just words" }, { "@type": "Organization", name: "Acme" }]), null);
	assert.equal(kindFromLd([{ "@type": "VideoGame", name: "Hades", gamePlatform: ["PC", "Switch"], genre: "Roguelike" }]).type, "game");
});

test("a paper from its citation tags", () => {
	const tags = { citation_title: "Attention Is All You Need", citation_author: ["Vaswani, Ashish", "Shazeer, Noam", "Parmar, Niki"], citation_date: "2017/06/12", citation_arxiv_id: "1706.03762", citation_pdf_url: "http://arxiv.org/pdf/1706.03762", citation_abstract: "The dominant sequence transduction models…" };
	const one = (k) => (Array.isArray(tags[k]) ? tags[k][0] : tags[k]) || "";
	const all = (k) => [].concat(tags[k] || []);
	const p = paperFromMeta(one, all);
	assert.equal(p.type, "paper");
	assert.equal(p.details.year, "2017");
	assert.equal(p.details.pdf, "https://arxiv.org/pdf/1706.03762");
	assert.deepEqual(kindFacts({ type: "paper", paper: p.details }), ["Vaswani, Ashish et al.", "2017"]);
	assert.equal(paperFromMeta(() => "", () => []), null);
});

test("the line of facts under a card", () => {
	assert.deepEqual(kindFacts({ type: "listing", listing: { beds: 3, baths: 1, floorArea: 120, unit: "m²" } }), ["3 beds", "1 bath", "120 m²"]);
	assert.deepEqual(kindFacts({ type: "job", job: { company: "Canva", remote: true, place: "Manila", kind: "full time", pay: null } }), ["Canva", "Remote", "full time"]);
	assert.deepEqual(kindFacts({ type: "course", course: { provider: "edX", lessons: 1, length: "", level: "" } }), ["edX", "1 lesson"]);
	assert.deepEqual(kindFacts({ type: "article" }), []);
});

import { eventIcs, mapUrl } from "../src/services/link-cards/structured-kinds.js";

test("an event as a calendar file, and where it is", () => {
	const a = { type: "event", title: "Ben&Ben Live; one night", url: "https://tickets.test/e/1", event: { start: "2026-12-20T11:00:00.000Z", end: "2026-12-20T14:00:00.000Z", venue: "Smart Araneta", address: "Quezon City", status: "" } };
	const ics = eventIcs(a, new Date("2026-11-10T00:00:00.000Z"));
	assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0/);
	assert.match(ics, /DTSTART:20261220T110000Z\r\nDTEND:20261220T140000Z/);
	assert.match(ics, /SUMMARY:Ben&Ben Live\\; one night/);
	assert.match(ics, /LOCATION:Smart Araneta\\, Quezon City/);
	assert.match(ics, /END:VEVENT\r\nEND:VCALENDAR$/);
	// A date alone: the whole day.
	assert.match(eventIcs({ type: "event", title: "Fair", event: { start: "2026-12-20" } }), /DTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261221/);
	assert.equal(eventIcs({ type: "event", title: "No date", event: { start: "soon" } }), "");
	assert.equal(mapUrl(a), "https://www.google.com/maps/search/?api=1&query=Smart%20Araneta%2C%20Quezon%20City");
	assert.equal(mapUrl({ type: "place", title: "Toyo", place: { lat: 14.54, lng: 121.01 } }), "https://www.google.com/maps/search/?api=1&query=14.54,121.01");
	assert.equal(mapUrl({ type: "event", title: "Online talk", event: { start: "2026-01-01" } }), "");
});

test("details that lost a part give no line, not an error", () => {
	assert.deepEqual(kindFacts({ type: "paper", paper: { journal: "Nature" } }), []);
	assert.deepEqual(kindFacts({ type: "place", place: {} }), []);
});
