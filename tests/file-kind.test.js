import test from "node:test";
import assert from "node:assert/strict";
import { fileKind } from "../src/models/attachments.js";
import { shortName } from "../src/models/on-this-day.js";

test("a file the app can't show still says what it is", () => {
	assert.deepEqual(fileKind("Project backup.zip", "application/zip"), { family: "archive", label: "ZIP archive" });
	assert.deepEqual(fileKind("site.tar.gz"), { family: "archive", label: "TAR.GZ archive" });
	assert.deepEqual(fileKind("Resume.docx"), { family: "doc", label: "DOCX document" });
	assert.deepEqual(fileKind("Budget.XLSX"), { family: "sheet", label: "XLSX spreadsheet" });
	assert.deepEqual(fileKind("app-release.apk"), { family: "app", label: "APK app installer" });
	assert.deepEqual(fileKind("Paper.pdf"), { family: "pdf", label: "PDF document" });
});

test("an unknown file is called by its extension, or just File", () => {
	assert.deepEqual(fileKind("save.xyz"), { family: "other", label: "XYZ file" });
	assert.deepEqual(fileKind("mystery", ""), { family: "other", label: "File" });
});

test("a card of only files is called by its first file", () => {
	const n = { id: "a", title: "", body: "", attachments: [{ id: "f", name: "Backup.zip", type: "", size: 1, kind: "file" }] };
	assert.equal(shortName(n), "Backup.zip");
	assert.equal(shortName({ ...n, title: "Mine" }), "Mine");
});
