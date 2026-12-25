// YouTube videos.
import { imageAsDataURL } from "./image-data.js";
import { ArticleError } from "./page.js";
import { videoLength } from "./video-length.js";

/**
 * A YouTube video's card details: { title, description (the channel), url,
 * videoId, image, media (its length, when its page gives one) }. Uses YouTube's public oEmbed endpoint; the thumbnail is
 * the full-size one when the video has it, the standard one otherwise.
 * Throws ArticleError.
 */
export async function fetchYouTube({ id, short }) {
	const watch = `https://www.youtube.com/watch?v=${id}`;
	let data;
	try {
		const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`);
		// 400 / 401 / 403 / 404: no such video, private, or not embeddable.
		if (!res.ok) throw new ArticleError(`YouTube answered ${res.status}`, res.status >= 400 && res.status < 500);
		data = await res.json();
	} catch (e) {
		if (e instanceof ArticleError) throw e;
		throw new ArticleError("Could not reach YouTube", false);
	}
	const length = videoLength(watch);
	// A Short has a tall thumbnail of its own ("oar"); the usual ones are 16:9.
	const image =
		(short && (await imageAsDataURL(`https://i.ytimg.com/vi/${id}/oardefault.jpg`))) ||
		(await imageAsDataURL(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`)) ||
		(await imageAsDataURL(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`));
	return {
		kind: "youtube",
		source: "YouTube",
		license: "",
		title: data.title || "YouTube video",
		description: data.author_name || "",
		url: watch,
		videoId: id,
		image,
		...((await length) ? { media: { duration: await length } } : {}),
		body: null, // the note keeps its link as its text
	};
}
