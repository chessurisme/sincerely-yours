// Settings > Extensions (API): the keys and agents that may reach the cards
// from outside the app, and the page an agent's sign-in lands on.
//
// A key or an agent's grant is good only while it is on the list this
// account keeps in its own Drive ("sy-api-keys.json"): the server checks the
// list on every request (api/_api-drive.js), so taking one off here turns it
// off everywhere. The server writes when each was last used to a file of
// its own ("sy-api-seen.json"), never to the list.
//
// Loaded when the page is first opened (controllers/router.js), with its styles.
import { report } from "../../models/problems.js";
import "../../styles/pages/extensions.css";
import { KEYS_FILE, SEEN_FILE } from "../../models/api-ops.js";
import { state } from "../../models/state.js";
import { isLocked } from "../../services/backup-crypto.js";
import { hasRefreshToken, refreshToken } from "../../services/google/auth.js";
import * as drive from "../../services/google/drive.js";
import { showSheet, toast } from "../../views/components/sheet.js";
import { $ } from "../../views/dom.js";
import { go } from "../route.js";

const AGENT_KEY = "sy_agent_request";
const MCP_URL = `${location.origin}/mcp`;

function el(tag, cls, text) {
	const node = document.createElement(tag);
	if (cls) node.className = cls;
	if (text !== undefined) node.textContent = text;
	return node;
}

function icon(name) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("class", "icon icon--16");
	svg.setAttribute("aria-hidden", "true");
	const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
	use.setAttribute("href", `#i-${name}`);
	svg.appendChild(use);
	return svg;
}

function button(label, style, onClick) {
	const b = el("button", `btn btn--${style}`, label);
	b.type = "button";
	b.addEventListener("click", onClick);
	return b;
}

/** A value to copy: the text in a box, and a Copy button beside it. */
function copyField(label, value) {
	const wrap = el("div", "ext-copy");
	wrap.appendChild(el("span", "ext-copy__label", label));
	const row = el("div", "ext-copy__row");
	const code = el("code", "ext-copy__value", value);
	const b = el("button", "iconbtn ext-copy__btn");
	b.type = "button";
	b.setAttribute("aria-label", `Copy ${label}`);
	b.appendChild(icon("copy"));
	b.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(value);
			toast(`${label} copied`);
		} catch (e) {
			report("The text could not be copied", e, { level: "warn", part: "Copy" });
			toast("Couldn't copy. Select the text and copy it yourself.");
		}
	});
	row.append(code, b);
	wrap.appendChild(row);
	return wrap;
}

/* ---- the list on Drive ---------------------------------------------------------- */

async function readFile(name, fallback) {
	const file = await drive.findAppFile(name);
	if (!file) return fallback;
	try {
		return JSON.parse(await drive.downloadAppFile(file.id)) || fallback;
	} catch (e) {
		if (e instanceof SyntaxError) return fallback;
		throw e;
	}
}

async function readKeys() {
	const data = await readFile(KEYS_FILE, {});
	return (Array.isArray(data.keys) ? data.keys : []).filter((k) => k && typeof k.id === "string");
}

const writeKeys = (keys) => drive.uploadAppFile(KEYS_FILE, JSON.stringify({ keys }));

async function addKey(entry) {
	await writeKeys([entry, ...(await readKeys()).filter((k) => k.id !== entry.id)]);
}

/** "3 days ago", for when a key was last used. */
function ago(iso) {
	const ms = Date.now() - Date.parse(iso);
	if (!Number.isFinite(ms)) return "Never used";
	const mins = Math.round(ms / 60000);
	if (mins < 60) return "Used in the last hour";
	const hours = Math.round(mins / 60);
	if (hours < 24) return `Used ${hours} hour${hours === 1 ? "" : "s"} ago`;
	const days = Math.round(hours / 24);
	return `Used ${days} day${days === 1 ? "" : "s"} ago`;
}

