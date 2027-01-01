# 34 design laws, and how Sincerely Yours uses them

These are 34 well-known rules about how people see, use and build apps. For each
one, this page says what it means in plain words, where the app already
follows it, and what changed because of it. The last part lists what is still
left to do.

Laws 1 to 20 were written in November 2026. Those changes came from two real
problems: a whole journal lost to one delete, and a Shelf that froze for half a
second at a time. Laws 21 to 34 were added in December 2026.

**About the Shelf:** the Shelf and its boxes are now part of the Index, so the
Shelf is no longer a page you can open. Where a "Changed" part below names the
Shelf, it tells what was done back then. Its code was taken out in December 2026.

---

## Check these before a screen is done

Use this list for anything people see or tap. Look a law up below when you
need the reason. The legal rules (ADA, TCPA, COPPA) are in `docs/laws.md`.

**A menu or a list of choices**

1. **Few rows first** (Hick, 22). Show what is done most. The rest goes in a
   ▸ row: More, or a list named for what it holds, like Insert.
2. **Small groups** (Miller, 29; Proximity, 2). Up to four rows in a group, a
   line between groups. Put rows together by what they act on.
3. **One step in, no deeper** (Progressive disclosure, 8). A ▸ row's list has no
   ▸ rows of its own.
4. **The same order everywhere** (Similarity, 11; Jakob, 31). A row sits in the
   same group in every menu that has it.
5. **Deletes last, together** (Serial position, 7). Only the one that takes the
   most is red (Von Restorff, 3).
6. **Hidden is still easy to find** (Recognition over recall, 12). A menu's search
   box finds the rows inside its ▸ lists too.

A new row makes a menu longer for everyone. Before you add one, ask which list it
belongs in, even when the request names every row.

**A screen**

1. One title, a sentence or two, and one clear main button (Prägnanz, 6;
   Cognitive load, 18).
2. Things to tap are 24px or more, 40px on a phone (Fitts, 24).
3. The safe choice is the default and comes first (Default effect, 19).
4. A mistake can be undone (Forgiveness, 21).
5. It answers in under 0.4 seconds (Doherty, 34).

---

## 1. Aesthetic-usability effect

**What it means:** People think a good-looking app is easier to use. They
forgive small problems more when it looks nice.

**In the app:** Cards look like real cards. Pinned boxes are drawn as
small stacks of cards. The front page has a warm phrase and a background
picture.

**Be careful:** Looking nice can hide real problems. The Shelf looked fine
but froze on every key. Speed is part of looking good.

**Changed:** The Shelf now opens 2 to 3 times faster and typing in its search
no longer freezes.

## 2. Law of proximity

**What it means:** Things close together feel like they belong together.

**In the app:** Settings rows are grouped in short lists. Cards are grouped
by the day they were saved.

**Changed:** "Bring back deleted cards" sits right next to "Delete All Cards"
and "Delete Google Drive backup" in Settings > Data. The way back is next to
the way out. On the Trash page, "Bring back older" sits beside "Restore all"
and "Empty Trash".

## 3. Von Restorff effect (the odd one out)

**What it means:** The thing that looks different is the thing people notice
and remember.

**In the app:** The Notepad tab turns into a turning rainbow when a draft is
waiting. Delete sheets use the red "danger" look.

**Changed:** The new question "Another device deleted 655 cards" uses the red
danger look. It stands out from everyday messages, so it isn't missed.

## 4. Zeigarnik effect

**What it means:** People remember unfinished tasks better than finished ones.
An open task keeps asking for attention.

**In the app:** The rainbow Notepad tab says "you have an unfinished draft".
The sync star and "Changes waiting to upload" show work that isn't done yet.

**Changed:** If you close the big-delete question without answering, syncing
waits and the question comes back after 10 minutes. It doesn't come back on
every sync, which would nag. Nothing is lost while it waits.

## 5. Tesler's law (the law of conservation of complexity)

