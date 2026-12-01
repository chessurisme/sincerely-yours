// A downloaded volume read in a worker (services/volume-read-worker.js): on
// the page, parsing a volume of pictures froze it for a second or more. Where
// a worker can't start (or in tests) it is read on the page, as before.
import { readVolumeText } from "./volume-read-core.js";

// Closed after this long with nothing to read: most syncs fetch no volume at all.
const IDLE_MS = 30 * 1000;
let worker = null;
let broken = false;
let idle = 0;
let nextId = 0;
const waiting = new Map();

function stop() {
	clearTimeout(idle);
	worker?.terminate();
	worker = null;
}

function start() {
	worker = new Worker(new URL("./volume-read-worker.js", import.meta.url), { type: "module", name: "volume-read" });
	worker.onmessage = ({ data }) => {
		const job = waiting.get(data.id);
		if (!job) return;
		waiting.delete(data.id);
		if (data.error) job.reject(new Error(data.error));
		else job.resolve(data.result);
		if (!waiting.size) idle = setTimeout(stop, IDLE_MS);
	};
	// A worker that can't start: what was waiting, and every volume after, is read on the page.
	worker.onerror = (e) => {
		e.preventDefault?.();
		broken = true;
		const jobs = [...waiting.values()];
		waiting.clear();
		stop();
		for (const job of jobs) readVolumeText(job.text, job.options).then(job.resolve, job.reject);
	};
}

/** See services/volume-read-core.js: readVolumeText. */
export function readVolume(text, options = {}) {
	if (broken || typeof Worker !== "function") return readVolumeText(text, options);
	clearTimeout(idle);
	if (!worker) start();
	const id = ++nextId;
	return new Promise((resolve, reject) => {
		waiting.set(id, { text, options, resolve, reject });
		worker.postMessage({ id, text, sum: !!options.sum });
	});
}
