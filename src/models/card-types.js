// The kinds of card, with a name and a Lucide icon (https://lucide.dev, ISC
// license) for each. The icon marks the card type wherever a card shows up:
// its type tag, wikilink capsules and the [[ picker. Link cards keep their
// type in the note (CARD_TYPES); a note written in the app is a "note", a
// "checklist" when it's mostly a to-do list, a "palette" when it's only
// colors, a "quote" when it's a quotation ("…" — someone), only pictures an
// "image" (one) or a "gallery" (several), and one recording an "audio"
// (NOTE_TYPES, read from what's in it).

import { normalizeTasks } from "../utils/tasks.js";

export const CARD_TYPES = ["ai-chat","article","image","video","ted","pdf","reddit","substack-note","instagram-post","facebook-post","mastodon-post","bluesky-post","x-post","threads-post","linkedin-post","tiktok-post","tumblr-post","product","music","album","playlist","font","carousel","recipe","book","movies","repo","webpage","event","place","listing","podcast","tv","app","game","course","job","paper","design","hn","stack"];
export const NOTE_TYPES = ["note", "quote", "checklist", "gallery", "audio", "palette", "canvas", "code", "contact", "table", "countdown"];

export const TYPE_LABEL = {
	"ai-chat": "AI chat",
	article: "Article",
	wikipedia: "Wikipedia",
	image: "Image",
	video: "Video",
	ted: "TED",
	pdf: "Document",
	reddit: "Reddit",
	"substack-note": "Substack Note",
	"instagram-post": "Instagram Post",
	"facebook-post": "Facebook Post",
	"mastodon-post": "Mastodon Post",
	"bluesky-post": "Bluesky Post",
	"x-post": "X Post",
	"threads-post": "Threads Post",
	"linkedin-post": "LinkedIn Post",
	"tiktok-post": "TikTok Post",
	"tumblr-post": "Tumblr Post",
	product: "Product",
	music: "Music",
	album: "Album",
	playlist: "Playlist",
	font: "Font",
	carousel: "Carousel",
	recipe: "Recipe",
	book: "Book",
	movies: "Movie",
	repo: "Repository",
	webpage: "Webpage",
	event: "Event",
	place: "Place",
	listing: "Real Estate",
	podcast: "Podcast",
	tv: "TV Show",
	app: "App",
	game: "Game",
	course: "Course",
	job: "Job Post",
	paper: "Research Paper",
	design: "Design",
	hn: "Hacker News",
	stack: "Stack Exchange",
	code: "Code",
	contact: "Contact",
	table: "Table",
	countdown: "Countdown",
	note: "Note",
	quote: "Quote",
	checklist: "Checklist",
	gallery: "Gallery",
	audio: "Audio",
	palette: "Palette",
	canvas: "Canvas",
};

// Other words the search's "type:" takes for a type ("type:document" finds PDFs).
const TYPE_ALIASES = { wiki: "wikipedia", encyclopedia: "wikipedia", document: "pdf", doc: "pdf", movie: "movies", film: "movies", song: "music", repository: "repo", chat: "ai-chat", photo: "image", picture: "image", sound: "audio", recording: "audio", "ted-talk": "ted", tedtalk: "ted", talk: "ted", substack: "substack-note", "substack-notes": "substack-note", snote: "substack-note", quotes: "quote", quotation: "quote", quotations: "quote", board: "canvas", whiteboard: "canvas", drawing: "canvas", diagram: "canvas",
	// A social post: by its site's name too ("type:instagram", "type:twitter").
	instagram: "instagram-post", ig: "instagram-post", facebook: "facebook-post", fb: "facebook-post", mastodon: "mastodon-post", toot: "mastodon-post", bluesky: "bluesky-post", bsky: "bluesky-post", x: "x-post", twitter: "x-post", tweet: "x-post", "twitter-post": "x-post", threads: "threads-post", linkedin: "linkedin-post", tiktok: "tiktok-post", tumblr: "tumblr-post",
	// The newer kinds, by the words people use for them.
	house: "listing", home: "listing", property: "listing", rent: "listing", "real-estate": "listing", realestate: "listing", series: "tv", show: "tv", "tv-show": "tv", episode: "podcast", application: "app", videogame: "game", class: "course", lesson: "course", career: "job", work: "job", research: "paper", study: "paper", arxiv: "paper", figma: "design", dribbble: "design", behance: "design", hackernews: "hn", "hacker-news": "hn", stackoverflow: "stack", "stack-overflow": "stack", question: "stack", snippet: "code", person: "contact", people: "contact", date: "countdown", countdowns: "countdown", concert: "event", restaurant: "place", map: "place" };

/** The type a word names ("document" → "pdf"), or "" when it names none. */
export function typeNamed(word) {
	const w = (word || "").toLowerCase();
	const named = (x) => TYPE_ALIASES[x] || (TYPE_LABEL[x] ? x : "");
	return named(w) || (w.endsWith("s") ? named(w.slice(0, -1)) : ""); // "type:articles" too
}

