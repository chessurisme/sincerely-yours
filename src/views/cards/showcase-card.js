// Cards that are a picture of the thing with its name under it, like a
// shelf: a book (drawn as a book), a film (its poster on film stock), a
// product (with its price) and a record.
import { nowPlaying } from "../../models/now-playing.js";
import { priceLabel } from "../../utils/format.js";
import { imageEl } from "./media.js";
import { cdEl } from "./media-cards.js";

export function showcaseCardEl(n) {
	const a = n.article;
	const title = n.title || a.title;
	const wrap = document.createElement("div");
	// A TV show is drawn like a film, with a tag that says it's a series.
	wrap.className = `showcase showcase--${a.type === "tv" ? "movies" : a.type}`;
	// A song is a CD with its cover printed on it (silver when it has none).
	// It turns while the player plays it, like the reader's (controllers/music-player.js).
	if (a.type === "music") {
		const cd = cdEl(a.image);
		cd.dataset.musicId = n.id;
		cd.classList.toggle("cd--playing", nowPlaying.id === n.id);
		wrap.append(cd);
		return wrap;
	}
	const art = document.createElement("div");
	art.className = "showcase__art";
	if (a.image) art.append(imageEl({ src: a.image, alt: "" }, "showcase__image"));
	else {
		// No picture: a plain cover, typeset.
		const plain = document.createElement("div");
		plain.className = "showcase__plain";
		const t = document.createElement("span");
		t.className = "showcase__plain-title";
		t.textContent = title;
		plain.append(t);
		const by = a.type === "book" ? (a.book && a.book.authors && a.book.authors[0]) || "" : "";
		if (by) plain.append(Object.assign(document.createElement("span"), { className: "showcase__plain-by", textContent: by }));
		art.append(plain);
	}
	if (a.type === "product" && priceLabel(a.product)) {
		art.append(Object.assign(document.createElement("span"), { className: "showcase__price", textContent: priceLabel(a.product) }));
	}
	// A playlist's covers stack up behind it; the count sits on the front one.
	if (a.type === "playlist" && a.image) art.style.setProperty("--art", `url("${a.image.replace(/["\\\n]/g, "")}")`);
	if (a.type === "playlist" && a.music && Number.isFinite(a.music.count) && a.music.count > 0) {
		art.append(Object.assign(document.createElement("span"), { className: "showcase__count", textContent: `${a.music.count} track${a.music.count === 1 ? "" : "s"}` }));
	}
	if (a.type === "tv") art.append(Object.assign(document.createElement("span"), { className: "showcase__series", textContent: "Series" }));
	if (a.type === "album") art.prepend(Object.assign(document.createElement("span"), { className: "showcase__record" }));
	wrap.append(art);
	return wrap;
}

/** The name under a book, film, product or record: "Brand — Product", "Album — Artist", or the title. */
export function showcaseCaption(n) {
	const a = n.article;
	const title = n.title || a.title;
	const brand = a.type === "product" && a.product && typeof a.product.brand === "string" ? a.product.brand : "";
	const artist = a.music && typeof a.music.artist === "string" ? a.music.artist : "";
	return brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${brand} — ${title}` : artist ? `${title} — ${artist}` : title;
}
