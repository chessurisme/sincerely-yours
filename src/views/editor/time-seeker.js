// What the reader plugs in for times in its notes pad (0:45 jumps the video):
// kept apart from the editor plugin (timecodes.js), so the reader can set it
// without loading the editor (ProseMirror).
let seeker = () => false; // (seconds) -> true when the video moved

export function setTimeSeeker(fn) {
	seeker = fn;
}

export function seekTo(seconds) {
	return seeker(seconds);
}