/** Why the API can't be used on this device yet, as [words, where to go]; null when it can. */
async function blocker() {
	if (!hasRefreshToken() || !state.driveBackup) return ["The API reads your cards from your Google Drive backup. Sign in with Google and turn on Google Drive backup first.", state.googleLinked ? "data" : "profile"];
	if (await isLocked()) return ["Your backup is locked with a password, so only your own devices can read it. Turn the lock off in Security & Data to use the API.", "data"];
	return null;
}

function blockedNote(body, [words, page]) {
	body.appendChild(el("p", "page__note", words));
	body.appendChild(button(page === "profile" ? "Open Profile" : "Open Security & Data", "dark", () => go(page)));
}

/* ---- Extensions ----------------------------------------------------------------- */

const AGENTS = {
	claude: {
		label: "Claude",
		title: "Connect to Claude",
		steps: ["In Claude, open Customize, then Connectors.", "Choose Add, then Add custom connector.", "Name it Sincerely Yours and paste this address:"],
		after: "Claude then opens this app to ask if it may connect.",
	},
	chatgpt: {
		label: "ChatGPT",
		title: "Connect to ChatGPT",
		steps: ["In ChatGPT on the web, open Plugins.", "Choose the plus button, then Add custom MCP server.", "Name it Sincerely Yours, set the sign-in to OAuth, and paste this address as the Server URL:"],
		after: "Choose Create as a plugin, then install it. ChatGPT then opens this app to ask if it may connect.",
	},
	other: {
		label: "Another agent",
		title: "Connect another agent",
		steps: ["Add a remote MCP server in your agent (Claude Code, Cursor, and others).", "If it can sign in with OAuth, it only needs this address:"],
		after: "An agent that can't sign in can send a key instead, as the header Authorization: Bearer <key id>:<secret>. Make the key below.",
	},
};

function agentSheet(which) {
	const a = AGENTS[which];
	const content = el("div", "ext-steps");
	const list = el("ol", "ext-steps__list");
	a.steps.forEach((s) => list.appendChild(el("li", "", s)));
	content.append(list, copyField("MCP address", MCP_URL), el("p", "ext-steps__after", a.after));
	content.appendChild(el("p", "ext-steps__warn", `Connecting lets ${which === "other" ? "that agent" : a.label} read what you saved, and change it if you allow that. What it reads may be kept by its maker under their own rules.`));
	showSheet({ title: a.title, content, actions: [{ label: "Done", style: "dark" }] });
}

