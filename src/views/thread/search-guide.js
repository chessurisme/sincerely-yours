// What the search guide says (controllers/search-guide.js): a line for each way
// to search, and its examples as the chips they become in the box.
import "../../styles/components/search-guide.css";
import { typeIcon } from "../../models/card-types.js";
import { typePlural } from "./search-suggest.js";

// `whole` examples are searched at once. The rest go in the box with the part
// from `from` to `to` selected, to type over.
const kind = (t) => ({ label: typePlural(t), icon: typeIcon(t, "suggest-chip__icon"), text: `type:${t}`, whole: true });
const when = (text) => ({ label: text, text, whole: true });
const LINES = [
	["Press Enter after a word to make it a chip. Add more to narrow it down.", [{ label: "shoe", text: "shoe", from: 0 }, { label: "red", text: "red", from: 0 }], "+"],
	["Find one word or the other", [{ label: "cats || dogs", text: "cats || dogs", from: 0 }]],
	["Leave a word out", [{ label: "-red", text: "-red", from: 1 }]],
	["Find words side by side", [{ label: "“red shoes”", text: '"red shoes"', from: 1, to: 10 }]],
	["Leave out nested cards", [{ label: "No nested cards", icon: '<svg class="icon icon--16 suggest-chip__icon" aria-hidden="true"><use href="#i-eye-off"/></svg>', text: "is:main", whole: true }]],
	["Find cards that nothing leads to", [{ label: "Lost cards", icon: '<svg class="icon icon--16 suggest-chip__icon" aria-hidden="true"><use href="#i-orbit"/></svg>', text: "is:lost", whole: true }]],
	["Pick a kind of card", ["article", "note", "image"].map(kind)],
	["Pick a tag", [{ label: "tag:travel", text: "tag:travel", from: 4 }]],
	["Pick a date", [when("yesterday"), when("last week"), { label: "May 19th", text: "May 19th", from: 0 }]],
	["Pick a website", [{ label: "site:youtube", text: "site:youtube", from: 5 }]],
	["Find text in notes or pictures", [{ label: "text:car", text: "text:car", from: 5 }]],
	["Find things in pictures", [{ label: "object:car", text: "object:car", from: 7 }]],
	["Pick a kind of file", [{ label: "format:pdf", text: "format:pdf", from: 7 }]],
];

export function guideContent(onPick) {
	const list = document.createElement("ul");
	list.className = "search-guide";
	for (const [words, examples, between] of LINES) {
		const line = document.createElement("li");
		line.className = "search-guide__line";
		const say = document.createElement("p");
		say.textContent = words;
		const chips = document.createElement("div");
		chips.className = "search-guide__chips";
		examples.forEach((ex, i) => {
			if (i && between) chips.append(between);
			const b = document.createElement("button");
			b.type = "button";
			b.className = "suggest-chip";
			b.innerHTML = `${ex.icon || ""}<span></span>`;
			b.lastElementChild.textContent = ex.label;
			b.addEventListener("click", () => onPick(ex));
			chips.append(b);
		});
		line.append(say, chips);
		list.append(line);
	}
	return list;
}
