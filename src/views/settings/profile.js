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

export const profileLogin = $("#profile-login");
