// A remote picture that won't load while offline keeps its place as a quiet
// blank, and comes back by itself with the connection.
import { state } from "../models/state.js";
import { paintPicturesWaiting } from "../views/offline.js";

function picture(e) {
	const img = e.target;
	if (!(img instanceof HTMLImageElement) || !/^https?:/.test(img.src) || !(state.offline || !navigator.onLine)) return;
	img.classList.add("pic-offline");
	paintPicturesWaiting();
}

function onNetwork() {
	if (state.offline) {
		// Wi-Fi with no internet: pictures fail before the app learns it's offline.
		document.querySelectorAll("img").forEach((img) => {
			if (img.complete && !img.naturalWidth && /^https?:/.test(img.src)) img.classList.add("pic-offline");
		});
		paintPicturesWaiting();
		return;
	}
	document.querySelectorAll("img.pic-offline").forEach((img) => {
		img.classList.remove("pic-offline");
		// eslint-disable-next-line no-self-assign -- setting it again asks for it again
		img.src = img.src;
	});
	paintPicturesWaiting();
}

export function initOfflinePictures() {
	// "error" doesn't bubble, so it's caught on the way down.
	document.addEventListener("error", picture, true);
	window.addEventListener("sy-network", onNetwork);
}
