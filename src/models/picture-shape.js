// When a picture is long: taller than 9:16 or wider than 16:9. Up to there it
// shows whole; past it, a card shows its start with a fade, and the reader
// shows it large, to scroll through.

const LIMIT = 16 / 9;
// Sites round a 9:16 picture's size (Pinterest sends 673 x 1200), so a hair past still counts as 9:16.
const SLACK = 1.03;

/** "tall", "wide", or "" for a picture that shows whole (or whose size isn't known). */
export function longShape(w, h) {
	if (!(w > 0 && h > 0)) return "";
	if (h / w > LIMIT * SLACK) return "tall";
	if (w / h > LIMIT * SLACK) return "wide";
	return "";
}