// Inner SVG of each icon (24x24, stroke-based).
const PATHS = {
	"event": "<path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/>", // calendar
	"place": "<path d=\"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0\"/><circle cx=\"12\" cy=\"10\" r=\"3\"/>", // map-pin
	"listing": "<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"/><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/>", // house
	"podcast": "<path d=\"M12 19v3\"/><path d=\"M19 10v2a7 7 0 0 1-14 0v-2\"/><rect x=\"9\" y=\"2\" width=\"6\" height=\"13\" rx=\"3\"/>", // mic
	"tv": "<path d=\"m17 2-5 5-5-5\"/><rect width=\"20\" height=\"15\" x=\"2\" y=\"7\" rx=\"2\"/>", // tv
	"ted": "<path d=\"m17 2-5 5-5-5\"/><rect width=\"20\" height=\"15\" x=\"2\" y=\"7\" rx=\"2\"/>", // tv
	"app": "<rect width=\"14\" height=\"20\" x=\"5\" y=\"2\" rx=\"2\" ry=\"2\"/><path d=\"M12 18h.01\"/>", // smartphone
	"game": "<line x1=\"6\" x2=\"10\" y1=\"12\" y2=\"12\"/><line x1=\"8\" x2=\"8\" y1=\"10\" y2=\"14\"/><line x1=\"15\" x2=\"15.01\" y1=\"13\" y2=\"13\"/><line x1=\"18\" x2=\"18.01\" y1=\"11\" y2=\"11\"/><rect width=\"20\" height=\"12\" x=\"2\" y=\"6\" rx=\"2\"/>", // gamepad
	"course": "<path d=\"M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z\"/><path d=\"M22 10v6\"/><path d=\"M6 12.5V16a6 3 0 0 0 12 0v-3.5\"/>", // graduation-cap
	"job": "<path d=\"M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16\"/><rect width=\"20\" height=\"14\" x=\"2\" y=\"6\" rx=\"2\"/>", // briefcase
	"paper": "<path d=\"M12 7v14\"/><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"/>", // book-open
	"design": "<path d=\"M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z\"/><path d=\"m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18\"/><path d=\"m2.3 2.3 7.286 7.286\"/><circle cx=\"11\" cy=\"11\" r=\"2\"/>", // pen-tool
	"hn": "<path d=\"M7.9 20A9 9 0 1 0 4 16.1L2 22Z\"/>", // message-circle
	"stack": "<path d=\"M7.9 20A9 9 0 1 0 4 16.1L2 22Z\"/><path d=\"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3\"/><path d=\"M12 17h.01\"/>", // message-circle-question
	"code": "<path d=\"m16 18 6-6-6-6\"/><path d=\"m8 6-6 6 6 6\"/>", // code
	"contact": "<circle cx=\"12\" cy=\"8\" r=\"5\"/><path d=\"M20 21a8 8 0 0 0-16 0\"/>", // user-round
	"table": "<path d=\"M12 3v18\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M3 9h18\"/><path d=\"M3 15h18\"/>", // table
	"countdown": "<path d=\"M5 22h14\"/><path d=\"M5 2h14\"/><path d=\"M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22\"/><path d=\"M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2\"/>", // hourglass
	"ai-chat": "<path d=\"M12 8V4H8\"/><rect width=\"16\" height=\"12\" x=\"4\" y=\"8\" rx=\"2\"/><path d=\"M2 14h2\"/><path d=\"M20 14h2\"/><path d=\"M15 13v2\"/><path d=\"M9 13v2\"/>", // bot
	"article": "<path d=\"M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2\"/><path d=\"M18 14h-8\"/><path d=\"M15 18h-5\"/><path d=\"M10 6h8v4h-8V6Z\"/>", // newspaper
	"wikipedia": "<path d=\"m16 6 4 14\"/><path d=\"M12 6v14\"/><path d=\"M8 8v12\"/><path d=\"M4 4v16\"/>", // library
	"image": "<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" ry=\"2\"/><circle cx=\"9\" cy=\"9\" r=\"2\"/><path d=\"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21\"/>", // image
	"video": "<path d=\"M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z\"/><path d=\"m6.2 5.3 3.1 3.9\"/><path d=\"m12.4 3.4 3.1 4\"/><path d=\"M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z\"/>", // clapperboard
	"pdf": "<path d=\"M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z\"/><path d=\"M14 2v4a2 2 0 0 0 2 2h4\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/>", // file-text
	"reddit": "<path d=\"M7.9 20A9 9 0 1 0 4 16.1L2 22Z\"/>", // message-circle
	"substack-note": "<path d=\"M13 21h8\"/><path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\"/>", // pen-line
	...Object.fromEntries(["instagram-post", "facebook-post", "mastodon-post", "bluesky-post", "x-post", "threads-post", "linkedin-post", "tiktok-post", "tumblr-post"].map((t) => [t, "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8\"/>"])), // at-sign
	"product": "<path d=\"M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z\"/><path d=\"M3 6h18\"/><path d=\"M16 10a4 4 0 0 1-8 0\"/>", // shopping-bag
	"music": "<path d=\"M9 18V5l12-2v13\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/>", // music
	"album": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M6 12c0-1.7.7-3.2 1.8-4.2\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"M18 12c0 1.7-.7 3.2-1.8 4.2\"/>", // disc-3
	"playlist": "<path d=\"M12 12H3\"/><path d=\"M16 6H3\"/><path d=\"M12 18H3\"/><path d=\"m16 12 5 3-5 3v-6Z\"/>", // list-video
	"font": "<polyline points=\"4 7 4 4 20 4 20 7\"/><line x1=\"9\" x2=\"15\" y1=\"20\" y2=\"20\"/><line x1=\"12\" x2=\"12\" y1=\"4\" y2=\"20\"/>", // type
	"carousel": "<path d=\"M2 3v18\"/><rect width=\"12\" height=\"18\" x=\"6\" y=\"3\" rx=\"2\"/><path d=\"M22 3v18\"/>", // gallery-horizontal
	"recipe": "<path d=\"M2 12h20\"/><path d=\"M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8\"/><path d=\"m4 8 16-4\"/><path d=\"m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8\"/>", // cooking-pot
	"book": "<path d=\"M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20\"/>", // book
	"movies": "<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M7 3v18\"/><path d=\"M3 7.5h4\"/><path d=\"M3 12h18\"/><path d=\"M3 16.5h4\"/><path d=\"M17 3v18\"/><path d=\"M17 7.5h4\"/><path d=\"M17 16.5h4\"/>", // film
	"repo": "<path d=\"M9 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v5\"/><circle cx=\"13\" cy=\"12\" r=\"2\"/><path d=\"M18 19c-2.8 0-5-2.2-5-5v8\"/><circle cx=\"20\" cy=\"19\" r=\"2\"/>", // folder-git-2
	"webpage": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20\"/><path d=\"M2 12h20\"/>", // globe
	"note": "<path d=\"M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z\"/><path d=\"M15 3v6h6\"/>", // sticky-note
	"quote": "<path d=\"M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z\"/><path d=\"M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z\"/>", // quote
	"checklist": "<path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/><path d=\"M13 6h8\"/><path d=\"M13 12h8\"/><path d=\"M13 18h8\"/>", // list-checks
	"palette": "<path d=\"M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\"/><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>", // palette
	"audio": "<path d=\"M2 10v3\"/><path d=\"M6 6v11\"/><path d=\"M10 3v18\"/><path d=\"M14 8v7\"/><path d=\"M18 5v13\"/><path d=\"M22 10v3\"/>", // audio-lines
	"canvas": "<circle cx=\"12\" cy=\"5\" r=\"1\"/><circle cx=\"19\" cy=\"5\" r=\"1\"/><circle cx=\"5\" cy=\"5\" r=\"1\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"19\" r=\"1\"/><circle cx=\"19\" cy=\"19\" r=\"1\"/><circle cx=\"5\" cy=\"19\" r=\"1\"/>", // grip
	"gallery": "<path d=\"M18 22H4a2 2 0 0 1-2-2V6\"/><path d=\"m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18\"/><circle cx=\"12\" cy=\"8\" r=\"2\"/><rect width=\"16\" height=\"16\" x=\"6\" y=\"2\" rx=\"2\"/>", // images
};

