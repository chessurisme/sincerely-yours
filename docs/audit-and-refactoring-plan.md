# MVC audit and implementation plan

Audit date: 2026-11-16. Baseline: `8f917e1`, including the user's pre-existing uncommitted changes. Evidence references below describe that baseline, before implementation. The audit was completed before application edits. Implementation was then authorized by the user.

## Executive summary

Keep the existing ES-module MVC application, IndexedDB, Vite, PWA, ProseMirror and optional Drive backup. The most urgent problems concern durable writes, recovery and concurrent synchronization. Improve those contracts before moving presentation code or tuning rendering. Folder names and feature grouping are generally clear; a framework replacement, dependency-injection framework and generic event bus are unnecessary.

## Verified application inventory

- Vanilla JavaScript, HTML and CSS; Vite 7.3.7; Workbox/PWA. `src/main.js` initializes 87 controller modules in a deliberate order. Models, views, controllers, services and utilities contain 60, 117, 87, 45 and 24 JavaScript modules respectively.
- ProseMirror edits Markdown; markdown-it handles its schema and marked renders cards. These packages have distinct existing responsibilities.
- IndexedDB has notes, settings, files, space, space-vectors and safety stores (`src/models/db.js`). There is no server SQL database or application account/RBAC system to optimize or audit.
- Optional Google OAuth uses state, PKCE and the appDataFolder scope. Refresh credentials persist locally; the biometric wall is a device UI lock, not encryption of local notes. Backup encryption stores a device key in IndexedDB.
- Vercel functions in `api/` handle token exchange, scraping, AI, transcripts and PDF extraction. The Manifest V3 extension sends pages and posts through the share target.
- Flows traced: compose/edit/save, reader annotations, search, shelf/boxes, canvas, trash/restore, import/export, Drive merge and attachments, OAuth, PWA update and sharing. Local production-browser smoke exercised compose → save → reload → search → reader at 375 and 1422 px.

## Checks actually completed before edits

| Check | Result and limit |
| --- | --- |
| ESLint | Passed. |
| Default `npm test` | 264/265 passed; the search timing assertion measured 112 ms against 100 ms. |
| Isolated search suite | All 6 passed. |
| Serial Node suite | All 265 passed in 8.0 seconds. No statement of percentage coverage is justified. |
| Production build | Passed, including 78-entry precache integrity and bundle budgets. JS 333.4 KiB gzip; CSS 63.8 KiB gzip; precache 6456.19 KiB raw. |
| Browser | Chromium 156, headless, fresh contexts, external requests blocked. Production smoke passed at both widths with fonts loaded and no JavaScript/HTTP errors. This is not real mobile-device or assistive-technology testing. |
| Failure checks | Synthetic IndexedDB rejection, interrupted trash settings write, two stale editors, key transitions, mocked Drive attachment cleanup, modal focus and production-CSP share response reproduced issues below. |
| Dependency advisories | Registry reported 9 affected packages: 1 high, 4 moderate, 4 low. Production-only audit reported one low KaTeX advisory. High tmp findings were development tooling, not an established browser exploit. |
| Secret patterns | 443 app/API/extension text files scanned for common private credential patterns; no matches. This does not cover Git history, deployed environment or all secret formats. Public OAuth client ID is expected. |

DOMPurify removed script, event-handler and javascript-link samples. Canvas SVG nodes have an explicit tag/attribute allowlist. The article proxy validates public addresses at connection time and checks redirects. These are verified controls, not proof of exhaustive XSS/SSRF safety. Share confirmation and extension provenance checks already exist; conventional cookie CSRF does not describe the OAuth bearer-token storage model.

Live Google OAuth/Drive, encrypted restore across actual devices, biometrics, native share, extension installation, Gemini, Firecrawl, Datalab, hosted headers, deployment settings, contrast across all themes and screen-reader behavior were not tested. Optional integrations have no configured credentials in this environment. Node 24.22.1 was used; CI targets Node 22.

The supplied historical Windows/Edge export reports 324 cards, 155 embedded pictures/50.8 MB, search p95 1953 ms, thread draw p95 3866 ms, a maximum 4007 ms freeze and up to 8516 DOM nodes in freeze samples. Those are reported historical observations, not current benchmarks: this checkout already contains performance edits. A development synthetic 324-card fixture produced 7152 DOM nodes. A larger fixture did not settle within its test window; incomplete timings are excluded. Early development-copy fonts were restricted by Vite's symlink allowlist; production smoke was repeated with fonts loaded. Neither run establishes production field Web Vitals.

