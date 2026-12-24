// The fetchers for the sites in more-sites.js: a GitLab project, a gist, a
// Hacker News post and a Stack Exchange question. Each builds the same kind
// of card its older sibling does (a repository, a conversation). Loaded when
// one of those links is read (fetch-card.js), not with the app.
import { trimLeftovers } from "../../utils/article-text.js";
import { ArticleError, getJSON } from "./page.js";
import { articleHTMLToMarkdown, decodeEntities } from "./article-html.js";
import { escapeMd } from "./wikipedia.js";

const MAX_COMMENTS = 30;

// ── GitLab ─────────────────────────────────────────────────────────────────

export async function fetchGitLab({ path }) {
	const api = `https://gitlab.com/api/v4/projects/${encodeURIComponent(path)}`;
	let r;
	try {
		r = await getJSON(`${api}?license=true`, "GitLab");
	} catch (e) {
		// Private projects answer 404 (or 401) to a visitor: as good as not there.
		if (/answered 40[134]/.test(e.message)) throw new ArticleError("That project isn't public", true);
		throw e;
	}
	if (!r || !r.path_with_namespace) throw new ArticleError("No such project", true);
	const branch = r.default_branch || "main";
	const full = r.path_with_namespace;
	let body = "";
	// The README's own name is in readme_url (".../-/blob/main/README.md").
	const readme = (/\/-\/blob\/[^/]+\/(.+)$/.exec(r.readme_url || "") || [])[1];
	if (readme) {
		try {
			const res = await fetch(`${api}/repository/files/${encodeURIComponent(readme)}/raw?ref=${encodeURIComponent(branch)}`);
			if (res.ok) body = (await res.text()).trim();
		} catch (_) {
			/* no README: its description stands in */
		}
	}
	return {
		kind: "repo",
		type: "repo",
		via: "api",
		source: "GitLab",
		license: (r.license && (r.license.nickname || r.license.name)) || "",
		title: r.name,
		description: r.description || "",
		url: r.web_url || `https://gitlab.com/${full}`,
		image: "",
		repo: {
			host: "GitLab",
			owner: (r.namespace && (r.namespace.name || r.namespace.path)) || full.split("/")[0],
			fullName: full,
			stars: r.star_count || 0,
			forks: r.forks_count || 0,
			issues: r.open_issues_count || 0,
			language: "",
			topics: Array.isArray(r.topics) ? r.topics.slice(0, 30) : [],
			homepage: "",
			branch,
			archived: r.archived === true,
			fork: !!r.forked_from_project,
			createdAt: r.created_at,
			pushedAt: r.last_activity_at,
		},
		body: body || escapeMd(r.description || "This project has no README."),
	};
}

// ── GitHub Gist ────────────────────────────────────────────────────────────

/** A fence long enough that the code can't close it. */
const fenceFor = (code) => "`".repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));