**What it means:** Every task has some hard part that can't be removed. Either
the app carries it, or the person does. The app should carry it.

**In the app:** Sync merges two devices' changes by itself. Pictures are made
smaller by themselves.

**Changed:** The hard parts of keeping data safe are now the app's job:
- A copy of your cards is taken every day by itself (`models/daily-copies.js`).
- Google Drive keeps deleted cards' files for 30 days by itself
  (`services/drive-sync.js: keepAfterDrop`).
- Brought-back cards get a time later than every delete, even from a device
  whose clock is wrong (`models/merge-guard.js: afterMarks`). You never have
  to think about clocks.

## 6. Law of Prägnanz (simplicity)

**What it means:** People see a picture in its simplest form. Simple shapes
are easier to understand.

**In the app:** The tab bar is three simple pills laid on each other. A box
is one simple stack. Icons come from one simple icon set (Lucide).

**Changed:** The new screens are one title, one or two sentences, and two
buttons, with no extra boxes or tables.

## 7. Serial position effect

**What it means:** People remember the first and last things in a list best.
The middle gets lost.

**In the app:** The tab bar starts with Home and ends with Canvas, or Orbit's chat while Orbit is on.

**Changed:** In "Bring back deleted cards", the newest copy is first. In the
big-delete question, the safe choice, "Keep them", is first. The risky
choice comes second, in a lighter style.

## 8. Progressive disclosure

**What it means:** Show only what is needed now. Keep advanced things one
step away.

**In the app:** The Developer page stays hidden until the About logo is
tapped five times. Rare features (the reader, Canvas tools, the music player)
load only when first used.

**Changed:** The rescue tool was only on the hidden Developer page. Now
everyone can reach it from Settings > Data and the Trash. Inside it, the
simple choice comes first: pick a day. The slower search on Google Drive is
one more tap down.

## 9. Law of common region

**What it means:** Things inside the same border or background feel like one
group.

**In the app:** An Index's page is two framed cards: what it is, and what is in
it. Settings rows sit
inside one rounded list. Canvas frames hold the things inside them.

**Changed:** The daily copies are shown as rows in one list inside the Bring
back sheet, so they read as "your saved days".

## 10. Goal-gradient effect

**What it means:** People try harder and feel better as they see the finish
line getting closer.

**In the app:** Imports show a progress bar.

**Changed:** The Drive rescue shows two clear steps with counts, "Reading
cards: 3 of 10 files" and then "Pictures and files: 120 of 340". The
Developer download counts its files too.

## 11. Law of similarity

**What it means:** Things that look alike are expected to work alike.

**In the app:** A card's menu keeps the same order wherever it
opens: the side panel, the cards, the reader and an Index.

**Changed:** Before, they looked the same but didn't work the same. The Shelf
didn't forgive spelling slips and read the words differently. Now it uses the
Cards search's own rules (`models/search.js: notesMatching`), so "recipie"
finds "recipe" in both.

## 12. Recognition over recall

**What it means:** Seeing a choice is easier than remembering it. Show
options instead of making people type or remember them.

**In the app:** Search suggestions show chips like "Articles" with an icon,
so nobody has to remember `type:article`.

**Changed:** Bring back deleted cards shows each saved day with its date and
how many cards it holds. You pick from a list instead of remembering when
something was deleted.

## 13. Pareto principle (80/20)

**What it means:** About 80% of the use comes from about 20% of the features.
Put the most effort where most of the use is.

**In the app:** The first download only holds what is needed to open the app
(a 340 KB limit). Everything else loads later.

**Changed:** The speed work went to the places used most: the Shelf, its
search, and going back to Cards. The new code for rare things (rescue, daily
copies, the delete question) loads only when needed. The first download
grew by about 2 KB, and is still far under its 340 KB limit.

## 14. Occam's razor

**What it means:** When two answers work, pick the simpler one.

