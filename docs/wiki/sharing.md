# 24-hour share links

A public link to one card, for a day.

## 24-hour share links

24-hour share links (a card's face; a note you wrote, with no link behind it, also sends its words, up to 100,000 characters, `models/share.js: shareText`; comments, tags and boxes never go; 10 live links per Google account, counted on the server; managed from Settings > Shared links and Security & Data > Sharing, with Stop all)

Files: App: `controllers/share-entry.js` (tiny, in the first load; loads the rest on first tap, reached from `card-actions.js` as `share-link`), `controllers/share.js` (the sheets and Settings > Security & Data > Shared by you), `services/share.js`, `models/share.js`. Server: `api/share.js` (one function: POST is create, update, list and stop, GET is the public `/s/:id` page; Vercel's Hobby plan allows 12 functions, so this stays one), `api/_share-page.js` (draws the page, its picture and countdown script), `api/_share-text.js` (a note's markdown as safe HTML: no raw HTML, no pictures, only web and mail links), `api/_share-store.js` (Upstash Redis, a 24 h expiry), `api/_share-face.js` (what a face may hold). `vercel.json` rewrites `/s/…`; `sw.js` keeps `/s/` out of the app shell
