// Link cards. A note whose whole body is one link becomes a card for what's
// behind it:
//   - Wikipedia: the article — text, every picture with its caption, and the
//     description (CC BY-SA, credited). (wikipedia.js)
//   - YouTube: the video — title, channel, thumbnail; it plays in the reader.
//     (youtube.js)
//   - GitHub and Bitbucket: the repository — its README, stars, forks,
//     language, licence. (repos.js)
//   - Any other page: read by Firecrawl (firecrawl.js) when the link is new
//     enough and credits allow: the article or page, a summary, tags, cover,
//     author and date. Otherwise, for free: the article on it (Defuddle, or
//     Readability), or for a page that isn't an article, its title,
//     description and picture. (web.js, medium.js)
//   - And the kinds in their own files: music, fonts, books, films, pictures,
//     PDFs, videos, AI chats, Reddit threads and Substack Notes.
// Wikipedia, YouTube and GitHub are asked straight from the browser (they
// allow it); other pages go through /api/article, since sites don't let a
// browser read them from another origin. Everything is kept in the note, so
// the card works offline and syncs like any other note.
import { fetchChat, fetchReddit } from "./conversations.js";
import { fetchCarousel, fetchCommons, fetchImage, fetchPdf, fetchVideo } from "./files.js";
import { fetchFont } from "./font.js";
import { fetchBook, fetchMovie } from "./media.js";
import { fetchMusic } from "./music.js";
import { fetchBitbucket, fetchGitHub } from "./repos.js";
import { placeFromLink } from "./more-sites.js";
import { fetchSubstackNote } from "./substack.js";
import { fetchWeb, loadArticleTools } from "./web.js";
import { fetchWikipedia } from "./wikipedia.js";
import { fetchYouTube } from "./youtube.js";

/**
 * The card details behind a link from cardLink(). Throws ArticleError.
 * `opts.firecrawl`: the link may be read with Firecrawl; `opts.tried()` is
 * called when it is.
 */
export async function fetchCard(link, opts = {}) {
	// Pages (and the chats, threads and stories read like pages) are turned into
	// markdown through the editor's schema, which loads on first use.
	await loadArticleTools();
	if (link.kind === "youtube") return fetchYouTube(link);
	if (link.kind === "github") return fetchGitHub(link);
	if (link.kind === "ai-chat") return fetchChat(link, opts);
	if (link.kind === "reddit") return fetchReddit(link);
	if (link.kind === "substack-note") return fetchSubstackNote(link);
	if (link.kind === "book") return fetchBook(link);
	if (link.kind === "movies") return fetchMovie(link);
	if (link.kind === "file") return link.as === "commons" ? fetchCommons(link) : link.as === "pdf" ? fetchPdf(link.url) : fetchImage(link.url);
	if (link.kind === "video") {
		try {
			return await fetchVideo(link);
		} catch (e) {
			// A TED link that isn't a talk (a list of talks, a short link to an event) is still a page.
			if (link.provider === "TED" && e.permanent) return fetchWeb(link, opts);
			throw e;
		}
	}
	if (link.kind === "carousel") return fetchCarousel(link);
	if (link.kind === "music") return fetchMusic(link, opts);
	if (link.kind === "font") return fetchFont(link);
	if (link.kind === "bitbucket") return fetchBitbucket(link);
	// The newer sites' fetchers come down the first time one is needed.
	if (["gitlab", "gist", "hn", "stack"].includes(link.kind)) {
		const more = await import("./more-sites-fetch.js");
		return link.kind === "gitlab" ? more.fetchGitLab(link) : link.kind === "gist" ? more.fetchGist(link) : link.kind === "hn" ? more.fetchHackerNews(link) : more.fetchStack(link);
	}
	if (link.kind === "place") return placeFromLink(link);
	if (link.kind === "web") return fetchWeb(link, opts);
	return fetchWikipedia(link);
}