**Changed:**
- Delete All Cards now uses the Trash that was already there, not a new
  "undo system".
- The Shelf keeps boxes that didn't change instead of getting a new drawing
  system.
- Daily copies hold only the cards' words. Pictures aren't copied again;
  the app just keeps the ones a copy needs.

## 15. Parkinson's law

**What it means:** Work grows to fill the time it is given. Clear limits keep
things from dragging on and piling up.

**Changed:** Every safety net has a clear end, so nothing grows forever:
- The Trash keeps cards for 30 days.
- Google Drive keeps deleted cards' files for 30 days.
- The device keeps 7 daily copies, plus the fullest older one for 30 days.
- An unanswered question comes back after 10 minutes.

## 16. Uniform connectedness

**What it means:** Things joined by a line or a shared color feel more
connected than things that are only near each other.

**In the app:** On Canvas, arrows join cards, and presenting can follow one
card's lines at a time. Each day of cards has a line beside its date.

**Changed:** Nothing new here this time.

## 17. Paradox of the active user

**What it means:** People don't read guides. They start using the app right
away and learn as they go.

**In the app:** Help sits inside the screens, where it is needed.

**Changed:** Safety can't depend on someone reading first. So:
- The copy before Delete All Cards downloads by itself. You don't have to
  remember to do it.
- Daily copies need no setup.
- Each risky screen says, in one or two sentences, what will happen.

## 18. Cognitive load

**What it means:** People can only keep a little in mind at once. Every
extra word, choice or wait uses some of it.

**Changed:**
- The big-delete question has just two buttons with plain words: "Keep them"
  and "Delete them here too".
- Freezes count as load too: a screen that stops for half a second breaks
  your thought. The Shelf freezes are fixed.

## 19. Default effect

**What it means:** Most people keep whatever is set for them. So the default
must be the safe choice.

**Changed:**
- **Delete All Cards** now moves cards to the Trash. Erasing for good is
  never the default.
- The button says **"Download a copy, then delete"**, so the safe step is
  part of the default path.
- Closing the big-delete question without answering means **nothing is
  deleted**.

## 20. Peak-end rule

**What it means:** People judge an experience by its worst (or best) moment
and by how it ends, more than by the average.

**In the app:** Losing a whole journal was the worst possible moment. One
moment like that can spoil how someone feels about the app forever.

**Changed:**
- That worst moment can't happen from one tap anymore (laws 3, 15, 19).
- Every hard moment now ends kindly: "655 cards are in the Trash" with
  **Undo** right there, and "112 cards are back" after a rescue.

## 21. Forgiveness (let people undo)

**What it means:** Mistakes happen. Making them easy to fix is kinder, and
faster, than asking "are you sure?" every time.

**In the app:** The Trash keeps cards for 30 days. Ctrl/Cmd+Z undoes the last
sort or move in an Index.

**Changed:** Deleting one card used to ask first and then give no way back
except the Trash. Now the card goes at once, and the message has an **Undo**
button for 9 seconds (longer while you point at it). Deleting many picked cards
still asks, and has Undo too. A card with notes on it still asks, because
keeping or deleting the notes is a real choice; Undo puts kept notes back on
the card (`controllers/note-actions.js: trashWithUndo`). A 24-hour share link
stops when its card is deleted, and Undo doesn't start it again.

## 22. Hick's law

**What it means:** The more choices there are, the longer it takes to choose.

**In the app:** Home has a few buttons at its foot, not every feature.

**Changed:** A card's menu had 11 rows or more. Now it shows Edit, Pin to Home,
Add to Index, Share, More and Delete (a computer adds Open in, and a song adds
Play). The rest is under **More**. The key letters still work for the rows
inside More, without opening it (`controllers/card-actions.js: cardMenuItems`).

A table's column menu had grown to 19 rows. It is 13 at most now, in groups of
three or four, with Insert and More as ▸ lists
(`views/editor/table-menu-items.js: menuItems`).

