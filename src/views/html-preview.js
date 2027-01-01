// A saved web page in the file viewer: how it looks, in a locked frame, with
// its code a tap away. Nothing in it runs; someone who wants it all working
// downloads the file and opens it in a browser.
import "../styles/components/html-preview.css";
import { safePage } from "../utils/safe-page.js";

/** The preview of `html`; `code` is the elements that show it as written. */
export function htmlPreview(html, name, code) {
	const page = safePage(html);
	const box = document.createElement("div");
	box.className = "fileview__pdf";
	const head = document.createElement("div");
	head.className = "fileview__page-head";
	const note = document.createElement("p");
	note.textContent = page ? "Safe preview: code, links and web pictures are off. Download to use the full page." : "This page needs its code to show anything. Download it to open it in your browser.";
	head.append(note);
	box.append(head);
	if (!page) {
		box.append(...code);
		return box;
	}
	const frame = document.createElement("iframe");
	frame.className = "fileview__pdf-frame";
	// Every permission off: no scripts, forms, pop-ups or way into the app. Set before the page is.
	frame.setAttribute("sandbox", "");
	frame.referrerPolicy = "no-referrer";
	frame.title = `Preview of ${name}`;
	frame.srcdoc = page;
	const toggle = document.createElement("button");
	toggle.type = "button";
	toggle.className = "subs-view__toggle";
	const show = (codeOn) => {
		frame.hidden = codeOn;
		for (const el of code) el.hidden = !codeOn;
		toggle.textContent = codeOn ? "Show page" : "Show code";
	};
	toggle.addEventListener("click", () => show(!frame.hidden));
	head.append(toggle);
	box.append(frame, ...code);
	show(false);
	return box;
}
