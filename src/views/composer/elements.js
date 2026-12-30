// The editor's elements (the composer at the bottom of the home screen).
import { showDefinition } from "../definition-sheet.js";
import { $ } from "../dom.js";
import { createLazyBodyEditor } from "../editor/lazy-editor.js";
import { createTextSize } from "./text-size.js";

export const editor = $("#editor");
export const editorOpenBtn = $("#editor-open");
export const editorHint = $("#editor-hint-text");
export const editorDate = $("#editor-date");
export const editorTitle = $("#editor-title");
export const editorAttach = $("#editor-attach");
export const editorCanvas = $("#editor-canvas");
export const editorAi = $("#editor-ai");
export const editorBody = createLazyBodyEditor($("#editor-body"), { onDefine: (w) => showDefinition(w), dock: true, dockEnd: $("#editor-tools"), phoneBar: true, textSize: createTextSize(editor) });
export const editorSave = $("#editor-save");
export const editorClose = $("#editor-close");
export const editorAtts = $("#editor-atts");
export const editorFile = $("#editor-file");
