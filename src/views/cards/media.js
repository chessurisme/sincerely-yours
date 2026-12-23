// Pictures on cards: one picture, a gallery, a play badge.
import { cardPicture } from "../../services/card-thumbs.js";
import { markLong } from "../long-picture.js";

// A card picture that failed to load gets a Retry button over its place.
// An image's error doesn't bubble, so it is caught on the way down, then read
// once the picture's own handler has said whether it really failed.
if (typeof document !== "undefined") {
	document.addEventListener(
		"error",
		(e) => {
			const img = e.target;
			if (img instanceof HTMLImageElement) setTimeout(() => img.dataset.pic === "failed" && import("./pic-retry.js").then((m) => m.offerRetry(img)));
		},
		true,
	);
}

export function imageEl(image, cls) {
	const img = document.createElement("img");
	img.className = cls;
	// Before src: a picture far down the thread loads only when it comes near.
	img.loading = "lazy";
	img.decoding = "async";
	// A big picture kept in the card is shown from a small copy (services/card-thumbs.js).
	cardPicture(img, image.src);
	img.alt = image.alt;
	img.draggable = false;
	return img;
}

/** A card's single picture, with its caption (if it has one) underneath. */
export function captionedImage(image) {
	const img = imageEl(image, "card__image");
	markLong(img);
	if (!image.caption) return img;
	const figure = document.createElement("figure");
	figure.className = "card__figure";
	const caption = document.createElement("figcaption");
	caption.textContent = image.caption;
	figure.append(img, caption);
	return figure;
}

// A gallery shows up to four square tiles in two columns. Three images leave
// the fourth slot empty; five or more dim the fourth and count the rest.
export function galleryTiles(images) {
	const shown = images.length > 4 ? 3 : images.length;
	const tiles = images.slice(0, shown).map((img) => {
		const tile = document.createElement("div");
		tile.className = "gallery__tile";
		tile.append(imageEl(img, "gallery__image"));
		return tile;
	});
	if (images.length === 3) {
		const empty = document.createElement("div");
		empty.className = "gallery__tile gallery__tile--empty";
		tiles.push(empty);
	}
	if (images.length > 4) {
		const more = document.createElement("div");
		more.className = "gallery__tile gallery__tile--more";
		const count = document.createElement("span");
		count.className = "gallery__more";
		count.textContent = `+${images.length - 3}`;
		more.append(imageEl(images[3], "gallery__image"), count);
		tiles.push(more);
	}
	return tiles;
}

/**
 * A video link's player, playing: a video file in the browser's own player,
 * YouTube from youtube-nocookie.com, Vimeo, Dailymotion, TikTok and TED from their
 * own. Null when the card has nothing that plays.
 */
export function videoPlayerEl(a, cls, start = 0) {
	const m = a.media || {};
	if (m.provider === "file" && /^https?:\/\//.test(m.src || "")) {
		const v = document.createElement("video");
		v.className = cls;
		v.src = m.src;
		v.controls = true;
		v.autoplay = true;
		v.playsInline = true;
		return v;
	}
	const embed = /^https:\/\/(?:player\.vimeo\.com|www\.dailymotion\.com\/embed|www\.tiktok\.com\/embed|embed\.ted\.com\/talks)\//.test(m.embed || "") ? m.embed : "";
	// enablejsapi lets the reader send it seekTo (a time typed in a note); start is where it begins.
	const from = start > 0 ? `&start=${Math.floor(start)}` : "";
	const src = a.videoId ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(a.videoId)}?autoplay=1&rel=0&enablejsapi=1${from}` : embed;
	if (!src) return null;
	const frame = document.createElement("iframe");
	frame.className = cls;
	frame.src = src;
	frame.title = a.title;
	frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
	frame.allowFullscreen = true;
	frame.referrerPolicy = "strict-origin-when-cross-origin";
	return frame;
}

export function playBadge() {
	const badge = document.createElement("span");
	badge.className = "play-badge";
	badge.setAttribute("aria-hidden", "true");
	badge.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" /></svg>`;
	return badge;
}
