// Public configuration. The Client ID is meant to be public; the Client
// Secret from the downloaded JSON is NOT used by this app — never add it here.
export const GOOGLE_CLIENT_ID = '110234514002-pfkc13gl062k5rug14vgh7jbbfmpm14h.apps.googleusercontent.com';

// Narrow, non-sensitive scopes: profile name + the app's own hidden Drive folder.
export const GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/drive.appdata',
].join(' ');

export const BACKUP_FILE_NAME = 'sincerely-yours-backup.json';
export const LIVE_KEY_FILE = 'sincerely-yours-live-key.json';
export const EXPORT_SIGNATURE = 'sincerely-yours';
export const EXPORT_VERSION = 1;
export const DB_NAME = 'sincerely-yours';
export const DB_VERSION = 6; // 2-3: attachment files store; 4: Same Space stores; 5: safety copies; 6: daily copies

// ---- Same Space (models/space.js, services/space/) ------------------------
// Cards that feel close to a card, worked out on this device by small AI
// models (Transformers.js). Nothing a note says ever leaves the device: only
// the models come down, once, from Hugging Face.
export const SPACE_MIN_CARDS = 50; // Same Space opens once there are this many cards
export const SPACE_SHOWN = 24; // neighbors shown
export const SPACE_MATCH_MIN = 18; // a weak connection leaves an empty place rather than filling the list
export const SPACE_KEPT = 32; // neighbors kept per card: the 24 shown plus 8 spares
export const SPACE_VERSION = 2; // bump when the models or what a card gives them change (2: pictures' colors without the picture model)
// The models. Text: what a card is about (384 numbers). Pictures: what a
// picture looks like, in the same space as short text (512 numbers).
export const SPACE_TEXT_MODEL = 'Xenova/all-MiniLM-L6-v2';
export const SPACE_IMAGE_MODEL = 'Xenova/mobileclip_s0';
export const SPACE_DTYPE = 'q8';
// Rough download sizes in MB, shown before the real ones are known.
export const SPACE_TEXT_MB = 23;
export const SPACE_IMAGE_MB = 55;
export const SPACE_MODEL_CACHE = 'sy-space-models'; // Cache Storage name for the models and the AI engine
export const SPACE_ENGINE_PATH = '/space/ort/'; // the AI engine's files, served by the app (vite.config.js)
// Whisper (services/hear/): writes down the talking in an uploaded recording or video, on this device.
export const HEAR_MODEL = 'onnx-community/whisper-base'; // many languages; 'tiny' mishears too much outside English
export const HEAR_CACHE = 'sy-whisper'; // Cache Storage name for it
export const HEAR_MB = 90; // its download with the engine, said before it starts
// How much each thread counts (they add up to 1).
export const SPACE_WEIGHTS = { meaning: 0.35, look: 0.2, color: 0.12, mood: 0.15, tags: 0.07, box: 0.06, links: 0.03, time: 0.02 };
export const SPACE_BATCH = 8; // cards per AI batch
export const SPACE_IDLE_CLOSE_MS = 30 * 1000; // a worker with nothing to do closes after this
export const SPACE_MATH_CLOSE_MS = 5 * 60 * 1000; // the math worker is small: kept longer, so going from card to card doesn't read every card's numbers again
export const SPACE_SAVE_WAIT_MS = 3000; // a changed card is placed this long after its last save
export const SPACE_SYNC_EVERY_MS = 30 * 60 * 1000; // space.json goes to Drive at most this often
export const SPACE_FILE_NAME = 'sincerely-yours-space.json';

// FLAGGED, off for now: feelings for EVERY card, own notes included, found by
// the server's AI (api/feelings.js, which also needs FEELINGS_ENABLED=1 in
// Vercel). It sends a note's own writing off the device, so before turning it
// on for anyone but the owner: say so in privacy.html, and move to a paid AI
// plan whose terms keep the text out of training.
export const FEELINGS_FOR_ALL = false;
