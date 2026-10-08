// Milkdown's image schemas validate `title`/`alt` as strings, but remark
// parses `![](url)` (no title) with `title: null` — so any image without a
// title throws a RangeError while the note loads. A standalone image takes
// the whole body down with it (the editor opens empty, and saving then wipes
// the note); an inline one is silently dropped. Images dragged in from the
// web, and uploaded images (stored as `![1.00](data:...)`), both hit this.
//
// This remark plugin fills in empty strings before Milkdown builds nodes. It
// covers "image-block" too in case the image-block remark plugin (which
// copies `title` into the block's caption) runs first.
import { $remark } from "@milkdown/kit/utils";

function normalizeImages(node) {
	if (node.type === "image" || node.type === "image-block") {
		if (node.title == null) node.title = "";
		if (node.alt == null) node.alt = "";
	}
	if (node.children) node.children.forEach(normalizeImages);
}

const remarkImageAttrsPlugin = $remark("remarkImageAttrs", () => () => normalizeImages);

export function imageAttrsFixFeature(editor) {
	editor.use(remarkImageAttrsPlugin);
}
