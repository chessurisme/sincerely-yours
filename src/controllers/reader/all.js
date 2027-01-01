// Every part of the reader, set up once, the first time a card opens
// (controllers/reader/index.js loads this file). The order is the one the app
// always used: some parts must hear a tap before others.
import { watchReaderRoom } from "../../views/reader/content.js";
import { initReaderAnnotation } from "./annotation.js";
import { initReaderBookmarks } from "./bookmarks.js";
import { initReaderChecklist } from "./checklist.js";
import { initReaderChildCards } from "./child-cards.js";
import { initReaderComments } from "./comments.js";
import { initReaderDivider } from "./divider.js";
import { initReaderEditMode } from "./edit-mode.js";
import { initReaderExtras } from "./extras.js";
import { initReaderFeelings } from "./feelings-edit.js";
import { initReaderHighlights } from "./highlights.js";
import { initReaderLyrics } from "./lyrics.js";
import { initReaderMore } from "./more-menu.js";
import { initReaderNotesPane } from "./notes-pane.js";
import { initReaderPictureColors } from "./picture-colors.js";
import { initReaderPins } from "./pins.js";
import { initReaderPlainText } from "./plain-text.js";
import { initReader } from "./reader.js";
import { initReaderSameDay } from "./same-day.js";
import { initReaderSummaryEdit } from "./summary-edit.js";
import { initReaderTags } from "./tags.js";
import { initReaderTitleEdit } from "./title-edit.js";
import { initReaderToc } from "./toc.js";
import { initReaderTranscript } from "./transcript.js";
import { initReaderVersions } from "./versions.js";
import { initReaderHighlightBar } from "../../views/reader/highlight-bar.js";
import { initAiQuick } from "../../views/reader/ai-quick.js";
import { initViewerCaption } from "./caption.js";
import { initViewerColors } from "./viewer-colors.js";
// The picture viewer only opens from a card, so its styles come with the reader.
import "../../styles/components/image-viewer.css";
import "../../styles/reader/long-pictures.css";
import "../../styles/reader/summary.css";

export { closeReader, openReader } from "./reader.js";

export function initAll() {
	// Before initReader: a tap on a color circle copies it and goes no further.
	initReaderPictureColors();
	initViewerColors();
	initViewerCaption();
	initReaderExtras();
	initAiQuick();
	initReaderLyrics();
	initReaderTranscript();
	initReaderPins();
	initReader();
	initReaderChecklist();
	initReaderPlainText();
	initReaderTags();
	initReaderFeelings();
	initReaderSummaryEdit();
	initReaderTitleEdit();
	initReaderEditMode();
	initReaderMore();
	initReaderVersions();
	initReaderNotesPane();
	initReaderChildCards();
	initReaderSameDay();
	watchReaderRoom();
	initReaderComments();
	initReaderBookmarks();
	initReaderToc();
	initReaderDivider();
	initReaderAnnotation();
	initReaderHighlightBar();
	initReaderHighlights();
}
