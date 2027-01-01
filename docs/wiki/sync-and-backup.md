# Sync, backup and recovery

Google Drive, live sync, delete guards, the Trash and recovery. Read before touching anything that writes or deletes cards.

## Cards on their way

- Every minute while the app shows, `controllers/sync.js: watchDrive` asks Drive if anything moved (`drive-sync.js: driveMoved`: the backup's version or a waiting API op) and syncs if so.
- Before the download, `pullRemote`'s `onIncoming` gets the ids it will bring (`sync-plan.js: incomingIds`, tested) and `views/incoming.js` shows "Fetching N new cards" (its CSS, `styles/home/incoming.css`, loads with it).

## Live sync, like mymind

- A new card, an edit, a delete or an Index change goes to the other open devices at once, whole and locked (`controllers/live-sync.js`, loaded after boot by `sync.js: startLiveSync`): `markDirty` calls `changed`, which sends what is new since the last look (`models/live-change.js: createTrail`), the first at once and then once a second. The upload goes on as before and pings "ready" the moment the backup is written, before the clean-up (with API changes in it, after their files are gone), and the others sync.
- **Drive is still the record; a live change is only a head start.** It is merged by the same rules as Drive's copy (`merge.js: mergeRemote`, one merge at a time), so one that is lost, doubled or late does no harm. Each says which versions it was built on (`over`): if the copy here isn't one of them, both sides changed it, and it is left to Drive, where one device writes at a time.
- Left to Drive too: a change over 60 KB sealed, more than 10 at once, more than 4 deletes at once (the loss guard asks), a nested note whose card isn't here, files' bytes, settings. New cards that can't go whole are announced with "coming" (ids only) and show as Fetching.
- **The lock:** gzip, then AES-GCM with a random 256-bit key (`services/live-seal.js`). The key is a file in the app's Drive folder, made after a good sync by the first device that finds none; the oldest file wins if two were made (`services/live-key.js`). With a backup password on, the file is locked with it, and turning the password on makes a new key. Deleting the backup deletes it. Only past the age check, and the Developer page has a switch.
- **A card that came live but isn't on Drive yet** (`models/live-held.js`): its own device sends it up, so this one doesn't for two minutes; then it does, in case the other was closed. Its version goes in `state.synced` at once (`sync-status.js: markLive`), or the copy from Drive would look like a second change.
- An API change to one card or Index comes the same way from the server (wiki: server-functions). The device files its op as done, and the sync still uploads before it removes the op's file.
- The open card is drawn again unless someone is typing in it; then saving puts the two together (`note-mutation.js`).
- The line is Ably with no library: a pass from `api/share.js` action `live` (`api/_live.js`: one channel per person, a keyed hash, `ABLY_API_KEY`), `EventSource` to listen, a `fetch` to publish (`services/live.js`), open only while the app is in front. In the open a message holds ids only (`models/live-sync.js`, tested). While it is open `watchDrive` looks every 5 minutes, not every one.

## Sync star

`controllers/pull-to-sync.js`. While a sync runs the page is not pushed down; the star turns in the top left corner.

## How the backup is doing

- How the backup is doing: one status, worked out by `models/backup-status.js` (tested) from `state` (`syncing`, `syncWaits`, `syncStuck`, `pendingBackup`…) and painted on Security & Data and Recovery together (`[data-backup-short]`, `[data-backup-status]`, `[data-backup-health]`), so the two pages never disagree.
- Every row on Recovery, and each data row, has its own ⓘ (`config/help.js`)

Files: `models/backup-status.js`, `controllers/settings/backup-status.js`

## When a sync or a restore fails

Every failure on the way to or from Google Drive is reported in plain words (Debug > Problems, see [settings](settings.md)): signing in, each sync, a volume that didn't come, pictures that didn't come down, and cards left out because a delete marker is newer. Signing in also logs how many cards Drive had, and how many this device has after. When Google's account has no backup, the app says so instead of "Backed up".

## Drive sync and merge

- Drive sync and merge. `markDirty` counts changes (`models/sync-plan.js: dirtyTracker`): one made mid-sync runs it again, except a `lazy` one (`LAZY_KEYS`: a PDF's place), which waits for the next sync or 5 minutes. A synced setting saved with its same value is no change (`db.js: commit` keeps its stamp).
- An upload only the merge asks for is checked first (`driveDiffers`, ids and times as the merge sees them); a merge with nothing new writes nothing and keeps `state.notes`.
- Downloaded volumes are parsed, summed and cleaned up once, in a worker (`services/volume-read.js`, `volume-read-worker.js`, `volume-read-core.js`, on the page where there is none); digests give the page a turn between cards (`volume-digest.js: breathe`)

Files: `controllers/sync.js`, `models/merge.js`, `models/sync-plan.js`, `services/drive-sync.js`

A sync draws Settings, asks for the backup's password and says when Google needs a new sign-in. The buttons for the same things start syncs, so the two are apart: `controllers/settings/data-page.js` (draws) and `data.js` (buttons), `settings/backup-password.js` (asks) and `backup-lock.js` (the switch), `controllers/sign-in-needed.js`.

## Old histories made small

Earlier versions used to hold every photo again (editor.md, "Photos in a card"). `db.js: packHistories` packs them as the app opens, with the cards' times unchanged, and marks the backup as waiting. Then:

- The heavy volume on Drive has the same cards at the same times (`rev`) but another digest. It isn't fetched to learn that, since it can be hundreds of MB: `pullVolumes` takes this device's cards when it has merged that very file before and packed a card in it.
- A device that does read a heavy file packs it in the worker (`readVolumeText`: `unpacked`).
- Either way `remote.unpacked` makes the sync upload, so Drive's file is the small one from then on.
- A volume with over 4 MB comes down with no other big one beside it (`oneHeavyAtATime`).

Tests: `tests/packed-histories.test.js`

## A cleared or new device getting its cards back

Google Drive is busy now and then (503), and one failed file used to undo the whole restore and turn backup off. Now:

- **Asking again:** every read of Drive that meets a busy server is asked again, up to 5 times (`services/request.js: patiently`; a 403 counts only when it says too many requests). Writes are not: the first try may have gone through, so they wait for the next sync. The API's reads do the same, 3 times (`api/_api-drive.js: google`).
- **Slow is not stuck:** a download is given up only after 30 seconds with nothing new, not 30 seconds in all (`readWhileComing`).
- **Keeping a part:** a volume that can't be read doesn't stop the others. `pullRemote` still fails, with `error.part` ({ notes, left, deleted, name }), and `models/merge.js: takePart` adds the cards this device lacks. It only adds: cards here, the Trash, delete markers, Indexes and settings wait for a whole pull, and so does a note whose card hasn't come (alone it would show as its own card, private or not). **Never upload after a part:** an upload needs a whole pull first, so cards never read are never written over.
- **Backup stays on:** once Google has signed in, `account.js: connectDrive` leaves backup on when the download stops partway (`keepTrying`), so the minute's retry carries on, and a locked backup asks for its password. `state.cardsToCome` puts "N to come" on the backup's status until a sync finishes.
- What happened is said in a sheet (`controllers/restore-notice.js`): "N cards still to come" with Try again now, which closes by itself once the rest are in, and "No cards in this account" with Use another account.

Files: `services/request.js`, `services/google/drive.js`, `services/drive-sync.js`, `models/merge.js`, `controllers/account.js`, `controllers/restore-notice.js`, `controllers/sync.js`; tests in `tests/restore-part.test.js` and `tests/e2e/restore.spec.js`

## How few steps a sync takes

Each question to Drive is a wait, so a save's way to the other devices is kept short (measured Dec 2026 with a pretend Drive at 0.25 s a question: an edit went from 16 questions one by one and 6 seconds to 6 waits and 2.7).

- **Volumes seen are remembered** (`drive-sync.js: seenVolumes`, in memory, by file id): volume files are never rewritten, so an edit doesn't download the volume its card was in. The merge still gets Drive's own copy of each card, not this device's.
- **Asked together:** the backup's tag and text (`pullRemote`: the text counts only when the tag's time matches the list's from before, or it is read again: a tag newer than the text would let an upload write over cards never read), then the three listings (`listAhead`, only after the backup is read, so an API change it already holds is not made twice).
- **One check before the write**, in `pushBackup` (412: syncs again). `sync.js` only looks first when there was no backup.
- **Clean-up at most every 10 minutes** (`cleanUpDue`): leftovers wait a day anyway.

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

## Reading cards back after a change

After the Trash, Undo, a merge, a tag on many cards or another tab's save, only the cards that were touched are read back (`models/note-refresh.js: rereadNotes`). `db.allNotes()` copies every card and every pasted picture out of storage, and gives new objects, so everything remembered about them is worked out again: keep it for opening the app and for rare things such as an import. Tabs tell each other which cards changed (`controllers/cross-tab.js`).

## Delete All Cards

Delete All Cards (Data page; type-to-confirm sheet, loaded on first tap; moves every card to the Trash, never away for good, downloads a recovery ZIP first, offers Undo)

Files: `controllers/settings/delete-cards.js`

## Bring back deleted cards

- Bring back deleted cards (Settings > Data, and the Trash's Bring back older, both shown only while Developer settings are on, `developer-gate.js: paintDeveloperRow`; Developer): this device's daily copies (`models/daily-copies.js`, the `copies` store, one a day, the newest 7 plus the fullest older one for 30 days, taken after boot and on a new day in `main.js`; their pictures are kept by `copyFiles` in `db.js: collectFiles`; written a card at a time, then gzipped in a worker, `utils/gzip.js`, as big uploads are) and Google Drive (`rescueFromDrive`).
- Brought-back cards are stamped `merge-guard.js: afterMarks`, later than every delete marker (a broken clock is held to a day ahead)

Files: `controllers/bring-back.js`

## Attachments

Attachment metadata / bytes / DOM

Files: `models/attachments.js`, `services/attachments.js`, `views/attachments.js`; cache trimming in `controllers/resources.js`

## Volumes (`models/volumes.js`)

The backup on Google Drive, split into volumes.

One file used to hold every card, so one changed card sent everything up again. Now the backup is a small file of prerequisites (your name, boxes, settings, the trash, what was deleted, and the list of volumes) and the cards themselves in volumes of VOLUME_SIZE: Volume I, Volume II, and so on. A sync sends up only the volumes whose cards changed, and brings down only the ones another device changed.

Which card is in which volume is decided once and kept: a card stays in its volume for good, new cards go into the last volume until it is full, and a deleted card just leaves a space behind. (If cards moved down to fill spaces, one delete would change every volume after it.) When too much space has built up, the cards are dealt out afresh.

No DOM and no Drive here (`services/drive-sync.js` does the sending), so this can be tested on its own.

## Keeping what people wrote (`models/note-guard.js`)

Keeps what people write on a card (the notes pad's pages) from being lost.

- keepWriting(incoming, other): when one copy of a note replaces another (a sync, an import), any page or first-page text the incoming copy lacks is kept from the other one, unless it was removed on purpose (its mark in `models/annotation-pages.js`). Pages removed on purpose stay removed. A video's transcript is kept too: the newer of the two, or the only one (a copy from a device whose app predates transcripts has none).
- lostWriting(before, after): what a save removes without such a mark: the database keeps a safety copy then (`models/db.js`) and the Debug page says so.
- withCopyBack(note, copy): an earlier safety copy brought back, adding what is missing and never writing over what is there.

No DOM: the database, the service worker and the tests use it too.

## Settings that sync (`models/synced-settings.js`)

Settings that travel with the backup to Google Drive, so every device has them: your callout presets, the Canvas's components and the board you haven't saved as a card yet, how the app looks, what you hid or showed, reminders, feelings found for cards, AI history, Orbit's look and its chats, and where you were in each PDF. Notes, boxes and the trash sync on their own (`models/merge.js`).

Each setting keeps the time it last changed here. When two devices hold different values, the newer change wins, the same as for a note. The chats with Orbit are the exception: both devices' chats are put together (`MERGED`, [orbit](orbit.md)). What belongs to this device alone (its sign-in, its id, sync bookkeeping, caches, a draft being typed) never leaves it.

No IndexedDB here: `models/db.js` stamps each write and tells this module, so this copy in memory is current and the backup can be built at once.

## Writing to Drive safely

Drive writers use immutable volumes and exact attachment ids plus conditional manifest writes. A write that drops cards (deleted, or deleted from the Trash) puts their old volume files and pictures in the backup's `keep` ({ fileId: until }, `KEEP_DAYS` 30, `drive-sync.js: keepAfterDrop`, `backup.js: normalizeKeep`), writes Trash-only cards to a volume file of their own (number 0, never listed), and every device's orphan clean-up leaves kept files alone until then. Each volume in the list carries `sum` (`services/volume-digest.js: fileDigest`, over the JSON as written), which proves the file whole; `digest` goes through `normalizeNotes`, differs between app versions, and only skips downloads. Do not deploy a protocol change or roll back to an older writer without the compatibility/recovery checks in `docs/refactoring-validation.md`.