## 23. Generation effect

**What it means:** People remember words they made themselves better than words
they only read.

**In the app:** Notes and comments on a card are in your own words.

**Changed:** After you save a link, the message asks "Why this one?" with a
**Say why** button. Leaving it alone skips it. Your answer becomes a card on the
link's card, called "Why I saved this", so search finds it
(`controllers/save-why.js`).

## 24. Fitts's law

**What it means:** Small things, and things far away, are slower and harder to
hit.

**In the app:** On a phone, menu rows are 40px tall.

**Changed:** The × on tags and feelings was 22px wide. It is 28px now. The
automatic checks (`tests/e2e/`) now also fail when a button is smaller than 24px
with no space around it, which is the WCAG 2.2 rule.

## 25. Spacing effect

**What it means:** Seeing something again after a while, then after a longer
while, helps it stay in your mind.

**In the app:** On this day shows cards from past years. Same Space brings up
cards that are close to the one you're on.

**Changed:** Surprise Me brings a card back a week, a month and a year after you
saved it, once each time. Up to three of the day's eight are such cards, and the
rest are still chance. If you said why you saved it, your own words come back
with it, and they are never sent to the AI (`models/surprise.js: dueCards`).

## 26. Implementation intentions (if-then plans)

**What it means:** "I'll read it on Saturday" works better than "I'll read it
someday". Picking when makes people more likely to do it.

**Changed:** A card's menu has **More, then Bring back on…**. Pick tomorrow,
Saturday, a week from now, or any day. On that day the card waits on Home under
"Back for you" until you tap **Put away** (`models/come-back.js`,
`controllers/come-back.js`). It shows on Home only; no notification is sent.

## 27. Encoding specificity

**What it means:** A memory comes back more easily when you see the things that
were around it.

**In the app:** A card keeps its date and feelings.

**Changed:** An open card has a **Same Day** tab. It shows the other cards you
saved that day, and **See in Cards** opens the whole day in Cards
(`views/reader/same-day.js`).

## 28. Endowed progress effect

**What it means:** People keep going when they can see they have already started.

**Changed:** Surprise Me opens at 50 cards, but Home never said so. Now it shows
"Surprise Me: 12 of 50 cards" with a small bar (`views/pins.js`).

## 29. Miller's law (chunking)

**What it means:** People hold only a few things in mind at once, so small
groups are easier than one long list.

**Changed:** Settings was one list of 11 rows. It is now four groups of two or
three: You, Your cards, AI and tools, The app.

## 30. Gall's law

**What it means:** Big things that work grow from small things that worked first.

**How we build:** One small piece at a time, tested before the next. Laws 26 to
29 were built this way: a small version first, with no new notifications.

## 31. Jakob's law

**What it means:** People expect your app to work like the ones they know.

**In the app:** Tabs, right-click menus and Ctrl+Z work as they do elsewhere.

## 32. Postel's law

**What it means:** Accept messy input, and give back clean output.

**In the app:** Search forgives a spelling slip. Dates can be typed many ways,
and "Jan 5" typed in December means next January when you bring a card back.

## 33. Hyrum's law

**What it means:** Once people use something, someone depends on every part of it.

**In the app:** When the AI tools got new names, the old names kept working until
March 2027 (`api/mcp.js: OLD_TOOLS_END`).

## 34. Doherty threshold

**What it means:** An app that answers in under 0.4 seconds keeps people in flow.

**In the app:** A key typed in Cards search takes about 0.1 seconds on the
460-card test set (measured earlier, see the end of this page).

---

## What changed, in one table

