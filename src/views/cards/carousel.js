// A carousel's slides: stacked on its card, side by side in the reader.
import * as attFiles from "../../services/attachments.js";
import * as attView from "../attachments.js";
import { addPictureColors } from "../reader/pictures.js";
import { cardPicture } from "../../services/card-thumbs.js";

/** A slide that can be shown: its file is kept in the note, or it has an address to show from. */
const showable = (s) => s && (typeof s.fileId === "string" || /^https:\/\//.test(s.src || ""));

/** A slide's picture, from the file kept in the note (or from its address, when there's none). */
function slideImage(slide, cls, viewer = false, files = []) {
	const video = slide.kind === "video";
	const img = document.createElement(video ? "video" : "img");
	img.className = cls;
	if (video) {
		img.controls = viewer;
		img.muted = true;
		img.loop = true;
		img.playsInline = true;
		img.preload = "metadata";
		img.setAttribute("aria-label", slide.caption || "Video slide");
	} else img.alt = slide.caption || "";
	// Pins on a slide know it by its file (its address changes each time it opens).
	img.dataset.pinKey = `slide:${slide.fileId || slide.src || ""}`;
	img.draggable = false;
	img.loading = "lazy";
	img.decoding = "async";
	if (typeof slide.fileId !== "string") {
		img.src = slide.src;
		return img;
	}
	const show = (url) => {
		if (viewer || video) img.src = url;
		else cardPicture(img, url, files.find((f) => f.id === slide.fileId));
	};
	attFiles.urlFor(slide.fileId).then((url) => {
		if (url) return show(url);
		if (/^https:\/\//.test(slide.src || "")) img.src = slide.src;
		attView.whenHere(slide.fileId, img, (later) => later && show(later));
	});
	return img;
}

export function carouselCardEl(n) {
	const slides = n.article.slides.filter(showable);
	const wrap = document.createElement("div");
	wrap.className = "carousel-card";
	const stack = document.createElement("div");
	stack.className = "carousel-card__stack";
	// The next two slides peek out; controls stay in the reader.
	if (slides[2]) stack.append(slideImage(slides[2], "carousel-card__slide carousel-card__slide--right", false, n.attachments));
	if (slides[1]) stack.append(slideImage(slides[1], "carousel-card__slide carousel-card__slide--left", false, n.attachments));
	if (slides[0]) stack.append(slideImage(slides[0], "carousel-card__slide carousel-card__slide--front", false, n.attachments));
	wrap.append(stack);
	return wrap;
}

/** A carousel in the reader: its slides side by side to swipe through, with dots that follow. `label` names them ("7 options"). */
export function carouselViewerEl(n, label = "") {
	const slides = n.article.slides.filter(showable);
	const wrap = document.createElement("div");
	wrap.className = "carousel";
	const track = document.createElement("div");
	track.className = "carousel__track";
	track.tabIndex = 0;
	track.setAttribute("aria-label", label || `${slides.length} pictures`);
	slides.forEach((s, i) => {
		const fig = document.createElement("figure");
		fig.className = "carousel__slide";
		fig.setAttribute("aria-label", `Picture ${i + 1} of ${slides.length}`);
		const img = slideImage(s, "carousel__image", true);
		fig.append(img);
		// Each slide's colors, in its corner, to copy (as on a picture card).
		if (s.kind !== "video") addPictureColors(img);
		if (s.caption && s.caption !== n.article.title) fig.append(Object.assign(document.createElement("figcaption"), { textContent: s.caption }));
		track.append(fig);
	});
	// Arrows on either side, there while the carousel is pointed at (or focused).
	const go = (dir) => {
		const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)) + dir;
		if (track.children[i]) track.children[i].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
	};
	const arrows = [-1, 1].map((dir) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = `carousel__arrow carousel__arrow--${dir < 0 ? "prev" : "next"}`;
		b.setAttribute("aria-label", dir < 0 ? "Previous picture" : "Next picture");
		b.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-chevron-${dir < 0 ? "left" : "right"}" /></svg>`;
		b.addEventListener("click", (e) => {
			e.stopPropagation();
			go(dir);
		});
		return b;
	});
	if (slides.length < 2) arrows.forEach((b) => (b.hidden = true));
	const dots = document.createElement("div");
	dots.className = "carousel__dots";
	const dotEls = slides.map((_, i) => {
		const d = document.createElement("button");
		d.type = "button";
		d.className = "carousel__dot";
		d.setAttribute("aria-label", `Picture ${i + 1}`);
		d.addEventListener("click", () => track.children[i].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }));
		dots.append(d);
		return d;
	});
	const mark = () => {
		const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
		dotEls.forEach((d, j) => d.classList.toggle("carousel__dot--on", j === i));
		arrows[0].disabled = i <= 0;
		arrows[1].disabled = i >= slides.length - 1;
		track.querySelectorAll("video").forEach((v) => {
			if (wrap.closest(".reader--open") && v.closest(".carousel__slide") === track.children[i]) v.play().catch(() => {});
			else v.pause();
		});
	};
	track.querySelectorAll("video").forEach((v) => v.addEventListener("loadeddata", mark));
	track.addEventListener("scroll", () => requestAnimationFrame(mark), { passive: true });
	requestAnimationFrame(mark);
	const stage = document.createElement("div");
	stage.className = "carousel__stage";
	stage.append(track, ...arrows);
	wrap.append(stage, dots);
	return wrap;
}
