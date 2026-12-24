# Sync, backup and recovery

Google Drive, live sync, delete guards, the Trash and recovery. Read before touching anything that writes or deletes cards.

## Cards on their way

- Every minute while the app shows, `controllers/sync.js: watchDrive` asks Drive if anything moved (`drive-sync.js: driveMoved`: the backup's version or a waiting API op) and syncs if so.
- Before the download, `pullRemote`'s `onIncoming` gets the ids it will bring (`sync-plan.js: incomingIds`, tested) and `views/incoming.js` shows "Fetching N new cards" (its CSS, `styles/home/incoming.css`, loads with it).

## Live sync, like mymind

- A card saved on one device shows on the others at once (`controllers/live-sync.js`, loaded after boot by `sync.js: startLiveSync`). `markDirty` pings "coming" with the new ids (Fetching shows at once over there), a finished upload pings "ready" (they sync). Pings hold ids only (`models/live-sync.js`, tested).
- The line is Ably with no library: a pass from `api/share.js` action `live` (`api/_live.js`: one channel per person, a keyed hash, `ABLY_API_KEY`), `EventSource` to listen, a `fetch` to publish (`services/live.js`), open only while the app is in front. API writes ping too (`_api-core.js: pingDevices`). While it is open `watchDrive` looks every 5 minutes, not every one.

## Sync star

`controllers/pull-to-sync.js`. While a sync runs the page is not pushed down; the star turns in the top left corner.

## How the backup is doing

- How the backup is doing: one status, worked out by `models/backup-status.js` (tested) from `state` (`syncing`, `syncWaits`, `syncStuck`, `pendingBackup`…) and painted on Security & Data and Recovery together (`[data-backup-short]`, `[data-backup-status]`, `[data-backup-health]`), so the two pages never disagree.
- Every row on Recovery, and each data row, has its own ⓘ (`config/help.js`)

Files: `models/backup-status.js`, `controllers/settings/backup-status.js`

## Drive sync and merge

- Drive sync and merge. `markDirty` counts changes (`models/sync-plan.js: dirtyTracker`): one made mid-sync runs it again, except a `lazy` one (`LAZY_KEYS`: a PDF's place), which waits for the next sync or 5 minutes. A synced setting saved with its same value is no change (`db.js: commit` keeps its stamp).
- An upload only the merge asks for is checked first (`driveDiffers`, ids and times as the merge sees them); a merge with nothing new writes nothing and keeps `state.notes`.
- Downloaded volumes are parsed, summed and cleaned up once, in a worker (`services/volume-read.js`, `volume-read-worker.js`, `volume-read-core.js`, on the page where there is none); digests give the page a turn between cards (`volume-digest.js: breathe`)

Files: `controllers/sync.js`, `models/merge.js`, `models/sync-plan.js`, `services/drive-sync.js`

## Clock guard

Clock guard: deletes are stamped by the server's time (`models/clock.js: trustedISO`; `services/clock.js: readServerTime` reads the Date header of a `HEAD /api/share`, before each merge, at most every 10 minutes), and `mergeRemote` pulls any delete marker later than that (plus a minute) back to it, with its Trash entry (`merge-guard.js: capMarks`, tested), so a clock at 2099 can't make a delete no edit beats

Files: `models/clock.js`, `services/clock.js`, `models/merge-guard.js`, `models/merge.js`

## Big-delete guard

- Big-delete guard: a sync that would take many cards off this device for good asks first (`models/merge-guard.js: lossOf`, `isBigLoss`, 20 cards, or 5 that are a quarter; Trash arrivals and expired Trash don't count).
- `mergeRemote(remote, { confirmLoss })` answers keep (`keepLoss`: newer than the delete, sent back up), delete, or later (`LOSS_PAUSED`, nothing written, nothing sent up; asked again after 10 minutes, with a toast saying syncing waits; closed by the app instead, `onDismiss({ silent })`, it is asked again on the next sync)

Files: `models/merge-guard.js`, `controllers/loss-guard.js`, `controllers/sync.js`, `controllers/account.js`

## Recovery page

- Recovery (Settings > Recovery, always shown, `#/recovery`; was the Developer page's first group): Restart the app (an `sy-restart` event, `app.js` reloads once nothing is unsaved, never over the editor), Sync now, Download what's on Google Drive (`services/drive-download.js` reads Drive only, never this device, and saves a recovery ZIP with every volume's cards and their pictures, built by `backup-archive.js: buildArchive`), Trash, Upload every volume again, Lay the cards out again. (Bring back deleted cards moved to the Developer page: `bring-back.js`; `drive-download.js: rescueDriveArchive` reads every volume file still on Drive, listed or not, gives the cards a fresh `updatedAt` so delete markers don't take them again, and `restoreBackup` brings them back; needs only a Google sign-in.)
- Loaded on first open (`developer-gate.js: openRecoveryPage`)

Files: `controllers/recovery.js`, `controllers/developer-gate.js`

## When the app can't open

When the app can't open (boot fails, `main.js` → `app.js: showBootError`): a sheet says why in plain words (`models/storage-rescue.js: bootErrorKind`, tested: out of room, newer version, a part that didn't load after an update, storage blocked, storage broken), the error itself folded under "What went wrong", and Try again, Download what's here (`services/storage-rescue.js`, loaded on tap: reads the database straight, store by store, never through `db.js`, into a recovery ZIP that Import takes, plus `README.txt` and `rescue/` with the safety and daily copies; keys and tokens never go in) and Reset the app (`services/app-reset.js`, in the first load: erases the database, `localStorage`, caches and the service worker; Drive untouched; unlocked by typing "reset this app", the download offered first)

Files: `controllers/storage-error.js`, `models/storage-rescue.js`, `services/storage-rescue.js`, `services/app-reset.js`

## Recovery ZIP

Recovery ZIP archives and non-destructive restore

Files: `services/backup-archive.js`, `models/restore.js`, `controllers/settings/import-export.js`

## Trash page

Trash page (`#/trash`): Restore all and Empty Trash sit under the count, two even halves on a phone; Bring back older stays in the bar; empty, a drop of glass and two lines in the middle (`.trash__none`)

Files: `controllers/trash.js`, `models/trash.js`, `styles/pages/trash-debug.css`

## Delete All Cards

Delete All Cards (Data page; type-to-confirm sheet, loaded on first tap; moves every card to the Trash, never away for good, downloads a recovery ZIP first, offers Undo)

Files: `controllers/settings/delete-cards.js`

## Bring back deleted cards

- Bring back deleted cards (Settings > Data, and the Trash's Bring back older, both shown only while Developer settings are on, `developer-gate.js: paintDeveloperRow`; Developer): this device's daily copies (`models/daily-copies.js`, the `copies` store, one a day, the newest 7 plus the fullest older one for 30 days, taken after boot and on a new day in `main.js`; their pictures are kept by `copyFiles` in `db.js: collectFiles`) and Google Drive (`rescueFromDrive`).
- Brought-back cards are stamped `merge-guard.js: afterMarks`, later than every delete marker (a broken clock is held to a day ahead)

Files: `controllers/bring-back.js`

## Attachments

Attachment metadata / bytes / DOM

Files: `models/attachments.js`, `services/attachments.js`, `views/attachments.js`; cache trimming in `controllers/resources.js`
