// Whisper, in its own worker so the page never waits for it: writes down the talking in a
// recording. The sound never leaves the device; the model comes down once, from Hugging
// Face, and is kept in Cache Storage. docs/wiki/ai.md.
import { pipeline, Tensor } from "@huggingface/transformers";
import { HEAR_CACHE, HEAR_MB, HEAR_MODEL } from "../../config/constants.js";
import { loadEngine, setUpEngine } from "../ai-engine.js";

setUpEngine(HEAR_CACHE);

// Every file's progress, added up as one download.
const files = new Map();
function progress(d) {
	if (!d || d.status !== "progress") return;
	files.set(`${d.name}/${d.file}`, [d.loaded || 0, d.total || 0]);
	const sum = (i) => [...files.values()].reduce((n, f) => n + f[i], 0);
	// The files start one after another, so their sizes so far would say nearly done too soon.
	postMessage({ op: "progress", stage: "download", loaded: sum(0), total: Math.max(sum(1), HEAR_MB * 1e6, sum(0)) });
}

/** The language spoken, as Whisper hears it: the library alone would take everything for English. */
async function languageOf(asr, samples) {
	const { input_features } = await asr.processor(samples);
	const config = asr.model.generation_config;
	const { logits } = await asr.model({ input_features, decoder_input_ids: new Tensor("int64", [BigInt(config.decoder_start_token_id)], [1, 1]) });
	let best = ["<|en|>", -Infinity];
	for (const [token, id] of Object.entries(config.lang_to_id)) if (logits.data[id] > best[1]) best = [token, logits.data[id]];
	return best[0].replace(/[<|>]/g, "");
}

/** Brings Whisper down if it isn't here, and gets it ready. */
async function load() {
	await loadEngine(progress);
	return pipeline("automatic-speech-recognition", HEAR_MODEL, { dtype: "q8", device: "wasm", progress_callback: progress });
}

/** Hears `samples` (16,000 a second) window by window. { cues: [{ start, end, text }], lang }. */
async function hear({ samples, windows, rate }) {
	const asr = await load();
	const cues = [];
	let lang = "";
	for (const [i, w] of windows.entries()) {
		postMessage({ op: "progress", stage: "hear", loaded: i, total: windows.length });
		const part = samples.slice(Math.round(w.from * rate), Math.round(w.to * rate));
		if (!lang) lang = await languageOf(asr, part);
		const { chunks } = await asr(part, { language: lang, task: "transcribe", return_timestamps: true });
		for (const { text, timestamp: [start, end] } of chunks || []) cues.push({ start: w.from + (start || 0), end: Math.min(w.to, w.from + (end ?? w.to - w.from)), text });
	}
	return { cues, lang };
}

self.onmessage = async (e) => {
	try {
		postMessage({ op: "done", result: e.data.samples ? await hear(e.data) : !!(await load()) });
	} catch (err) {
		postMessage({ op: "failed", error: String((err && err.message) || err) });
	}
};
