// How each social site's post is read, on the site, as the person who's
// signed in. Loaded before content.js, which calls SYSites.here() and then
// the site's read(). A read gives back one post:
//   { platform, url, author, handle, text, publishedAt, images: [url], video: { thumbnail } | null }
// or null when there's no post on screen. Where a site has an open API
// (Instagram's own web API, Bluesky, Mastodon, TikTok's oEmbed) that's
// used; elsewhere the post is read from the page and its link's preview tags.
// Nothing here leaves the page but the post itself.

(() => {
	// ---- Helpers -----------------------------------------------------------------

	const abs = (u) => {
		try {
			return new URL(u, location.href).href;
		} catch (_) {
			return "";
		}
	};
	const clean = (t) => (t || "").replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
	const iso = (v) => {
		const d = typeof v === "number" ? new Date(v) : new Date(v || "");
		return isNaN(d) ? "" : d.toISOString();
	};

	/** Whether an element is on screen at all. */
	function onScreen(el) {
		const r = el.getBoundingClientRect();
		return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
	}

	/** Of `els`, the one whose middle is nearest the screen's middle (or null). */
	function nearest(els) {
		const middle = innerHeight / 2;
		let best = null;
		for (const el of els) {
			if (!onScreen(el)) continue;
			const r = el.getBoundingClientRect();
			// A tall post that covers the middle wins outright.
			const d = r.top <= middle && r.bottom >= middle ? 0 : Math.abs((r.top + r.bottom) / 2 - middle);
			if (!best || d < best.d) best = { d, el };
		}
		return best && best.el;
	}

	/** The links on the page whose address matches `re`, as { a, url, m }. */
	function linksMatching(re, root = document) {
		const out = [];
		for (const a of root.querySelectorAll("a[href]")) {
			const url = abs(a.getAttribute("href"));
			const m = re.exec(url);
			if (m) out.push({ a, url, m });
		}
		return out;
	}

	/**
	 * The box a post sits in, from one of its links: the biggest box around the
	 * link that holds no link to another post. `key` names the post a link is to.
	 */
	function boxOf(el, re, key) {
		let box = el;
		while (box.parentElement && box.parentElement !== document.body) {
			const others = linksMatching(re, box.parentElement).some((l) => key(l.m) !== key(re.exec(abs(el.getAttribute("href") || "")) || []));
			if (others) break;
			box = box.parentElement;
		}
		return box;
	}

	/** The biggest picture in an <img>'s srcset (or its own). */
	function bigSrc(img) {
		const best = (img.srcset || "")
			.split(",")
			.map((s) => s.trim().split(/\s+/))
			.filter((s) => s[0])
			.sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]))[0];
		return abs((best && best[0]) || img.currentSrc || img.src);
	}

	/** A post's pictures in its box: from the site's own servers, big enough not to be a face or an icon. */
	function pictures(box, cdn, skip) {
		const urls = [];
		for (const img of box.querySelectorAll("img")) {
			if (skip && skip(img)) continue;
			const w = img.clientWidth || img.naturalWidth;
			const h = img.clientHeight || img.naturalHeight;
			if (w < 140 || h < 100) continue;
			if (img.closest("video")) continue;
			const url = bigSrc(img);
			if (!/^https:\/\//.test(url) || (cdn && !cdn.test(url)) || urls.includes(url)) continue;
			urls.push(url);
		}
		return urls;
	}

	/** The video in a post's box, as its thumbnail (its poster), or null. */
	function videoIn(box, skip) {
		const v = [...box.querySelectorAll("video")].find((x) => !(skip && skip(x)));
		if (!v) return null;
		return { thumbnail: /^https:\/\//.test(abs(v.poster)) ? abs(v.poster) : "" };
	}

	/** A page's preview tags (og:, twitter:). */
	function metaOf(doc) {
		const get = (...names) => {
			for (const n of names) {
				const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
				if (el && el.content && el.content.trim()) return el.content.trim();
			}
			return "";
		};
		return {
			title: get("og:title", "twitter:title"),
			text: get("og:description", "twitter:description", "description"),
			image: get("og:image", "og:image:url", "twitter:image"),
			video: !!get("og:video", "og:video:url", "twitter:player"),
			type: get("og:type"),
			published: get("article:published_time", "og:article:published_time"),
		};
	}

	/** The preview tags of a post's own page (fetched as the person, so a private post still reads). */
	async function fetchMeta(url) {
		try {
			const res = await fetch(url, { credentials: "include", headers: { Accept: "text/html" } });
			if (!res.ok) return null;
			return metaOf(new DOMParser().parseFromString(await res.text(), "text/html"));
		} catch (_) {
			return null;
		}
	}

	const json = async (url, init) => {
		const res = await fetch(url, init);
		if (!res.ok) throw new Error(`The site answered ${res.status}`);
		return res.json();
	};

	/** HTML (a Mastodon post's) as plain lines. */
	function htmlText(html) {
		const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
		const box = doc.body.firstElementChild;
		box.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
		box.querySelectorAll("p").forEach((p) => p.append("\n\n"));
		// A link shows its whole address, not the shortened one.
		box.querySelectorAll("a[href]").forEach((a) => {
			if (/^https?:\/\//.test(a.textContent.trim()) || a.querySelector(".invisible")) a.textContent = a.href;
		});
		return clean(box.textContent);
	}

	// ---- Instagram ---------------------------------------------------------------
	// Read with Instagram's own web API, as the page itself does.

	const IG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
	const IG_CODE = /\/(?:p|reels?|tv)\/([\w-]+)/;
	const igPicture = (m) => (m.image_versions2 && m.image_versions2.candidates ? m.image_versions2.candidates.slice().sort((a, b) => b.width * b.height - a.width * a.height)[0] : null);
	const isIgPicture = (el) => el instanceof HTMLImageElement && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//.test(el.currentSrc || el.src) && !/-19\//.test(el.currentSrc || el.src) && el.clientWidth >= 200 && el.clientHeight >= 150;

	function igMediaId(code) {
		let id = 0n;
		for (const c of code.slice(0, 11)) id = id * 64n + BigInt(IG_ALPHABET.indexOf(c));
		return id.toString();
	}

	/** The post a picture belongs to: its link (grids), its post's link (feed), or the open post. */
	function igCodeOf(el) {
		const a = el.closest("a[href]");
		if (a && IG_CODE.test(a.getAttribute("href"))) return IG_CODE.exec(a.getAttribute("href"))[1];
		const art = el.closest("article");
		const link = art && [...art.querySelectorAll("a[href]")].find((x) => IG_CODE.test(x.getAttribute("href")));
		if (link) return IG_CODE.exec(link.getAttribute("href"))[1];
		const here = IG_CODE.exec(location.pathname);
		return here ? here[1] : null;
	}

	/** The post on screen: the one in the address, or else the feed post nearest the middle. */
	function igCodeOnScreen() {
		const here = IG_CODE.exec(location.pathname);
		if (here) return here[1];
		const postLink = (art) => [...art.querySelectorAll("a[href]")].find((a) => IG_CODE.test(a.getAttribute("href")));
		const art = nearest([...document.querySelectorAll("article")].filter(postLink));
		return art ? IG_CODE.exec(postLink(art).getAttribute("href"))[1] : null;
	}

	async function igFromApi(code) {
		const res = await fetch(`/api/v1/media/${igMediaId(code)}/info/`, {
			credentials: "include",
			headers: { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest" },
		});
		if (!res.ok) throw new Error(`Instagram answered ${res.status}`);
		const item = ((await res.json()).items || [])[0];
		if (!item) throw new Error("Instagram sent no post");
		const isVideo = item.media_type === 2;
		const slides = item.media_type === 8 ? item.carousel_media || [] : [item];
		const user = item.user || {};
		return {
			code: item.code || code,
			video: isVideo,
			author: user.full_name || user.username || "",
			handle: user.username || "",
			text: (item.caption && item.caption.text) || "",
			publishedAt: item.taken_at ? iso(item.taken_at * 1000) : "",
			// Looping slides are often MP4s on Instagram: keep that file, not its poster.
			media: item.media_type === 8 ? slides.map((m) => {
				const video = (m.video_versions || []).slice().sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))[0];
				return m.media_type === 2 && video ? { url: video.url, kind: "video" } : { url: igPicture(m)?.url || "", kind: "image" };
			}).filter((m) => /^https:\/\//.test(m.url)) : [],
			images: isVideo ? [] : slides.map((m) => igPicture(m)).filter(Boolean).map((p) => p.url),
			thumbnail: isVideo && igPicture(item) ? igPicture(item).url : "",
		};
	}

	/** When the API won't answer: the post's pictures already drawn on the page (only the slides loaded so far). */
	function igFromPage(code) {
		const box = document.querySelector('div[role="dialog"] article') || document.querySelector("main article") || document.querySelector("main") || document;
		const urls = [];
		for (const img of box.querySelectorAll("img")) {
			const url = bigSrc(img);
			if (/^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//.test(url) && !/-19\//.test(url) && !urls.includes(url)) urls.push(url);
		}
		const poster = box.querySelector("video[poster]");
		if (!urls.length && !poster) throw new Error("No pictures found on this page");
		const user = /^\/([\w.]+)\/(?:p|reel)\//.exec(location.pathname);
		const media = [...box.querySelectorAll("img, video")].map((el) => {
			if (el.tagName === "VIDEO") return { kind: "video", url: abs(el.currentSrc || el.src || el.querySelector("source[src]")?.src || "") };
			const url = bigSrc(el);
			return urls.includes(url) ? { kind: "image", url } : null;
		}).filter((m) => m && /^https:\/\//.test(m.url));
		const carousel = media.length > 1;
		return { code, video: !!poster && !carousel, author: user ? user[1] : "", handle: user ? user[1] : "", text: "", publishedAt: "", images: poster && !carousel ? [] : urls, media: carousel ? media : [], thumbnail: poster ? abs(poster.poster) : "", partial: true };
	}

	async function readInstagram(code = igCodeOnScreen()) {
		if (!code) return null;
		const p = await igFromApi(code).catch(() => igFromPage(code));
		return {
			platform: "instagram",
			url: `https://www.instagram.com/${p.video ? "reel" : "p"}/${p.code}/`,
			author: p.author,
			handle: p.handle,
			text: p.text,
			publishedAt: p.publishedAt,
			images: p.images,
			media: p.media || [],
			video: p.video ? { thumbnail: p.thumbnail } : null,
			partial: !!p.partial,
		};
	}

	// ---- Bluesky -----------------------------------------------------------------
	// Its public API, which anyone may read.

	const BSKY_POST = /^https:\/\/bsky\.app\/profile\/([^/?#]+)\/post\/([\w]+)/;

	async function readBluesky() {
		let m = BSKY_POST.exec(location.href);
		if (!m) {
			const items = [...document.querySelectorAll('[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"]')];
			const item = nearest(items);
			const link = item && linksMatching(BSKY_POST, item)[0];
			if (!link) return null;
			m = link.m;
		}
		const api = "https://public.api.bsky.app/xrpc";
		let did = decodeURIComponent(m[1]);
		if (!did.startsWith("did:")) did = (await json(`${api}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(did)}`)).did;
		const t = await json(`${api}/app.bsky.feed.getPostThread?uri=${encodeURIComponent(`at://${did}/app.bsky.feed.post/${m[2]}`)}&depth=0&parentHeight=0`);
		const p = t.thread && t.thread.post;
		if (!p) throw new Error("Bluesky sent no post");
		const embed = p.embed || {};
		const media = /recordWithMedia/.test(embed.$type || "") ? embed.media || {} : embed;
		const type = media.$type || "";
		let text = (p.record && p.record.text) || "";
		const link = /external/.test(type) && media.external && media.external.uri;
		if (link && !text.includes(link)) text = clean(`${text}\n\n${link}`);
		return {
			platform: "bluesky",
			url: `https://bsky.app/profile/${p.author.handle}/post/${m[2]}`,
			author: p.author.displayName || p.author.handle,
			handle: p.author.handle,
			text,
			publishedAt: iso(p.record && p.record.createdAt),
			images: /images/.test(type) ? (media.images || []).map((i) => i.fullsize || i.thumb).filter(Boolean) : [],
			video: /video/.test(type) ? { thumbnail: media.thumbnail || "" } : null,
		};
	}

	// ---- Mastodon ----------------------------------------------------------------
	// Any server running Mastodon: its own API, with the page's sign-in when there is one.

	const isMastodon = () => !!(document.getElementById("mastodon") && document.getElementById("initial-state"));

	async function readMastodon() {
		let id = (/\/@[^/]+\/(\d+)(?:[/?#]|$)/.exec(location.pathname) || /\/statuses\/(\d+)/.exec(location.pathname) || [])[1];
		if (!id) {
			const box = nearest([...document.querySelectorAll("article[data-id], .status[data-id]")]);
			id = box && (/\d+/.exec(box.dataset.id) || [])[0];
		}
		if (!id) return null;
		let token = "";
		try {
			token = JSON.parse(document.getElementById("initial-state").textContent).meta.access_token || "";
		} catch (_) {}
		const status = await json(`/api/v1/statuses/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
		const s = status.reblog || status;
		const acct = s.account || {};
		const media = s.media_attachments || [];
		const video = media.find((x) => x.type === "video" || x.type === "gifv");
		const warning = s.spoiler_text ? `${s.spoiler_text}\n\n` : "";
		return {
			platform: "mastodon",
			url: s.url || s.uri,
			author: htmlText(acct.display_name) || acct.username || "",
			handle: acct.acct || acct.username || "",
			text: warning + htmlText(s.content),
			publishedAt: iso(s.created_at),
			images: video ? [] : media.filter((x) => x.type === "image").map((x) => x.url || x.preview_url),
			video: video ? { thumbnail: video.preview_url || "" } : null,
		};
	}

	// ---- X (Twitter) -------------------------------------------------------------
	// Read from the page: X shows its posts to signed-in people only.

	const X_POST = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(\w+)\/status\/(\d+)/;
	// A quoted post sits inside the post as a link box: its pictures aren't this post's.
	const inQuote = (el) => !!el.closest('div[role="link"]');

	function xTweetId(art) {
		const t = [...art.querySelectorAll("a[href] time")].map((time) => X_POST.exec(abs(time.closest("a").getAttribute("href")))).find(Boolean);
		return t || null;
	}

	async function readX() {
		const arts = [...document.querySelectorAll('article[data-testid="tweet"]')];
		const here = X_POST.exec(location.href);
		let art = here && arts.find((a) => (xTweetId(a) || [])[2] === here[2]);
		art ||= here && arts.length && !arts.some(xTweetId) ? arts[0] : null;
		art ||= nearest(arts);
		if (!art) return null;
		const m = xTweetId(art) || here;
		if (!m) return null;
		const textEl = [...art.querySelectorAll('[data-testid="tweetText"]')].find((t) => !inQuote(t));
		const name = art.querySelector('[data-testid="User-Name"]');
		// Its first line is the name; the @handle and the time come after.
		const nameEl = name && (name.querySelector("a span, span") || name);
		const author = nameEl ? clean(nameEl.innerText).split("\n")[0].replace(/\s*@\w+.*$/, "") : "";
		const images = [...art.querySelectorAll('[data-testid="tweetPhoto"] img')]
			.filter((img) => !inQuote(img))
			.map((img) => {
				const u = new URL(img.currentSrc || img.src);
				if (u.hostname === "pbs.twimg.com") u.searchParams.set("name", "large");
				return u.href;
			});
		const v = videoIn(art, inQuote);
		const time = art.querySelector("time");
		return {
			platform: "x",
			url: `https://x.com/${m[1]}/status/${m[2]}`,
			author,
			handle: m[1],
			text: textEl ? clean(textEl.innerText) : "",
			publishedAt: iso(time && time.dateTime),
			images: v ? [] : [...new Set(images)],
			video: v,
		};
	}

	// ---- Threads -----------------------------------------------------------------
	// The post's words from its link's preview, its pictures from the page.

	const THREADS_POST = /^https:\/\/(?:www\.)?threads\.(?:net|com)\/@([\w.]+)\/post\/([\w-]+)/;

	async function readThreads() {
		const here = THREADS_POST.exec(location.href);
		const links = linksMatching(THREADS_POST).filter((l) => l.a.querySelector("time") || (here && l.m[2] === here[2]));
		let link = here ? links.find((l) => l.m[2] === here[2]) : null;
		if (!link && !here) {
			const near = nearest(links.map((l) => l.a));
			link = near && links.find((l) => l.a === near);
		}
		const m = link ? link.m : here;
		if (!m) return null;
		const url = `https://www.threads.com/@${m[1]}/post/${m[2]}`;
		const box = link ? boxOf(link.a, THREADS_POST, (x) => x[2]) : document.querySelector("main") || document.body;
		const meta = (await fetchMeta(url)) || (here ? metaOf(document) : {});
		const who = /^(.*?)\s*\(@([\w.]+)\)/.exec(meta.title || "") || [];
		const v = videoIn(box);
		if (v && !v.thumbnail) v.thumbnail = meta.image || "";
		const time = box.querySelector("time");
		const images = v ? [] : pictures(box, /cdninstagram\.com|fbcdn\.net/);
		return {
			platform: "threads",
			url,
			author: who[1] || m[1],
			handle: m[1],
			text: clean(meta.text),
			publishedAt: iso(time && time.dateTime),
			// (Its preview picture is the poster's face when the post has none: not used.)
			images,
			video: v,
		};
	}

	// ---- Facebook ----------------------------------------------------------------

	const FB_POST = /^https:\/\/(?:www\.|m\.|web\.)?facebook\.com\/(?:[^/?#]+\/posts\/[\w]+|permalink\.php\?|story\.php\?|photo(?:\.php)?\/?\?|[^/?#]+\/videos\/\d+|reel\/\d+|watch\/?\?v=|share\/[prv]\/[\w]+|groups\/[^/?#]+\/(?:posts|permalink)\/\d+)/;

	/** A Facebook address without its tracking (the __cft__ that comes with each link). */
	function fbClean(url) {
		const u = new URL(url);
		for (const k of [...u.searchParams.keys()]) if (/^(?:__|ref|rdid|mibextid|comment_id|notif|paipv|eav|_rdr)/.test(k)) u.searchParams.delete(k);
		u.hash = "";
		return u.href;
	}

	async function readFacebook() {
		const here = FB_POST.test(location.href);
		const posts = [...document.querySelectorAll('[aria-posinset], div[role="article"]')].filter((el) => !el.parentElement.closest('div[role="article"]'));
		const dialog = document.querySelector('div[role="dialog"] div[role="article"]');
		const box = (here && dialog) || nearest(posts) || (here ? document.querySelector('div[role="main"]') : null);
		if (!box) return null;
		const link = linksMatching(FB_POST, box)[0];
		const url = link ? fbClean(link.url) : here ? fbClean(location.href) : "";
		if (!url) throw new Error("Facebook hid this post's link. Open the post (click its time), then save it.");
		const msg = box.querySelector('[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]');
		const name = box.querySelector('[data-ad-rendering-role="profile_name"] a, h2 a, h3 a, h4 a, h2 strong, h3 strong, h4 strong');
		const meta = !msg && here ? metaOf(document) : null;
		const v = videoIn(box);
		const images = pictures(box, /(?:scontent|fbcdn\.net)/);
		if (v && !v.thumbnail) v.thumbnail = images[0] || (meta && meta.image) || "";
		return {
			platform: "facebook",
			url,
			author: name ? clean(name.innerText) : "",
			handle: "",
			text: msg ? clean(msg.innerText) : clean(meta && meta.text),
			publishedAt: "",
			images: v ? [] : images,
			video: v,
		};
	}

	// ---- LinkedIn ----------------------------------------------------------------

	const LI_POST = /\/feed\/update\/(urn:li:(?:activity|share|ugcPost):\d+)|\/posts\/[^/?#]*?-(?:activity|share|ugcPost)-(\d+)-/;

	async function readLinkedIn() {
		const here = LI_POST.exec(location.pathname);
		const posts = [...document.querySelectorAll('[data-urn^="urn:li:activity:"], [data-id^="urn:li:activity:"]')];
		const box = nearest(posts) || (here ? document.querySelector("main") : null);
		const urn = (box && (box.dataset.urn || box.dataset.id)) || (here && (here[1] || `urn:li:activity:${here[2]}`));
		if (!urn) return null;
		const url = `https://www.linkedin.com/feed/update/${urn}/`;
		const textEl = box && box.querySelector(".update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text");
		const name = box && box.querySelector('.update-components-actor__title span[aria-hidden="true"], .update-components-actor__name span[aria-hidden="true"], .update-components-actor__title');
		const meta = !textEl ? await fetchMeta(url) : null;
		const v = box ? videoIn(box) : null;
		const avatar = (img) => !!img.closest(".update-components-actor, .feed-shared-actor");
		const images = box ? pictures(box, /media\.licdn\.com\/dms\/image/, avatar) : [];
		if (v && !v.thumbnail) v.thumbnail = images[0] || (meta && meta.image) || "";
		// A LinkedIn post's number holds when it was posted.
		const n = /(\d+)$/.exec(urn);
		const at = n ? iso(Number(BigInt(n[1]) >> 22n)) : "";
		return {
			platform: "linkedin",
			url,
			author: name ? clean(name.innerText).split("\n")[0] : "",
			handle: "",
			text: textEl ? clean(textEl.innerText) : clean(meta && meta.text),
			publishedAt: at,
			images: v ? [] : images.length ? images : meta && meta.image ? [meta.image] : [],
			video: v,
		};
	}

	// ---- TikTok ------------------------------------------------------------------
	// TikTok's own oEmbed: the caption, who posted it and its cover.

	const TT_POST = /^https:\/\/(?:www\.|m\.)?tiktok\.com\/@([\w.-]+)\/(video|photo)\/(\d+)/;

	async function readTikTok() {
		let m = TT_POST.exec(location.href);
		if (!m) {
			const links = linksMatching(TT_POST);
			const near = nearest(links.map((l) => l.a));
			m = near ? links.find((l) => l.a === near).m : null;
		}
		if (!m) return null;
		const url = `https://www.tiktok.com/@${m[1]}/${m[2]}/${m[3]}`;
		const o = await json(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`).catch(() => ({}));
		const cover = o.thumbnail_url || "";
		return {
			platform: "tiktok",
			url,
			author: o.author_name || m[1],
			handle: o.author_unique_id || m[1],
			text: o.title || "",
			publishedAt: iso(Number(BigInt(m[3]) >> 32n) * 1000),
			images: m[2] === "photo" && cover ? [cover] : [],
			video: m[2] === "video" ? { thumbnail: cover } : null,
		};
	}

	// ---- Tumblr ------------------------------------------------------------------

	const TUMBLR_POST = /^https:\/\/(?:www\.tumblr\.com\/(?:blog\/view\/)?([\w-]+)\/(\d{6,})|([\w-]+)\.tumblr\.com\/post\/(\d{6,}))/;

	async function readTumblr() {
		const here = TUMBLR_POST.exec(location.href);
		const arts = [...document.querySelectorAll("article")].filter((a) => linksMatching(TUMBLR_POST, a).length);
		const box = (here && arts.find((a) => linksMatching(TUMBLR_POST, a).some((l) => (l.m[2] || l.m[4]) === (here[2] || here[4])))) || (here ? arts[0] : nearest(arts));
		const m = here || (box && linksMatching(TUMBLR_POST, box)[0].m);
		if (!m) return null;
		const blog = m[1] || m[3];
		const id = m[2] || m[4];
		const url = `https://www.tumblr.com/${blog}/${id}`;
		const meta = (await fetchMeta(url)) || {};
		const v = box ? videoIn(box) : null;
		const images = box ? pictures(box, /media\.tumblr\.com/, (img) => img.clientWidth < 160) : [];
		if (v && !v.thumbnail) v.thumbnail = images[0] || meta.image || "";
		return {
			platform: "tumblr",
			url,
			author: blog,
			handle: blog,
			text: clean(meta.text),
			publishedAt: iso(meta.published),
			images: v ? [] : images.length ? images : meta.image ? [meta.image] : [],
			video: v,
		};
	}

	// ---- The sites -----------------------------------------------------------------

	const SITES = [
		{ id: "instagram", name: "Instagram", match: (h) => /(^|\.)instagram\.com$/.test(h), read: readInstagram },
		{ id: "bluesky", name: "Bluesky", match: (h) => h === "bsky.app", read: readBluesky },
		{ id: "x", name: "X", match: (h) => /(^|\.)(x|twitter)\.com$/.test(h), read: readX },
		{ id: "threads", name: "Threads", match: (h) => /(^|\.)threads\.(net|com)$/.test(h), read: readThreads },
		{ id: "facebook", name: "Facebook", match: (h) => /(^|\.)facebook\.com$/.test(h), read: readFacebook },
		{ id: "linkedin", name: "LinkedIn", match: (h) => /(^|\.)linkedin\.com$/.test(h), read: readLinkedIn, pages: /^\/(?:pulse|learning|jobs|company|school|in|newsletters)\// },
		{ id: "tiktok", name: "TikTok", match: (h) => /(^|\.)tiktok\.com$/.test(h), read: readTikTok },
		{ id: "tumblr", name: "Tumblr", match: (h) => /(^|\.)tumblr\.com$/.test(h), read: readTumblr },
		{ id: "mastodon", name: "Mastodon", match: () => isMastodon(), read: readMastodon },
	];

	globalThis.SYSites = {
		/** The social site this page is on, or null for any other page. A LinkedIn article (and the like) is just a page. */
		here() {
			const site = SITES.find((s) => s.match(location.hostname));
			return site && !(site.pages && site.pages.test(location.pathname)) ? site : null;
		},
		instagram: { isPicture: isIgPicture, codeOf: igCodeOf, read: readInstagram },
	};
})();
