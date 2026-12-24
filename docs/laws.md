# Laws the app follows

Three US laws that small apps break by skipping small things. Each has a rule,
the code that keeps it, and a test that fails when the rule is broken. The short
version of these rules is in `agent.md` ("Laws the app follows").

This is how the app meets them, not legal advice.

## ADA: everyone can use it with a screen reader

**Rule.** Every picture, button and form field has a name a screen reader can say.

- A picture has `alt`. A picture that only decorates has `alt=""`.
- A button has words, or `aria-label` when it shows only an icon.
- A form field has a `<label for>`, or `aria-label` / `aria-labelledby`.
- Icons inside a named button are `aria-hidden="true"`.
- A list of tabs (`role="tablist"`) holds only tabs. Other buttons go beside it.
- Among the cards a card is one item: one name on the card (`views/cards/card.js: asOneItem`, `models/card-label.js`: "Groceries, a checklist, 2 of 5 done"), its insides hidden from screen readers and out of the Tab order (they still work with a tap; a tick updates the name, `relabelCard`). Opened in the reader, its checkboxes and links are reached one by one.

**Tests.**

- `tests/accessible-names.test.js` reads `index.html`, `privacy.html` and
  `api-docs.html` and checks every picture, button and field.
- `tests/e2e/app.spec.js` runs axe (WCAG 2.1 A and AA) on Home, Cards, a search,
  an open card, the editor, Index, Canvas, the settings pages, the Trash, the
  phone drawer and the age question.

**By hand, before a release.** Automatic checks catch about half the problems.
Once a release, go through the app with a real screen reader:

1. Turn on VoiceOver (iPhone: Settings > Accessibility; Mac: Cmd+F5) or
   TalkBack (Android).
2. Swipe through Home, Cards, an open card, the editor, Index, Canvas and
   Settings.
3. Each thing it reads should say what it is and what it does ("Search,
   button", not "button").
4. Write a note, save it, search for it and open it without looking.

## TCPA: no text messages without a saved yes

**Rule.** The app sends no text messages. Before any text could ever go out,
the app must first ask, and save, the person's clear yes for that kind of text,
with the time and the words they agreed to, and give a way to say stop.

**Today.** Nothing sends texts. A contact card's Call button opens the phone's
own dialer (`tel:`), which is the person's own tap.

**Test.** `tests/no-texting.test.js` fails if a texting service (Twilio and the
like) or a send-a-text call appears in `src/`, `api/`, `extension/` or
`package.json`. To add texting, build the saved yes first, then change that test.

## COPPA: no one under 13 signs up

**Rule.** Google sign-in is the app's only sign-up. Before it, the app asks for
a birth month and year: a neutral question that doesn't hint at the answer that
passes. Under 13, sign-in stops. Only the outcome (`"ok"` or `"under"`) is kept,
on this device, never the birth date, and an "under" can't be answered again
there. Someone already signed in is asked once; under 13 signs that device out,
and the notes stay on it.

A person's own writing and pictures (Send to AI, a saved picture on its own, a picture card's summary, feelings) go to the AI only when signed in and past it (`services/ai-gate.js: picturesMayGo`, `models/age.js: mayShareWithAi`).

- Rules: `src/models/age.js` (tested in `tests/age.test.js`).
- Question and sign-out: `src/controllers/age-check.js`, called from
  `controllers/account.js: signInWithGoogle` and once at start in `main.js`.
- Privacy policy: "Children" in `privacy.html` and in `index.html`.

**Test.** `tests/e2e/app.spec.js` ("sign-in asks for age first and stops anyone
under 13") picks a birth year 8 years ago and checks that sign-in stops, stays
stopped, and never reaches Google.

The app asks for no parent's OK: it can't check that a parent gave it. Anything
new that collects something about a person (an email, a name, a picture, a
place) goes behind the same age check.
