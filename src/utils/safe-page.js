// A saved web page made ready for its preview (views/html-preview.js): its look
// and words, and nothing that runs, loads or leads away. The frame it goes in
// has every permission off, so this is the second lock. The file itself is
// never changed; Download gives it back whole.

// Nothing from the web: only styles written in the page, and pictures, fonts and sounds kept inside it.
const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'";
// <link> goes too: a browser may look a site up for one before any rule is read.
// So does an SVG animation that gives a link its address back.
const OFF = "script, base, link, iframe, frame, object, embed, portal, meta[http-equiv], [attributeName$=\"href\" i]";
const LINK_ATTRS = ["href", "xlink:href", "ping", "action", "formaction"];
const SEEN = "img, svg, picture, video, table, hr, input, button";

function turnOff(root) {
	root.querySelectorAll(OFF).forEach((el) => el.remove());
	// A link would open its site in the frame. One to a place in the page ("#end") goes too:
	// there it means the app's own address, so it would open the app in the frame.
	root.querySelectorAll("a, area, form, button, input").forEach((el) => {
		for (const name of LINK_ATTRS) el.removeAttribute(name);
	});
	root.querySelectorAll("template").forEach((t) => turnOff(t.content));
}

/** Whether the page shows anything before its code runs (a React page is often one empty box). */
function hasContent(body) {
	const copy = body.cloneNode(true);
	copy.querySelectorAll("style, noscript, template").forEach((el) => el.remove());
	return !!copy.textContent.trim() || !!copy.querySelector(SEEN);
}

/** The page as HTML for the preview's frame, or "" when it has nothing to show without its code. */
export function safePage(html) {
	const doc = new DOMParser().parseFromString(html, "text/html");
	turnOff(doc);
	if (!doc.body || !hasContent(doc.body)) return "";
	const rule = doc.createElement("meta");
	rule.httpEquiv = "Content-Security-Policy";
	rule.content = CSP;
	doc.head.prepend(rule);
	return `${doc.doctype ? "<!doctype html>" : ""}${doc.documentElement.outerHTML}`;
}
