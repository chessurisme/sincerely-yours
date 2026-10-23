// Text sizes, including the old names saved by earlier versions.

// Text sizes used to be named "small" (0.875x) / "medium" (1x) / "large"
// (1.125x); 1x is now the smallest, so map old saved values onto the new scale.
const TEXT_SIZES = ["1", "1.2", "1.3", "1.4", "1.5"];
const LEGACY_TEXT_SIZES = { small: "1", medium: "1", large: "1.2" };
export function normalizeTextSize(value) {
	if (TEXT_SIZES.includes(value)) return value;
	return LEGACY_TEXT_SIZES[value] || "1";
}
