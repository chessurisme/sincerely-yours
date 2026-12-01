// The link pop-up: a small centered window to set a link's words and address,
// with the address checked as you type and a way to open it, or to take the
// link off. Loaded the first time a link is made or changed (views/editor/menus.js).
import "../../styles/editor/popups.css";

let root = null;
let current = null;

const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};

/** What the address looks like to a reader: its site, or a hint while it is empty. */
function shown(raw, normalize) {
	const href = normalize(raw);
	if (!href) return { href: "", text: "Paste or type an address" };
	try {
		const u = new URL(href, location.href);
		return { href, text: u.host ? `${u.host}${u.pathname === "/" ? "" : u.pathname}` : href };
	} catch (_) {
		return { href, text: href };
	}
}

function build() {
	const dialog = el("div", "popup link-popup");
	dialog.hidden = true;
	dialog.innerHTML = `
		<div class="popup__backdrop" data-popup-close></div>
		<form class="popup__box popup__box--small" novalidate role="dialog" aria-modal="true" aria-labelledby="link-popup-title">
			<header class="popup__head">
				<h2 class="popup__title" id="link-popup-title">Link</h2>
				<button type="button" class="popup__x" data-popup-close aria-label="Close">
					<svg class="icon icon--16" aria-hidden="true"><use href="#i-x" /></svg>
				</button>
			</header>
			<label class="popup__field"><span>Text to show</span>
				<input class="popup__input" type="text" data-field="text" placeholder="The words that carry the link" autocomplete="off" />
			</label>
			<label class="popup__field"><span>Address</span>
				<input class="popup__input" type="url" data-field="href" placeholder="Paste a link" autocomplete="off" autocapitalize="off" spellcheck="false" />
			</label>
			<a class="link-popup__open" target="_blank" rel="noopener noreferrer">
				<svg class="icon icon--16" aria-hidden="true"><use href="#i-external-link" /></svg><span></span>
			</a>
			<footer class="popup__foot">
				<button type="button" class="btn btn--outline popup__remove" data-popup-remove>Remove link</button>
				<button type="button" class="btn btn--outline" data-popup-close>Cancel</button>
				<button type="submit" class="btn btn--dark">Apply</button>
			</footer>
		</form>`;
	document.body.append(dialog);
	return dialog;
}

const q = (s) => root.querySelector(s);

function drawOpen() {
	const open = q(".link-popup__open");
	const { href, text } = shown(q('[data-field="href"]').value, current.normalize);
	open.querySelector("span").textContent = text;
	open.classList.toggle("link-popup__open--off", !href);
	if (href) open.href = href;
	else open.removeAttribute("href");
}

function close(result) {
	if (!current) return;
	const state = current;
	current = null;
	root.hidden = true;
	document.documentElement.classList.remove("popup-open");
	if (result?.remove) state.onRemove?.();
	else if (result) state.onApply?.(result);
	state.onClose?.();
}

/**
 * Opens the pop-up. `text` and `href` are what the link has now (`href` empty for a new one);
 * `normalize(raw)` makes an address of what was typed. onApply({ text, href }), onRemove() and
 * onClose() say what happened.
 */
export function openLinkPopup({ text = "", href = "", normalize, onApply, onRemove, onClose }) {
	if (current) return;
	if (!root) {
		root = build();
		root.addEventListener("click", (e) => {
			if (!current) return;
			if (e.target.closest("[data-popup-close]")) close(null);
			else if (e.target.closest("[data-popup-remove]")) close({ remove: true });
		});
		root.addEventListener("input", () => current && drawOpen());
		q("form").addEventListener("submit", (e) => {
			e.preventDefault();
			if (!current) return;
			close({ text: q('[data-field="text"]').value, href: q('[data-field="href"]').value });
		});
		root.addEventListener("keydown", (e) => {
			if (!current) return;
			// Keys typed here are for the pop-up alone: the app's own shortcuts stay out.
			e.stopPropagation();
			if (e.key === "Escape") {
				e.preventDefault();
				close(null);
			}
		});
	}
	current = { onApply, onRemove, onClose, normalize };
	q('[data-field="text"]').value = text;
	q('[data-field="href"]').value = href;
	q(".popup__remove").hidden = !href;
	q("#link-popup-title").textContent = href ? "Edit link" : "Add link";
	root.hidden = false;
	document.documentElement.classList.add("popup-open");
	drawOpen();
	// A new link on selected words asks only for the address; an edit or an empty spot starts at the words.
	const field = q(`[data-field="${text && !href ? "href" : text ? "href" : "text"}"]`);
	field.focus({ preventScroll: true });
	field.select();
}
