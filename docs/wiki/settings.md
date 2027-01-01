# Settings and developer pages

Settings, reminders, Developer and Debug.

## Settings pages

Settings pages (its rows are in four small groups, `#settings-rows`; appear in place; no back arrow on a computer, the tab's chevrons do it, `styles/pages/pages.css`)

Orbit's page (Looks, Color, Extra) is filled by `controllers/settings/orbit.js` when it is first opened: [orbit](orbit.md).

The AI page holds the two models kept on the device, Same Space's ([same-space](same-space.md)) and Whisper ([ai](ai.md)). Whisper's part (`controllers/settings/whisper.js`) loads when the page opens.

Files: `controllers/settings/`, `views/settings/`, markup in `index.html`

## Reminders

Reminders

Files: `models/reminders.js` data; `services/reminders.js` platform I/O; `controllers/reminder-clock.js` clock and visibility

## Developer page

Developer page (shown after five taps on the About logo): the volumes, AI refresh, and Tools (Bring back deleted cards, `bring-back.js`; Debug, new phrase, forget recent searches, copy device details, hide)

Files: `controllers/developer.js`, `controllers/developer-gate.js`

## Debug and telemetry

Debug and telemetry (type `/debug` in search; the copied report says where the page's elements are, `debug-page.js: elementsWhere`)

Files: `controllers/debug.js` keeps watching from startup; `controllers/debug-page.js` loads its UI and reports on demand; `models/telemetry.js` stores the readings

The tabs come first, under the health line; the numbers and the device's details are below them.

## Problems: every error in plain words (`models/problems.js`)

Anything that goes wrong goes through `report(what, error, { part, level, why, next })`. It prints to the browser console, raises an alert in Debug when it is an error, and is kept in the Problems tab, the first one in Debug. Each says what went wrong, the likely reason, what to do, and the error itself for whoever fixes it, with the places in the code.

- **A new `catch` calls `report`,** or `.catch(noted(what, options, fallback))` on a promise. `what` is a plain sentence about what the person lost or didn't get. Leave a catch quiet only when nothing failed for them (a small preference that can't be read, a feature the browser lacks), and say why there.
- **Levels:** `error` something the person wanted didn't happen; `warn` a smaller part is missing; `info` normal but worth knowing. Being offline is never more than a `warn`.
- **The reason** comes from `models/problem-words.js: explain`, by the kind of error. `why` and `next` replace it when the caller knows better. Services put the server's own code on the error (`status`, `reason`) and the first error in `cause`, or the reason is only a guess.
- **Nothing private goes in.** People paste this. `safeText` hides quoted text (a parser quotes what it stopped at), emails, keys, long codes and addresses past the host. Never put a card's text or title in `what`: use its id (`cid`).
- The newest 40 stay on this device (`sy-error-log` in `localStorage`), so a crash can be read after a reload. The same problem within ten minutes only counts up.
- Something big that stopped (signing in, a restore, an import) shows a sheet that stays: `controllers/problem-sheet.js: showProblem`, built on `tell` ([styles](styles.md)). Its main button signs in when that is the fix, or runs the `retry` it was given; the other one opens Debug.
- `controllers/error-log.js` catches what nothing else did.

Files: `models/problems.js`, `models/problem-words.js`, `controllers/problem-sheet.js`, `controllers/error-log.js`, `controllers/debug-page.js: problemsPanel`; tests: `tests/problems.test.js`

## Why the page froze (`controllers/freeze-watch.js`)

Why the page froze, for the Debug page's Freezes tab (`controllers/debug.js`).

A freeze is a moment the page couldn't answer a tap or draw a frame. For each one this keeps what is known about it, and a guess at its cause in plain words:

- Chromium's Long Animation Frames say which code ran, what started it (a tap, a timer, an image loading…), and how long went to placing and drawing the page, or to "forced layout" (code reading sizes right after changing the page, which makes the browser lay it out again and again);
- in other browsers, a timer that should tick every 250ms and comes late says the page was stuck that long, with less detail;
- with both: what the person had just done, the page they were on, the app's jobs still running (a sync, drawing the cards) and the log lines just before it, how many elements the page had, and memory.

A freeze that never ended (the tab was closed or crashed while stuck) can't be seen from inside: the page leaves a note every second, and the next visit finds the note was never closed, and says so.

Like the rest of the Debug page it never keeps a note's text: only names of app parts, element tags and ids, timings and counts.

## What is on the Developer page (`controllers/developer.js`)

Developer settings: hidden until the logo on the About page is tapped five times in a row; then a "Developer" row shows at the foot of Settings (`controllers/developer-gate.js`, which loads this file when the page opens).

~~~text
Saved on Google Drive   the backup as it is split: the prerequisites
    (name, boxes, settings, trash, deletes and the list of volumes), then
    Volume I, II, III… of fifty cards each (models/volumes.js). A tap
    opens one to see what's in it.
Send changes straight   on by default. Off, this device neither sends
to my devices           nor takes locked changes on the live line; Drive
                        still brings everything (wiki: sync-and-backup).
Cards and the AI        send every link card to the AI again, or only
    write the line under the titles of articles saved before there was one.
Tools                   Bring back deleted cards, the Debug page and a
    few things to reset.
~~~

Recovery (restart, sync, Drive download, upload again) is its own page in Settings now: `controllers/recovery.js`.
