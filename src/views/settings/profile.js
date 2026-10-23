// Settings > Profile.
import { state } from "../../models/state.js";
import { $ } from "../dom.js";

export function renderProfile() {
	const off = !state.googleLinked;
	const deleteRow = $("#row-delete-account");
	deleteRow.setAttribute("aria-disabled", String(off));
	deleteRow.title = off ? "Sign in with Google (Data > Google Drive backup) to use this" : "";
	$("#profile-login").textContent = off || state.needsSignIn ? "Log-in/Sign up" : "Log out";
}

// ---- Change Profile Picture --------------------------------------------------

export const pictureFrameImg = $("#picture-frame-img");
export const pictureFrameLetter = $("#picture-frame-letter");

// Logging out cuts off whatever is still on its way to Drive: a shared link
// whose card is loading, or a sync that a share's page load restarted. If the
// app's storage is cleared next, that is gone for good. So log-out backs it
// all up first, and only logs out without it when asked twice.
export const logoutYes = $("#logout-yes");

export const profileLogin = $("#profile-login");
