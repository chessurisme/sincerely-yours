// A stateful HTTP fake, rather than a stub of the synchronization algorithm.
// It enforces conditional writes and stores the actual multipart/gzip bytes.
export function fakeDrive() {
	const files = new Map(), requests = [];
	let next = 0, clock = Date.parse("2026-11-01T00:00:00.000Z");
	const meta = (file) => ({ id: file.id, name: file.name, size: file.blob.size, createdTime: file.createdTime, modifiedTime: file.modifiedTime });
	const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", ...headers } });
	const add = (name, blob, createdTime) => {
		const id = `file-${++next}`;
		const file = { id, name, blob, version: 1, createdTime: createdTime || new Date(clock++).toISOString(), modifiedTime: new Date(clock++).toISOString() };
		files.set(id, file); return file;
	};
	const fetch = async (raw, init = {}) => {
		const url = new URL(raw, "http://localhost"); const method = init.method || "GET";
		requests.push({ url: url.href, method, headers: init.headers });
		if (url.pathname === "/api/google-token") return json({ access_token: "synthetic", expires_in: 3600 });
		if (url.pathname === "/drive/v3/files") {
			const query = url.searchParams.get("q") || "";
			const exact = /name = '([^']+)'/.exec(query), contains = /name contains '([^']+)'/.exec(query);
			return json({ files: [...files.values()].filter((f) => exact ? f.name === exact[1] : contains ? f.name.includes(contains[1]) : true).map(meta) });
		}
		const id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1];
		if (id && method === "GET") {
			const file = files.get(id); if (!file) return json({ error: "missing" }, 404);
			if (url.searchParams.get("alt") === "media") return new Response(file.blob);
			// Like the real browser: the ETag header is hidden by CORS, only v2's body carries it.
			if (url.pathname.startsWith("/drive/v2/")) return json({ id: file.id, title: file.name, fileSize: String(file.blob.size), modifiedDate: file.modifiedTime, etag: `"v${file.version}"` });
			return json(meta(file));
		}
		if (id && method === "PATCH") {
			const file = files.get(id); if (!file) return json({}, 404);
			if (init.headers["If-Match"] && init.headers["If-Match"] !== `"v${file.version}"`) return json({}, 412);
			file.blob = new Blob([init.body]); file.version++; file.modifiedTime = new Date(clock++).toISOString(); return json(meta(file));
		}
		if (id && method === "PUT" && url.pathname.startsWith("/upload/drive/v2/")) {
			const file = files.get(id); if (!file) return json({}, 404);
			if (init.headers["If-Match"] !== `"v${file.version}"`) return json({}, 412);
			file.blob = new Blob([init.body]); file.version++; file.modifiedTime = new Date(clock++).toISOString();
			return json({ id: file.id, modifiedDate: file.modifiedTime });
		}
		if (id && method === "DELETE") {
			const file = files.get(id); if (!file) return json({}, 404);
			if (init.headers["If-Match"] && init.headers["If-Match"] !== `"v${file.version}"`) return json({}, 412);
			files.delete(id); return new Response(null, { status: 204 });
		}
		if (method === "POST" && url.searchParams.get("uploadType") === "multipart") {
			const boundary = /boundary=([^;]+)/.exec(init.headers["Content-Type"])[1];
			const buf = Buffer.from(await new Blob([init.body]).arrayBuffer());
			const first = buf.indexOf("\r\n\r\n") + 4, split = buf.indexOf(`\r\n--${boundary}`, first);
			const data = buf.indexOf("\r\n\r\n", split) + 4, end = buf.indexOf(`\r\n--${boundary}--`, data);
			const details = JSON.parse(buf.subarray(first, split).toString());
			return json(meta(add(details.name, new Blob([buf.subarray(data, end)]))));
		}
		if (method === "POST" && url.searchParams.get("uploadType") === "resumable") {
			const details = JSON.parse(init.body); const file = add(details.name, new Blob([]));
			return new Response(null, { status: 200, headers: { Location: `https://www.googleapis.com/session/${file.id}` } });
		}
		if (method === "PUT" && url.pathname.startsWith("/session/")) {
			const file = files.get(url.pathname.split("/").at(-1)); file.blob = init.body; return json(meta(file));
		}
		throw new Error(`Unexpected fake Drive request: ${method} ${url.pathname}`);
	};
	return { files, requests, fetch, add };
}
