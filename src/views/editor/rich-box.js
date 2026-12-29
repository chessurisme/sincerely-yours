// A small writing box that starts as a textarea and turns into the rich body
// editor (the one the Notepad uses) once its code comes in: on the first
// point or focus, or when asked. Home's Quick Note and the reader's Cards tab
// share it, so both write the same rich text.

import { report } from "../../models/problems.js";

/**
 * Upgrades `textarea` in place. `onChange(markdown)` runs as the rich editor
 * changes; `onReady(rich, host, options)` once it has taken the textarea's place.
 * `initial()`, when given, is the text to start from instead of the textarea's.
 * `editor` goes to the body editor as it is made (its `dock`, the Notepad's toolbar row).
 * Returns { host, start, markdown(), clear(), focus() }.
 */
export function richBox(textarea, { className, label, placeholder, onChange, onReady, initial, idle = false, editor: made = {} } = {}) {
	const host = document.createElement("div");
	host.className = className;
	host.hidden = true;
	textarea.after(host);
	let rich = null;
	let started = null;
	const upgrade = async () => {
		const { createLazyBodyEditor, preloadEditor } = await import("./lazy-editor.js");
		await preloadEditor();
		const editor = createLazyBodyEditor(host, made);
		const options = { label, placeholder, onChange: () => onChange?.(editor.getMarkdown()) };
		const typing = document.activeElement === textarea;
		await editor.mount(initial?.() ?? textarea.value, options);
		rich = editor;
		textarea.hidden = true;
		host.hidden = false;
		onReady?.(editor, host, options);
		if (typing) editor.focus({ atEnd: true });
	};
	const start = () => {
		started ||= upgrade().catch((e) => { report("The full note editor did not load", e, { level: "warn", part: "App" }); started = null; });
		return started;
	};
	textarea.addEventListener("pointerenter", start, { once: true });
	textarea.addEventListener("focus", start, { once: true });
	if (idle) {
		if ("requestIdleCallback" in window) requestIdleCallback(start, { timeout: 8000 });
		else setTimeout(start, 4000);
	}
	return {
		host,
		start,
		markdown: () => (rich ? rich.getMarkdown() : textarea.value),
		clear: () => {
			textarea.value = "";
			if (rich) void rich.mount("", { label, placeholder, onChange: () => onChange?.(rich.getMarkdown()) });
		},
		focus: () => (rich ? rich.focus({ atEnd: true }) : textarea.focus()),
	};
}
