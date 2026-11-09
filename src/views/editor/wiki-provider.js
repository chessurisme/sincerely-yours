// What controllers/note-links.js plugs in for `[[links]]`: the notes that can
// be linked, how to make one, and the capsule's icon. Kept apart from the
// editor plugin (wikilinks.js) so cards and the reader can use it without
// loading the editor (ProseMirror), which comes in only when someone writes.
import { typeIcon } from "../../models/card-types.js";

let provider = {
	notes: () => [], // [{ id, title, label, kind, type }]
	create: async () => null, // (title) -> { id, title, label } | null
	resolve: () => null, // (target) -> { id, label, type } | null
};

export function setWikiProvider(p) {
	provider = { ...provider, ...p };
}

/** The provider as it is now (wikilinks.js asks each time, so a later setWikiProvider counts). */
export function wikiProvider() {
	return provider;
}

export function resolveWikilink(target) {
	return provider.resolve(target);
}

// Paper in a rounded box: Lucide "file-text" inside the capsule.
export const WIKI_ICON = `<svg class="wikilink__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`;

/** The capsule's icon: the paper for a note, the card type's own icon for a link card. */
export function wikiIcon(type) {
	return type ? typeIcon(type, "wikilink__icon") : WIKI_ICON;
}
