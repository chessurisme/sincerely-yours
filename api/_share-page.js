// The public page of a 24-hour link, GET /s/:id. It is not a function of its
// own (Vercel's Hobby plan allows 12): api/share.js hands it every GET, and
// vercel.json sends /s/… there.
//
// One card's face (api/_share-face.js), a
// countdown, and a button that opens the original. Also serves the picture
// (/s/:id/image, for the page and for link previews) and the few lines of
// script that tick the countdown (/s/:id/countdown.js): the site's security
// header only lets scripts come from this origin, so none can sit in the page.
// Nothing here is cached, so a stopped or ended link closes at once.
// Everything from a card is escaped: it came from the open web.
import { isArticleKind, validId } from "./_share-face.js";
import { renderText } from "./_share-text.js";
import { redis, shareKey } from "./_share-store.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const KIND_LABEL = { article: "Article", wikipedia: "Wikipedia", image: "Image", gallery: "Images", video: "Video", audio: "Audio", pdf: "PDF", note: "Note", link: "Link", youtube: "Video", music: "Music", product: "Product", book: "Book" };
const kindLabel = (k) => KIND_LABEL[k] || (k ? k.charAt(0).toUpperCase() + k.slice(1) : "Card");

const SCRIPT = `(function () {
	var el = document.getElementById("left");
	if (!el) return;
	var end = Number(el.getAttribute("data-end"));
	function pad(n) { return n < 10 ? "0" + n : "" + n; }
	function tick() {
		var s = Math.max(0, Math.floor((end - Date.now()) / 1000));
		if (!s) { location.reload(); return; }
		el.textContent = Math.floor(s / 3600) + "h " + pad(Math.floor((s % 3600) / 60)) + "m " + pad(s % 60) + "s";
	}
	tick();
	setInterval(tick, 1000);
})();
`;

const CSS = `
:root{color-scheme:light dark;--bg:#f3f7f6;--face:#fbfdfc;--ink:#17211f;--gray:#5f6d69;--line:#d9e3e1;--sand:#e2ecea;--teal:#0e5e63;--fill:#0e5e63}
@media (prefers-color-scheme:dark){:root{--bg:#0d1413;--face:#141e1d;--ink:#e2ebe9;--gray:#8c9c98;--line:#243231;--sand:#1b2928;--teal:#4cc1b6;--fill:#16807a}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font:16px/1.5 "Work Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{width:100%;max-width:520px}.wrap--wide{max-width:720px}
main{width:100%;background:var(--face);border:1px solid var(--line);border-radius:10px;overflow:hidden}
.pic{display:block;width:100%;max-height:60vh;object-fit:contain;background:var(--sand)}
.body{padding:28px 24px 24px;text-align:center}
.chip{display:inline-block;padding:2px 12px;border-radius:50px;background:var(--sand);color:var(--gray);font-size:13px}
h1{margin:14px 0 6px;font:400 28px/1.25 "Libre Baskerville",Baskerville,"Iowan Old Style",Georgia,serif;overflow-wrap:anywhere}
.from,.hook{margin:0;color:var(--gray)}
.hook{margin-top:8px;font-size:15px}
.btn{display:inline-block;margin-top:22px;padding:11px 26px;border-radius:50px;background:var(--fill);color:#fff;font-size:14px;letter-spacing:.04em;text-decoration:none;text-transform:uppercase}
.btn:focus-visible{outline:2px solid var(--teal);outline-offset:3px}
.why{margin:12px 0 0;color:var(--gray);font-size:14px}
.text{margin:22px 0 0;text-align:left;font-size:17px;line-height:1.7;overflow-wrap:anywhere}
.text>:first-child{margin-top:0}.text>:last-child{margin-bottom:0}
.text h1,.text h2,.text h3,.text h4{margin:1.4em 0 .5em;font:400 1.35em/1.3 "Libre Baskerville",Baskerville,"Iowan Old Style",Georgia,serif}
.text p,.text ul,.text ol,.text pre,.text table{margin:0 0 1em}
.text ul,.text ol{padding-left:1.4em}
.text blockquote{margin:0 0 1em;padding:2px 0 2px 16px;border-left:3px solid var(--line);color:var(--gray)}
.text code{padding:1px 5px;border-radius:5px;background:var(--sand);font:.88em ui-monospace,Menlo,Consolas,monospace}
.text pre{padding:12px 14px;border-radius:8px;background:var(--sand);overflow-x:auto}.text pre code{padding:0;background:none}
.text a{color:var(--teal)}.text hr{border:0;border-top:1px solid var(--line);margin:1.4em 0}
.text table{border-collapse:collapse;display:block;overflow-x:auto}.text th,.text td{padding:6px 10px;border:1px solid var(--line)}
.left{margin:26px 0 0;padding-top:16px;border-top:1px solid var(--line);color:var(--gray);font-size:14px}
.left b{font-weight:500;color:var(--ink);font-variant-numeric:tabular-nums}
.gone{padding:48px 24px;text-align:center}
.gone h1{margin-top:0}
footer{margin-top:18px;text-align:center;font-size:13px;color:var(--gray)}
`;

