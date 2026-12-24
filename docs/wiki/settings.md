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
