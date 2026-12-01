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

export function fetchWithDeadline(url, init = {}, ms = 30000) {
	return fetch(url, { ...init, signal: deadlineSignal(ms, init.signal) });
}