function shell(title, inner, { head = "", script = "", wide = false } = {}) {
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>${head}<style>${CSS}</style></head><body><div class="wrap${wide ? " wrap--wide" : ""}">${inner}<footer>Sincerely Yours</footer></div>${script}</body></html>`;
}

function gone(res, status, title, line) {
	res.status(status).setHeader("Content-Type", "text/html; charset=utf-8");
	return res.send(shell(title, `<main><div class="gone"><h1>${esc(title)}</h1><p class="from">${esc(line)}</p></div></main>`));
}

function secondsLeft(expiresAt) {
	return Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
}

function clock(s) {
	const p = (n) => String(n).padStart(2, "0");
	return `${Math.floor(s / 3600)}h ${p(Math.floor((s % 3600) / 60))}m ${p(s % 60)}s`;
}

export async function sharePage(req, res) {
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("X-Robots-Tag", "noindex, nofollow");
	if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).end();
	const id = String((req.query || {}).id || "");
	const part = String((req.query || {}).part || "");

	if (part === "js") {
		res.setHeader("Content-Type", "application/javascript; charset=utf-8");
		return res.status(200).send(SCRIPT);
	}
	if (!validId(id)) return gone(res, 404, "We can't find this card.", "Check that the whole link was copied.");
	const db = redis();
	if (!db) return gone(res, 503, "This card can't be shown right now.", "Please try again in a little while.");

	let record;
	try {
		record = await db.get(shareKey(id));
	} catch (_) {
		return gone(res, 502, "This card can't be shown right now.", "Please try again in a little while.");
	}
	if (!record || !record.face || record.expiresAt <= Date.now()) {
		return gone(res, 404, "This card has gone private.", "The person who shared it chose a 24-hour link. It's no longer open.");
	}
	const f = record.face;

	if (part === "image") {
		const m = /^data:(image\/(?:webp|jpeg|png));base64,(.+)$/.exec(f.image || "");
		if (!m) return res.status(404).end();
		res.setHeader("Content-Type", m[1]);
		res.setHeader("Cache-Control", "private, max-age=60");
		return res.status(200).send(Buffer.from(m[2], "base64"));
	}

	const host = `https://${req.headers.host || ""}`;
	const from = f.from || "Sincerely Yours";
	const left = secondsLeft(record.expiresAt);
	const article = isArticleKind(f.kind);
	const label = f.label || kindLabel(f.kind);
	const title = f.title || (f.source ? `From ${f.source}` : label);
	const picture = f.image ? `/s/${id}/image` : f.imageUrl;
	const description = `Shared from ${from}. Open for 24 hours.`;
	const head = [
		`<meta property="og:title" content="${esc(title)}">`,
		`<meta property="og:description" content="${esc(description)}">`,
		picture ? `<meta property="og:image" content="${esc(f.image ? `${host}${picture}` : picture)}"><meta name="twitter:card" content="summary_large_image">` : "",
	].join("");

	const button = f.url ? `<a class="btn" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${article ? "Read at the source" : "Open link"}</a>` : "";
	const why = f.url && article ? `<p class="why">We don't copy articles. Read it where the author published it.</p>` : "";
	const inner = `<main>${picture ? `<img class="pic" src="${esc(picture)}" alt="" referrerpolicy="no-referrer">` : ""}<div class="body"><span class="chip">${esc(label)}</span><h1>${esc(title)}</h1><p class="from">Shared from ${esc(from)}</p>${f.hook ? `<p class="hook">${esc(f.hook)}</p>` : ""}${f.text ? `<div class="text">${renderText(f.text)}</div>` : ""}${button}${why}<p class="left">This card goes private in <b id="left" data-end="${record.expiresAt}">${clock(left)}</b></p></div></main>`;
	res.status(200).setHeader("Content-Type", "text/html; charset=utf-8");
	return res.send(shell(title, inner, { head, wide: !!f.text, script: `<script src="/s/${id}/countdown.js" defer></script>` }));
}
