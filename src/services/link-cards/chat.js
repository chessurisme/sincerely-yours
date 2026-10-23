// AI chat cards: a shared conversation from ChatGPT, Claude, Gemini, Grok,
// Mistral, DeepSeek or Perplexity, kept as its messages so the reader can
// show them as bubbles. These pages only render in a browser, so Firecrawl
// reads them; the messages are picked out of its HTML by each site's own
// markers (code, not the model, which mixes up who said what), and the model
// only writes the summary and tags.

// Where each site's messages are, and what in them isn't the message
// (labels for screen readers, the model's thinking, buttons, timestamps).
const PROVIDERS = {
	chatgpt: {
		name: "ChatGPT",
		test: /^https?:\/\/(?:www\.)?chat(?:gpt)?\.(?:com|openai\.com)\/(?:share|s)\//i,
		user: '[data-message-role="user"], [data-message-author-role="user"]',
		assistant: '[data-message-role="assistant"], [data-message-author-role="assistant"]',
		drop: "[data-thinking], .sr-only",
		titleJunk: /^(?:check out this chat|chatgpt.*)$/i,
	},
	claude: {
		name: "Claude",
		test: /^https?:\/\/claude\.ai\/share\//i,
		user: '[data-testid="user-message"]',
		assistant: '[data-testid="assistant-message"]',
		drop: ".sr-only, [data-testid*='thinking'], details",
		titleJunk: /^claude$/i,
	},
	gemini: {
		name: "Gemini",
		test: /^https?:\/\/(?:gemini\.google\.com\/share|share\.gemini\.google|g\.co\/gemini\/share)\//i,
		user: "user-query-content, .query-text",
		assistant: "message-content",
		drop: ".cdk-visually-hidden, .screen-reader-user-query-label, model-thoughts, .thoughts-container",
		titleJunk: /gemini - direct access|^gemini$/i,
	},
	grok: {
		name: "Grok",
		test: /^https?:\/\/(?:www\.)?grok\.com\/share\//i,
		user: '[data-testid="user-message"]',
		assistant: '[data-testid="assistant-message"]',
		drop: ".thinking-container, [class*='think']",
		titleJunk: /^grok$/i,
	},
	mistral: {
		name: "Mistral",
		test: /^https?:\/\/chat\.mistral\.ai\/(?:chat|work|share)\//i,
		user: '[data-message-author-role="user"]',
		assistant: '[data-message-author-role="assistant"]',
		drop: '[data-message-part-type="reasoning"], [role="region"], time',
		titleJunk: /^le chat|^mistral/i,
	},
	deepseek: {
		name: "DeepSeek",
		test: /^https?:\/\/chat\.deepseek\.com\/(?:a\/chat\/)?s(?:hare)?\//i,
		// Every turn is a .ds-message; the assistant's hold the rendered markdown.
		message: ".ds-message",
		isAssistant: (el) => !!el.querySelector(".ds-markdown"),
		drop: ".ds-think-content, [class*='think'], .ds-markdown ~ div:not(.ds-markdown)",
		titleJunk: /shared conversation|^deepseek/i,
	},
	perplexity: {
		name: "Perplexity",
		test: /^https?:\/\/(?:www\.)?perplexity\.ai\/(?:search|page)\//i,
		user: '[data-message-bubble="right"]',
		assistant: '.prose[data-renderer="lm"]',
		drop: "button, [data-testid*='citation'] svg",
		titleJunk: /^perplexity$/i,
	},
};

/** The AI chat a link is a share of: { provider, name }, or null. */
export function chatProvider(url) {
	for (const [id, p] of Object.entries(PROVIDERS)) if (p.test.test(url)) return { provider: id, name: p.name };
	return null;
}

const JUNK = "button, svg, style, script, noscript, textarea, input, [aria-hidden='true']:not(img), [hidden]";
const LABEL = /^(?:you(?: said:?)?|(?:chatgpt|gemini|claude|grok|deepseek|mistral|perplexity) (?:said|responded):?|grok|(?:thought|worked|reasoned) for [\d.]+\s?(?:s|sec|seconds?|m|min)|\d{1,2}:\d{2}\s?(?:am|pm)?|edited|copy|share|report|researched|\d+s)$/i;

/**
 * The messages in a shared chat's HTML, in order: [{ role, html }], each
 * turn's parts joined. Empty when the page has none (a private chat, a
 * sign-in wall).
 */
export function chatMessages(html, provider) {
	const p = PROVIDERS[provider];
	if (!p) return [];
	const doc = new DOMParser().parseFromString(html || "", "text/html");
	let nodes;
	if (p.message) {
		nodes = [...doc.querySelectorAll(p.message)].map((el) => ({ el, role: p.isAssistant(el) ? "assistant" : "user" }));
	} else {
		const all = [...doc.querySelectorAll(`${p.user}, ${p.assistant}`)];
		// Only the outermost match of each turn (a turn can match twice, nested).
		nodes = all.filter((el) => !all.some((o) => o !== el && o.contains(el))).map((el) => ({ el, role: el.matches(p.user) ? "user" : "assistant" }));
	}
	const out = [];
	for (const { el, role } of nodes) {
		el.querySelectorAll(`${p.drop}, ${JUNK}`).forEach((x) => x.remove());
		// Labels and times the sites print on each turn ("You said:", "Worked for 13s", "6:57am").
		[...el.querySelectorAll("*")].reverse().forEach((x) => {
			if (x.isConnected && !x.querySelector("img") && LABEL.test(x.textContent.trim())) x.remove();
		});
		if (!el.textContent.trim() && !el.querySelector("img")) continue;
		const last = out[out.length - 1];
		if (last && last.role === role) last.html += el.innerHTML;
		else out.push({ role, html: el.innerHTML });
	}
	return out;
}

/** A chat page's title, unless it's only the site's name. */
export function chatTitle(raw, provider) {
	const p = PROVIDERS[provider];
	const t = (raw || "").replace(/\s*[|·-]\s*(?:shared\s+)?(?:grok|chatgpt|claude|gemini|mistral|deepseek|perplexity)\b.*$/i, "").replace(/^‎/, "").trim();
	return t && !(p && p.titleJunk.test(t)) ? t : "";
}
