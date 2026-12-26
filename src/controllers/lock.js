// The biometric lock wall's unlock button.
import { report } from "../models/problems.js";
import * as bio from "../services/biometric.js";
import { toast } from "../views/components/sheet.js";
import { lockUnlock, lockWall } from "../views/elements.js";

export const BIO_UNLOCKED_KEY = "bioUnlocked";

export function initLock() {
	lockUnlock.addEventListener("click", async () => {
		lockUnlock.disabled = true;
		try {
			await bio.verify();
			lockWall.hidden = true;
			sessionStorage.setItem(BIO_UNLOCKED_KEY, "1");
		} catch (e) {
			report("The app could not be unlocked with your finger or face", e, { level: "warn", part: "Lock" });
			toast("Authentication failed. Try again.");
		}
		lockUnlock.disabled = false;
	});
}
