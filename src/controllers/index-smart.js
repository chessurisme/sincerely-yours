// The Smart Indexer's sheet: a tag, or a pattern over tags, to follow.
import { fitsAbout, readAbout } from "../models/index-rules.js";
import { addToIndex, followIndex, rememberIndexes } from "../models/indexes.js";
import { withoutPrivate } from "../models/private-cards.js";
import { state } from "../models/state.js";
import { hideSheet, showSheet, toast } from "../views/components/sheet.js";
import { checkIndexes } from "./index-watch.js";
import { changed, el, plural } from "./index-parts.js";

/** The tags in use that `about` reaches, most used first. */
function tagsReached(about) {
	const counts = new Map();
	for (const n of withoutPrivate(state.notes)) for (const t of n.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
	const one = { tags: [] };
	return [...counts.entries()].filter(([t]) => fitsAbout(about, { ...one, tags: [t] }, state.boxes)).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** The cards `about` reaches now, not in the Index yet. */
function cardsReached(index, about) {
	const have = new Set(index.entries.filter((e) => e.kind === "note").map((e) => e.id));
	return withoutPrivate(state.notes).filter((n) => !have.has(n.id) && fitsAbout(about, n, state.boxes));
}

export function openSmart(index) {
	const wrap = el("div", "index-smart");
	const input = el("input", "name-input index-smart__input");
	Object.assign(input, { type: "text", autocomplete: "off", spellcheck: false, placeholder: "travel, or ^trip-|vacation" });
	input.value = index.about?.pattern || (index.about?.tag ? index.about.tag : "");
	input.setAttribute("aria-label", "Tag or pattern to follow");
	input.setAttribute("aria-describedby", "index-smart-help");
	const help = el("p", "index-smart__help", "A tag, or a regular expression that finds tags. Case doesn't matter.");
	help.id = "index-smart-help";
	const live = el("p", "index-smart__live");
	live.setAttribute("aria-live", "polite");
	wrap.append(input, help, live);
	let read = { error: "" };
	const paint = () => {
		read = readAbout(input.value);
		if (read.error) {
			live.textContent = input.value.trim() ? read.error : "";
			live.classList.toggle("index-smart__live--bad", !!input.value.trim());
			return;
		}
		live.classList.remove("index-smart__live--bad");
		const tags = tagsReached(read.about);
		const cards = cardsReached(index, read.about).length;
		live.textContent = tags.length ? `Finds ${plural(tags.length, "tag")}: ${tags.slice(0, 6).map((t) => `#${t}`).join(", ")}${tags.length > 6 ? ", …" : ""}. ${plural(cards, "card")} to add now.` : "No tags match yet. New ones that match will join.";
	};
	input.addEventListener("input", paint);
	const save = async () => {
		if (read.error) return input.focus();
		hideSheet();
		const about = read.about;
		const adding = cardsReached(index, about);
		rememberIndexes([index.id], "Smart Indexer");
		await followIndex(index.id, about, true);
		for (const n of adding) await addToIndex(index.id, "note", n.id);
		changed();
		checkIndexes();
		toast(adding.length ? `Smart Indexer on. Added ${plural(adding.length, "card")}.` : "Smart Indexer on");
	};
	const actions = [{ label: "Turn on", style: "dark", close: false, onClick: save }];
	if (index.follow) {
		actions.push({
			label: "Turn off",
			style: "outline",
			onClick: async () => {
				await followIndex(index.id, index.about, false);
				changed();
				toast("Smart Indexer off. The cards it added stay.");
			},
		});
	}
	actions.push({ label: "Cancel", style: "white" });
	showSheet({ title: "Smart Indexer", text: "New cards with a matching tag join this Index on their own. Cards that match now are added when you turn it on.", content: wrap, actions });
	input.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			save();
		}
	});
	paint();
	setTimeout(() => input.focus(), 350);
}
