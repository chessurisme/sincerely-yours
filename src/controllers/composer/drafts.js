// The Drafts button in the editor: drafts put aside, to switch to or delete,
// and "Start a new draft", which puts this one aside first (models/drafts.js).
// It's there while writing a new note, not while editing a card.
import { deleteDraft, draftName, keepWait, MAX_DRAFTS, putDraftAside, saveCurrentDraft, switchToDraft } from "../../models/drafts.js";
import { state } from "../../models/state.js";
import { isEmptyMarkdown } from "../../utils/markdown.js";
import { hideSheet, showSheet, toast } from "../../views/components/sheet.js";
import { refreshCollapsedHint } from "../../views/composer/composer.js";
import { editorBody, editorTitle } from "../../views/composer/elements.js";
import { $ } from "../../views/dom.js";
import { renderQuickNote } from "../../views/door.js";

const button = $("#editor-drafts");
const count = $("#editor-drafts-count");
let reopen = null; // opens the editor again on the draft now current (composer.js)

/** The button's look: only for a new note, with how many are put aside. */
export function syncDraftsButton() {
	button.hidden = !!state.editing;
	count.textContent = state.drafts.length ? String(state.drafts.length) : "";
	button.setAttribute("aria-label", state.drafts.length ? `Drafts (${state.drafts.length})` : "Drafts");
}

/** What's in the editor now, as the current draft. */
function takeEditor() {
	const body = editorBody.getMarkdown();
	state.draft = { ...state.draft, title: editorTitle.value.trim() ? editorTitle.value : "", body: isEmptyMarkdown(body) ? "" : body };
}

let saveTimer = 0;
function keepDraft() {
	// Closed (or turned to editing a card) since: closing kept the draft already.
	if (state.editing || !document.getElementById("editor").classList.contains("editor--open")) return;
	takeEditor();
	renderQuickNote();
	saveCurrentDraft();
}

/** While writing a new note, its words are kept a moment after each change. */
export function scheduleDraftSave() {
	if (state.editing) return;
	clearTimeout(saveTimer);
	saveTimer = setTimeout(keepDraft, keepWait(state.draft.body, 800));
}

/** Keeps the draft now, not in a moment: the page is going out of sight and may not come back. */
export function flushDraftSave() {
	if (!saveTimer) return;
	clearTimeout(saveTimer);
	saveTimer = 0;
	keepDraft();
}

const when = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function openDrafts() {
	takeEditor();
	const list = document.createElement("ul");
	list.className = "rows draft-pick";
	const draw = () => {
		list.replaceChildren(
			...state.drafts.map((d) => {
				const li = document.createElement("li");
				li.className = "draft-pick__item";
				const open = document.createElement("button");
				open.type = "button";
				open.className = "row draft-pick__row";
				open.dataset.draft = d.id;
				open.innerHTML = `<svg class="icon icon--16"><use href="#i-notebook-pen" /></svg><span class="row__label"></span><span class="row__value"></span>`;
				open.querySelector(".row__label").textContent = draftName(d);
				open.querySelector(".row__value").textContent = when(d.savedAt);
				const del = document.createElement("button");
				del.type = "button";
				del.className = "iconbtn draft-pick__delete";
				del.dataset.deleteDraft = d.id;
				del.setAttribute("aria-label", `Delete draft: ${draftName(d)}`);
				del.innerHTML = `<svg class="icon icon--16"><use href="#i-trash" /></svg>`;
				li.append(open, del);
				return li;
			}),
		);
	};
	draw();
	list.addEventListener("click", async (e) => {
		const del = e.target.closest("[data-delete-draft]");
		if (del) {
			await deleteDraft(del.dataset.deleteDraft);
			draw();
			syncDraftsButton();
			if (!state.drafts.length) hideSheet();
			return;
		}
		const pick = e.target.closest("[data-draft]");
		if (!pick) return;
		if (!(await switchToDraft(pick.dataset.draft))) {
			toast("This draft has files, so save it or remove them first");
			return;
		}
		hideSheet();
		reopen();
	});
	showSheet({
		title: "Drafts",
		text: state.drafts.length ? "Tap one to keep writing it. The one open now is kept here in its place." : "No drafts put aside yet. Start a new draft and this one waits here for you.",
		content: list,
		actions: [
			{
				label: "Start a new draft",
				style: "outline",
				onClick: async () => {
					if (state.draft.files.length) return toast("This draft has files, so save it or remove them first");
					if (state.drafts.length >= MAX_DRAFTS) return toast(`You can put aside up to ${MAX_DRAFTS} drafts`);
					if (!(await putDraftAside())) return toast("Write something first");
					reopen();
					toast("Put aside. It's in Drafts");
				},
			},
			{ label: "Done", style: "dark" },
		],
	});
}

/** `open()` shows the editor again with the current draft. */
export function initDrafts(open) {
	reopen = () => {
		open();
		syncDraftsButton();
		refreshCollapsedHint();
	};
	button.addEventListener("click", openDrafts);
	syncDraftsButton();
}
