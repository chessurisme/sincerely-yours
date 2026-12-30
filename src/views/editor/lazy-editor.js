// The body editor (body-editor.js, built on ProseMirror) is a big download,
// and the home screen doesn't need it until someone writes. This stands in
// for it with the same methods: the editor's code comes in the first time one
// is mounted (or earlier, when the app is idle: preloadEditor), and from then
// on every call goes straight through, with no wait.
import { loadMath } from "../../utils/tex.js";

let mod = null;
let loading = null;

/** Loads the editor's code (and KaTeX, which its math needs). Safe to call often. */
export function preloadEditor() {
	if (!loading) {
		loading = Promise.all([import("./body-editor.js"), loadMath()]).then(([m]) => (mod = m));
		// A failed download (offline, first visit) may be tried again on the next mount.
		loading.catch(() => (loading = null));
	}
	return loading;
}

/** Same arguments and methods as createBodyEditor(). */
export function createLazyBodyEditor(root, options) {
	let real = null;
	// Each mount gets a number, so a destroy() or a newer mount while the code
	// is still coming in wins over the older mount.
	let turn = 0;

	const ensure = () => (real ||= mod.createBodyEditor(root, options));

	async function mount(markdown, opts = {}) {
		const mine = ++turn;
		if (!mod) await preloadEditor();
		if (mine !== turn) return;
		return ensure().mount(markdown, opts);
	}

	return {
		mount,
		getMarkdown: () => (real ? real.getMarkdown() : ""),
		hasPicture: () => (real ? real.hasPicture() : false),
		getText: () => (real ? real.getText() : ""),
		getTasks: () => (real ? real.getTasks() : { done: 0, total: 0 }),
		snapshot: () => real?.snapshot(),
		focus: (options) => real && real.focus(options),
		destroy: () => {
			turn++;
			if (real) real.destroy();
		},
		appendMarkdown: (md) => real && real.appendMarkdown(md),
		insertBlock: (kind) => real && real.insertBlock(kind),
		setSortChecked: (on) => real && real.setSortChecked(on),
		setEditable: (on) => real && real.setEditable(on),
	};
}
