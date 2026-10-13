// Wraps the Milkdown Crepe editor for the note body: WYSIWYG markdown with
// images (stored as base64 data URLs, since there is no server to host them)
// and text styles (bold, italic, headings, lists, quotes, links...).
//
// Built from `CrepeBuilder` with hand-picked features instead of importing
// the all-in-one `Crepe` class: that class statically pulls in every feature
// (including CodeMirror language data and KaTeX) regardless of which ones are
// enabled at runtime, which bloated the PWA's precached bundle by megabytes
// for capabilities this journal app doesn't use.
import { CrepeBuilder } from "@milkdown/crepe/builder";
import { blockEdit } from "@milkdown/crepe/feature/block-edit";
import { cursor } from "@milkdown/crepe/feature/cursor";
import { imageBlock } from "@milkdown/crepe/feature/image-block";
import { linkTooltip } from "@milkdown/crepe/feature/link-tooltip";
import { listItem } from "@milkdown/crepe/feature/list-item";
import { placeholder } from "@milkdown/crepe/feature/placeholder";
import { toolbar } from "@milkdown/crepe/feature/toolbar";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { imageBlockSchema } from "@milkdown/kit/component/image-block";
import { toggleLinkCommand } from "@milkdown/kit/component/link-tooltip";
import {
	addBlockTypeCommand,
	clearTextInCurrentBlockCommand,
	isMarkSelectedCommand,
	linkSchema,
	listItemSchema,
	wrapInBlockTypeCommand,
} from "@milkdown/kit/preset/commonmark";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { colorSwatchFeature } from "./color-swatch.js";
import { highlightFeature, highlightSchema, toggleHighlightCommand } from "./highlight-mark.js";
import { imageAttrsFixFeature } from "./image-attrs-fix.js";
import { fileToDataURL } from "./image-compress.js";
import { toggleUnderlineCommand, underlineFeature, underlineSchema } from "./underline-mark.js";
import {
	boldIcon,
	italicIcon,
	strikethroughIcon,
	codeIcon,
	linkIcon,
	highlighterIcon,
	underlineIcon,
	copyIcon,
	pencilIcon,
	trashIcon,
	checkIcon,
	imageIcon,
	typeIcon,
	h1Icon,
	h2Icon,
	h3Icon,
	h4Icon,
	h5Icon,
	h6Icon,
	quoteIcon,
	dividerIcon,
	bulletListIcon,
	orderedListIcon,
	todoListIcon,
	squareIcon,
	squareCheckIcon,
	plusIcon,
	gripVerticalIcon,
} from "./lucide-icons.js";

