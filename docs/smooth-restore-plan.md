# Plan: a smooth restore for people coming back

## The problem

When someone signs in on a new phone or a cleared browser, the app has to
bring back everything from Google Drive. Today that is slow when the backup is
big, and the screen gives little sign that work is going on.

What happens now (in `src/main.js` and `src/drive.js`):

1. **One big notes file.** `connectDrive()` → `pullRemote()` downloads the whole
   backup JSON (every note) in one go. Nothing shows until all of it is in.
2. **Files come down one by one.** `syncFiles()` downloads each picture, video
   and file in a row, waiting for one to finish before the next starts.
3. **The thread waits for all files.** `syncOnce()` only redraws the thread
   after every file is down. With 200 photos, the person stares at faded
   "missing" cards (`.att--missing`) the whole time.
4. **Every sync pulls the full notes file**, even when nothing on Drive changed.
5. **No progress.** No count, no "almost done", no hint that it is still working.

## The plan

### Step 1: Quick wins (small changes, big feel)

- **Notes first, files later.** Redraw the thread right after the notes are
  merged, before any file download starts. People can read and write at once.
- **Download 4 files at a time**, not 1. Start with the newest notes, since
  those are what people see first.
- **Fill in each card as its file lands.** Swap just that card's picture in
  place instead of redrawing the whole thread at the end.
- **Skeleton cards for files on the way.** Reuse the new rainbow ring from the
  Usage page (`.usage--loading`) on attachment cards, with a word like
  "Fetching…", in place of today's faded look.
- **Show progress.** A small toast: "Bringing back 24 of 180 files…", which
  ends with "All your notes are home."

### Step 2: Do less work

- **Skip the notes file when Drive hasn't changed.** `listBackups()` already
  gets `modifiedTime`. Save it after each sync; if it is the same next time,
  don't download the notes file again.
- **Load files when they are needed.** Download a file when its card scrolls
  near the screen (IntersectionObserver). Fill in the rest quietly when the
  app is idle.
- **Squeeze the notes file.** Gzip the backup with `CompressionStream` before
  upload. Text shrinks a lot (often to a quarter). Add a version flag so older
  copies of the app still read old backups.

### Step 3: Make it strong

- **Time limits and retries.** Give each download a time limit
  (AbortController) and try again a couple of times with a growing wait, so one
  stuck file never blocks the rest.
- **Pick up where it stopped.** Each finished file is already saved on its own
  (`db.putFile`). Keep that, and keep a "restore in progress" flag, so closing
  the app midway just continues next time.
- **Split the notes file** (later, only if backups keep growing): one file per
  month, newest month first. A fresh device then shows recent notes in
  seconds.

## Already done

- Usage page skeletons: the Firecrawl and Google Drive cards now show a gray
  skeleton with a spinning rainbow border while their numbers load, with
  "Tallying…" and "Measuring…" in place of the totals. If the numbers can't be
  fetched, the card hides (Drive) or says to try again (Firecrawl), so it
  never spins forever.
- Log-out no longer loses shared links. Each share reloads the app, which
  cancels the backup that was running, so a few links shared in a row could
  still be waiting when "Yes, log out" was tapped. Log-out signed out at once,
  so after clearing the app's storage those links were gone. Now log-out first
  waits for link cards still loading and backs everything up ("Tucking your
  notes in…"). If Drive can't be reached, it says so and the button becomes
  "Log out anyway".
