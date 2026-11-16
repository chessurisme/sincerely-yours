// Pending durable work, shared by saves and the service-worker update guard.
const pending = new Set();
const failures = new WeakSet();
export const isWriteFailure = (error) => !!error && typeof error === "object" && failures.has(error);

export function trackWrite(promise) {
	pending.add(promise);
	promise.then(() => pending.delete(promise), (error) => { pending.delete(promise); if (error && typeof error === "object") failures.add(error); });
	return promise;
}

export const hasPendingWrites = () => pending.size > 0;

export async function flushWrites() {
	while (pending.size) await Promise.all([...pending]);
}
