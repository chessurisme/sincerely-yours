import { state } from "../models/state.js";
import { renderProfile } from "../views/settings/profile.js";

// Google can no longer renew access quietly (revoked, or signed in with the
// old 1-hour flow): bring back the sign-in button. Only shown in this case.
export function showSignInNeeded() {
	if (!state.googleLinked || state.needsSignIn) return;
	state.needsSignIn = true;
	renderProfile();
}
