// The Retry button over a card picture that failed to load, loaded the first time one fails.
export function offerRetry(img) {
	const spot = img.parentElement;
	if (img.dataset.pic !== "failed" || !spot || spot.querySelector(":scope > .pic-retry")) return;
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "pic-retry";
	btn.innerHTML = `<svg class="icon icon--16" aria-hidden="true"><use href="#i-refresh" /></svg>Retry`;
	// Among the cards a card is one stop (views/cards/card.js: asOneItem): Retry is tapped, not tabbed to.
	if (img.closest(".card")) btn.tabIndex = -1;
	btn.addEventListener("click", (e) => {
		// Only the picture tries again: the card doesn't open.
		e.stopPropagation();
		e.preventDefault();
		btn.remove();
		// The same picture again, loaded afresh (services/card-thumbs.js watches it).
		const src = img.src;
		img.dataset.pic = "loading";
		spot.classList.remove("pic-failed");
		img.removeAttribute("src");
		img.src = src;
	});
	spot.append(btn);
}