## Prioritized findings

R = reproduced with synthetic data, including mocks; V = verified code with predicted impact. H/M/L are severity. Confidence is confidence in the finding, not a claim of live exploitation or data loss. Effort is approximate engineering days including focused validation; tasks overlap. P1 precedes wider release, P2 is foundational maintenance, P3 is measurement-led growth work.

| ID | Priority; severity; confidence; effort | Evidence | Impact | Fix | Verification |
| --- | --- | --- | --- | --- | --- |
| F01 | P1; H; high; 2–4d; R | `controllers/composer/composer.js:89–162`, `reader/edit-mode.js:47–70`, `app.js:61–64` | Failed save left two memory notes, one durable note and a cleared draft. Autosave timers clear before durable completion, so update readiness can be premature. | Model-owned durable save commands; publish state and clear draft only after commit; single-flight saves; track/flush pending writes. | Reject each write; reload preserves draft/old note; repeated Save creates one result; update waits for saves. |
| F02 | P1; H; high; 1–2d; R | `models/trash.js:37–73`, `models/db.js` | Failure after delete left the note in neither durable Notes nor Trash. | One notes/settings/safety transaction for trash, restore and permanent deletion; update memory after success. | Abort each transaction phase; reload yields wholly previous or wholly committed state. |
| F03 | P1; H; high; 1–2d; R | `services/drive-sync.js:184–214`, `models/trash.js:14`, `models/file-cleanup.js:9` | Remote files referenced only by 30-day Trash are considered leftovers once the file is a day old. | Use one reachability index for active notes, Trash and backgrounds; conservative remote garbage collection. | Mock cleanup cannot delete or omit restore of a file in unexpired Trash. |
| F04 | P1; H; high; 4–7d; R | `services/backup-crypto.js:46–69,140–158`, `services/drive-sync.js:197–208` | Replacing/removing the only key strands existing encrypted attachments; existing plain files are not migrated on lock. | Version file encryption; migrate bytes before completing lock transitions; retain prior keys until verified; expose migration state. | Plain→locked→plain→new password restore of old/new attachments on a fresh device; interrupted transition resumes. |
| F05 | P1; H; high; 5–10d; V | `controllers/sync.js:125–145`, `services/drive-sync.js:107–160`, `services/google/drive.js:80–102,140–160` | Read-then-write modifiedTime check is not atomic. Mutable volumes can be partially overwritten or raced before manifest commit. | Immutable revision volumes and provider-supported conditional manifest commits; re-pull/merge on conflict. Prove provider preconditions before claiming live concurrency safety. | Two-writer interleavings and failure after every volume; fresh restore sees a complete generation and no lost independent note. |
| F06 | P1; H; high; 3–5d; R | `models/state.js`, `controllers/composer/composer.js:101–117`, `models/db.js:138–155` | Tab A changed body; stale Tab B changed title and restored the original body. | Compare durable base revision inside transaction; preserve stale changes as recoverable conflicts; broadcast committed state and coordinate per-origin sync. | Two actual browser pages edit same/different fields; both contributions remain recoverable after reload. |
| F07 | P1; H; high; 3–5d; V | `models/backup.js:11–25`, `controllers/settings/import-export.js:18–34,87–102` | Export omits attachment bytes; import ignores settings/Trash despite parsing them. A download is not a self-contained recovery backup. | Versioned self-contained archive with file bytes/checksums and explicit restore semantics; retain legacy JSON import. | Restore into fresh offline profile; compare notes, boxes, Trash, supported settings and every blob hash. |
| F08 | P1; H; high; 0.5–1d; V | `controllers/share-target.js:61–77`, `views/components/sheet.js` | Failed inbound save is cleared and its files can be collected. Escape does not invoke dismissal callbacks, leaving share/password promises pending. | Clear only after durable save or explicit discard; settle every dismissal once; preserve retryable share. | Quota failure then reload/retry; Escape never strands a queue or password prompt. |
| F09 | P1; H; high; 0.5–1d; R | `api/share-target.js:38–69`, `vercel.json:42–43` | Configured production CSP blocks executable inline share fallback; navigation/storage never happen. | Same-origin external bootstrap with JSON data; preserve restrictive CSP. | Test the actual generated response under exact headers with no controlling SW. |
| F10 | P1; H; high; 1–2d; V | `controllers/settings/profile.js:124–152`, `privacy.html:204–205` | Remote delete failure is swallowed before token/local data deletion; cloud copy may remain despite deletion promise. | Report partial failure, retain retry capability; explicit local-only deletion when appropriate. | Inject Drive 401/429/5xx and partial delete; no false success or premature loss of retry credentials. |
| F11 | P2; M; high; 2–3d; V | `services/google/drive.js:7–24,236`, `google/auth.js:46–61`, `api/_ai.js:36–48`, `api/firecrawl.js`, `main.js:188` | Unbounded token/backup/upload/body waits can hold sync indefinitely; boot rejection has no recovery UI. | End-to-end request deadlines, retry classification, pending cleanup; visible boot recovery and retryable database-open failure. | Headers-only stalled upstream, offline transitions and blocked/rejected storage open recover without reload loops. |
| F12 | P1 when paid services enabled; H; high; 1–3d; V | `api/_origin.js:5–7`, `_per-caller.js:7–28`, `_ai.js:97–104` | Origin is forgeable outside browsers; instance-local quotas reset across workers/cold starts. Shared keys can be spent beyond intended limits. | Durable atomic per-caller/global quotas or configured platform limits; trust only deployment proxy identity; fail safely if required quota service is unavailable. | Independent instances share quota, concurrency is atomic, failure does not spend provider credit. Live store/config remains an operational dependency. |
| F13 | P2; M; high; 3–5d; V/R | `views/thread/thread.js:186–205,229–242,246–280`, `views/shelf.js:179–205`, `models/db.js:159–161` | All cards eventually enter DOM; boxes render all synchronously; full notes load at startup. Draw metric excludes deferred work/paint/debounce. | Admit cards on scroll with bounded overscan, reuse changed tiles, retain batched measurement; measure input→paint and settled rendering. Consider indexed paging only after profiling. | Fixed mixed-media fixtures, late image loads, search/back navigation/scroll anchor and large box; no missing cards. |
| F14 | P2; M; medium; 2–3d; V | `models/attachments.js:56–82`, `services/card-thumbs.js:14–27`, `card-thumbs-make.js:27–33,56–64` | Blob/URL maps and thumbnail cache retain touched media without a byte/age budget; concurrent URL creation is not coalesced. Production leak size is unmeasured. | Coalesce loads, bound inactive caches, revoke evicted URLs, protect active playback, remove orphan thumbnails. | Repeated open/search/close and concurrent requests; no detached-node growth, bounded bytes and playable active media. |
| F15 | P2; M; high; 3–6d; V | `models/attachments.js`, `models/highlights.js`, `models/note-text.js:24`, `models/reminders.js:107`, `models/social.js:11`, `views/thread/space.js:34–47` | Models build DOM/listen to UI; a view starts network/AI work; layers and cycles complicate testing and startup order. Canvas controller is 1307 lines with geometry/business operations. | Extract attachment presentation and DOM highlight/text helpers; move async view effects to existing controllers; shared pure escaping/day-group helpers break concrete cycles; move canvas rules into its model. | Import-boundary check, pure model tests and feature characterization; no wholesale folder renaming. |
| F16 | P1; H; high; 3–5d; V | `package.json:21`, `tests/sync.test.js`, `tests/trash.test.js`, `tests/search-speed.test.js:109–118` | Good Markdown/merge/search tests do not exercise durable transactions, actual controllers, multi-tab, PWA lifecycle or API deployment headers. Timing assertion is contention-sensitive. | Add real IndexedDB integration and production-build browser regression suites; isolate reproducible performance tests from functional test workers. | CI runs lint, deterministic units/integration, production browser flows and build; performance thresholds use a pinned runner. |
| F17 | P2; M; high; 1–2d; R | `views/components/sheet.js:31–93`, `controllers/router.js:96–104` | Tab left an open modal for background controls and close did not restore trigger focus. | Shared sheet focus containment, inert background, focus return, correct dismissal lifecycle; preserve semantics. | Forward/reverse Tab, Escape, nested overlays, removed opener, keyboard and screen-reader checks. |
| F18 | P2; M; high; 0.5–1d; R | `index.html:7`, `controllers/no-zoom.js:9–24` | Browser pinch/Ctrl-wheel zoom is deliberately blocked; app text scaling is not a replacement for browser magnification. | Allow browser zoom; limit custom prevention to active canvas/image gestures. | 200% zoom and 320 CSS-px reflow; editor, sheets and reader usable; board/image internal zoom still works. |
| F19 | P2; M; high; 1–3d; V | `package.json`, lockfile `node_modules/tmp`/`node_modules/katex` | Registry advisories and avoidable postinstall dependency; no patches directory found. | Remove unused patch-package/postinstall, upgrade KaTeX with fixtures, apply compatible updates in small groups, document any remaining advisory exposure. | Clean locked install, audit prod/dev separately, Markdown/math/PDF tests and build budget. Never blindly force major updates. |
| F20 | P2; M; high; 1–2d; V | `.github/workflows/check.yml`, `README.md` deployment steps, `vite.config.js:36`, `controllers/sync.js:115–123,153–165` | Deployment docs can bypass post-build checks; dev handler omits feelings; backup success/time can be recorded even if file upload failed. | Explicit checked build command, dev/API route parity, distinguish notes/file/complete backup health; content-free error codes/timings. | Preview deployment uses gates/headers; all API routes return structured errors; failed file upload never reports complete backup. Actual hosting config unverified. |
| F21 | P2; M; high; 1–2d; R | `models/backup.js:29–44`, `models/note-schema.js:69–70,233–234`, import controller | Version 999 and invalid timestamps were accepted, producing `NaN-NaN-NaN`. Large input is read/parsed without a bounded import workflow. | Version-aware validation, canonical dates/tombstones, rejection counts and reasonable size limits with helpful errors; preserve good legacy data. | Future/corrupt/oversized backups, hostile fields, invalid dates and valid legacy fixtures; no partial silent data loss. |
| F22 | P2; L; high; 0.5–1d; V | `privacy.html:197–199`, `models/synced-settings.js:15–24` | Policy says reminders remain device-only, but reminder settings are in Drive payload. | Describe actual opt-in settings synchronization and local credential/lock guarantees consistently; retain private bounded diagnostics. | Payload/privacy-document regression; avoid content or credentials in diagnostics. |

