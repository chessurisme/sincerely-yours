// A picture's layout in a note: full width, or at the left or right with the
// words beside it. Kept in the markdown as `{: .left}`, `{: .right}` or
// `{: .full}` right after the picture's `![…](…)`, the way a table keeps its
// options on a `{: …}` line. A picture with none is as it always was: at its
// own size, in the middle. Anything that turns a note into plain words drops
// the mark with the picture (utils/data-images.js, models/note.js: DATA_IMAGE_RE).

export const LAYOUTS = ["full", "left", "right"];

/** The mark for a layout, as written after the picture. */
export const layoutMark = (layout) => (LAYOUTS.includes(layout) ? `{: .${layout}}` : "");

/** The mark at the start of the words that follow a picture. */
export const LAYOUT_AFTER_RE = /^\{:\s*\.(full|left|right)\s*\}/;
