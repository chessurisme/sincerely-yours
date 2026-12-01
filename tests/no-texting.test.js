// TCPA (the US Telephone Consumer Protection Act): no text message goes out
// without a saved yes from the person. The app sends none today; a call
// button (tel:) is the person's own tap. This test fails if a texting service
// or a send-a-text call appears, so the saved yes is built first (agent.md,
// "Laws the app follows").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const SENDERS = /\b(twilio|vonage|nexmo|messagebird|plivo|sinch|telnyx|textmagic|clicksend|bandwidth\.com|msg91|textbelt)\b|PhoneNumber\s*:|\/Messages\.json|sendSms|send_sms|smsSend/i;

async function files(root) {
	const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
	return (await Promise.all(entries.map((e) => (e.isDirectory() ? files(path.join(root, e.name)) : /\.(m?js|json|html)$/.test(e.name) ? [path.join(root, e.name)] : [])))).flat();
}

test("TCPA: nothing in the app sends text messages", async () => {
	const all = [...(await files("src")), ...(await files("api")), ...(await files("extension")), "package.json"];
	const found = [];
	for (const file of all) {
		const text = await readFile(file, "utf8");
		const m = text.match(SENDERS);
		if (m) found.push(`${file}: ${m[0]}`);
	}
	assert.deepEqual(found, [], "Texting needs a saved yes first (agent.md, Laws the app follows)");
});
