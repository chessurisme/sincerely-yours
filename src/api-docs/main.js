// The Extensions API's reference page (api-docs.html, shown at /api).
// Its words live in docs/api.md, so the same file reads well on GitHub and
// here. This turns it into the page: headings get anchors, the contents
// list is made from them, and each code sample gets a Copy button.
import MarkdownIt from "markdown-it";
import source from "../../docs/api.md?raw";
import "./api-docs.css";

const md = new MarkdownIt({ html: false, linkify: false });

const slug = (text) =>
	text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

const doc = document.getElementById("doc");
const navList = document.getElementById("nav-list");
const fold = document.getElementById("nav-fold");

// Samples show this site's own address, so they can be copied as they are.
doc.innerHTML = md.render(source.replaceAll("{{origin}}", location.origin));

// Anchors: a heading's words, made unique (two sections may both have "Fields").
const used = new Set();
const links = new Map(); // heading → its link in the contents
let group = null;
let section = "";
for (const h of doc.querySelectorAll("h1, h2")) {
	let id = slug(h.textContent);
	if (h.tagName === "H1") section = id;
	else if (used.has(id)) id = `${section}-${id}`;
	for (let n = 2, base = id; used.has(id); n++) id = `${base}-${n}`;
	used.add(id);
	h.id = id;
	const a = document.createElement("a");
	a.href = `#${id}`;
	a.textContent = h.textContent;
	const li = document.createElement("li");
	li.appendChild(a);
	if (h.tagName === "H1") {
		li.className = "nav__section";
		group = document.createElement("ul");
		li.appendChild(group);
		navList.appendChild(li);
	} else (group || navList).appendChild(li);
	links.set(h, a);
}
// Smaller headings aren't in the contents, but the words link to them.
for (const h of doc.querySelectorAll("h3")) {
	const id = slug(h.textContent);
	if (used.has(id)) continue;
	used.add(id);
	h.id = id;
}

// Tables scroll sideways inside themselves on a phone, never the page.
for (const table of doc.querySelectorAll("table")) {
	const wrap = document.createElement("div");
	wrap.className = "table-wrap";
	table.replaceWith(wrap);
	wrap.appendChild(table);
}

for (const pre of doc.querySelectorAll("pre")) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "copy";
	b.textContent = "Copy";
	b.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(pre.querySelector("code").textContent);
			b.textContent = "Copied";
		} catch (_) {
			b.textContent = "Select and copy";
		}
		setTimeout(() => (b.textContent = "Copy"), 1600);
	});
	pre.appendChild(b);
}

// On a phone the contents fold away, and close after a tap.
const narrow = window.matchMedia("(max-width: 860px)");
const setFold = () => (fold.open = !narrow.matches);
setFold();
narrow.addEventListener("change", setFold);
navList.addEventListener("click", (e) => {
	if (e.target.closest("a") && narrow.matches) fold.open = false;
});

// The section being read is marked in the contents.
const seen = new IntersectionObserver(
	(entries) => {
		for (const e of entries) {
			if (!e.isIntersecting) continue;
			for (const a of links.values()) a.removeAttribute("aria-current");
			links.get(e.target).setAttribute("aria-current", "true");
		}
	},
	{ rootMargin: "0px 0px -75% 0px" },
);
for (const h of links.keys()) seen.observe(h);

// The page was opened at an anchor before the anchors existed: go there now.
if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