export async function fetchGist({ id }) {
	const g = await getJSON(`https://api.github.com/gists/${id}`, "GitHub").catch((e) => {
		if (/answered 404/.test(e.message)) throw new ArticleError("No such gist", true);
		throw e;
	});
	const files = Object.values((g && g.files) || {}).filter((f) => f && typeof f.content === "string");
	if (!files.length) throw new ArticleError("That gist has no files to read", true);
	const owner = (g.owner && g.owner.login) || "anonymous";
	// Each file as a block of code under its name (the name alone, for a single file, is the title).
	const body = files
		.map((f) => {
			const lang = (f.language || "").toLowerCase().replace(/[^\w+#.-]/g, "");
			const fence = fenceFor(f.content);
			return `${files.length > 1 ? `## ${escapeMd(f.filename)}\n\n` : ""}${fence}${lang}\n${f.content.replace(/\s+$/, "")}\n${fence}`;
		})
		.join("\n\n");
	return {
		kind: "repo",
		type: "repo",
		via: "api",
		source: "GitHub Gist",
		license: "",
		title: g.description || files[0].filename,
		description: files.length > 1 ? `${files.length} files` : files[0].filename,
		url: g.html_url,
		image: "",
		repo: {
			host: "Gist",
			owner,
			fullName: `${owner}/${files[0].filename}`,
			stars: 0,
			forks: Array.isArray(g.forks) ? g.forks.length : 0,
			issues: 0,
			language: files[0].language || "",
			topics: [],
			homepage: "",
			branch: "",
			archived: false,
			fork: !!g.fork_of,
			createdAt: g.created_at,
			pushedAt: g.updated_at,
		},
		body,
	};
}

// ── Hacker News and Stack Exchange: conversations ──────────────────────────

const md = (html, url) => trimLeftovers(articleHTMLToMarkdown(html || "", url)).trim();
/** The messages as the note's text: each under who said it. */
const transcript = (messages) => messages.map((m) => `**${escapeMd(m.author || "Someone")}**${m.role === "op" ? "" : m.note ? ` · ${m.note}` : ""}\n\n${m.text}`).join("\n\n---\n\n");

export async function fetchHackerNews({ id }) {
	const url = `https://news.ycombinator.com/item?id=${id}`;
	const item = await getJSON(`https://hn.algolia.com/api/v1/items/${id}`, "Hacker News").catch((e) => {
		if (/answered 404/.test(e.message)) throw new ArticleError("No such post", true);
		throw e;
	});
	if (!item || (!item.title && !item.text)) throw new ArticleError("No such post", true);
	const messages = [{ role: "op", author: item.author || "", text: [item.url && !item.text ? `<${item.url}>` : "", md(item.text, url)].filter(Boolean).join("\n\n") }];
	// The comments, top level first and then their replies, as far as MAX_COMMENTS.
	const walk = (list, depth) => {
		for (const c of list || []) {
			if (messages.length > MAX_COMMENTS) return;
			if (c && c.text) messages.push({ role: "comment", author: c.author || "", text: md(c.text, url), ...(depth ? { note: "reply" } : {}) });
			walk(c && c.children, depth + 1);
		}
	};
	walk(item.children, 0);
	const title = decodeEntities(item.title || messages[0].text.slice(0, 80));
	return {
		kind: "web",
		type: "hn",
		via: "api",
		provider: item.points != null ? `${item.points} points` : "Hacker News",
		source: "Hacker News",
		license: "",
		title,
		description: messages[0].text.replace(/[*_`#>\\[\]()!<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 300),
		url,
		image: "",
		byline: item.author || "",
		publishedAt: item.created_at && !isNaN(Date.parse(item.created_at)) ? item.created_at : "",
		thread: { author: item.author || "", link: /^https?:\/\//.test(item.url || "") ? item.url : "", points: item.points || 0, messages },
		body: transcript(messages),
	};
}

export async function fetchStack({ site, host, id }) {
	const api = "https://api.stackexchange.com/2.3";
	const q = await getJSON(`${api}/questions/${id}?site=${encodeURIComponent(site)}&filter=withbody`, "Stack Exchange");
	const question = q && Array.isArray(q.items) ? q.items[0] : null;
	if (!question) throw new ArticleError("No such question", true);
	const url = question.link || `https://${host}/questions/${id}`;
	const a = await getJSON(`${api}/questions/${id}/answers?site=${encodeURIComponent(site)}&filter=withbody&sort=votes&order=desc&pagesize=10`, "Stack Exchange").catch(() => ({ items: [] }));
	// The accepted answer first, then the rest by votes.
	const answers = (Array.isArray(a.items) ? a.items : []).sort((x, y) => Number(!!y.is_accepted) - Number(!!x.is_accepted));
	const who = (o) => decodeEntities((o && o.owner && o.owner.display_name) || "");
	const messages = [{ role: "op", author: who(question), text: md(question.body, url) }, ...answers.map((ans) => ({ role: "comment", author: who(ans), text: md(ans.body, url), note: [ans.is_accepted ? "Accepted answer" : "", `${ans.score} vote${ans.score === 1 ? "" : "s"}`].filter(Boolean).join(" · ") }))];
	return {
		kind: "web",
		type: "stack",
		via: "api",
		provider: host,
		source: site === "stackoverflow" ? "Stack Overflow" : "Stack Exchange",
		// What people write there is theirs, shared under this licence: credited, like Wikipedia.
		license: "CC BY-SA 4.0",
		title: decodeEntities(question.title || "A question"),
		description: messages[0].text.replace(/[*_`#>\\[\]()!]/g, "").replace(/\s+/g, " ").trim().slice(0, 300),
		url,
		image: "",
		byline: who(question),
		publishedAt: question.creation_date ? new Date(question.creation_date * 1000).toISOString() : "",
		tags: (question.tags || []).slice(0, 6),
		thread: { author: who(question), answered: !!question.is_answered, score: question.score || 0, messages },
		body: transcript(messages),
	};
}