function newKeySheet(onMade) {
	const content = el("div", "ext-form");
	const name = el("input", "ext-form__input");
	name.type = "text";
	name.maxLength = 40;
	name.placeholder = "What is it for? (My script)";
	name.setAttribute("aria-label", "Key name");
	const pick = el("div", "ext-form__pick");
	let access = "read";
	const opts = [
		["read", "Read only", "Can look, can't change anything."],
		["full", "Read & write", "Can also add, change and delete cards."],
	].map(([value, label, hint]) => {
		const b = el("button", "ext-form__opt");
		b.type = "button";
		b.setAttribute("aria-pressed", String(value === access));
		b.append(el("strong", "", label), el("span", "", hint));
		b.addEventListener("click", () => {
			access = value;
			opts.forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
		});
		return b;
	});
	pick.append(...opts);
	content.append(name, pick);
	showSheet({
		title: "New key",
		content,
		actions: [
			{
				label: "Make key",
				style: "dark",
				onClick: async () => {
					try {
						const res = await fetch("/api/v1/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refreshToken(), access }) });
						const key = await res.json();
						if (!res.ok || !key.kid) throw new Error(key.detail || "The key couldn't be made.");
						await addKey({ id: key.id, name: name.value.trim() || "Untitled key", access: key.access, kind: "key", createdAt: new Date().toISOString() });
						shownOnce(key);
						onMade();
					} catch (e) {
						report("A key could not be made", e, { part: "Extensions" });
						toast(e.message === "needs_sign_in" ? "Sign in with Google again first." : e.message || "The key couldn't be made.");
					}
				},
			},
		],
	});
	requestAnimationFrame(() => name.focus());
}

function shownOnce(key) {
	const content = el("div", "ext-steps");
	content.append(copyField("Key ID", key.kid), copyField("Secret", key.secret));
	content.appendChild(el("p", "ext-steps__warn", "Copy both now. The secret is shown only this once and can't be seen again. Keep it like a password: anyone who has it can read your cards."));
	showSheet({ title: "Your new key", content, dismissible: false, actions: [{ label: "I've copied them", style: "dark" }] });
}

function keyRow(key, seen, onGone) {
	const li = el("li");
	const row = el("div", "row row--static ext-key");
	row.appendChild(icon(key.kind === "agent" ? "sparkles" : "lock"));
	const words = el("span", "row__label ext-key__words");
	words.append(el("span", "ext-key__name", key.name || "Untitled key"), el("span", "ext-key__meta", `${key.access === "full" ? "Read & write" : "Read only"} · ${seen[key.id] ? ago(seen[key.id]) : "Never used"}`));
	const del = el("button", "iconbtn");
	del.type = "button";
	del.setAttribute("aria-label", `Delete ${key.name || "key"}`);
	del.appendChild(icon("trash"));
	del.addEventListener("click", () => {
		showSheet({
			tone: "danger",
			title: key.kind === "agent" ? `Disconnect ${key.name}?` : `Delete ${key.name || "this key"}?`,
			text: "It stops working at once, everywhere. This can't be undone.",
			actions: [
				{
					label: key.kind === "agent" ? "Disconnect" : "Delete key",
					style: "outline-danger",
					onClick: async () => {
						try {
							await writeKeys((await readKeys()).filter((k) => k.id !== key.id));
							onGone();
						} catch (e) {
							report("A key could not be removed", e, { part: "Extensions" });
							toast("Couldn't reach Google Drive. Try again.");
						}
					},
				},
			],
		});
	});
	row.append(words, del);
	li.appendChild(row);
	return li;
}

async function renderExtensions() {
	const body = $("#ext-body");
	body.replaceChildren();

	const intro = el("p", "ext-intro");
	intro.append("Let your own scripts and the AI agents you use read and add to your cards. The full guide is at ");
	const docs = el("a", "ext-link", "/api");
	docs.href = "/api";
	docs.target = "_blank";
	docs.rel = "noopener";
	intro.append(docs, ".");
	body.appendChild(intro);

	const why = await blocker();
	if (why) return blockedNote(body, why);

	body.appendChild(el("h2", "rows-group__title", "Agents (MCP)"));
	body.appendChild(el("p", "ext-hint", "Use your cards right inside the agent you already talk to."));
	const agents = el("div", "ext-agents");
	for (const which of Object.keys(AGENTS)) agents.appendChild(button(AGENTS[which].label, "outline", () => agentSheet(which)));
	body.appendChild(agents);

	body.appendChild(el("h2", "rows-group__title", "Your keys"));
	const list = el("ul", "rows rows--top-line");
	const status = el("p", "ext-hint", "Loading…");
	body.append(list, status);
	body.appendChild(button("Create new key", "dark", () => newKeySheet(renderExtensions)));

	try {
		const [keys, seen] = await Promise.all([readKeys(), readFile(SEEN_FILE, {})]);
		// The page may have been drawn again while Drive answered.
		if (!status.isConnected) return;
		keys.forEach((k) => list.appendChild(keyRow(k, seen, renderExtensions)));
		status.textContent = keys.length ? "" : "No keys yet. A key lets another app or agent reach your cards for you.";
		status.hidden = !!keys.length;
	} catch (e) {
		report("The list of keys could not be read", e, { level: "warn", part: "Extensions" });
		status.textContent = e && e.message === "needs_sign_in" ? "Google needs you to sign in again." : "Couldn't reach Google Drive. Check your connection.";
	}
}

/* ---- Connect: an agent asking to come in ---------------------------------------- */

function pending() {
	try {
		const ask = JSON.parse(sessionStorage.getItem(AGENT_KEY) || "null");
		return ask && Date.now() - ask.at < 15 * 60 * 1000 ? ask : null;
	} catch (_) {
		return null;
	}
}

const forget = () => {
	try {
		sessionStorage.removeItem(AGENT_KEY);
	} catch (_) {
		/* nothing kept */
	}
};

function sendBack(ask, params) {
	forget();
	const url = new URL(ask.redirect_uri);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	if (ask.state) url.searchParams.set("state", ask.state);
	location.assign(url.href);
}

async function post(op, body) {
	const res = await fetch(`/api/mcp?op=${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.error_description || "That didn't work. Try again.");
	return data;
}

async function renderConnect() {
	const title = $("#ext-connect-title");
	const body = $("#ext-connect-body");
	body.replaceChildren();
	const ask = pending();
	if (!ask) {
		title.textContent = "Nothing is waiting to connect";
		body.appendChild(el("p", "page__note", "Start from your agent: add Sincerely Yours there, and it will bring you back here."));
		body.appendChild(button("Open Extensions", "dark", () => go("extensions")));
		return;
	}
	title.textContent = "An agent wants to connect";
	let name;
	try {
		({ name } = await post("client", { client_id: ask.client_id, redirect_uri: ask.redirect_uri }));
	} catch (e) {
		report("An agent could not be connected", e, { part: "Extensions" });
		forget();
		title.textContent = "This agent can't be connected";
		body.appendChild(el("p", "page__note", e.message));
		return;
	}
	title.textContent = `${name} wants to connect`;
	const why = await blocker();
	if (why) return blockedNote(body, why);

	let host = "";
	try {
		host = new URL(ask.redirect_uri).host || new URL(ask.redirect_uri).protocol;
	} catch (_) {
		/* checked by the server already */
	}
	body.appendChild(el("p", "ext-intro", `${name} is asking to reach your Sincerely Yours. If you allow it, you go back to ${host}.`));
	const pick = el("div", "ext-form__pick");
	let access = "full";
	const opts = [
		["full", "Read & write", "It can read your cards, add new ones, and change or delete them."],
		["read", "Read only", "It can read your cards and nothing else."],
	].map(([value, label, hint]) => {
		const b = el("button", "ext-form__opt");
		b.type = "button";
		b.setAttribute("aria-pressed", String(value === access));
		b.append(el("strong", "", label), el("span", "", hint));
		b.addEventListener("click", () => {
			access = value;
			opts.forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
		});
		return b;
	});
	pick.append(...opts);
	body.appendChild(pick);
	body.appendChild(el("p", "page__note", "It will see everything you saved, private notes too. What it reads may be kept by its maker under their own rules. You can disconnect it any time in Settings, Extensions."));

	const foot = el("div", "ext-agents");
	const allow = button("Allow", "dark", async () => {
		allow.disabled = true;
		try {
			const got = await post("grant", { ...ask, refresh_token: refreshToken(), access });
			await addKey({ id: got.id, name: got.name, access: got.access, kind: "agent", createdAt: new Date().toISOString() });
			sendBack(ask, { code: got.code });
		} catch (e) {
			report("An agent could not be allowed in", e, { part: "Extensions" });
			allow.disabled = false;
			toast(e.message === "needs_sign_in" ? "Sign in with Google again first." : e.message);
		}
	});
	foot.append(
		allow,
		button("Don't allow", "outline", () => sendBack(ask, { error: "access_denied" })),
	);
	body.appendChild(foot);
}

export function openExtensions(path) {
	return path === "extensions/connect" ? renderConnect() : renderExtensions();
}