## Proposed MVC boundaries

```
src/models/          state, pure rules, commands, db transactions, backup schemas
src/views/           render/read DOM, editor adapters, focus and layout helpers
src/controllers/     UI intent → model command/service → view update
src/services/        Drive/OAuth, crypto, file/cache I/O, workers and requests
src/utils/           pure shared formatting, schemas and small algorithms
api/                 HTTP adapters, validation, quotas and upstream clients
```

Controllers may call models, views and services. Services may use models and pure utilities. Views may read model selectors and emit intents; they do not own persistence or start network/AI work. Models do not create DOM, import services/views/controllers or subscribe to browser UI. Keep IndexedDB in its existing model repository boundary. Extract only actual shared rules: attachment metadata, reachability, durable note mutations, day-group rendering and escaping. Keep public function facades during migrations. Enforce boundaries with a small import check rather than introducing a framework.

## Phased implementation roadmap

1. **Regression safeguards and quick wins:** preserve dirty baseline, record fixtures, add actual IndexedDB/browser checks (F16), fix retryable share/CSP/deletion/zoom/privacy (F08–10, F18, F22), and close removable dependency exposure (F19). These are small independently reversible changes.
2. **Durable local foundation:** transaction-based commands and tracked writes (F01–02), stale edit protection (F06), validated self-contained restore (F07/F21), request and boot recovery (F11). Preserve old exports and DB read compatibility; avoid a schema upgrade unless required.
3. **Safe synchronization and encryption:** build on committed local snapshots. Fix reachability (F03), then prove immutable generation/conditional commit behavior (F05) before migrating encryption/files (F04). Delay orphan deletion until generations and key migrations are verified. Add durable quota integration (F12) independently; live secrets/configuration must be supplied through deployment environment, never source/chat logs.
4. **MVC and presentation:** move misplaced DOM/async work behind existing boundaries (F15), bound media retention (F14), improve scroll admission and measurements (F13), and complete modal keyboard behavior (F17). Preserve current masonry packing and the user's existing performance changes. Do one feature slice at a time.
5. **Operations and measured growth:** release parity and truthful backup health (F20), then profile larger datasets before adding database indexes/paging or further lazy entry points. Retain offline editor/reader functionality and narrowly scoped OAuth permissions.

