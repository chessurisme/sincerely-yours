// Pictures on cards: one picture, a gallery, a play badge.

export function imageEl(image, cls) {
	const img = document.createElement("img");
	img.className = cls;
	img.src = image.src;
	img.alt = image.alt;
	img.draggable = false;
	return img;
}

/** A card's single picture, with its caption (if it has one) underneath. */
export function captionedImage(image) {
	const img = imageEl(image, "card__image");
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

export function playBadge() {
	const badge = document.createElement("span");
	badge.className = "play-badge";
	badge.setAttribute("aria-hidden", "true");
	badge.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" /></svg>`;
	return badge;
}
