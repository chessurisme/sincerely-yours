// Orbit's answer, read into pieces to draw: paragraphs, lists, code, callouts, quotes. It is
// light Markdown, and every piece stays plain text: nothing here becomes HTML. No DOM, tested.

/** The callouts Orbit may use, by the word after "!" ("> [!tip] …"). */
export const CALLOUTS = { info: "Note", tip: "Tip", alert: "Careful", danger: "Warning", done: "Done" };
const ALIAS = { note: "info", warning: "alert", caution: "danger", important: "alert", success: "done", hint: "tip", check: "done" };

/**
 * Words as spans: { text, as? } with as "strong", "em" or "code". `titles` are the cards'
 * own: one named in the words is slanted, whether or not the AI marked it.
 */
export function spans(text, titles = []) {
	const out = [];
	const re = /\*\*(\S(?:[^*\n]*\S)?)\*\*|(?<![\p{L}\p{N}*])\*(\S(?:[^*\n]*\S)?)\*(?![\p{L}\p{N}*])|`([^`\n]+)`/gu;
	let at = 0;
	for (const m of text.matchAll(re)) {
		if (m.index > at) out.push({ text: text.slice(at, m.index) });
		out.push(m[1] ? { text: m[1], as: "strong" } : m[2] ? { text: m[2], as: "em" } : { text: m[3], as: "code" });
		at = m.index + m[0].length;
	}
	if (at < text.length) out.push({ text: text.slice(at) });
	return out.flatMap((s) => (s.as ? [s] : slantTitles(s.text, titles)));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A title of one short word ("Tea") is left alone: it is more often just a word. */
function slantTitles(text, titles) {
	const names = [...new Set(titles.map((t) => (t || "").trim()).filter((t) => t.length > 5 || /\s/.test(t)))].sort((a, b) => b.length - a.length);
	if (!names.length) return [{ text }];
	const re = new RegExp(`(?<![\\p{L}\\p{N}])["“']?(${names.map(escape).join("|")})["”']?(?![\\p{L}\\p{N}])`, "giu");
	const out = [];
	let at = 0;
	for (const m of text.matchAll(re)) {
		if (m.index > at) out.push({ text: text.slice(at, m.index) });
		out.push({ text: m[1], as: "em" });
		at = m.index + m[0].length;
	}
	if (at < text.length) out.push({ text: text.slice(at) });
	return out;
}

/** The blocks of an answer: { kind: "p" | "h", text }, { kind: "ul" | "ol", start?, items }, { kind: "code", lang, text }, { kind: "callout", tone, title, lines }, { kind: "quote", lines }. */
export function answerBlocks(answer) {
	const out = [];
	const lines = String(answer || "").replace(/\r\n?/g, "\n").split("\n");
	for (let i = 0; i < lines.length; i++) {
		const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(lines[i]);
		if (fence) {
			const code = [];
			while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
			out.push({ kind: "code", lang: fence[2].toLowerCase(), text: code.join("\n") });
			continue;
		}
		const line = lines[i].trim();
		if (!line) {
			// A gap parts two lists of the same kind only when something else is between them.
			continue;
		}
		if (line.startsWith(">")) {
			const box = [];
			while (i < lines.length && lines[i].trim().startsWith(">")) box.push(lines[i++].trim().replace(/^>\s?/, ""));
			i--;
			const mark = /^\[!([\w-]+)\]\s*(.*)$/.exec(box[0]);
			if (!mark) {
				out.push({ kind: "quote", lines: box.filter((l) => l.trim()) });
				continue;
			}
			const word = mark[1].toLowerCase();
			const tone = CALLOUTS[word] ? word : ALIAS[word] || "info";
			const rest = box.slice(1).filter((l) => l.trim());
			// "> [!tip] Salt the water first": its one line is what it says, not a title.
			out.push({ kind: "callout", tone, title: rest.length && mark[2] ? mark[2] : CALLOUTS[tone], lines: rest.length ? rest : [mark[2]].filter(Boolean) });
			continue;
		}
		const head = /^#{1,6}\s+(.*)$/.exec(line);
		if (head) {
			out.push({ kind: "h", text: head[1] });
			continue;
		}
		const item = /^(?:[-•*]|(\d{1,2})[.)])\s+(.*)$/.exec(line);
		if (!item) {
			out.push({ kind: "p", text: line });
			continue;
		}
		const kind = item[1] ? "ol" : "ul";
		const last = out.at(-1);
		if (last?.kind === kind && lines[i - 1]?.trim()) last.items.push(item[2]);
		else out.push({ kind, ...(item[1] ? { start: Number(item[1]) } : {}), items: [item[2]] });
	}
	return out;
}
