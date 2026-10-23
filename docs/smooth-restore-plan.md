# Plan: a smooth restore for people coming back

## The problem

When someone signs in on a new phone or a cleared browser, the app has to
bring back everything from Google Drive. Today that is slow when the backup is
big, and the screen gives little sign that work is going on.

What used to happen (in `src/main.js` and `src/drive.js`):

1. **One big notes file.** `connectDrive()` → `pullRemote()` downloads the whole
   backup JSON (every note) in one go. Nothing shows until all of it is in.
2. **Files come down one by one.** `syncFiles()` downloads each picture, video
   and file in a row, waiting for one to finish before the next starts.
3. **The thread waits for all files.** `syncOnce()` only redraws the thread
   after every file is down. With 200 photos, the person stares at faded
   "missing" cards (`.att--missing`) the whole time.
4. **Every sync pulls the full notes file**, even when nothing on Drive changed.
5. **No progress.** No count, no "almost done", no hint that it is still working.

## What was built

### Step 1: Quick wins — done

- **Notes first, files later.** The thread redraws as soon as the notes are
  merged (`syncOnce`), before any file moves. Signing in now also starts a
  sync right away, so files come down without waiting for the next save.
- **4 files at a time**, newest notes first (`fetchFiles` in `main.js`).
- **Each card fills in place** as its file lands (`att.landed`,
  `att.whenHere`), carousel slides too. No redraw of the whole thread.
- **Skeleton cards for files on the way:** the same rainbow ring as the Usage
  page, a shimmer, and "Fetching…" (`.att--coming`).
- **Progress:** "Bringing back 8 of 24 files…", ending with "All your notes
  are home." Only shown for 5 files or more.

### Step 2: Do less work — done

- **Skip the notes file when Drive hasn't changed.** Each device remembers
  the `modifiedTime` of the Drive copy it last merged or uploaded
  (`remoteSeen`). Same time next sync → no download. Signing in always
  downloads it.
- **Files on screen first.** A waiting card that scrolls near the screen jumps
  to the front of the line (IntersectionObserver). The rest keep coming in the
  background. Files download outside the sync lock, so a new save backs up
  right away instead of waiting behind 200 photos.
- **Smaller notes file.** The backup is gzipped (`CompressionStream`). Reading
  checks the first two bytes, so old plain backups still load. Note: a device
  still running an older version of the app can't read the gzipped backup
  until it updates (the app updates itself the next time it's opened). Its
  sync just waits; nothing is lost or overwritten.

### Step 3: Make it strong — done, except splitting

- **Time limits and retries.** Each file download gets two minutes and two
  more tries (after 1s, then 3s). Sign-in problems and files Google says are
  gone aren't retried.
- **Pick up where it stopped.** Each file is saved the moment it lands. If the
  app closes midway, the next sync asks only for what's still missing. No
  extra flag was needed.
- **Split the notes file:** not done. With gzip and "skip when unchanged", the
  notes file is small and rarely downloaded. Worth doing only if backups grow
  very large.

## Measured (test with a fake, slow Drive: 12 notes, 24 pictures, ~1s each)

- Before: notes and pictures appeared together after every picture was down,
  one at a time (about 25 seconds).
- After: notes appear in about 1.5 seconds; all 24 pictures are in by about
  8 seconds, never more than 4 at once.

## Also done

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
