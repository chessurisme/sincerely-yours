# Refactoring implementation and release checks

The read-only audit and plan are in `audit-and-refactoring-plan.md`. Implementation
started only after the explicit instruction to fix the findings. MVC and the
existing vanilla JavaScript/Vite/PWA stack remain. No deployment was performed.
Existing work on debug, search, embedded images, Shelf and masonry was retained.
The initial dirty tree was copied before changes; do not use a whole-tree reset
to revert this work.

## What changed

| Audit finding | Implemented behavior and main files | Local regression evidence |
| --- | --- | --- |
| F01, F02, F06 | `models/db.js` commits notes, settings, safety copies and files together; `note-commands.js` publishes after commit. All note-writing controllers use commands with their edit base. `note-mutation.js` reconciles stale fields and stable-id collections; losing body versions remain recoverable. Draft switches commit together. Reader autosaves/comments and Canvas participate in update/exit guards. `cross-tab.js` refreshes committed state. | IndexedDB abort, stale editors, conflicting bodies/pages, stale Trash restore, actual two-page editing and quota failure tests. |
| F03, F05 | Drive volumes and attachment versions are immutable. The manifest commits exact file ids/digests with HTTP `If-Match`; missing preconditions fail safely. First-backup collisions merge before conditional consolidation. A snapshot includes notes, Trash and backgrounds before files upload. Orphans must remain unreferenced for a day; multiple manifests disable attachment cleanup. Local cleanup reads durable reachability in its delete transaction and also gives staged files a day. | Stateful HTTP fake stores actual compressed/multipart data and enforces ETags. Tests cover stale commits, complete restore, immutable old volumes, Trash files, cold references and duplicate first backups. Real provider behavior remains a release gate. |
| F04 | `backup-crypto.js` retains transition keys until notes/files commit, migrates plain/locked/password variants, reads legacy SYENC1 and new salt-tagged SYENC2 files, refreshes keys across tabs and serializes manual lock changes with same-origin sync. Incomplete files cannot complete a lock transition. | Interrupted lock→plain→new-password transitions, cold parallel initialization, password validation and fresh-key recovery tests. Actual two-device encrypted Drive recovery is untested. |
| F07, F21 | `backup-archive.js` exports self-contained ZIPs with SHA-256 file checksums. `restore.js` atomically merges notes, boxes, Trash and supported settings/files. Current drafts restore when empty; put-aside drafts merge within the existing ten-draft limit. Invalid/future archives, missing files and conflicting immutable file ids fail before writes. Legacy JSON imports remain supported; Drive indexes are refused as local exports. | Fresh-database/fresh-browser restore checks compare actual attachment bytes; corrupt archive, date/version and file collision tests. Existing data is retained on failure. |
| F08, F09 | Inbound failures retain the share. Escape postpones; only the explicit discard action clears it. Concurrent shares merge in the settings transaction. A share arriving during review is not cleared accidentally. Worker file/share storage is atomic. The server fallback uses `public/share-target.js` under the existing CSP. | Actual fallback response served with exact deployment headers; consent, quota rejection, reload/retry and Escape tests; concurrent-share storage test. Native share and the installed extension are untested. |
| F10, F11 | Failed remote account deletion stops before local wipe/sign-out. Partial failures report that some steps may have completed. Primary Google/AI/Firecrawl/OCR requests have body-inclusive deadlines; OCR retry submission also has an overall deadline. Storage open can retry, boot failures offer recovery, early routing waits for local data, updates wait for durable work. | Actual headers-only stalled HTTP body test; failed-write and offline browser flows. Live token renewal, deletion and upstream failure responses remain untested. |
| F12 | `_per-caller.js` uses one atomic Redis operation for daily hashed-caller and shared counters. Shared-key AI, Firecrawl and OCR submissions fail closed on hosted builds without quota infrastructure. An in-memory fallback is development only. | Independent module instances share the mocked atomic limiter; unavailable production quota gives structured 503. No live Redis was configured. |
| F13, F14 | Thread/Shelf share small groups and admit nearby card DOM within 1000px; off-screen groups retain measured heights. Inactive tile/attachment/thumbnail resources are bounded and released. URL loads coalesce. Attachment caches retain at most 100 entries/32 MiB when inactive; active URLs are protected. Thumbnail memory has a 160-entry policy; persistent copies have 512-entry/64 MiB/90-day limits. | 1000-note scrolling/search browser checks; cache coalescing/eviction tests. Placeholders still grow with collection size; this is not database pagination. No media-heavy field or heap-leak benchmark is claimed. |
| F15 | Attachment metadata, file resources and markup now have model/service/view files. Highlight DOM moved to views. Plain note text is DOM-free. Shared day groups break the Shelf/Thread cycle. Reminders separate data, platform I/O and the clock. Semantic search and OCR effects use controllers; PDF services own document lifetime, requests and cache. Canvas controller loads on first entry, and frame geometry lives in its model. | Import-boundary gate rejects models importing presentation/services, services importing views, views importing controllers or issuing direct fetch/storage writes, and controllers bypassing durable note commands. PDF reopen and offline lazy-Canvas browser checks. Resource-rendering adapters may call services; this is an incremental MVC cleanup, not a claim that every module is small. |
| F16, F17, F18 | Deterministic unit/integration tests are separate from timings. CI adds production browser tests and isolated model performance. Sheets/readers contain focus and restore their opener. Hidden phone notes drawers are inert. Editor, toolbar, tab and separator semantics were corrected; muted text contrast was adjusted. Browser magnification is allowed. | Desktop/phone keyboard and axe WCAG A/AA checks on Home, Reader and Data; zoom restrictions test; production offline/PDF/share/recovery tests. No screen-reader, real pinch gesture or full-theme accessibility certification is claimed. |
| F19, F20, F22 | Removed unused patch-package/postinstall, upgraded KaTeX and compatible tooling packages, added explicit checked Vercel build and dev API parity. Complete backup health requires required files, not just note upload. Primary diagnostics remain content-free. Privacy/README now describe reminder sync, browser key storage, biometric scope and unencrypted local exports accurately. | Production build/precache/budget checks; separate prod/tooling advisory review; API tests. Deployment environment/monitoring and provider billing caps still require operator setup. |

