// Previewing a card in place. A tap on a video or a sound opens its card, as
// any card does; a double-click plays it right there instead: a video link
// in its own player, a video kept in the note with its controls, a CD
// (a recording, or a song's preview) turning while it plays. A double-click
// on a file inside a note plays that file. Only one thing plays at a time.
import * as att from "../models/attachments.js";
import { canPreview, isLocalAudio, isLocalVideo, isSongLink, isVideo, soloFile } from "../models/note.js";
import { state } from "../models/state.js";
import { videoPlayerEl } from "../views/cards/media.js";
import { toast } from "../views/components/sheet.js";
import { songPreview } from "../views/reader/music.js";

let playing = null; // { card, stop }

/** Stop whatever card is previewing (the thread redraws, or another starts). */
export function stopPreview() {
	if (!playing) return;
	const { stop } = playing;
	playing = null;
	stop();
}

function begin(card, stop) {
	stopPreview();
	card.classList.add("card--previewing");
	playing = {
		card,
		stop: () => {
			card.classList.remove("card--previewing", "card--playing");
			stop();
		},
	};
}

/** A sound played from a card: the CD turns while it plays; it stops at the end. */
function playSound(card, src) {
	const audio = new Audio(src);
	begin(card, () => audio.pause());
	card.classList.add("card--playing");
	audio.addEventListener("ended", () => playing && playing.card === card && stopPreview());
	audio.play().catch(() => {
		stopPreview();
		toast("This can't play here");
	});
}

/** Previews the card `card` is; true when it did (or stopped one playing). */
export async function previewCard(card, e) {
	// The same card again: stop it.
	if (playing && playing.card === card) {
		stopPreview();
		return true;
	}
	const n = state.notes.find((x) => x.id === card.dataset.id);
	if (!n) return false;
	const body = card.querySelector(".card__body");
	if (isVideo(n)) {
		const player = videoPlayerEl(n.article, "card-preview__frame");
		if (!player) return false;
		const before = [...body.childNodes];
		begin(card, () => body.replaceChildren(...before));
		body.replaceChildren(player);
		return true;
	}
	if (isLocalVideo(n)) {
		const url = await att.urlFor(soloFile(n).id);
		if (!url) return toast("This video isn't on this device"), true;
		const media = body.querySelector(".card__video");
		const v = document.createElement("video");
		v.className = "card-preview__frame";
		v.src = url;
		v.controls = true;
		v.autoplay = true;
		v.playsInline = true;
		const before = [...media.childNodes];
		begin(card, () => {
			v.pause();
			media.replaceChildren(...before);
		});
		media.replaceChildren(v);
		return true;
	}
	if (isLocalAudio(n)) {
		const url = await att.urlFor(soloFile(n).id);
		if (!url) return toast("This recording isn't on this device"), true;
		playSound(card, url);
		return true;
	}
	if (isSongLink(n)) {
		// A song from YouTube or Spotify only opens (canPreview).
		if (!canPreview(n)) return false;
		const p = songPreview(n.article.music);
		if (!p) return false;
		if (p.audio) {
			playSound(card, p.audio);
			return true;
		}
		const frame = document.createElement("iframe");
		frame.className = "card-preview__frame card-preview__frame--music";
		frame.src = p.embed;
		frame.title = `${n.article.title} on ${n.article.music.service || n.article.source}`;
		frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
		frame.referrerPolicy = "strict-origin-when-cross-origin";
		begin(card, () => frame.remove());
		body.append(frame);
		return true;
	}
	// A note with files in it: play the video or recording under the pointer.
	const under = e && document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.matches && el.matches(".att--video, .att--audio") && card.contains(el));
	const file = under || card.querySelector(".att--video, .att--audio");
	const btn = file && file.querySelector(".att__play");
	if (btn) {
		stopPreview();
		btn.click();
		return true;
	}
	return false;
}