/** A type's icon as SVG markup; `cls` is its class. */
export function typeIcon(type, cls = "type-icon") {
	return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[type] || PATHS.webpage}</svg>`;
}

/** The card type a note is, or "" for a note that isn't a link card. */
export function noteType(n) {
	// A Wikipedia article is a kind of its own ("type:wikipedia"). It is still
	// kept as an article (models/note-schema.js), so an older copy of the app
	// and a backup made before this show it as one.
	if (n && n.article && n.article.kind === "wikipedia") return "wikipedia";
	return (n && n.article && n.article.type) || "";
}

const TASK_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\](?:\s|$)/;
// Lines that only space things out: blank, "<br />", or a lone "\".
const SPACER_LINE = /^(?:<br\s*\/?>|\\)$/i;

/**
 * What a note written in the app is from its text: "checklist" when at least
 * half its lines are to-dos ("- [ ] milk"), "note" for any other text (rich
 * or plain), "" when it has no text.
 */
export function textType(md) {
	let tasks = 0;
	let other = 0;
	// `[] eggs`, `☐ eggs`, ... count as to-dos too.
	for (const line of normalizeTasks(md || "").split(/\r?\n/)) {
		const t = line.trim();
		if (!t || SPACER_LINE.test(t)) continue;
		if (TASK_LINE.test(line)) tasks++;
		else other++;
	}
	if (tasks && tasks >= other) return "checklist";
	return tasks || other ? "note" : "";
}
