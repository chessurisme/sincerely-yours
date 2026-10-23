// The avatar in the top bar.
import { state } from "../models/state.js";
import { avatarImg, avatarLetter } from "./elements.js";

// The avatar shows the Google profile picture once signed in, otherwise an ampersand.
export function setAvatar() {
	const has = !!state.avatar;
	avatarImg.hidden = !has;
	avatarLetter.hidden = has;
	if (has && avatarImg.src !== state.avatar) avatarImg.src = state.avatar;
}
