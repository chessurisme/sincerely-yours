// Vercel serverless function: /api/marker
//
//   POST (the PDF's bytes, Content-Type: application/pdf)
//     Hands the PDF to Datalab's hosted Marker (github.com/datalab-to/marker),
//     which reads it, scanned pages too (OCR), and writes it as Markdown, page
//     by page. Answers { check }: where to ask whether it's done.
//   GET ?check=<that address>
//     Asks Datalab whether it's done. Answers { done: false } while it works,
//     then { done: true, markdown, pages }.
//
// The app polls rather than waiting here, so no call runs long. The key
// (DATALAB_API_KEY) never leaves the server, and it's only ever sent to
// Datalab's own address. Only a PDF the person asked to read as text is sent
// (views/reader/pdf-text.js). Stores nothing, logs nothing.
import { ALLOWED_ORIGIN } from "./_origin.js";
import { checkQuota } from "./_per-caller.js";
import { fetchWithDeadline } from "../src/services/request.js";

const API = "https://www.datalab.to/api/v1/convert";
const DATALAB_HOSTS = ["www.datalab.to", "datalab.to", "api.datalab.to"];

// Vercel stops request bodies at 4.5 MB.
export const MAX_BYTES = 4 * 1024 * 1024;
const PER_MINUTE = 6; // new PDFs; checks aren't counted
const TIMEOUT_MS = 25000;

const sent = []; // when the last minute's PDFs were sent, per instance

function key() {
	return (process.env.DATALAB_API_KEY || "").trim();
}

async function readPdf(req) {
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > MAX_BYTES) return { tooBig: true };
		chunks.push(chunk);
	}
	const bytes = Buffer.concat(chunks);
	// A PDF starts "%PDF-"; nothing else is passed on.
	return bytes.subarray(0, 5).toString("latin1") === "%PDF-" ? { bytes } : null;
}

async function call(url, init = {}) {
	return fetchWithDeadline(url, init, TIMEOUT_MS);
}

/** An address on Datalab's own server (the key may go there), or null. */
function datalabURL(raw) {
	try {
		const u = new URL(raw);
		return u.protocol === "https:" && DATALAB_HOSTS.includes(u.hostname) && u.pathname.startsWith("/api/v1/") ? u : null;
	} catch (_) {
		return null;
	}
}

async function submit(req, res) {
	const pdf = await readPdf(req).catch(() => null);
	if (!pdf) return res.status(400).json({ error: "not_a_pdf" });
	if (pdf.tooBig) return res.status(413).json({ error: "too_big", max: MAX_BYTES });
	const now = Date.now();
	while (sent.length && sent[0] < now - 60000) sent.shift();
	if (sent.length >= PER_MINUTE) return res.status(429).json({ error: "slow_down", retryAfter: 60 });
	sent.push(now);
	const form = new FormData();
	form.append("file", new Blob([pdf.bytes], { type: "application/pdf" }), "document.pdf");
	form.append("output_format", "markdown");
	form.append("mode", "balanced");
	// Each page's Markdown ends with a numbered line, so the app can show it page by page.
	form.append("paginate", "true");
	// The words only: the app shows the pages themselves already.
	form.append("disable_image_extraction", "true");
	const d = await call(API, { method: "POST", headers: { "X-Api-Key": key() }, body: form });
	if (d.status === 429) return res.status(429).json({ error: "slow_down", retryAfter: Number(d.headers.get("retry-after")) || 60 });
	if (d.status === 401 || d.status === 403) return res.status(503).json({ error: "not_configured" });
	const out = await d.json().catch(() => ({}));
	const check = out.request_check_url ? datalabURL(out.request_check_url) : out.request_id ? datalabURL(`${API}/${encodeURIComponent(out.request_id)}`) : null;
	if (!d.ok || out.success === false || !check) return res.status(502).json({ error: "upstream", status: d.status });
	return res.status(200).json({ check: check.href });
}

async function check(req, res) {
	const url = datalabURL(new URL(req.url, "http://x").searchParams.get("check") || "");
	if (!url) return res.status(400).json({ error: "bad_check" });
	const d = await call(url, { headers: { "X-Api-Key": key() } });
	if (d.status === 429) return res.status(429).json({ error: "slow_down", retryAfter: Number(d.headers.get("retry-after")) || 10 });
	if (!d.ok) return res.status(502).json({ error: "upstream", status: d.status });
	const out = await d.json().catch(() => ({}));
	if (out.status && out.status !== "complete") return res.status(200).json({ done: false });
	if (out.success === false) return res.status(502).json({ error: "failed" });
	let markdown = typeof out.markdown === "string" ? out.markdown : "";
	// Some answers leave the document at a download address instead of inline.
	if (!markdown && typeof out.result_url === "string" && /^https:\/\//.test(out.result_url)) {
		const r = await call(out.result_url, datalabURL(out.result_url) ? { headers: { "X-Api-Key": key() } } : {});
		const body = r.ok ? await r.text() : "";
		try {
			const j = JSON.parse(body);
			markdown = typeof j.markdown === "string" ? j.markdown : "";
		} catch (_) {
			markdown = body;
		}
	}
	if (!markdown.trim()) return res.status(502).json({ error: "empty" });
	return res.status(200).json({ done: true, markdown, pages: Number(out.page_count) || 0 });
}

export default async function handler(req, res) {
	res.setHeader("Cache-Control", "no-store");
	if (!ALLOWED_ORIGIN.includes(req.headers.origin) && req.method !== "GET") return res.status(403).json({ error: "forbidden" });
	if (req.method === "GET") {
		let origin;
		try { origin = new URL(req.headers.referer).origin; } catch (_) { origin = ""; }
		if (!ALLOWED_ORIGIN.includes(origin)) return res.status(403).json({ error: "forbidden" });
	}
	if (!key()) return res.status(503).json({ error: "not_configured" });
	try {
		if (req.method === "POST") {
			if (!(await checkQuota("marker", req, res, 100))) return;
			return await submit(req, res);
		}
		if (req.method === "GET") return await check(req, res);
		return res.status(405).json({ error: "method_not_allowed" });
	} catch (_) {
		return res.status(502).json({ error: "unreachable" });
	}
}
