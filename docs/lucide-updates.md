# Updating Lucide icons

The app uses [Lucide](https://lucide.dev) (ISC license) in three ways:

1. **The packages** `lucide` and `@lucide/lab`. They hold every icon the
   callout picker, the editor's icon finder and Canvas offer (about 2,800).
   Notes **save icons by name** (a callout's `[!info]`, a canvas icon).
2. **Hand-copied drawings** in `index.html` (the `#i-…` sprite) and
   `src/views/icons/lucide.js` (the editor's toolbar). These are copies, so
   an update doesn't change them by itself.
3. **Search words** in `src/config/lucide-tags.txt`, so "home" finds `house`.

An update can break things in two quiet ways:

- **A name goes away** (a lab icon is redrawn into the main set under a new
  name). Every note that used the old name loses its icon. This happened in
  the update from `@lucide/lab` 0.7 to 0.19: `bat-ball`, `bottle-perfume`,
  `burger`, `card-credit`, `pac-man-ghost` and `soccer-ball` went away.
- **A drawing changes** and the app's own copy is left looking older than
  the rest.

The steps below handle both. Don't skip step 1: it's the only moment the old
drawings can still be saved.

## Steps

1. **Before updating**, save every drawing as it is now:

   ```bash
   node scripts/check-lucide.mjs --save /tmp/lucide-before.json
   ```

2. **Update** both packages together:

   ```bash
   npm install lucide@latest @lucide/lab@latest
   ```

3. **Keep what went away**, and add the new names:

   ```bash
   node scripts/check-lucide.mjs --update /tmp/lucide-before.json
   ```

   - A name that went away keeps its old drawing in
     `src/config/lucide-retired.json`. It still draws in old notes, but the
     finders don't offer it any more (`src/views/icons/lucide-set.js`).
   - `src/config/lucide-names.txt` gains the new names. It never shrinks: it
     is every name the app has ever offered.

4. **Update the hand-copied drawings**:

   ```bash
   node scripts/check-lucide.mjs --fix-copies
   ```

5. **Update the search words**, from `lucide-static` of the **same** version
   as `lucide`:

   ```bash
   npm pack lucide-static@<version> && tar -xzf lucide-static-*.tgz package/tags.json
   node scripts/make-icon-tags.mjs package/tags.json
   ```

6. **Check**: `npm run icons:check`, `npm test`, `npm run build`, then look at
   the editor's toolbar, a callout's icon picker and Canvas's icons.

## What stops a mistake

- `tests/lucide.test.js` (part of `npm test`) fails if any name in
  `lucide-names.txt` no longer draws.
- `npm run build` fails if Canvas asks for an icon the package dropped
  (`src/views/canvas/icons.js` imports them by name).
- `npm run icons:check` lists the hand-copied drawings that differ from the
  installed Lucide.

If the test fails after an update and `/tmp/lucide-before.json` is gone, get
the old drawings back from the old package (`npm pack @lucide/lab@<old>` or
`lucide@<old>`), save them in the same `{ name: drawing }` form, and run
step 3 with that file.

## History

| Date | lucide | @lucide/lab | Names kept from before |
| --- | --- | --- | --- |
| 2026-12-01 | 1.61.0 → 1.84.0 | 0.7.0 → 0.19.0 | bat-ball, bottle-perfume, burger, card-credit, pac-man-ghost, soccer-ball |