## Architecture to keep

```
models/       data, pure rules, selectors, durable commands and IndexedDB repository
views/        DOM, editor adapters, focus, layout and resource presentation
controllers/  events/intents → command or service → view
services/     network, crypto, file/cache resources, workers, PDF/OCR
utils/        pure shared formatting and algorithms
api/          validated HTTP adapters, durable quotas and upstream calls
```

Keep note objects immutable; search, digests and presentation caches depend on
identity. Pass the original editor base to note commands. Put related durable
writes in one transaction and publish UI state after success. Avoid introducing
a framework, generic event bus, new persistence engine or broad folder renames.

## Measurements and acceptance

The original audit records the inspected baseline: 265 serial tests, first-load
JavaScript 333.4 KiB gzip/CSS 63.8 KiB and 6456.19 KiB raw precache. The supplied
historical 324-card/50.8 MB embedded-picture telemetry is a different workload
and machine; it is not a before/after comparison for the measurements below.

`npm run test:browser-performance` uses a production build, Chromium 156,
1422×800 and 375×800 viewports, Node 24.22.1, no CPU throttling, local HTTP and
blocked external requests. It seeds 1000 short plain notes on one day, with no
media, in a fresh profile; one open is followed by 20 alternating broad and
single-result searches. It records input through the first two rendering frames,
including the debounce. Nearest-rank p95 is the 19th sorted observation of 20.
The raw measurements and screenshots go to ignored `work/`. This is a synthetic
engineering baseline, not representative field Web Vitals or a mobile device.

Final local results after the clean install:

| Check | Result |
| --- | --- |
| Locked install | Passed with `ONNXRUNTIME_NODE_INSTALL=skip npm ci`; other install scripts remain enabled. |
| Lint and diff whitespace | Passed. Generated browser artifacts are excluded from lint. |
| Node unit/integration suite | 301/301 passed, serial execution; includes MVC boundaries, real IndexedDB semantics, crypto, HTTP deadlines and provider fakes. No percentage-coverage claim is made. |
| Isolated model performance | 10/10 passed after an observed 140 ms vocabulary miss was fixed with a safe absent-letter lower bound; the existing 100 ms assertion was retained. |
| Production browser suite | 24/24 passed: 12 flows at each width, including duplicate-save behavior, quota-failed drafts/shares, stale editors, nested focus, CSP share fallback, fresh attachment restore, 1000-note scrolling/search, zoom restrictions, PDF reopen, selected-screen axe checks, offline notes and Canvas drawing/reload. |
| Build | Passed; JS **336.1 KiB gzip**, CSS **63.8 KiB gzip**. All **81** precache entries exist; total **6497.97 KiB raw**. |
| Registry audit | Production: **0** advisories. Full tree: **5** affected build-tool packages, **3 moderate / 2 low**; no high/critical advisories reported. |
| Visual inspection | Viewed final card layouts at 1422 and 375 CSS px; no observed overlap/overflow on the plain-note fixture. This is not a full design or accessibility certification. |

The final synthetic browser run was recorded at 2026-11-16T12:01:00Z (20:01 in
Manila). Measurements are rounded below; raw values remain in the generated
`work/browser-performance.json`.