Rollback: each phase should be a small reviewable patch with its own regression check. Rendering/boundary changes revert without data migrations. Before any file/protocol/key migration, retain a validated local recovery archive and old readable generation; publish a compatible bridge reader/writer. Never roll back to a writer that overwrites an unfamiliar backup version. A failed migration stays retryable under its previous key/generation. Keep old keys only as long as needed for verified recovery, and do not label a cloud copy fully locked until plaintext remnants have been handled.

## Measurable acceptance criteria

- Every injected save/trash/import failure leaves old data or a fully committed operation; no lost drafts, half-trashed notes or false Saved status. Repeated saves are single-flight. Reload/update waits for durable work.
- Fresh offline restore reproduces normalized notes/boxes/Trash/settings and SHA-256 attachment bytes. Legacy JSON still imports. Invalid/future data produces a clear error, not a destructive merge.
- Same-origin stale editors and simulated independent Drive writers preserve every independent contribution or retain an explicit recoverable conflict. Interrupted generations do not modify a referenced immutable file. Provider precondition and real two-device verification remain required for a live claim.
- Trash file reachability holds for all 30 days. Lock/unlock/key transitions restore old and new files after interruption. Complete backup health means notes and required files both committed.
- Existing initial budgets remain JS ≤340 KiB gzip and CSS ≤70 KiB; baseline 333.4/63.8 KiB. Aim for JS ≤300 KiB only after profiling, without removing functionality. Track offline precache separately; baseline 6456.19 KiB raw, proposed ceiling 7 MiB while retaining promised offline flows.
- Pin browser/runner, dataset, viewport, network, CPU and cold/warm cache conditions. Run 20 representative repetitions and report median/p95. Keep synchronous draw ≤200 ms and layout ≤50 ms at p95; add input→paint search p95 ≤200 ms as a proposed target. No current representative baseline establishes these targets as met. Standard Web Vitals goals (LCP ≤2.5 s, INP ≤200 ms, CLS ≤0.1 at p75) are goals to measure, not audit results.
- Large fixture admission keeps mounted cards bounded by a documented page/overscan policy; all notes remain searchable and reachable by scrolling. Fixed-fixture repeated search/open/close does not accumulate detached nodes or inactive object URLs. Set and test explicit media byte/age limits; record retained bytes, not JS heap alone.
- Modal focus remains contained and returns to opener; zoom/reflow works; named controls, empty/loading/error states, contrast and reduced motion pass automated checks plus manual keyboard/screen-reader review at agreed widths/themes. Production smoke already passed 375/1422; this is not a full accessibility certification.
- Clean locked install, lint, all functional tests, production browser suite, precache/build gates and separate prod/dev advisory review pass. Do not count a timing-only test pass on an uncontrolled machine as a field performance benchmark.