| Change | Laws it follows | Where |
| --- | --- | --- |
| Delete All Cards goes to the Trash, downloads a copy first, offers Undo | Default effect, Peak-end, Paradox of the active user | `controllers/settings/delete-cards.js` |
| A sync asks before taking many cards off a device | Von Restorff, Cognitive load, Default effect, Zeigarnik | `models/merge-guard.js`, `controllers/loss-guard.js` |
| Drive keeps deleted cards' files for 30 days | Tesler's law, Parkinson's law | `services/drive-sync.js` |
| A daily copy on each device | Tesler's law, Paradox of the active user, Occam's razor | `models/daily-copies.js` |
| Bring back deleted cards, in Settings > Data and the Trash | Progressive disclosure, Proximity, Recognition over recall, Serial position | `controllers/bring-back.js` |
| Undo after a delete, with no question for a single card | Forgiveness, Peak-end | `controllers/note-actions.js`, `views/components/sheet.js: toast` |
| A shorter card menu, with More | Hick's law, Progressive disclosure | `controllers/card-actions.js` |
| Table menus in small groups, with Insert and More | Hick's law, Miller's law, Progressive disclosure | `views/editor/table-menu-items.js` |
| "Why this one?" after saving a link | Generation effect | `controllers/save-why.js`, `models/save-why.js` |
| A bigger × on tags, and a check for small buttons | Fitts's law | `styles/reader/tags.css`, `tests/e2e/` |
| Cards come back after a week, a month and a year | Spacing effect | `models/surprise.js`, `controllers/surprise.js` |
| Bring a card back to Home on a day you pick | Implementation intentions, Zeigarnik | `models/come-back.js`, `controllers/come-back.js` |
| What else was saved the same day | Encoding specificity | `models/same-day.js`, `views/reader/same-day.js` |
| "Surprise Me: 12 of 50 cards" | Endowed progress, Goal-gradient | `views/pins.js` |
| Settings in four groups | Miller's law, Proximity | `index.html` |

## Done since, and what is still open

These were the next steps. Each is done, with what was measured.

1. **The same suggestion chips on the Shelf search** (Similarity,
   Recognition over recall). Done. The Shelf search shows the same row of
   chips as Home: the kinds of card and the tags in your boxes, narrowed as
   you type. A tap puts `type:…` or `#tag` in the box.
2. **A smaller Home page** (Cognitive load, Aesthetic-usability). Partly
   done. Your report showed the Shelf's boxes were about 6,400 of the
   19,661 elements, and they were still worked out on every change on Home.
   Off the Shelf they are now skipped (`content-visibility: hidden`). A style
   rule that every element on the page was checked against (a bare
   `:has(...)` for pictures that failed to load) is now a plain class. The
   Debug report now says which part of the page the elements are in, so the
   next report shows what is left.
3. **Going back to Home** (Cognitive load). Done. Three places read the
   page's sizes right after changing it, each making the browser work the
   whole page out again: the doorway (`views/door.js: syncDoor`), the scroll
   handler (`controllers/thread.js`), and the code that parks far-off cards
   (`views/thread/virtual.js`, `windows.js`), which did it once per day of
   cards. They now read first and change after. On a 460-card test set the
   work for a trip to the Shelf and back fell from about 1,400 ms to about
   1,000 ms.
   **A correction:** the earlier change that hid the *cards* with
   `content-visibility: hidden` while the Shelf was open was measured
   afterwards and made the trip slower (bringing every card back cost more
   than it saved). It was taken out. The Shelf's boxes are the ones hidden
   that way now, as above.
4. **Making pictures smaller off the main screen work.** Done. Pictures are
   drawn smaller and encoded in a Web Worker (`utils/image-encode-worker.js`)
   where the browser has `OffscreenCanvas`, and on the page where it doesn't.
   A 4000 × 3000 picture blocked the page for 117 ms before and 0 ms now.
5. **Typing in the Home search** (Cognitive load). Partly done. Home's search
   already waited 60 ms after a key. The parts of each key that were the
   page being worked out again (above) are fixed. On the test set a key still
   takes about 100 to 140 ms on a fast computer, about half of it the app's
   own code for matching and drawing the cards. That is what is left to make
   faster.
