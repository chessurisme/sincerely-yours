// What the app's music player is playing: a note's id, or "" (controllers/music-player.js).
// Where in the song it is, as its player last said: `pos` seconds at `posAt`
// (performance.now()), going on unless `paused`; `known` once any player
// has said (Apple Music and Deezer never do). `scope`: the Index whose music is
// playing (its id), or "" for everything saved. `video`: in a YouTube album or
// playlist, the song it's on, when known.
export const nowPlaying = { id: "", pos: 0, posAt: 0, paused: true, known: false, video: "", scope: "" };

/** Where the song is now, in seconds, or -1 when its player doesn't say. */
export function playingTime() {
	if (!nowPlaying.id || !nowPlaying.known) return -1;
	const now = typeof performance !== "undefined" ? performance.now() : Date.now();
	return nowPlaying.pos + (nowPlaying.paused ? 0 : Math.max(0, now - nowPlaying.posAt) / 1000);
}

/** The player says where the song is (seconds) and whether it's going. */
export function heardTime(seconds, paused) {
	if (!Number.isFinite(seconds)) return;
	nowPlaying.pos = Math.max(0, seconds);
	nowPlaying.posAt = typeof performance !== "undefined" ? performance.now() : Date.now();
	if (typeof paused === "boolean") nowPlaying.paused = paused;
	nowPlaying.known = true;
}

/** A new song, or none: nothing known about where it is yet. */
export function forgetTime() {
	Object.assign(nowPlaying, { pos: 0, posAt: 0, paused: true, known: false });
}
