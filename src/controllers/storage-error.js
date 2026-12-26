// The sheet shown when the app can't open (main.js: boot failed). It says what
// went wrong in plain words (models/storage-rescue.js: bootErrorKind), and
// offers three ways out: Try again, Download what's here (whatever the
// database still lets us read, services/storage-rescue.js, loaded on tap) and
// Reset the app (services/app-reset.js), which is locked behind a typed phrase
// and offers the download first. Kept small: it is in the first load, since a
// failed download of the app's parts is one reason it shows.
import { report } from "../models/problems.js";
import { bootErrorKind, bootErrorWords, errorLine, isResetPhrase, RESET_PHRASE, rescueFileName } from "../models/storage-rescue.js";
import { resetApp } from "../services/app-reset.js";
import { showSheet, toast } from "../views/components/sheet.js";

let lastError = null;
let downloaded = false;

function el(tag, cls, text) {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
}

function save(blob, name) {
	const url = URL.createObjectURL(blob);
	const a = Object.assign(document.createElement("a"), { href: url, download: name });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Reads what it can and saves the rescue ZIP. Resolves true once saved. */
async function downloadWhatsHere(back = () => showStorageError(lastError)) {
	showSheet({ title: "Getting your notes", text: "Reading what's saved on this device. This can take a minute when there are many pictures.", dismissible: false });
	try {
		const { buildRescue } = await import("../services/storage-rescue.js");
		const out = await buildRescue();
		// An empty file would only look like a backup.
		if (out.cards || out.files) {
			save(out.blob, rescueFileName());
			downloaded = true;
		}
		const files = out.files ? ` and ${out.files} picture${out.files === 1 ? "" : "s"} or file${out.files === 1 ? "" : "s"}` : "";
		const some = out.problems.length ? " Some parts couldn't be read; the file's README says which." : "";
		showSheet({
			title: out.cards ? "Your notes are downloaded" : "Nothing to download",
			text: out.cards
				? `The ZIP has ${out.cards} card${out.cards === 1 ? "" : "s"}${files}. Keep it safe. Settings > Data > Import brings it back.${some}`
				: `No cards could be read on this device.${some} If you used Google Drive backup, your cards are still there.`,
			dismissible: false,
			actions: [{ label: "Back", style: "dark", onClick: back }],
		});
		return true;
	} catch (e) {
		report("What is on this device could not be downloaded", e, { part: "Recovery" });
		showSheet({
			title: "The download didn't work",
			text: `${errorLine(e) || "Nothing could be read."} If you used Google Drive backup, your cards are still there.`,
			dismissible: false,
			actions: [{ label: "Back", style: "dark", onClick: back }],
		});
		return false;
	}
}

/** The reset sheet: the download offered first, then a typed phrase to unlock. */
function askReset() {
	const content = el("div", "boot-reset");
	const first = el("button", "btn btn--ghost boot-reset__download", downloaded ? "Download what's here again" : "Download what's here first");
	first.type = "button";
	first.addEventListener("click", () => downloadWhatsHere(askReset));
	const label = el("label", "sheet__text confirm-label");
	label.htmlFor = "boot-reset-input";
	label.append("To go on, type ", el("strong", "", RESET_PHRASE), " below.");
	const input = el("input", "confirm-input");
	Object.assign(input, { id: "boot-reset-input", type: "text", autocomplete: "off", spellcheck: false, placeholder: RESET_PHRASE });
	input.setAttribute("autocapitalize", "off");
	const go = el("button", "btn btn--white", "Erase and reset the app");
	go.type = "button";
	go.disabled = true;
	input.addEventListener("input", () => { go.disabled = !isResetPhrase(input.value); });
	input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !go.disabled) go.click(); });
	go.addEventListener("click", async () => {
		if (!isResetPhrase(input.value)) return;
		go.disabled = true;
		go.textContent = "Erasing…";
		try {
			await resetApp();
			location.replace(location.pathname);
		} catch (e) {
			report("The app could not be reset", e, { part: "Recovery" });
			go.textContent = "Erase and reset the app";
			go.disabled = false;
			toast(e?.message || "The reset didn't finish. Try again.", 6000);
		}
	});
	const back = el("button", "btn btn--ghost", "Back");
	back.type = "button";
	back.addEventListener("click", () => showStorageError(lastError));
	const row = el("div", "sheet__actions");
	row.append(back, go);
	content.append(first, label, input, row);
	showSheet({
		tone: "danger",
		title: "Reset the app?",
		text: "This erases every card, picture and setting on this device, and signs you out here. It can't be undone. Your Google Drive backup is not touched: sign in again to bring your cards back from it.",
		content,
		dismissible: false,
	});
}

/** Shows the error sheet for `err`, the reason the app couldn't open. */
export function showStorageError(err) {
	lastError = err;
	const { title, text } = bootErrorWords(bootErrorKind(err));
	const line = errorLine(err);
	let content;
	if (line) {
		content = el("details", "boot-error__why");
		content.append(el("summary", "", "What went wrong"), el("code", "", line));
	}
	showSheet({
		title,
		text,
		content,
		dismissible: false,
		actions: [
			{ label: "Try again", style: "dark", onClick: () => location.reload() },
			{ label: "Download what's here", style: "outline", onClick: () => downloadWhatsHere() },
			{ label: "Reset the app…", style: "outline-danger", onClick: askReset },
		],
	});
}
