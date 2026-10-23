// GitHub and Bitbucket repositories: the README and the numbers.
import { ArticleError, getJSON } from "./page.js";
import { escapeMd } from "./wikipedia.js";

async function githubJSON(path, what) {
	let res;
	try {
		res = await fetch(`https://api.github.com${path}`, { headers: { Accept: "application/vnd.github+json" } });
	} catch (_) {
		throw new ArticleError("Could not reach GitHub", false);
	}
	if (res.status === 404 || res.status === 451) throw new ArticleError(`No such ${what}`, true);
	// 403 / 429: GitHub's hourly limit for anonymous requests; try again later.
	if (!res.ok) throw new ArticleError(`GitHub answered ${res.status}`, false);
	return res.json();
}

/** A base64 file from GitHub's contents API as text. */
function decodeBase64(b64) {
	const bin = atob(b64.replace(/\s/g, ""));
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/**
 * A README's relative links and pictures, pointed at GitHub: pictures at the
 * raw file, links at the file's page. Absolute URLs and #anchors are left be.
 */
function absolutizeReadme(md, rawBase, pageBase) {
	const fix = (path, base) => {
		if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(path)) return path;
		try {
			return new URL(path, base).href;
		} catch (_) {
			return path;
		}
	};
	return md
		.replace(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?/g, (all, bang, text, path) => `${bang}[${text}](${fix(path, bang ? rawBase : pageBase)}`)
		.replace(/(<img\b[^>]*?\ssrc=["'])([^"']+)/gi, (all, head, path) => head + fix(path, rawBase))
		.replace(/(<source\b[^>]*?\ssrcset=["'])([^"'\s]+)/gi, (all, head, path) => head + fix(path, rawBase))
		.replace(/(<a\b[^>]*?\shref=["'])([^"']+)/gi, (all, head, path) => head + fix(path, pageBase));
}

/**
 * A GitHub repository's card details: its README as the text, and the facts
 * GitHub keeps about it (stars, forks, language, licence, topics…).
 * Throws ArticleError.
 */
export async function fetchGitHub({ owner, repo }) {
	const r = await githubJSON(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, "repository");
	let body = "";
	try {
		const readme = await githubJSON(`/repos/${r.full_name}/readme`, "README");
		const dir = readme.path.includes("/") ? readme.path.replace(/[^/]+$/, "") : "";
		const ref = encodeURIComponent(r.default_branch);
		body = absolutizeReadme(
			decodeBase64(readme.content || ""),
			`https://raw.githubusercontent.com/${r.full_name}/${ref}/${dir}`,
			`https://github.com/${r.full_name}/blob/${ref}/${dir}`,
		).trim();
	} catch (e) {
		if (!e.permanent) throw e; // no README is fine; GitHub being down isn't
	}
	if (!body) body = escapeMd(r.description || "This repository has no README.");
	const lic = r.license;
	return {
		kind: "github",
		source: "GitHub",
		license: lic ? (lic.spdx_id && lic.spdx_id !== "NOASSERTION" ? lic.spdx_id : lic.name) : "",
		title: r.name,
		description: r.description || "",
		url: r.html_url,
		image: "",
		repo: {
			owner: r.owner.login,
			fullName: r.full_name,
			stars: r.stargazers_count,
			forks: r.forks_count,
			watchers: r.subscribers_count ?? r.watchers_count,
			issues: r.open_issues_count,
			language: r.language || "",
			topics: r.topics || [],
			homepage: r.homepage || "",
			branch: r.default_branch,
			archived: !!r.archived,
			fork: !!r.fork,
			createdAt: r.created_at,
			pushedAt: r.pushed_at,
		},
		body,
	};
}

/** How many things a Bitbucket list holds (forks, watchers), without fetching them; null when it can't tell. */
async function bitbucketCount(url) {
	const data = await getJSON(`${url}?pagelen=0`, "Bitbucket").catch(() => null);
	return data && Number.isFinite(data.size) ? data.size : null;
}

/**
 * A Bitbucket repository's card details, from Bitbucket's public API: its
 * README as the text, and its language, branch, forks and watchers.
 * (Bitbucket has no stars.) Throws ArticleError.
 */
export async function fetchBitbucket({ workspace, repo }) {
	const api = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repo)}`;
	let r;
	try {
		r = await getJSON(api, "Bitbucket");
	} catch (e) {
		// Private repositories answer 403: as good as not there.
		if (/answered 40[13]/.test(e.message)) throw new ArticleError("That repository isn't public", true);
		throw e;
	}
	if (!r || r.type !== "repository") throw new ArticleError("No such repository", true);
	const branch = (r.mainbranch && r.mainbranch.name) || "main";
	const full = r.full_name;
	let body = "";
	for (const name of ["README.md", "README.markdown", "README.rst", "README.txt", "README"]) {
		try {
			const res = await fetch(`${api}/src/${encodeURIComponent(branch)}/${name}`);
			if (!res.ok) continue;
			body = absolutizeReadme(await res.text(), `https://bitbucket.org/${full}/raw/${branch}/`, `https://bitbucket.org/${full}/src/${branch}/`).trim();
			if (body) break;
		} catch (_) {}
	}
	const [forks, watchers] = await Promise.all([bitbucketCount(`${api}/forks`), bitbucketCount(`${api}/watchers`)]);
	return {
		kind: "repo",
		type: "repo",
		via: "api",
		source: "Bitbucket",
		license: "",
		title: r.name,
		description: r.description || "",
		url: (r.links && r.links.html && r.links.html.href) || `https://bitbucket.org/${full}`,
		image: "",
		repo: {
			host: "Bitbucket",
			owner: (r.owner && (r.owner.display_name || r.owner.username)) || workspace,
			fullName: full,
			stars: 0,
			forks: forks || 0,
			...(watchers != null ? { watchers } : {}),
			issues: 0,
			language: r.language || "",
			topics: [],
			homepage: /^https?:\/\//.test(r.website || "") ? r.website : "",
			branch,
			archived: false,
			fork: !!r.parent,
			createdAt: r.created_on,
			pushedAt: r.updated_on,
		},
		body: body || escapeMd(r.description || "This repository has no README."),
	};
}