## Actionable checklist

Implementation followed the later instruction to fix the findings. The original
read-only evidence above is retained; changed files, local measurements and
remaining release gates are in `docs/refactoring-validation.md`. Checked boxes
refer to implemented code and local verification, not live-service validation.

- [x] F16 regression harness before each related fix.
- [x] F08/F09 inbound share retry, dismissal and CSP fallback.
- [x] F01/F02 durable save and atomic Trash/restore.
- [x] F06 cross-tab conflict protection and state refresh.
- [x] F07/F21 complete, validated recovery archive and legacy import.
- [x] F03/F05 reachable files and concurrent Drive generations under the stateful provider fake.
- [x] F04 interrupted encryption migration and fresh-key restore in local tests.
- [x] F10/F11 truthful deletion, deadlines, boot/update recovery.
- [x] F12 durable quota adapter, failure behavior and deployment instructions.
- [x] F15 MVC extractions and import-boundary regression gate.
- [x] F13/F14 bounded presentation/media and repeatable performance checks.
- [x] F17/F18 keyboard, focus, zoom restrictions and selected responsive screens.
- [x] F19/F20/F22 compatible dependency fixes, release checks, backup health and privacy accuracy.
- [x] Record completed local checks and remaining live-integration limits.
- [ ] Validate real Drive preconditions, two-device migration/deletion and legacy-writer rollout.
- [ ] Configure/test hosted secrets, durable quotas and provider billing caps.
- [ ] Complete real-device, media-heavy field, screen-reader and full-theme checks.
- [ ] Resolve remaining upstream build-tool advisories when compatible fixes are available.
