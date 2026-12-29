// The search guide: the question mark in the search box opens a sheet of the
// ways to search, each with examples as chips. A tap on one puts it in the box.
import { hideSheet, showSheet } from "../views/components/sheet.js";
import { guideContent } from "../views/thread/search-guide.js";
import { tryExample } from "./search.js";

export function showSearchGuide() {
	showSheet({
		title: "How to search",
		className: "sheet--search-guide",
		content: guideContent((example) => {
			// Closed first: the sheet hands focus back to the question mark, and the box takes it after.
			hideSheet(false, true);
			tryExample(example);
		}),
	});
}
