// Who may call the API: the live app, and local dev only off Vercel's live
// and preview builds. (On Vercel, VERCEL_ENV is "production" or "preview";
// `vercel dev` says "development", and `npm run dev` sets nothing.)
//
// An Origin header only stops other websites in a browser: a script outside
// one can send any Origin it likes. The per-caller daily limits
// (_per-caller.js) and each service's own caps are what hold the shared keys.
const LIVE = "https://sincerely-yours-murex.vercel.app";
const DEV = "http://localhost:8080";

const onVercelBuild = ["production", "preview"].includes((process.env.VERCEL_ENV || "").trim());

export const ALLOWED_ORIGIN = onVercelBuild ? [LIVE] : [LIVE, DEV];