export function createBodyEditor(root) {
	let crepe = null;

	async function mount(markdown, { onChange } = {}) {
		if (crepe) {
			try {
				crepe.destroy();
			} catch (_) {
				/* already gone */
			}
			crepe = null;
		}
		root.innerHTML = "";
		const instance = new CrepeBuilder({ root, defaultValue: markdown || "" })
			.addFeature(imageAttrsFixFeature)
			.addFeature(cursor)
			.addFeature(listItem, {
				checkBoxCheckedIcon: squareCheckIcon,
				checkBoxUncheckedIcon: squareIcon,
			})
			.addFeature(linkTooltip, {
				linkIcon: copyIcon,
				editButton: pencilIcon,
				removeButton: trashIcon,
				confirmButton: checkIcon,
			})
			.addFeature(imageBlock, {
				onUpload: fileToDataURL,
				inlineImageIcon: imageIcon,
				inlineConfirmButton: checkIcon,
				blockImageIcon: imageIcon,
				blockCaptionIcon: typeIcon,
				blockConfirmButton: checkIcon,
			})
			.addFeature(blockEdit, {
				handleAddIcon: plusIcon,
				handleDragIcon: gripVerticalIcon,
				textGroup: {
					text: { icon: typeIcon },
					h1: { icon: h1Icon },
					h2: { icon: h2Icon },
					h3: { icon: h3Icon },
					h4: { icon: h4Icon },
					h5: { icon: h5Icon },
					h6: { icon: h6Icon },
					quote: { icon: quoteIcon },
					divider: { icon: dividerIcon },
				},
				listGroup: {
					bulletList: { icon: bulletListIcon },
					orderedList: { icon: orderedListIcon },
					taskList: { icon: todoListIcon },
				},
				advancedGroup: {
					image: { icon: imageIcon },
					codeBlock: { icon: codeIcon },
				},
			})
			.addFeature(toolbar, {
				boldIcon,
				italicIcon,
				strikethroughIcon,
				// Toolbar always adds its own "code" + "link" items to the
				// "function" group with no way to opt out of "code" via config,
				// so buildToolbar clears that group and rebuilds it as just
				// "link" — dropping code and adding our custom underline and
				// highlight marks to the "formatting" group instead, matching
				// the requested bold/italic/strikethrough/underline/highlight/link
				// layout.
				buildToolbar: (builder) => {
					builder
						.getGroup("formatting")
						.addItem("underline", {
							icon: underlineIcon,
							label: "Underline",
							active: (ctx) => ctx.get(commandsCtx).call(isMarkSelectedCommand.key, underlineSchema.type(ctx)),
							onRun: (ctx) => ctx.get(commandsCtx).call(toggleUnderlineCommand.key),
						})
						.addItem("highlight", {
							icon: highlighterIcon,
							label: "Highlight",
							active: (ctx) => ctx.get(commandsCtx).call(isMarkSelectedCommand.key, highlightSchema.type(ctx)),
							onRun: (ctx) => ctx.get(commandsCtx).call(toggleHighlightCommand.key),
						});
					builder.getGroup("function").clear().addItem("link", {
						icon: linkIcon,
						label: "Link",
						active: (ctx) => ctx.get(commandsCtx).call(isMarkSelectedCommand.key, linkSchema.type(ctx)),
						onRun: (ctx) => ctx.get(commandsCtx).call(toggleLinkCommand.key),
					});
				},
			})
			.addFeature(placeholder, { text: "Start typing here..." })
			.addFeature(highlightFeature)
			.addFeature(underlineFeature)
			.addFeature(colorSwatchFeature);
		if (onChange) {
			instance.on((api) => {
				api.markdownUpdated(() => onChange());
			});
		}
		await instance.create();
		crepe = instance;
	}

	function getMarkdown() {
		return crepe ? crepe.getMarkdown() : "";
	}

	function focus() {
		const el = root.querySelector('[contenteditable="true"]');
		if (el) el.focus({ preventScroll: true });
	}

	function destroy() {
		if (crepe) {
			try {
				crepe.destroy();
			} catch (_) {
				/* already gone */
			}
			crepe = null;
		}
		root.innerHTML = "";
	}

	function runCommand(fn) {
		if (!crepe) return;
		crepe.editor.action((ctx) => {
			fn(ctx);
			// Restore focus through the ProseMirror view itself, not a raw DOM
			// .focus() on the root — the latter doesn't sync the native cursor
			// to ProseMirror's own selection, so typed text after a command
			// (e.g. inserting a checkbox) could land in the wrong node.
			ctx.get(editorViewCtx).focus();
		});
	}

	function insertImage() {
		runCommand((ctx) => {
			ctx.get(commandsCtx).call(addBlockTypeCommand.key, { nodeType: imageBlockSchema.type(ctx) });
		});
	}

	function insertTaskList() {
		runCommand((ctx) => {
			const commands = ctx.get(commandsCtx);
			commands.call(clearTextInCurrentBlockCommand.key);
			commands.call(wrapInBlockTypeCommand.key, { nodeType: listItemSchema.type(ctx), attrs: { checked: false } });
		});
	}

	return { mount, getMarkdown, focus, destroy, insertImage, insertTaskList };
}
