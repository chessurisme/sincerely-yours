// The avatar in the top bar.
import { state } from "../models/state.js";
import { avatarImgs, avatarLetters } from "./elements.js";

// The avatar shows the Google profile picture once signed in, otherwise an ampersand.
export function setAvatar() {
	const has = !!state.avatar;
	avatarImgs.forEach((img) => {
		img.hidden = !has;
		if (has && img.src !== state.avatar) img.src = state.avatar;
	});
	avatarLetters.forEach((letter) => (letter.hidden = has));
}
