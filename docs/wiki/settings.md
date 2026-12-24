# Settings and developer pages

Settings, reminders, Developer and Debug.

## Settings pages

Settings pages (its rows are in four small groups, `#settings-rows`; appear in place; no back arrow on a computer, the tab's chevrons do it, `styles/pages/pages.css`)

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
Cards and the AI        send every link card to the AI again, or only
    write the line under the titles of articles saved before there was one.
Tools                   Bring back deleted cards, the Debug page and a
    few things to reset.
~~~

Recovery (restart, sync, Drive download, upload again) is its own page in Settings now: `controllers/recovery.js`.
