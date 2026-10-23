// Keeping a picture from the web in the note, as a data URL.
import { fileToDataURL } from "../../utils/image-compress.js";

/** An image's data URL, compressed like any note's picture; "" when it can't be read (offline, or the site doesn't allow it). */
export async function imageAsDataURL(url) {
	if (!/^https:\/\//i.test(url || "")) return "";
	try {
		const res = await fetch(url);
		if (!res.ok) return "";
		const blob = await res.blob();
		// A page where a picture should be (an error page, a sign-in wall) isn't one.
		if (blob.type && !blob.type.startsWith("image/")) return "";
		return await fileToDataURL(new File([blob], "lead", { type: blob.type || "image/jpeg" }));
	} catch (_) {
		return "";
	}
}
