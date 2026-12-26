import { report } from "../models/problems.js";

// The deadline remains attached to the response stream after headers arrive.
// Clearing a timer at fetch() resolution leaves a stalled body unbounded.
export function deadlineSignal(ms, signal) {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(new DOMException("The request timed out", "TimeoutError")), ms);
	timeout.unref?.();
	const abort = () => { clearTimeout(timeout); controller.abort(signal.reason); };
	if (signal?.aborted) abort();
	else signal?.addEventListener("abort", abort, { once: true, signal: controller.signal });
	controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
	return controller.signal;
}

/** Whether a failed request is worth asking again: too slow, or a server that is busy for now. */
export function isBusy(error) {
	return !!error && (error.name === "TimeoutError" || error.busy === true || [408, 429, 500, 502, 503, 504].includes(error.code));
}

/**
 * Runs `ask` again while the server is busy (1, 2, 4, then 8 seconds apart, and a
 * little more by chance so several don't come back at once). Anything else
 * fails straight away. Only for requests that change nothing.
 */
export async function patiently(ask, { tries = 5, wait = 1000 } = {}) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await ask();
		} catch (error) {
			if (!isBusy(error) || attempt >= tries) throw error;
			report("A server was too busy or slow, so the app is asking again", error, { level: "info", part: "Internet", next: "Nothing to do. The app keeps trying." });
			await new Promise((done) => setTimeout(done, wait * 2 ** (attempt - 1) * (1 + Math.random() / 4)));
		}
	}
}

/**
 * A response's bytes, as long as they keep coming: it stops after `ms` with
 * nothing new, however long the whole takes. A big file on slow internet is
 * slow, not stuck.
 */
export async function readWhileComing(ask, ms = 30000) {
	const stop = new AbortController();
	let timer = 0;
	const alive = () => {
		clearTimeout(timer);
		timer = setTimeout(() => stop.abort(new DOMException("The download stopped coming", "TimeoutError")), ms);
	};
	alive();
	try {
		const res = await ask(stop.signal);
		const type = res.headers.get("content-type") || "";
		if (!res.body) return new Blob([await res.arrayBuffer()], { type });
		const parts = [];
		const reader = res.body.getReader();
		for (;;) {
			alive();
			let step;
			try {
				step = await reader.read();
			} catch (error) {
				// The line dropped partway: asked again, like a busy server.
				if (error.name !== "TimeoutError") error.busy = true;
				throw error;
			}
			if (step.done) return new Blob(parts, { type });
			parts.push(step.value);
		}
	} finally {
		clearTimeout(timer);
	}
}

export function fetchWithDeadline(url, init = {}, ms = 30000) {
	return fetch(url, { ...init, signal: deadlineSignal(ms, init.signal) });
}
