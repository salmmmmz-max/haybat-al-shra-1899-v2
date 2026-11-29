# Brief: Phase 0 of the world build (GDD-P0) — anonymous play counts, privacy notice, save-export code

The alignment study (`docs/STUDY-GDD-1.1.ar.md` §8, Phase 0) puts four things before the world build: the privacy review, a small
telemetry point with a privacy notice (§5.5 item 3; telemetry approved by the owner on 2026-11-22 as ق4, never built), the new K
definitions (`docs/BUSINESS-RULES.md` §1, sets `s` and `w`), and a save-export code (§5.2). `docs/PRIVACY-REVIEW.ar.md` is binding
for this round: where it and this brief disagree, the review wins.

Decision status (STATE 2026-11-29): the owner delegated the order of work and the protagonist question only. The lead adopted د1,
د2, د3 (Phase 1 slice on path B, the paid body only after the slice gate) and د6. On 2026-11-29 the owner approved the DESIGN §4
water change (د2), set the female-character decision before Phase 2 writing, and **confirmed د4 (anonymous counts with a notice and
an opt-out switch, and the world K set; the live story is shared with chosen people now, the public announcement comes after
telemetry runs and Higgsfield's terms are read) and د5 (revenue model, rule S10)**. The world K set (BUSINESS-RULES 1.2) and S10 are
approved. The endpoint does not go live before the privacy text is approved, the contact email arrives and the owner's Cloudflare
steps are done. No outside testers and no Android reading (owner, 2026-11-29); the owner tests on an iPhone 15 Pro Max.

Scheduling: Phase 0 runs between the Phase 1 slice rounds, in the gaps, and blocks none of them (`docs/briefs/GDD-P1.md`). It
must be live before the slice is shared after the slice gate: with no outside testers, new-player understanding and return come
from the anonymous world counts of the people the owner shares the slice with. It also gives data on the live story (story K set,
`m=s`). The owner's own play does not use telemetry: his counts are under 5 and hidden (item 12). He uses the local "tester line",
built in Phase 1 slice round S1. It shares one encoder with this round's export code (item 18): whichever of the two rounds comes
first builds it, so neither waits on the other.

Base: the commit the lead names after the owner's P7 decision. Work in main: `/home/user/haybat-alsahra-1899`. Run tools from
`game/`. Notes: `/home/user/lw/gdd_p0_build_NOTES.md`.

## Work

### A. Boot headroom
1. Boot line, reset by the lead (2026-11-29). The study's Phase 0 exit of 330,000 B (§8) was set when boot was 348,847 B (study §9).
   New rule: story-entry boot ≤ 335,000 B gzip-9 (base: ≈ 333,972 B once the P7 sound-timing round is committed; 332,076 B is the
   last committed number, P6-ANIMALS, STATE 11-29). Each round adds at most 1,024 B over its base unless the lead approves. The
   hard cap of 350,000 B is unchanged. In this round the telemetry client and the export screen are lazy and add at most 600 B to
   boot (item 2). No trimming work in this round. Measure before and after (`node tools/gate_budget.cjs --static`,
   `tools/perf/meta.mjs`) and report both numbers.

### B. Client (story set wired now; world keys reserved and validated, wired in Phase 1)
2. `core/net.js` (boot, ≤ 300 B): `net.mark(key, n = 1)` pushes into a small array; keeps the `checkpoint/flag/complete` names
   (director.js 203/333/461). After the title is shown, and only if `tm.json` allows, it imports `systems/telemetry.js` (lazy). The
   import is wrapped: a 404 (deploy mid-session) or any error fails silently. Total boot cost of this phase ≤ 600 B (stub, settings
   row, export buttons, notice hook), measured.
3. Local record `hs1899.tm.v1`: `{v, on, seen, wk, firsts, fin0, days, pending:{key:n}, last}`. `wk` = ISO week of the first local
   start (`2026-W48`). Wall clock allowed here (telemetry is not gameplay; LEAN note). Never sent as is.
4. Keys (first-time keys once per install per mode; `<ch>` = chapter id; buckets ≤17/≤20/≤25/≤33/≤50/>50 ms):
   - story `m=s`: `st1` first new journey (ui:start) · `fi1` first move or tap in play · `ce1:<n>` first chapter:end n (K2s =
     `ce1:1`) · `ge1` first game:end · `fin0` game:end in the first-start week day 0 · `k4s` active on day 1 and not finished on day 0
     · `k5s` after `ge1`, starts a chapter from «الفصول» or plays again (once) · `k6s` reserved (share) · `bs:<ch>:<i>` first reach of
     a beat · `rt:<ch>:<i>` each retry · `df` each fight defeat · `dfx` session ended ≤ 60 s after a defeat (sent next session) ·
     `rd:1|7|30` active on that day index · `hs1` first session in home-screen mode (`display-mode: standalone`).
   - performance (both modes, once per chapter play): `pf:<ch>:<tier>:<p95 bucket>` · `p99:<ch>:<tier>:<p99 bucket>` · `cl:<ch>`
     WebGL context loss. Tier = `G.quality.tier` (l/m/h). Sample rate `pfs` in `tm.json` (default 1). This serves PF-11 (tier
     choice after two weeks). Still left out of strategic-study PF-07(أ): CPU tick time, render scale, screen×density, reload flag,
     errors — the lead approves this cut or adds them in a later round.
   - world `m=w` (validated now, wired in Phase 1; the owner confirmed د4 and the world K set on 2026-11-29):
     `ws1` · `fiw1` · `tn1` + `tn_t:<minute 0-15>` · `kh1` · `ac1` · `k5w` · `pp1` · `sc1` · `bs/rt/df/dfx/rd/hs1` as above.
   - K formulas (by cohort week): K1 `fi1/st1` · K2s `ce1:1/st1` · K3s `ge1/st1` · K4s `k4s/(st1−fin0)` · K5s `k5s/ge1` · K6s
     `k6s/ge1` · K7 worst beat Σ`rt`/Σ`bs` · K8 `dfx/df` · K1w `fiw1/ws1` · K2w `tn1/ws1` · K3w `kh1/ws1` · K4w `rd:1/ws1` · K5w
     `k5w/ac1` · K6w `sc1/ws1`.
5. Device type on the device, OS family only: iPhone/iPod → `ios`; iPad → `ios` (UA contains iPad, or a Macintosh UA with
   `navigator.maxTouchPoints > 1`: iPadOS sends a desktop Mac UA [secondary: Apple developer forums, MDN UA guide]); Android →
   `android`; else `other`. No GPU string, screen size, memory or model. The tier appears only inside performance keys.
6. Sending: same-origin `POST /api/t`, body `text/plain` (no preflight), `fetch(…, {keepalive: true})`. Envelope
   `{v:1, m, r, os, c, k:{key:n}}`: `r` = release number from `tm.json` (a small integer the lead bumps), `c` = cohort week. No
   build string. Triggers: chapter:end, game:end, `visibilitychange` → hidden (`pagehide` only where visibilitychange is missing:
   MDN says pagehide is not reliably fired, especially on mobile), and a 120 s timer while keys are pending; at least 30 s between
   sends. Each key sends at most n = 20 per request; the rest stays pending. ≤ 40 keys and ≤ 2,048 B per request. 2xx → clear what
   was sent. 429/503/offline → keep (merge), drop after 7 days. 400 → drop that batch, no retry, count it in a local test hook.
   Opt-out → clear pending, stop. GPC → off. Never send under `?test=1`, `__DEV__`, the harness, or a host not in `tm.json` `hosts`
   (so the Higgsfield copy and localhost never send). Some iOS exits fire no event: counts arrive late, not lost.
7. UI: notice card on the first title visit, before any send; settings row «مشاركة أرقام اللعب» (story & fight tab) with
   «التفاصيل»; static `privacy.html` (AR then EN, 0 B of boot); end-credits link next to «الرخص». Texts from the review §11,
   after the owner's approval, in the strings files; the card renders through menus (LEAN glue rule). `tm.json` `consent`:
   `optout` (the owner's choice, د4, 2026-11-29).
8. Safari: after the card, call `navigator.storage.persist()` once (effect on Safari [unverified]). State in the report that day-7
   and day-30 returns on iPhone are a lower bound (7-day storage purge outside the home screen; review §14).

### C. Worker and D1 (prepared in the repo; resources created by the owner)
9. `wrangler.jsonc` gains (keep name, compatibility_date, workers_dev, preview_urls):
   "main": "worker/index.js",
   "assets": {"directory": "./app/public", "binding": "ASSETS", "run_worker_first": ["/api/*"]},
   "d1_databases": [{"binding": "DB", "database_name": "haybat-tm", "database_id": "<from the owner>",
                     "migrations_dir": "worker/migrations"}],
   "ratelimits": [{"name": "RL", "namespace_id": "1899", "simple": {"limit": 300, "period": 60}}],
   "triggers": {"crons": ["17 1 * * *"]},
   "observability": {"enabled": false}
   Routing facts (Cloudflare static-assets docs): a file that matches is served without the Worker, free and unlimited; a request
   that matches **no** file runs the Worker; the array form of `run_worker_first` opts out of the Sec-Fetch-Mode navigation
   exception. So scanners and stale chunk names run the Worker and count toward the 100,000 requests/day of the free plan. The
   Worker answers every non-`/api/t` path with a plain 404 (no D1, no log). Whether `not_found_handling: "404-page"` keeps such
   requests off the Worker under the array form is not clear in the docs [unverified]: test it locally with `wrangler dev`.
   On the free plan, requests matching `run_worker_first` get 429 after the daily limit while static files keep serving.
   `observability` defaults to true for new Workers: `false` is required (no request logs, no IP in logs).
   Wrangler ≥ 4.36.0 is needed (rate-limit binding). There is no root package.json, so Workers Builds needs a pinned deploy
   command (owner step 15d). Merge to main = live deploy → owner go.
10. `worker/index.js`: `POST /api/t` only (else 404). Origin must equal the request host. Body ≤ 2,048 B (413). Strict schema:
    `v = 1`; `m ∈ {s, w}`; `r` integer 0–999; `os ∈ {ios, android, other}`; `c` = ISO week within the last 57 weeks; `k` has 1–40
    keys, each matching the whitelist regex, each `1 ≤ n ≤ 20`; no other field (400 on any failure). `env.RL.limit({key: "t"})` →
    429. The Worker never reads `CF-Connecting-IP` or any header except Origin, Content-Type and Content-Length. `env.DB.batch()`
    of upserts → 204. Any D1 error (including a missing table) → 503 with `Retry-After: 3600`. No console output.
    `scheduled()`: delete rows whose `wk` is older than 57 weeks.
11. `worker/migrations/0001_init.sql`:
    CREATE TABLE c (wk TEXT NOT NULL, cohort TEXT NOT NULL, mode TEXT NOT NULL, rel INTEGER NOT NULL, os TEXT NOT NULL,
      k TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (wk, cohort, mode, rel, os, k)) WITHOUT ROWID;
    Upsert: INSERT … ON CONFLICT (wk, cohort, mode, rel, os, k) DO UPDATE SET n = n + excluded.n. `wk` = ISO week of receipt (UTC).
    (node:sqlite on Node 22.23.4 runs this with no flag; tested in memory in the review round.)
12. Small cells: every query hides cells with n < 5 (shown as «< 5») and computes a K only when numerator and denominator are both
    ≥ 5. Results with < 300 starters are marked directional (اتجاهي). There is no tester round (owner, 2026-11-29): the owner's own
    play is read from his tester line, not from cells.
13. Capacity [estimate, computed]: a full story run writes ≈ 65 rows (≈ 38 first-beat keys + ≈ 10 milestones + ≈ 14 performance
    keys + retries); first-time keys are sent once, so later sessions add few rows. Upserts count as rows written. → ≈ 1,500 full
    runs/day within D1 Free's 100,000 rows written/day. Requests ≈ 8–15 per full run, plus stray 404 traffic [unknown: measure in
    week 1 from the dashboard]; Workers Free allows 100,000/day. Over a limit: the platform answers 429, or D1 refuses until
    00:00 UTC → 503 → clients keep counts ≤ 7 days; the lead can lower `sample` in `tm.json`. The static game is never affected.
14. Rate limit and accepted limits: the key is the route ("t") per Cloudflare location, not the IP — Cloudflare's rate-limit page
    advises against IP keys because many users share one IP, especially on mobile networks. 300/60 s per location [estimate] is
    ≈ 30× the expected peak. A flood can stop counting in one location for minutes; counts wait on the devices. Accepted (written in
    the review §14): a retry after a lost response counts twice; anyone can post fake counts inside the schema (bounded by n ≤ 20,
    40 keys, the schema and the rate limit).
15. Owner steps (the owner does them himself, 2026-11-29; written as exact clicks in the report, which becomes the lead's
    step-by-step guide):
    a. Create D1 database `haybat-tm`, jurisdiction **EU**, free plan; leave read replication off.
    b. In the D1 console, paste and run `worker/migrations/0001_init.sql` once. Reason: the token Workers Builds creates by default
       has Account Settings read, Workers Scripts/KV/R2 edit, Workers Routes edit and User read only — no D1. Deploying a Worker
       with a D1 binding needs no D1 permission, but applying SQL does (Cloudflare Workers authorization page).
       Alternative, not recommended now: deploy command `npx wrangler@<v> d1 migrations apply DB --remote && npx wrangler@<v> deploy`
       plus D1 Edit on the build token (a wider token).
    c. Give the database id.
    d. Set the deploy command to `npx wrangler@<version> deploy`, a version ≥ 4.36.0 released at least two weeks earlier.
    e. After the deploy, run `SELECT count(*) FROM c;` in the console: 0 first, then rising.
    f. Approve the merge (= live).
16. Tests (no cloud): node:test on the validator (n = 21 → 400; 41 keys → 400; bad week; unknown key; extra field; wrong Origin),
    client cap and split (n = 57 → 20 + 20 + 17 over three sends), 400 → batch dropped, upsert and retention SQL on node:sqlite,
    lazy chunk 404 → silent, iPad UA + touch → `ios`, send on visibilitychange; the game loads when the Worker throws; local
    `npx wrangler dev` (local D1) only if the lead allows it.
17. Query set (SQL for the D1 console, run by the owner or the lead): one query per K for both sets by cohort week, last 2 and 4
    weeks, each K against its minimum and target (T47); n < 5 hidden; directional flag; frame-time distribution per chapter per
    tier (PF-11).

### D. Save-export code («رمز تصدير الحفظ», study §5.2)
18. Format: `HS1899-` + base64url(bytes): [ver = 1][type: 1 = story save v2 | 2 = world save v1 (reserved)][flags: bit0 =
    deflate-raw][payload][CRC-32 big-endian over all previous bytes]. Payload = save JSON minus `id`, `stats.started`, `settings`.
    Compression with `CompressionStream('deflate-raw')` when present (Safari/iOS 16.4+ [secondary: caniuse]); else raw (flag 0).
    Decode cap 16 KB. Size target: worst real save ≤ 1,500 characters (measure).
19. Import: strip whitespace, zero-width and bidi marks, quotes; prefix case-insensitive; distinct messages (not a code / damaged /
    newer version / unsupported); a summary before replacing («الفصل ٣ — ليلة سهيل»); keep the replaced save once under
    `hs1899.save.bak`; `finished` = OR, `unlocked` = max; then back to the title with «أكمل».
20. iPhone flow: Settings → «رمز الحفظ». The code is built (and compressed) **when the panel opens**, so «انسخ رمز حفظي» calls
    `clipboard.writeText` synchronously inside the tap (Safari may refuse a copy after async work in the tap [unverified]);
    fallback: a read-only selected textarea + share sheet. «أدخل رمزًا»: a textarea, paste by long-press; no clipboard read (no
    permission bubble). UI code lazy. The Higgsfield copy and the Cloudflare link have separate storage; the code moves progress
    between them.
21. Tests: round trip (fresh, mid-chapter, finished); 500 random one-character mutations all rejected by the CRC; noise accepted;
    wrong prefix/version/type rejected; a v1 legacy payload migrates through save.load; worst-save size; 1 MB input rejected fast;
    harness `accept_savecode` (export → clear storage → import → «أكمل» lands on the same chapter and beat; fits 844×390 and
    portrait); owner iPhone: copy → Notes → paste back. T45 (return after 8 and 31 days) later on a device.

## What "done" means (study §8 Phase 0 exit, with the boot line the lead reset on 2026-11-29)
- Story-entry boot ≤ 335,000 B gzip-9 and ≤ its base + 1,024 B; this phase's own boot cost ≤ 600 B; hard cap 350,000 B.
- Events arrive: T33 ≥ 95 % of completion events counted against a scripted run (local Worker + local D1); T48 frame time unchanged.
- Decisions recorded in STATE: privacy text, D1 location. (د1, د2, د3 and د6, and the owner's confirmation of د4 in the opt-out
  form and of د5, were recorded on 2026-11-29.)
- A new reading from the owner on the iPhone after the smoothness and P7 rounds.
- Privacy checklist (review §12) all ticked; export-code tests pass.

## Owner approvals (before the endpoint goes live)
0. د4: confirmed by the owner on 2026-11-29 — telemetry in its current form (Worker + D1 on Cloudflare, privacy notice) with an
   opt-out switch, and the world K set.
1. Privacy text AR + EN: still needs the owner's approval (opt-out chosen on 2026-11-29).
2. Responsible party: chosen — «هيبة الصحراء ١٨٩٩ — فريق التطوير» ("Haybat Al-Sahra 1899 — development team"). Contact channel: the
   game's email, which the owner creates and sends later; until then the notice keeps its placeholder and is not published.
3. D1 creation (EU, free), the one-time SQL paste, the database id: the owner does these Cloudflare steps himself with the lead's
   step-by-step guide (item 15).
4. Pinned deploy command, and go for the merge (= live): also by the owner with the guide.
5. Paid and optional: a legal opinion (review §13) — the owner said no lawyer (2026-11-29); Workers Paid 5 $/month only if free
   limits bind (study §7.3).
6. No Higgsfield credits in this phase.

## Rules
- LEAN applies. No new npm packages. Do not touch `docs/STUDY-*.md`, `docs/study/*`, `docs/GDD-1.1.ar.md`.
- Agents create no cloud resource and run no `wrangler login` or remote deploy. No commit or push: the lead commits; merging deploys.
- Restore build outputs after builds (`git checkout -- app/public/index.html app/public/game.js app/public/game.css`).
- Never write personal details or model identifiers. Never invent results. One heavy browser job at a time (4 CPUs).

## Regression set (fix stage, once, on the final code)
The P7 set (= P6-ANIMALS set: P6-MOTION set (= P6-SOUND list: build --dev --harness, api missing [], kernel, runAll ×2,
verify_checks, accept_move/combat/raid/opening/pacing/p1_camera/p1_flow/p1_anim/p1_ui/input/chunks, gate_fps, gate_budget full,
gate_hitch T26, check_ctxloss, check_perfpanel, check_story, check_audio, unit tests, production build) + check_anim + check_quad)
+ check_audio + check_sync). New: worker unit tests, savecode unit tests, accept_savecode, check_telemetry (headless: nothing before
the card, opt-out, whitelist, n cap, no send on test/dev/other host, visibilitychange send, boot delta). Known failures: gate_hitch
P8; accept_p1_camera P1-01 (STATE 11-29).

## Report
Boot before → after; payload sizes; requests and rows per scripted run; T33/T48 numbers; checklist ticks; export-code sizes;
files changed; every regression pass/fail; stray-404 test result; open items; the owner's steps as exact clicks.