| Viewport | Initial draw→first paint | Initial DOM elements / mounted cards | Search input→paint median / p95 / maximum |
| --- | --- | --- | --- |
| 1422×800 | 117 ms | 2010 / 24 | 100 / **155** / 318 ms |
| 375×800 | 78 ms | 1932 / 8 | 90 / **107** / 198 ms |

Both fixture p95 measurements meet the proposed 200 ms input-to-paint target.
The desktop maximum still exceeds it; these results do not establish a field
SLO or media-heavy performance. The initial measurement times the draw, not
navigation, download, boot or LCP.

Targets remain JS ≤340 KiB gzip, CSS ≤70 KiB, precache ≤7 MiB,
mounted cards <200 on the fixed scrolling fixture, and search input-to-paint p95
≤200 ms on this local fixture. Do not use a passed synthetic budget to claim an
INP/LCP/CLS field SLO is met. Large images, older phones and assistive technology
need their own measurements.

## Implementation and release checklist

- [x] Implement and locally check the finding groups listed above while retaining MVC.
- [x] Preserve the pre-existing debug, image/search, masonry and Shelf work.
- [x] Complete the locked install, lint, 301 tests, 24 browser checks, 10 isolated timing checks and checked build.
- [x] Record actual measurements and separate assumptions/live limits from verified checks.
- [ ] Resolve or explicitly accept the upstream build-tool advisories under the release policy.
- [ ] Complete the configured-service, legacy-writer and real-device gates below before production rollout.

## Release gates still requiring external access

1. Configure server-only Google/OCR/AI keys and Upstash REST URL/token through
   the hosting environment. Never use `VITE_*` for secrets. Confirm missing
   quota returns 503 without a provider request, two hosted workers share the
   counter, and provider billing/page caps are set independently. Adapt trusted
   caller identity if hosting outside the Vercel proxy.
2. Google's CORS responses hide the HTTP `ETag` header from the browser, so the
   backup's tag is read from Drive v2's JSON `etag` field, and the backup write
   and duplicate delete go to v2 with `If-Match` (`services/google/drive.js`).
   In a test Google account, prove a stale `If-Match` returns 412 without
   changing content.
   Exercise simultaneous first backups, two independent devices, interrupted
   uploads, token expiry and deletion failures. A missing ETag fails safely;
   fake-provider tests cannot prove the live CORS/precondition contract.
3. Close/update every existing app writer before enabling the changed Drive
   protocol. Older installed clients do not understand exact file references
   and may ignore generation/precondition rules. A new client cannot make an
   already deployed old writer safe. Validate a self-contained archive first,
   retain an old readable generation through rollout, then test restore on an
   empty device through plain→locked→unlocked→new-password transitions.
4. Test native share/extension installation, biometrics, real mobile pinch and
   200% magnification/reflow, high contrast/dark themes and screen-reader focus.
   Automated WCAG checks cover selected screens and cannot replace these.
5. Confirm hosted headers, OAuth redirect settings, API error/timeout behavior,
   backup migration health and content-free diagnostic alerts in staging.
   No production monitoring service was configured or data sent to one.

## Dependencies and rollback

Production-only registry audit reports zero advisories in this environment. The
full audit reports five affected build-tool packages (three moderate, two low)
in upstream Workbox dependencies: deepmerge, glob, minimatch and their parent
chains. Compatible `npm audit fix` was applied; its suggested repeat
does not resolve every advisory in the allowed ranges. Do not force unrelated
major upgrades or hide the report. Review upstream fixes before release; these
are build-time exposures, not established browser exploits. Keep CI/runtime and
dependency versions pinned and recheck the registry at release time.

A plain clean install initially failed because ONNX's optional native Node
runtime tried to fetch a binary from an unreachable host. The clean install
passes with the package's documented `ONNXRUNTIME_NODE_INSTALL=skip` option;
CI, Vercel and README now set it. Browser ONNX/WebAssembly remains installed.
This is a browser-only application; native Node inference was not exercised.
The registry also marks ESLint 9 deprecated. Its major-version migration is a
separate tooling change; no application behavior depends on that package at
runtime. It remains visible here rather than suppressed.

No IndexedDB schema bump was needed. Rendering/MVC changes can revert without
migrating data. Revert only this work's reviewed hunks, retaining the pre-existing
dirty changes. Before any cloud rollback, stop automatic backup on every client
and verify a recovery archive. An older writer must never overwrite the new
manifest. Prefer repairing the current reader/writer or restoring a verified
archive to a separate profile. Interrupted key transitions retain prior keys
until the new manifest/files commit. Replaced cloud generations have a minimum
orphan grace and Google may retain version history; locking is not retroactive
erasure of all previous plaintext copies. Local browser data and recovery ZIPs
remain unencrypted.
