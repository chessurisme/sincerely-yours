// An uploaded recording or video, made ready for the AI on this device: its words
// (Whisper, whisper-worker.js) and, for a video, a few small pictures (frames.js).
// Loaded only when one is sent to the AI, or Settings > AI opens. docs/wiki/ai.md.
import { HEAR_CACHE } from "../../config/constants.js";
import { MAX_SECONDS, soundWindows, tidyCues } from "../../models/hearing.js";
import { noted } from "../../models/problems.js";

const RATE = 16000; // samples a second, as Whisper takes them

/** Whether Whisper is on this device already (nothing is downloaded to check). */
export async function whisperHere() {
	try {
		if (!(await caches.has(HEAR_CACHE))) return false;
		const keys = await (await caches.open(HEAR_CACHE)).keys();
		// Both halves: a download that stopped part way isn't here.
		return ["encoder", "decoder"].every((half) => keys.some((r) => r.url.includes(`/${half}_model`)));
	} catch (_) {
		return false; // no Cache Storage (a private window): it comes down again
	}
}

/** What Settings shows of Whisper: whether it is here, and a download it started ({ share, stop }). Every change is told as "sy-whisper". */
export const model = { here: false, download: null, error: "" };
const tell = () => window.dispatchEvent(new Event("sy-whisper"));

export async function checkWhisper() {
	model.here = await whisperHere();
	tell();
}

/** Brings Whisper down from Settings, before a recording needs it. Resolves true when it is here. */
export async function downloadWhisper() {
	if (model.download) return false;
	const mine = { share: 0, stop: null };
	model.download = mine;
	model.error = "";
	tell();
	try {
		await whisper({}, (stage, share) => {
			mine.share = share;
			tell();
		}, (stop) => (mine.stop = stop));
	} catch (e) {
		// Cancel stops it on purpose. The files that finished are kept.
		if (e.message !== "stopped") {
			noted("The Whisper download stopped", { part: "AI" })(e);
			model.error = navigator.onLine ? "The download stopped. Try again." : "No connection. Try again when you're online.";
		}
	}
	model.download = null;
	await checkWhisper();
	return model.here;
}

export const cancelWhisper = () => model.download?.stop();

/** Takes Whisper off this device. The words it already wrote down stay on their cards. */
export async function deleteWhisper() {
	await caches.delete(HEAR_CACHE);
	await checkWhisper();
}

/** A file's sound as one channel, or null when it has none (a silent video). */
async function soundOf(blob, kind) {
	const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
	const ctx = new Ctx(1, 1, RATE); // decodeAudioData brings the sound to the context's own rate
	let audio;
	try {
		audio = await ctx.decodeAudioData(await blob.arrayBuffer());
	} catch (e) {
		// A video with no sound can't be told from one whose sound this browser can't open: its pictures still go.
		if (kind === "video") return null;
		throw e;
	}
	const out = audio.getChannelData(0);
	for (let c = 1; c < audio.numberOfChannels; c++) {
		const more = audio.getChannelData(c);
		for (let i = 0; i < out.length; i++) out[i] = (out[i] * c + more[i]) / (c + 1);
	}
	return out;
}

/** Runs Whisper (or with no `samples`, only brings it down) in a worker that closes when done, so its memory is given back. `onStart` gets what stops it. */
function whisper(data, onProgress, onStart = () => {}) {
	return new Promise((resolve, reject) => {
		const w = new Worker(new URL("./whisper-worker.js", import.meta.url), { type: "module", name: "whisper" });
		const end = (fn, value) => {
			w.terminate();
			fn(value);
		};
		w.onmessage = ({ data: m }) => {
			if (m.op === "progress") onProgress(m.stage, m.total ? m.loaded / m.total : 0);
			else if (m.op === "done") end(resolve, m.result);
			else end(reject, new Error(m.error));
		};
		w.onerror = (e) => end(reject, new Error(e.message || "Whisper didn't start"));
		onStart(() => end(reject, new Error("stopped")));
		w.postMessage(data, data.samples ? [data.samples.buffer] : []);
	});
}

/**
 * The words said in a file. Resolves { cues, lang, status }: "ok", "silent" (no
 * talking), "too_long" or "failed". `onProgress(stage, share)` with stage "download" or "hear".
 */
export async function hearFile(blob, meta, onProgress) {
	const none = (status) => ({ cues: [], lang: "", status });
	if (meta.duration > MAX_SECONDS) return none("too_long");
	try {
		const sound = await soundOf(blob, meta.kind);
		if (!sound) return none("silent");
		if (sound.length / RATE > MAX_SECONDS) return none("too_long");
		const windows = soundWindows(sound, RATE);
		if (!windows.length) return none("silent");
		// A copy: the browser keeps the decoded sound's own memory.
		const { cues, lang } = await whisper({ samples: sound.slice(), windows, rate: RATE }, onProgress);
		const said = tidyCues(cues);
		return said.length ? { cues: said, lang, status: "ok" } : none("silent");
	} catch (e) {
		noted("The words in a recording could not be written down", { part: "AI" })(e);
		return none("failed");
	}
}
