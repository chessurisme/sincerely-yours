// A few small pictures of a video, for the AI to see what its words don't say: up to
// 20 moments where the scene changes, four to a sheet (the AI takes 6 pictures at
// most). All on this device. docs/wiki/ai.md.
import { FRAMES_A_SHEET, lookTimes, pickScenes } from "../../models/hearing.js";
import { noted } from "../../models/problems.js";
import { timecode } from "../../utils/subtitles.js";

const SIDE = 640; // a frame's longer side on its sheet
const LOOK = 24; // a frame's side when two are compared
const WAIT_MS = 8000;

/** Waits for the video to say `event`; rejects when it fails or takes too long. */
function told(video, event) {
	return new Promise((resolve, reject) => {
		const stop = new AbortController();
		const end = (fn, value) => {
			clearTimeout(timer);
			stop.abort();
			fn(value);
		};
		const timer = setTimeout(() => end(reject, new Error(`The video took too long (${event})`)), WAIT_MS);
		video.addEventListener(event, () => end(resolve), { signal: stop.signal });
		video.addEventListener("error", () => end(reject, new Error("The video could not be opened")), { signal: stop.signal });
	});
}

async function seek(video, seconds) {
	const there = told(video, "seeked");
	video.currentTime = seconds;
	await there;
}

function canvasOf(w, h) {
	const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
	return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: w === LOOK }) };
}

/** How much two small copies differ, 0 to 255. */
function change(a, b) {
	let sum = 0;
	for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
	return sum / ((a.length / 4) * 3);
}

/** The sheets of a video's frames (JPEG files), each frame with its time in the corner; [] when it can't be read. */
export async function frameSheets(blob) {
	const url = URL.createObjectURL(blob);
	const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto" });
	try {
		const ready = told(video, "loadeddata");
		video.src = url;
		await ready;
		// A video recorded in a browser doesn't say how long it is until its end is looked for.
		if (video.duration === Infinity) await seek(video, 1e9);
		const { videoWidth: vw, videoHeight: vh, duration } = video;
		if (!vw || !vh || !Number.isFinite(duration)) return [];
		const times = lookTimes(duration);
		const { ctx: look } = canvasOf(LOOK, LOOK);
		const changes = [];
		let before = null;
		for (const t of times) {
			await seek(video, t);
			look.drawImage(video, 0, 0, LOOK, LOOK);
			const now = look.getImageData(0, 0, LOOK, LOOK).data;
			changes.push(before ? change(before, now) : 0);
			before = now;
		}
		const picked = pickScenes(changes).map((i) => times[i]);
		const scale = Math.min(1, SIDE / Math.max(vw, vh));
		const w = Math.round(vw * scale);
		const h = Math.round(vh * scale);
		const sheets = [];
		for (let i = 0; i < picked.length; i += FRAMES_A_SHEET) {
			const some = picked.slice(i, i + FRAMES_A_SHEET);
			const { canvas, ctx } = canvasOf(some.length > 1 ? w * 2 : w, some.length > 2 ? h * 2 : h);
			ctx.fillStyle = "#fff";
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.font = "600 22px sans-serif";
			ctx.textBaseline = "top";
			for (const [k, t] of some.entries()) {
				await seek(video, t);
				const x = (k % 2) * w;
				const y = Math.floor(k / 2) * h;
				ctx.drawImage(video, x, y, w, h);
				const label = timecode(t);
				ctx.fillStyle = "#000";
				ctx.fillRect(x, y, ctx.measureText(label).width + 16, 34);
				ctx.fillStyle = "#fff";
				ctx.fillText(label, x + 8, y + 7);
			}
			sheets.push(await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85)));
		}
		return sheets.filter(Boolean);
	} catch (e) {
		return noted("Pictures could not be taken from a video", { part: "AI", level: "warn" }, [])(e);
	} finally {
		video.removeAttribute("src");
		video.load();
		URL.revokeObjectURL(url);
	}
}
