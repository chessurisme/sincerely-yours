// Where 24-hour share links are kept: Upstash Redis, with the connection
// Vercel's Upstash integration puts in the project's settings. Preview builds
// share the live Redis, so each environment keeps its own keys.
import { Redis } from "@upstash/redis";

const PREFIX = `sy:${(process.env.VERCEL_ENV || "local").trim()}:`;

export const shareKey = (id) => `${PREFIX}share:${id}`;
export const ownerKey = (owner) => `${PREFIX}owner:${owner}`;

let client;

/** The Redis connection, or null when this server has no Redis set up. */
export function redis() {
	const url = process.env.KV_REST_API_URL;
	const token = process.env.KV_REST_API_TOKEN;
	if (!url || !token) return null;
	if (!client) client = new Redis({ url, token });
	return client;
}
