// An AI chat's or a Reddit thread's card.
import { typeIcon } from "../../models/card-types.js";
import { logo } from "../icons/logos.js";

/** The logo for where a conversation is from. */
export function conversationLogo(a, cls) {
	const id = a.type === "reddit" ? "reddit" : (a.chat && a.chat.provider) || "";
	return logo(id, cls) || typeIcon(a.type, cls);
}

/** A conversation's card: the service's logo beside the title, on a pale panel. */
export function conversationCardEl(n) {
	const a = n.article;
	const wrap = document.createElement("div");
	wrap.className = "card__convo";
	const mark = document.createElement("span");
	mark.className = "card__convo-logo";
	mark.innerHTML = conversationLogo(a, "card__convo-svg");
	const text = document.createElement("div");
	text.className = "card__convo-text";
	const title = document.createElement("h3");
	title.className = "card__convo-title";
	title.textContent = n.title || a.title;
	title.title = title.textContent;
	text.append(title);
	if (["reddit", "hn", "stack"].includes(a.type) && a.provider) {
		const meta = document.createElement("p");
		meta.className = "card__convo-meta";
		meta.textContent = a.provider;
		text.append(meta);
	}
	wrap.append(mark, text);
	return wrap;
}
