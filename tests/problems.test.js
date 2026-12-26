// Problems in plain words, and nothing private in what people copy.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { explain, placesOf, problemKind, safeText, technicalLine } from "../src/models/problem-words.js";
import { clearProblems, noted, problems, problemText, report } from "../src/models/problems.js";

const quiet = (fn) => {
	const kept = { error: console.error, warn: console.warn, info: console.info };
	const said = [];
	for (const k of Object.keys(kept)) console[k] = (...a) => said.push([k, a.join(" ")]);
	try {
		fn();
	} finally {
		Object.assign(console, kept);
	}
	return said;
};
const drive = (code, reason = "") => Object.assign(new Error(`Google returned ${code}. Please try again.`), { code, reason });

beforeEach(() => clearProblems());

test("each kind of error gets its own reason", () => {
	const kinds = [
		[new Error("needs_sign_in"), "sign_in"],
		[new Error("locked_backup"), "locked"],
		[new TypeError("Failed to fetch"), "offline"],
		[new TypeError("Failed to fetch dynamically imported module: https://x.app/build/a.js"), "app_part"],
		[new TypeError("Cannot read properties of undefined (reading 'id')"), "bug"],
		[drive(403, "storageQuotaExceeded"), "drive_full"],
		[drive(403, "insufficientPermissions"), "drive_permission"],
		[drive(403, "rateLimitExceeded"), "drive_busy"],
		[drive(404), "drive_missing"],
		[drive(412), "drive_changed"],
		[drive(503), "google_server"],
		[Object.assign(new Error("Said no"), { status: 502 }), "server"],
		[Object.assign(new Error("The AI server said no"), { status: 429 }), "busy"],
		[new Error("Volume 3 of the backup is missing"), "volume"],
		[new DOMException("full", "QuotaExceededError"), "device_full"],
		[new DOMException("x", "NotFoundError"), "storage"],
		[new DOMException("late", "TimeoutError"), "timeout"],
		[new Error("This backup is damaged or uses an unsupported version"), "said"],
		[null, "unknown"],
	];
	for (const [error, kind] of kinds) assert.equal(problemKind(error), kind, String(error));
	for (const [error] of kinds) {
		const { why, next } = explain(error);
		assert.ok(why.length > 20 && next.length > 10, String(error));
	}
});

test("a short code says what caused it, when that is known", () => {
	assert.equal(problemKind(Object.assign(new Error("needs_sign_in", { cause: new TypeError("Failed to fetch") }))), "offline");
	assert.equal(problemKind(new Error("needs_sign_in", { cause: new Error("needs_sign_in") })), "sign_in");
});

test("nothing private is left in the technical line", () => {
	let parse;
	try {
		JSON.parse('my secret day');
	} catch (e) {
		parse = e;
	}
	assert.doesNotMatch(technicalLine(parse), /secret/);
	const e = new Error('Bearer ya29.abc kyle@example.com https://www.googleapis.com/drive/v3/files/1AbC?key=zzz <paragraph("Dear diary")> 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f');
	const line = technicalLine(new Error("Outer thing failed", { cause: e }));
	assert.doesNotMatch(line, /ya29|kyle|1AbC|zzz|diary|1a2b3c4d/);
	assert.match(line, /googleapis\.com/);
	assert.match(line, /caused by/);
	assert.match(safeText("Cannot read properties of null (reading 'body')"), /'body'/);
});

test("the places are the app's files, without the message", () => {
	const error = Object.assign(new Error("Dear diary"), { stack: "Error: Dear diary\n    at save (https://sy.app/build/main-AbC1.js:10:20)\nrun@https://sy.app/src/models/db.js:3:4" });
	assert.deepEqual(placesOf(error), ["build/main-AbC1.js:10:20", "src/models/db.js:3:4"]);
});

test("a problem is printed once, counted, and kept", () => {
	const said = quiet(() => {
		report("A card could not be saved", new Error("needs_sign_in"), { part: "Saving" });
		report("A card could not be saved", new Error("needs_sign_in"), { part: "Saving" });
	});
	assert.equal(said.length, 1);
	assert.equal(said[0][0], "error");
	assert.match(said[0][1], /What went wrong: A card could not be saved\nLikely reason: .+\nWhat to do: .+\nTechnical: Error: needs_sign_in/);
	assert.equal(problems().length, 1);
	assert.equal(problems()[0].times, 2);
	assert.match(problemText(problems()[0]), /What to do/);
});

test("offline is never called an error, and a catch carries on with its fallback", () => {
	const said = quiet(() => {
		report("A sync did not finish", new TypeError("Failed to fetch"));
		assert.deepEqual(noted("The list could not be read", { part: "App" }, [])(new Error("x")), []);
	});
	assert.deepEqual(said.map(([k]) => k), ["warn", "warn"]);
});
