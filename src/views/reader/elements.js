// The reader's elements. The reader (#/note/<id>) shows the whole card, a
// note of your own beside it (saved with the card as `annotation`), and its
// metadata at the end.
import { showDefinition } from "../definition-sheet.js";
import { $ } from "../dom.js";
import { createLazyBodyEditor } from "../editor/lazy-editor.js";

export const reader = $("#reader");
export const readerDoc = $("#reader-doc");
export const readerEyebrow = $("#reader-eyebrow");
export const readerTitle = $("#reader-title");
export const readerBody = $("#reader-body");
export const readerMeta = $("#reader-meta");
export const readerBoxes = $("#reader-boxes");
export const readerAtts = $("#reader-atts");
export const readerHead = $("#reader-head");
export const readerNotes = $("#reader-notes");
export const readerNotesToggle = $("#reader-notes-toggle");
export const readerNotesHint = $("#reader-notes-hint");
export const readerAnnotation = $("#reader-annotation");
// The note's toolbar ends with the pane's More button (Copy, Download, …), after a line.
export const annotationEditor = createLazyBodyEditor(readerAnnotation, { onDefine: (w) => showDefinition(w), dock: true, dockEnd: $("#reader-notes-tools") });
export const readerSaved = $("#reader-saved");
export const readerTitleInput = $("#reader-title-input");
export const readerEditBody = $("#reader-edit-body");
// Editing a saved card keeps the same row of styles and blocks as a new note, over the text.
export const readerEditor = createLazyBodyEditor(readerEditBody, { onDefine: (w) => showDefinition(w), dock: true, dockClass: "reader__edit-dock", dockWhileEditing: true });
export const readerDivider = $("#reader-divider");
export const readerEyebrowText = $("#reader-eyebrow-text");
export const readerSource = $("#reader-source");
export const readerDesc = $("#reader-desc");
export const readerLead = $("#reader-lead");
export const readerFacts = $("#reader-facts");
export const readerVideo = $("#reader-video");
export const readerVersions = $("#reader-versions");
export const readerOld = $("#reader-old");
export const readerShowNotes = $("#reader-show-notes");
export const readerShowComments = $("#reader-show-comments");
export const readerCommentCount = $("#reader-comment-count");
export const readerComments = $("#reader-comments");
export const readerTocBtn = $("#reader-toc-btn");
export const readerSortBtn = $("#reader-sort-btn");
export const readerTextBtn = $("#reader-text-btn");
export const readerPageNumsBtn = $("#reader-page-nums-btn");
export const readerToc = $("#reader-toc");
export const readerTocList = $("#reader-toc-list");
export const readerBookmarksBtn = $("#reader-bookmarks-btn");
export const readerBookmarksPanel = $("#reader-bookmarks");
export const readerBookmarkList = $("#reader-bookmark-list");
export const readerReadtime = $("#reader-readtime");
export const readerProgress = $("#reader-progress");

export const readerSummary = $("#reader-summary");
export const readerTags = $("#reader-tags");

export const notesMore = $("#reader-notes-more");
export const notesMenu = $("#reader-notes-menu");
