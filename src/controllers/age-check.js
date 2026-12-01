// The age check (COPPA; the rule is models/age.js). Asked once on this
// device before Google sign-in, the app's only sign-up, and once for anyone
// already signed in from before it existed. Under 13: no sign-in, and a
// device already signed in is signed out; the notes stay here. Only "ok" or
// "under" is kept, never the birth date. Loaded when first needed.
import { AGE_KEY, ageOutcome, birthYears } from "../models/age.js";
import { db } from "../models/db.js";
import { state } from "../models/state.js";
import { hideSheet, showSheet } from "../views/components/sheet.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function select(id, label, first, options) {
	const wrap = document.createElement("div");
	wrap.className = "age-form__field";
	const l = document.createElement("label");
	l.htmlFor = id;
	l.textContent = label;
	const s = document.createElement("select");
	s.id = id;
	s.required = true;
	s.add(new Option(first, ""));
	for (const [value, text] of options) s.add(new Option(text, String(value)));
	wrap.append(l, s);
	return { wrap, s };
}

/** Under 13: said once, plainly, with what still works. */
function showUnder() {
	showSheet({
		title: "Sign-in isn't available",
		text: "Sincerely Yours can't sign in people under 13. You can keep writing: your notes stay on this device.",
		actions: [{ label: "OK", style: "dark" }],
	});
}

/** Asks the birth month and year. Resolves "ok", "under", or null when closed unanswered. */
function ask({ title, text, dismissible = true }) {
	return new Promise((resolve) => {
		const form = document.createElement("div");
		form.className = "age-form";
		const month = select("age-month", "Birth month", "Month", MONTHS.map((m, i) => [i + 1, m]));
		const year = select("age-year", "Birth year", "Year", birthYears().map((y) => [y, y]));
		const error = document.createElement("p");
		error.className = "age-form__error";
		error.setAttribute("role", "alert");
		form.append(month.wrap, year.wrap, error);
		showSheet({
			title,
			text,
			content: form,
			dismissible,
			onDismiss: () => resolve(null),
			actions: [
				{
					label: "Continue",
					style: "dark",
					close: false,
					onClick: async () => {
						const outcome = ageOutcome({ month: month.s.value, year: year.s.value });
						if (!outcome) {
							error.textContent = "Pick your birth month and year.";
							(month.s.value ? year.s : month.s).focus();
							return;
						}
						// Kept even if it says "under": asking again can't change it on this device.
						await db.setSetting(AGE_KEY, outcome);
						hideSheet(false, true);
						resolve(outcome);
					},
				},
			],
		});
	});
}

/** Before Google sign-in: true when it may go ahead. */
export async function mayGoogleSignIn() {
	const kept = await db.getSetting(AGE_KEY, null);
	if (kept === "ok") return true;
	if (kept === "under") {
		showUnder();
		return false;
	}
	const outcome = await ask({
		title: "Before you sign in",
		text: "When were you born? Only whether you can sign in is kept, not the date.",
	});
	if (outcome === "under") showUnder();
	return outcome === "ok";
}

/**
 * Signed in from before the check: asked once. Under 13 signs this device
 * out (the notes stay); closing the sheet unanswered asks again next time.
 * `signOut` is the account's own sign-out (controllers/account.js).
 */
export async function checkSignedInAge(signOut) {
	if (!state.googleLinked || (await db.getSetting(AGE_KEY, null))) return;
	const outcome = await ask({
		title: "One quick question",
		text: "To keep backing up to Google, tell us when you were born. Only whether you can stay signed in is kept, not the date.",
	});
	if (outcome !== "under") return;
	await signOut();
	showSheet({
		title: "Signed out of Google",
		text: "Sincerely Yours can't keep people under 13 signed in. Your notes are still on this device.",
		actions: [{ label: "OK", style: "dark" }],
	});
}
