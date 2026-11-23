// The cards a page says it is (services/link-cards/structured-kinds.js): an
// event, a place, a home, a podcast, an app, a game, a course, a job, a
// paper, a design. One shape for all of them, so they sit together: the
// picture (when the kind has one worth showing), a small label, the name,
// and one line of the facts that matter for that kind. An event is a ticket
// stub instead: its day large on the left, torn from the rest.
import { TYPE_LABEL, typeIcon } from "../../models/card-types.js";
import { eventCountdown, kindFacts, listingPrice } from "../../services/link-cards/structured-kinds.js";
import { imageEl } from "./media.js";

const el = (tag, cls, text) => {
	const e = document.createElement(tag);
	e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
};

// Kinds whose picture is a small mark beside the name, not a cover: a company's logo, an app's icon.
const MARK = ["job", "app", "podcast"];
// Kinds with no picture on the card at all.
const BARE = ["paper", "event"];

function eventStub(n, a, d) {
	const start = new Date(d.start);
	const wrap = el("div", `fact fact--event${d.status === "cancelled" ? " fact--off" : ""}`);
	const date = el("div", "fact__date");
	if (!isNaN(start)) date.append(el("span", "fact__month", start.toLocaleDateString(undefined, { month: "short" })), el("span", "fact__day", String(start.getDate())), el("span", "fact__weekday", start.toLocaleDateString(undefined, { weekday: "short" })));
	const text = el("div", "fact__text");
	const title = el("h3", "fact__title", n.title || a.title);
	title.title = title.textContent;
	text.append(el("p", "fact__kicker", d.status === "cancelled" ? "Cancelled" : eventCountdown(d)), title);
	const facts = kindFacts(a).filter((f) => f !== "Cancelled");
	if (facts.length) text.append(el("p", "fact__facts", facts.join(" · ")));
	wrap.append(date, text);
	return wrap;
}

/** A fact card's face. */
export function factCardEl(n) {
	const a = n.article;
	const d = (a[a.type] && typeof a[a.type] === "object" && a[a.type]) || {};
	if (a.type === "event" && d.start) return eventStub(n, a, d);
	const wrap = el("div", `fact fact--${a.type}`);
	const mark = MARK.includes(a.type);
	if (a.image && !mark && !BARE.includes(a.type)) {
		const media = el("div", "fact__media");
		media.append(imageEl({ src: a.image, alt: "" }, "fact__image"));
		// A home's price, as the tag in the corner of its photo.
		if (a.type === "listing" && listingPrice(d)) media.append(el("span", "fact__tag", listingPrice(d)));
		if (a.type === "place") {
			const pin = el("span", "fact__pin");
			pin.innerHTML = typeIcon("place", "fact__pin-icon");
			media.append(pin);
		}
		wrap.append(media);
	}
	const text = el("div", "fact__text");
	const head = el("div", "fact__head");
	if (mark && a.image) head.append(imageEl({ src: a.image, alt: "" }, "fact__mark"));
	const names = el("div", "fact__names");
	const kicker = el("p", "fact__kicker");
	kicker.innerHTML = typeIcon(a.type, "fact__kicker-icon");
	kicker.append(a.type === "job" && d.company ? d.company : a.type === "listing" ? (d.deal === "rent" ? "For rent" : "For sale") : TYPE_LABEL[a.type] || "");
	const title = el("h3", "fact__title", n.title || a.title);
	title.title = title.textContent;
	names.append(kicker, title);
	head.append(names);
	text.append(head);
	// The company is the kicker already: not said twice.
	const facts = kindFacts(a).filter((f) => !(a.type === "job" && f === d.company));
	// A home with no photo still says its price.
	if (a.type === "listing" && !a.image && listingPrice(d)) facts.unshift(listingPrice(d));
	if (facts.length) text.append(el("p", "fact__facts", facts.join(" · ")));
	if (a.type !== "listing" && a.source) text.append(el("p", "fact__source", a.source));
	wrap.append(text);
	return wrap;
}

/**
 * An app's card: its icon, large, on a card of its own with a colored strip
 * across the top and a slot like a hang tag's, the way an app sits on a shelf.
 * Its name goes under the card (views/cards/card.js: tileEl).
 */
export function appCardEl(n) {
	const wrap = el("div", "app-card");
	wrap.append(el("span", "app-card__slot"));
	const icon = el("div", "app-card__icon");
	icon.append(imageEl({ src: n.article.image, alt: "" }, "app-card__image"));
	wrap.append(icon);
	return wrap;
}
