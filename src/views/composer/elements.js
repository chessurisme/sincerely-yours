// The editor's elements (the composer at the bottom of the home screen).
import { showDefinition } from "../definition-sheet.js";
import { $ } from "../dom.js";
import { createLazyBodyEditor } from "../editor/lazy-editor.js";

export const editor = $("#editor");
export const editorOpenBtn = $("#editor-open");
export const editorHint = $("#editor-hint-text");
export const editorDate = $("#editor-date");
export const editorTitle = $("#editor-title");
export const editorBody = createLazyBodyEditor($("#editor-body"), { onDefine: (w) => showDefinition(w), dock: true });
export const editorSave = $("#editor-save");
export const editorShuffle = $("#editor-shuffle");
export const editorClose = $("#editor-close");
export const editorSplit = $("#editor-split");
export const editorImage = $("#editor-image");
export const editorCheckbox = $("#editor-checkbox");
export const editorAtts = $("#editor-atts");
export const editorFile = $("#editor-file");
export const editorAttach = $("#editor-attach");
