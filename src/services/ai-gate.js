// Whether this person's own pictures may go to the AI now (models/age.js:
// mayShareWithAi): signed in with Google, past the age check on this device.
import { AGE_KEY, mayShareWithAi } from "../models/age.js";
import { db } from "../models/db.js";
import { isSignedIn } from "./google/auth.js";

export async function picturesMayGo() {
	const age = await db.getSetting(AGE_KEY, null).catch(() => null);
	return mayShareWithAi({ signedIn: isSignedIn(), age });
}
