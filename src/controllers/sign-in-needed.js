import { state } from "../models/state.js";
import { toast } from "../views/components/sheet.js";
import { renderProfile } from "../views/settings/profile.js";

/** Says so, with the button that does it. */
export function askSignIn() {
	// Loaded on the tap: account.js brings in the sync, which brings in this file.
	toast("Google needs you to sign in again", 0, { label: "Sign in", onClick: async () => (await import("./account.js")).signInWithGoogle() });
}

// Google can no longer renew access quietly (revoked, or signed in with the
// old 1-hour flow): bring back the sign-in button. Only shown in this case.
export function showSignInNeeded() {
	if (!state.googleLinked || state.needsSignIn) return;
	state.needsSignIn = true;
	renderProfile();
}
