// Vercel serverless function: POST /share-target (rewritten here by vercel.json)
//
// Another app shared something into the app. The service worker (src/sw.js)
// normally catches this POST and stores what came in on the device. When it
// isn't running the page yet (the first open, just after an update, the
// browser's storage cleared), the POST reaches the server instead, and used to
// answer 404. This answers with a small page that does what the service worker
// would: puts the files and text in IndexedDB as "sharedDraft", then opens the
// app at /?shared=1, which saves it as a card. Stores nothing, logs nothing.
import { DB_NAME } from "../src/config/constants.js";

// Vercel stops request bodies at 4.5 MB; anything past this can't come through here.
const MAX_BYTES = 4 * 1024 * 1024;

async function readForm(req) {
	const type = req.headers["content-type"] || "";
	if (!/multipart\/form-data|application\/x-www-form-urlencoded/i.test(type)) return null;
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > MAX_BYTES) return { tooBig: true };
		chunks.push(chunk);
	}
	return new Response(Buffer.concat(chunks), { headers: { "Content-Type": type } }).formData();
}

// JSON that's safe inside a <script> element.
const scriptJSON = (v) => JSON.stringify(v).replace(/[<\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

function page(share) {
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Sincerely Yours</title>
<style>html,body{margin:0;height:100%;background:#f3f7f6}@media (prefers-color-scheme:dark){html,body{background:#151a19}}</style>
</head><body>
<script type="application/json" id="share">${scriptJSON({ ...share, database: DB_NAME })}</script>
<script src="/share-target.js" defer></script>

</body></html>`;
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	if (req.method !== "POST") {
		res.statusCode = 303;
		res.setHeader("Location", "/");
		return res.end();
	}
	let form = null;
	try {
		form = await readForm(req);
	} catch (_) {}
	const share = { title: "", text: "", files: [], card: null, tooBig: !!(form && form.tooBig) };
	if (form && !form.tooBig) {
		const field = (k) => (typeof form.get(k) === "string" ? form.get(k).trim() : "");
		share.title = field("title");
		share.text = field("text");
		const link = field("url");
		// Many apps put the link in both "text" and "url"; keep it once.
		if (link && !share.text.includes(link)) share.text = [share.text, link].filter(Boolean).join("\n\n");
		// The Instagram extension says what kind of post it sent (carousel, video, picture).
		try {
			share.card = JSON.parse(field("card") || "null");
		} catch (_) {}
		for (const f of form.getAll("files")) {
			if (typeof f !== "object" || !f || !(f.size > 0)) continue;
			share.files.push({ name: f.name || "Shared file", type: f.type || "", data: Buffer.from(await f.arrayBuffer()).toString("base64") });
		}
	}
	res.statusCode = 200;
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	return res.end(page(share));
}
