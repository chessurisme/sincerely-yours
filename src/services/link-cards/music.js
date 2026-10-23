// Music cards: a song (music), an album, or a playlist, from Spotify, Apple
// Music, Deezer, SoundCloud, Bandcamp or YouTube Music, with the artwork,
// the track list (with 30-second previews where the service gives them) and
// the service's own player. All from free sources: oEmbed, the services'
// public embed pages and APIs, and the page's JSON-LD.
import { firecrawl } from "./firecrawl.js";
import { ArticleError, fetchPage, getJSON } from "./page.js";
import { duration as isoDuration, jsonLd, ldOf } from "./structured.js";

// ---- Which links -----------------------------------------------------------------

const TYPE_OF = { track: "music", song: "music", album: "album", playlist: "playlist" };

/** The song, album or playlist a link is: { kind: "music", service, what, id, url }, or null. */
export function musicLinkOf(url) {
	let m = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/i.exec(url);
	if (m) return { kind: "music", service: "Spotify", what: TYPE_OF[m[1].toLowerCase()], id: m[2], url };
	m = /^https?:\/\/(?:geo\.)?music\.apple\.com\/([a-z]{2})\/(album|playlist|song)\/[^/]*\/((?:pl\.)?[\w.-]+)(?:\?(?:[^#]*&)?i=(\d+))?/i.exec(url);
	if (m) return { kind: "music", service: "Apple Music", what: m[4] ? "music" : TYPE_OF[m[2].toLowerCase()], id: m[4] || m[3], country: m[1], url };
	m = /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?(track|album|playlist)\/(\d+)/i.exec(url);
	if (m) return { kind: "music", service: "Deezer", what: TYPE_OF[m[1].toLowerCase()], id: m[2], url };
	m = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/[\w-]+\/(sets\/)?[\w-]+/i.exec(url);
	if (m) return { kind: "music", service: "SoundCloud", what: m[1] ? "playlist" : "music", url };
	m = /^https?:\/\/[\w-]+\.bandcamp\.com\/(album|track)\/[\w-]+/i.exec(url);
	if (m) return { kind: "music", service: "Bandcamp", what: m[1] === "album" ? "album" : "music", url };
	m = /^https?:\/\/music\.youtube\.com\/watch\?(?:[^#]*&)?v=([\w-]{11})/i.exec(url);
	if (m) return { kind: "music", service: "YouTube Music", what: "music", id: m[1], url };
	m = /^https?:\/\/(music|www|m)\.youtube\.com\/(?:playlist\?(?:[^#]*&)?list=([\w-]+)|browse\/(MPREb_[\w-]+))/i.exec(url);
	if (m) {
		const album = !!m[3] || /^OLAK5uy_/.test(m[2] || "");
		return { kind: "music", service: m[1].toLowerCase() === "music" ? "YouTube Music" : "YouTube", what: album ? "album" : "playlist", id: m[2] || m[3], url };
	}
	return null;
}

const ms = (v) => (Number.isFinite(v) ? Math.round(v / 1000) : null);
const httpsOnly = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : "");

// ---- Services --------------------------------------------------------------------

/** Spotify: oEmbed for the name and artwork, the public embed page for the tracks and previews. */
async function spotify(link) {
	const o = await getJSON(`https://open.spotify.com/oembed?url=${encodeURIComponent(link.url)}`, "Spotify");
	const kind = link.what === "music" ? "track" : link.what;
	const embed = `https://open.spotify.com/embed/${kind}/${link.id}`;
	let entity = null;
	try {
		const data = await fetchPage(embed);
		const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(data.html);
		entity = m && JSON.parse(m[1]).props.pageProps.state.data.entity;
	} catch (_) {
		// No tracks then: the card still has its name, artwork and player.
	}
	const list = (entity && Array.isArray(entity.trackList) ? entity.trackList : []).map((t, i) => ({
		n: i + 1,
		title: t.title || "",
		artist: t.subtitle || "",
		duration: ms(t.duration),
		preview: httpsOnly(t.audioPreview && t.audioPreview.url),
	}));
	if (link.what === "music" && entity) list.push({ n: 1, title: entity.name || o.title, artist: entity.subtitle || "", duration: ms(entity.duration), preview: httpsOnly(entity.audioPreview && entity.audioPreview.url) });
	return {
		title: (entity && entity.name) || o.title || "",
		artist: (entity && entity.subtitle) || "",
		image: httpsOnly(o.thumbnail_url),
		released: entity && entity.releaseDate && entity.releaseDate.isoString ? entity.releaseDate.isoString : "",
		tracks: list.filter((t) => t.title),
		embed,
	};
}

/** Apple Music: the iTunes lookup API (artwork, tracks, genre, release, previews). */
async function apple(link) {
	const api = `https://itunes.apple.com/lookup?id=${encodeURIComponent(link.id)}&entity=song&country=${link.country || "us"}&limit=200`;
	if (link.what === "playlist") throw new ArticleError("Apple Music playlists aren't public", false);
	const data = await getJSON(api, "Apple Music").catch(async (e) => (e.permanent ? Promise.reject(e) : JSON.parse((await fetchPage(api)).html)));
	const results = data.results || [];
	const head = results.find((r) => r.wrapperType === "collection") || results.find((r) => r.wrapperType === "track");
	if (!head) throw new ArticleError("Apple Music has no such entry", true);
	const songs = results.filter((r) => r.wrapperType === "track" && r.kind === "song");
	const art = httpsOnly((head.artworkUrl100 || "").replace(/\/\d+x\d+bb\./, "/600x600bb."));
	const pick = link.what === "music" ? songs.filter((s) => String(s.trackId) === String(link.id)) : songs;
	return {
		title: link.what === "music" ? head.trackName || pick[0]?.trackName || "" : head.collectionName || "",
		artist: head.artistName || "",
		image: art,
		released: head.releaseDate || "",
		genre: head.primaryGenreName || "",
		tracks: pick.map((s, i) => ({ n: s.trackNumber || i + 1, title: s.trackName, artist: s.artistName, duration: ms(s.trackTimeMillis), preview: httpsOnly(s.previewUrl) })),
		embed: `https://embed.music.apple.com/${link.country || "us"}/${link.what === "music" ? "album" : link.what}/${link.what === "music" ? head.collectionId : link.id}${link.what === "music" ? `?i=${link.id}` : ""}`,
	};
}

/** Deezer: its public API (through the app's server; it doesn't allow browsers). */
async function deezer(link) {
	const kind = link.what === "music" ? "track" : link.what;
	const data = JSON.parse((await fetchPage(`https://api.deezer.com/${kind}/${link.id}`)).html);
	if (data.error) throw new ArticleError("Deezer has no such entry", true);
	const tracks = link.what === "music" ? [data] : (data.tracks && data.tracks.data) || [];
	return {
		title: data.title || "",
		artist: (data.artist && data.artist.name) || (data.creator && data.creator.name) || "",
		image: httpsOnly(data.cover_xl || data.picture_xl || (data.album && data.album.cover_xl)),
		released: data.release_date || "",
		genre: data.genres && data.genres.data && data.genres.data[0] ? data.genres.data[0].name : "",
		tracks: tracks.map((t, i) => ({ n: t.track_position || i + 1, title: t.title, artist: t.artist && t.artist.name, duration: Number(t.duration) || null, preview: httpsOnly(t.preview) })),
		embed: `https://widget.deezer.com/widget/auto/${kind}/${link.id}`,
	};
}

/** SoundCloud: its oEmbed (name, artwork, player). */
async function soundcloud(link) {
	const o = await getJSON(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(link.url)}`, "SoundCloud");
	const src = (/src="([^"]+)"/.exec(o.html || "") || [])[1] || "";
	return { title: (o.title || "").replace(/\s+by\s+[^]+$/, ""), artist: o.author_name || "", image: httpsOnly(o.thumbnail_url), tracks: [], embed: /^https:\/\/w\.soundcloud\.com\/player\//.test(src) ? src.replace(/&amp;/g, "&") : "" };
}

/** Bandcamp: the page's own JSON-LD (an album's tracks, a track's length). */
async function bandcamp(link) {
	const data = await fetchPage(link.url);
	const doc = new DOMParser().parseFromString(data.html, "text/html");
	const ld = ldOf(jsonLd(doc), "MusicAlbum") || ldOf(jsonLd(doc), "MusicRecording");
	if (!ld) throw new ArticleError("No music on that page", true);
	const list = ld.track && ld.track.itemListElement ? ld.track.itemListElement.map((x) => x.item || x) : [ld];
	const mins = (v) => {
		const d = isoDuration(v);
		const m = /(?:(\d+) hr )?(\d+) min/.exec(d);
		return m ? (+m[1] || 0) * 3600 + +m[2] * 60 : null;
	};
	return {
		title: ld.name || "",
		artist: (ld.byArtist && ld.byArtist.name) || "",
		image: httpsOnly([].concat(ld.image || [])[0]),
		released: ld.datePublished || "",
		tracks: list.map((t, i) => ({ n: i + 1, title: t.name, artist: "", duration: mins(t.duration), preview: "" })),
		embed: "",
	};
}

/** YouTube Music and YouTube playlists: oEmbed for name and artwork; the track list read with Firecrawl when allowed. */
async function youtube(link, opts) {
	const watch = link.what === "music" ? `https://www.youtube.com/watch?v=${link.id}` : `https://www.youtube.com/playlist?list=${link.id}`;
	const o = await getJSON(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, "YouTube").catch((e) => (e.permanent ? Promise.reject(e) : {}));
	let tracks = [];
	if (link.what !== "music" && opts.firecrawl) {
		try {
			opts.tried && opts.tried();
			const data = await firecrawl(`https://www.youtube.com/playlist?list=${link.id}`, { formats: ["markdown"] });
			const seen = new Set();
			for (const m of (data.markdown || "").matchAll(/\[([^\]\n]{2,200})\]\((https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})[^)\s]*)\)/g)) {
				if (seen.has(m[3]) || /^!\[/.test(m[1])) continue;
				seen.add(m[3]);
				tracks.push({ n: tracks.length + 1, title: m[1].replace(/\\(.)/g, "$1").trim(), artist: "", duration: null, preview: "", videoId: m[3] });
			}
		} catch (_) {
			tracks = [];
		}
	}
	return {
		title: o.title || (link.what === "album" ? "Album" : link.what === "playlist" ? "Playlist" : "Song"),
		artist: (o.author_name || "").replace(/\s*-\s*Topic$/, ""),
		image: httpsOnly(o.thumbnail_url).replace(/\/hqdefault\./, "/maxresdefault."),
		tracks,
		embed: link.what === "music" ? `https://www.youtube-nocookie.com/embed/${link.id}?autoplay=1` : `https://www.youtube-nocookie.com/embed/videoseries?list=${link.id}`,
	};
}

/**
 * A music card (song, album or playlist) from a link from musicLinkOf().
 * Throws ArticleError. `opts.firecrawl` lets a YouTube playlist's tracks be
 * read with Firecrawl (1 credit).
 */
export async function fetchMusic(link, opts = {}) {
	const get = { Spotify: spotify, "Apple Music": apple, Deezer: deezer, SoundCloud: soundcloud, Bandcamp: bandcamp, "YouTube Music": youtube, YouTube: youtube }[link.service];
	const r = await get(link, opts);
	if (!r.title) throw new ArticleError("Nothing found for that link", true);
	const type = link.what;
	const label = { music: "Song", album: "Album", playlist: "Playlist" }[type];
	return {
		kind: type,
		type,
		via: "api",
		provider: link.service,
		source: link.service,
		license: "",
		title: r.title,
		description: [r.artist, label].filter(Boolean).join(" · "),
		url: link.url,
		image: r.image,
		music: {
			service: link.service,
			artist: r.artist || "",
			released: r.released || "",
			genre: r.genre || "",
			tracks: r.tracks.slice(0, 300),
			count: r.tracks.length || null,
			embed: r.embed || "",
		},
		tags: r.genre ? [r.genre.toLowerCase()] : [],
		body: null,
	};
}
