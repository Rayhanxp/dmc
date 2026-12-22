# Performance budget (standing rule)

Kosh must stay fast as the data grows. The goal is that key pages are **usable in about 2–3 s on a mid-range
Android phone over 4G**. "Key pages" are the Overview, Institutions, Payment submissions, Reports, and the
Institution Admin's Dashboard, Collect and Students pages.
This file turns that goal into numbers we can check. Every PR uses the checklist in `.github/pull_request_template.md`.

## 1. Budgets

| # | What | Budget | How it is checked |
|---|---|---|---|
| B1 | Rows per list request | Default **25** (50 where the artboard shows more), max **100**. Never an unbounded `select` on a growing table. | Code review; every loader on a growing table uses `.range()` / `limit`. |
| B2 | Totals and aggregates | Computed **in the database** (NUMERIC, views/functions), never by summing rows in JS. JS only adds a handful of already-aggregated values (≤ 1 row per institution). | Code review; `sumMoney` only runs over ≤ 1 row per institution or per month. |
| B3 | Indexes | Every column used to filter, sort or join on a growing table has an index that matches the query (multi-column order: equality columns first, then the sort column). | Migration review; `EXPLAIN` in the load test (B8) shows no sequential scan on a growing table. |
| B4 | Queries per page | ≤ **6** database round trips per page render, in at most **2 sequential waves** (auth, then data in parallel with `Promise.all`). No N+1: no query inside a loop over rows. | Code review of the page's loader. |
| B5 | Client JS per route | **First Load JS ≤ 170 kB** per route (the `next build` table); shared chunks ≤ **110 kB**. Heavy libraries (charts, Excel, PDF) are never in a shared or page bundle: server only, or `next/dynamic` lazy-loaded. | `npx next build` route table, pasted into the PR for the changed routes. |
| B6 | Server response | Page HTML (TTFB) **≤ 600 ms** p75 for a warm function in the same region as the database. | Vercel preview, browser DevTools → Network (document request), 3 loads. |
| B7 | Phone experience | Lighthouse (mobile, simulated slow 4G, 4× CPU): **LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1**. | Chrome DevTools → Lighthouse on the logged-in Vercel preview (pages need a session, so the CLI cannot log in). |
| B8 | Database at scale | With synthetic data of **10,000 students and 100,000 payments** (5 institutions), every list/aggregate query used by a key page runs in **≤ 50 ms**, and Reports in ≤ 300 ms. | Load test on a **separate** database (section 3). |

"Growing tables" means `students`, `fee_obligations`, `payments`, `payment_allocations`, `other_incomes`, `expenses`,
`remittance_submissions` and `audit_logs`. `institutions` and `institution_admins` stay small, so reading them
whole is fine.

## 2. Status (updated in 4c)

- **Region mismatch (fixed in 4b).** Supabase is in `ap-southeast-1` (Singapore), but Vercel ran the functions
  in `iad1` (Washington, USA). Every database or Auth call crossed the Pacific (~200 ms each way), and the
  middleware's `getUser()` alone costs one such call per navigation. `vercel.json` now pins the functions to
  `sin1` (Singapore).
- **B5 — ✅ fixed in 4c.** `/reports` and `/statements` use CSS bars (no chart library), and the Institution Admin
  dashboard loads `recharts` through `next/dynamic` (own chunk, after the page is interactive). First Load JS:
  `/dashboard` 252 → 121 kB, `/reports` and `/statements` 248 → 120 kB; the largest route is now 131 kB.
- **B1:** Payments fixed in **4b**; Reports (50 rows, totals in SQL — migration 017) and Audit log (50 rows, each
  filter on an index) fixed in **4c**. The Institution Admin Students/Collect pages follow in **Phase 5**.
- **B3 (4c):** migration 017 adds the date indexes the reports and the 014 period totals were missing
  (`payments.paid_at`, `other_incomes`/`expenses` by date and institution+date, `audit_logs` by action and actor).
- Existing indexes (migrations 001–011) cover institution + status/date. Class-wise student filters and new sort
  orders get their indexes when those screens are built (Phase 5).

## 3. Load testing: never on the real project

Dummy data **never** goes into the real Supabase project (`dmc`). Load tests use one of these:

1. **PGlite** (already used by `npm run test:db`): an in-memory Postgres in Node, with all migrations applied.
   A `supabase/tests/perf/` script generates the synthetic data (10k students, 100k payments, matching
   obligations and allocations), then runs every key query with `EXPLAIN ANALYZE` and checks B3/B8.
   It is fully local: nothing leaves the machine. **Built in Phase 5**, together with the Students screens.
2. **Local Supabase** (`npx supabase start`, Docker on your machine) for end-to-end page timing with the real
   API and Auth. Same seed generator.
3. **Scratch Supabase project** (a second free project, never the `dmc` one). This is only if you want to test
   over the internet.

Every seed script must refuse to run unless the URL is `localhost`/`127.0.0.1` or the project ref is listed in
`PERF_SCRATCH_REF`, and it must also refuse when that ref equals the production ref.

### Latest result (PR 5.3a, `npm run test:perf`)
10,000 students / 130,000 obligations / 100,000 payments in 5 institutions; measured as the Institution Admin of the
largest (6,000 students), RLS on. Local Postgres 16 (median of 5 calls; PGlite gives the same picture):

| Query | Budget | Median |
|---|---|---|
| Students list page 1 / page 51 / all statuses | 50 ms | 17 / 23 / 14 ms |
| Students list, class + section | 50 ms | 10 ms |
| Search: name / code / phone / no match | 50 ms | 14 / 9 / 7 / 5 ms |
| Students list, **with dues only** | 300 ms (AGG) | 101 ms |
| Students overview: counts, class cards, total due | 300 ms (AGG) | 96 ms |
| Student profile (details, fees, dues, totals, what is due) | 50 ms | 5 ms |
| Profile payments page (+ total, what each paid for; 022c) | 50 ms | 2 ms |
| Past months: preview | 50 ms | 1 ms |
| Charge a class: preview / confirm 500 / confirm again | 50 / 300 / 50 ms | 1 / 36 / 2 ms |
| Settings: class summary (whole institution) | 300 ms | 93 ms |
| **Collect: search** (active students who owe, 20 a page) / with a name | 300 ms (AGG) | 102 / 13 ms |
| **Collect: one student's options** (023 `collect_options`) | 50 ms | 3 ms |
| **Record payment** (lock, allocate oldest first, receipt no., audit) / **void** | 50 ms | 5 / 27 ms |
| **Receipt data** / **statement** (one student) | 50 ms | 2 / 3 ms |
| **Students CSV export**, all 6,000 (60 pages of 100, as the route streams it) | 5 s | 2.0 s |

Found and fixed by the 5.3a run: `collect_options` and `student_statement` first joined the grouped view
`v_obligation_balances`, which made Postgres sum the whole institution before filtering the student (165 ms). Written
per obligation (like `student_profile`) they take 3 ms. Earlier, the 5.2 run found RLS helpers running once per row
(020c, Students list 1.9 s → 14 ms).

### 5.3b additions (`/dues`, bulk work; same data, local Postgres 16, median of 5)

| Query | Budget | Median |
|---|---|---|
| **/dues** page 1 (any status, largest first) / page 2 / oldest month first | 300 ms (AGG) | 124 / 124 / 124 ms |
| /dues, one class / one month / graduated only | 300 ms (AGG) | 140 / 101 / 145 ms |
| Collect: search, **any status** (owing, 20) | 300 ms (AGG) | 171 ms |
| **Dues CSV**, all 6,000 owing (`dues_export`, one call) | 5 s | 0.27 s |
| **Bulk previous balance**: preview 500 rows / confirm 500 rows | 50 ms / 2 s | 23 / 172 ms |

/dues runs 3 queries (+ the layout's), all totals in SQL (window functions in the same query as the page). The class-wide
waiver measured here in 5.3b (preview 58 ms / confirm 132 ms on 500 students) was removed in 5.3b-fix (migration 025).

Found and fixed by the 5.3b run: `dues_list` was first a plain SQL function. Its generic plan guessed one student and
chose a nested loop (18 M rows thrown away; 0.6–1.6 s). Built as text and run with `EXECUTE … USING` (like
`student_list`) it is planned with the real values each call: ≈ 125 ms. The CSV first paged `dues_list` 100 rows at a
time, so every page recomputed the institution's balances: ≈ 40 s for 6,000 rows. `dues_export` returns every row in
one call (≤ 20,000, as one jsonb value, so the API row limit does not cut it): 0.27 s.

### 5.3c additions (Super Admin read-only institution view; same data, as the Super Admin)
| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| **Institution header** (`institution_view`, 026: profile, KPIs, 12 months) | 300 ms (AGG) | 266 ms | 167 ms |
| Classes tab (`student_overview`) | 300 ms (AGG) | 116 ms | 114 ms |
| Students tab, page 1 / dues only (`student_list`) | 50 / 300 ms | 27 / 85 ms | 16 / 145 ms |
| Payments tab, page 1 / page 200 / exact count / voided only | 50 ms | 0.9 / 18 / 11 / 1.2 ms | 0.7 / 9 / 6 / 0.6 ms |
| Read-only student profile (`student_profile`) | 50 ms | 1.7 ms | 3.0 ms |

Queries per page (B4): layout + `institution_view` + the chosen tab only, one parallel wave: Summary 2 (+ one auth
lookup per admin for the email, as before), Classes 2, Students 4, Payments 2; the read-only profile 3. The old
institution page ran ≈ 9 (`v_institution_stats` etc. for **every** institution).

Found by the 5.3c run: built from `v_institution_stats`, the header took ≈ 0.8 s on 6,000 students (the view builds
every student's balance twice). `institution_view` reads the same dues from `student_overview` (once, `materialized`:
an inlined CTE re-ran it for each of its five fields, ≈ 0.7–1.0 s) and the months from `report_monthly`. The
Institutions **list** still reads `v_institution_stats` for all institutions: within budget at today's size, to watch
(backlog, not changed here).

### 5.4 additions (income & expenses both sides, owner's net, remittance submit)
The seed now also has, per institution, 8,000 expenses (1 in 8 paid by head office, 1 in 40 voided), 2,000 other
incomes and 60 approved remittances.
| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| Income & expenses, page 1 / head office only / one category / other income / page 20 (`finance_entries`, 25 rows + count + recorder names) | 50 ms | 4.0 / 2.9 / 2.8 / 2.4 / 4.7 ms | 2.6 / 1.6 / 1.8 / 1.4 / 2.2 ms |
| Cards + month summary (`finance_summary`, IA or SA) | 300 ms (AGG) | 29 ms | 13–20 ms |
| Owner's net, all institutions (`owner_net_overview`) | 300 ms (AGG) | 5.9 ms | 4.0 ms |
| Record expense (lock, cap check, audit) / void payment | 50 ms | 30 / 23 ms | 24 / 15 ms |
| Finance CSV, one month (829 rows, pages of 100) | 5 s | 50 ms | 29 ms |
| Institution header (`institution_view`) | 300 ms (AGG) | 241 ms | 199 ms |

Queries per page (B4): Income & expenses = layout + 3 (summary, one page, categories) in one wave; payment to owner =
layout + 2; SA Expenses tab = layout + `institution_view` + 3; payment review +1 (`finance_summary`, parallel).
**SA Overview is over the 6-query rule:** it already ran layout + 7 (institution rows 4, previous-period collections,
pending, months); the owner's net adds 1 in the same parallel wave. One `overview_data` function is the fix (backlog).

Found by the 5.4 run (fixed in 027, which has not been applied anywhere yet): `_financials` (shape from 005) evaluated
the payments sum once per output column that used it (inlined CTE; 56 → 13 ms, `materialized`);
`v_institution_financials` the same (pulled-up subquery; 35 → 12 ms, `offset 0` fence); `institution_view` asked
`institution_period_totals` for every institution and filtered afterwards (new optional `p_inst`). Before these, void
payment took 53 ms on PGlite and `institution_view` 421 ms.

### 5.3d additions (existing students CSV import, 500 rows into the 6,000-student institution)
The file: 500 rows over 12 classes, 1 in 5 with a monthly fee override, 1 in 3 with a previous balance, 1 in 4
starting three months back (125 rows with past months). Budget from the brief: 500 rows < 2 s.
| Step | Budget | PGlite | Postgres 16 |
|---|---|---|---|
| Preview (`preview_student_import`, parse + validate + charges, median of 5) | 2 s | 93 ms | 66 ms |
| Confirm (`import_students`: 500 students, history, 500 monthly fee assignments, 875 month dues, 167 opening balances, 500 audit rows) | 2 s | 1,364 ms | 922 ms |
| Same file again: preview (all 500 already there) / confirm (0 created) | 2 s | 88 / 94 ms | 64 / 68 ms |

Queries per page (B4): `/students/import` = layout + 1 (classes); preview and confirm are one RPC each.

Found by the 5.3d run (fixed in 028 before it was applied anywhere): the first `import_students` went row by row
(per-row duplicate-code check without an index on `lower(student_code)` = a scan of 6,000 students per row, plus
`_generate` and `_audit` per row) and took 2,055 ms on Postgres. It is now set-based (one insert per table, one
duplicate check, dues inserted with the same rule as `_generate`, then checked against the preview's total).

### 5.5 additions (Institution Admin dashboard, Super Admin overview; same data)
One SQL function per page. Budget from the 5.5 brief: 300 ms at 6,000 students. Median of 5 (client round trip).
| Query | Budget | PGlite (2 runs) | Postgres 16 |
|---|---|---|---|
| IA dashboard (`dashboard_data()`: KPIs, dues by class, top 5, recent payments / expenses / remittances, Available) | 300 ms | 180 / 249 ms | 240 ms |
| SA: dashboard of one institution (`dashboard_data(id)`) | 300 ms | 176 / 234 ms | 225 ms |
| SA overview table (`institution_rows`, 10,000 students in 5 institutions) | 300 ms | 167 / 238 ms | 148 ms |
| SA overview, whole page (`overview_data`: table + previous period + pending + 12 months + owner's net) | 300 ms | 232 / **315 ms** | 191 ms |
| Old `v_institution_stats` (for comparison; no longer used by any page) | — | 1,271 ms | 1,509 ms |

- PGlite (WASM) is noisy here: between the two runs `institution_view` (untouched since 026) also moved 364 → 220 ms.
  `overview_data` went over once in PGlite (315 ms); on Postgres it is 191 ms. Of that, `institution_rows` ≈ 122 ms
  and the 12-month sums ≈ 32 ms (one year of payments). Reported, not hidden; to watch with real data.
- Found: `v_institution_stats` joined every obligation and did `count(distinct)` over ≈ 130,000 rows (≈ 1.5 s). The
  new `institution_rows` aggregates per student first (as `student_overview` does). Values are identical (DB test).
- Queries per page (B4): `/dashboard` = layout + 1; `/overview` = layout + 1 (was layout + 8, backlog 20);
  `/institutions` = layout + 1.

### Media additions (photos, logos, profile pictures; migration 030)
- **No full images in lists.** Students list and /collect use the 96 px thumbnail (`photo_thumb_path` comes in the
  same `student_list` row: no extra query), `loading="lazy"`, `width`/`height` set (no layout shift). The 512 px
  photo is loaded only on the profile header.
- **Signing is batched:** one `createSignedUrls` call per page for every picture on it (`src/lib/media/sign.ts`),
  skipped when nothing on the page has a picture. The layout's logo + avatar call is React-cached, so Settings
  reuses it. Counts: student profile layout + 5; students list layout + 4 (+1 sign); collect ≤ layout + 4;
  SA institution page (students tab) layout + 5, logo and thumbnails signed together.
- **Sizes (measured, Chromium):** a detailed 1.7 MB phone-size photo → 48 KB main; plain photos 3–20 KB; thumbnail
  1–5 KB; logo PNG for PDFs ≤ ~18 KB. The receipt PDF grows by ~1.4 KB with a logo.
- **No browser cache across signings:** signed URLs change every 15 minutes, so a full page load downloads the
  thumbnails again (a list page of 50: up to ~250 KB). Client-side navigations keep the layout (logo/avatar).

### 6b additions (Super Admin: students, financial summary, income & expenses, admin management; migration 031)
Same seed (10,000 students in 5 institutions, 8,000 expenses + 2,000 other incomes per institution), as the Super
Admin, all institutions unless noted. Every 031 function is plpgsql, so these are call timings (median of 5).
| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| Students, page 1 / one institution / search name / search phone (`sa_student_list`, 50 rows + count) | 50 ms | 22 / 18 / 12 / 12 ms | 16 / 13 / 8 / 9 ms |
| Students, page 100 (offset 4,950, all institutions) | 50 ms | **52 ms** | 47 ms |
| Students, with dues only | 300 ms (AGG) | 144 ms | 173 ms |
| Students overview (`sa_student_overview`: counts, total dues, owing) | 300 ms (AGG) | 168 ms | 141 ms |
| Financial summary, one month / one year with 12 months (`financial_summary`) | 300 ms (AGG) | 182 / **386 ms** | 169 / 283 ms |
| Income & expenses, page 1 / page 20 / salary + head office / one institution (`sa_finance_entries`) | 50 ms | 4.6 / 5.5 / 2.0 / 1.9 ms | 3.4 / 4.3 / 1.8 / 1.7 ms |
| Income & expenses cards (`sa_finance_totals`, all / salary) | 300 ms (AGG) | 1.8 / 1.7 ms | 1.5 / 1.5 ms |
| Admin list / search (`admin_list`) | 50 ms | 0.9 / 0.3 ms | 0.8 / 0.2 ms |
| Students CSV, all 10,500 (pages of 100) | 30 s | 5.8 s | 4.7 s |
| Income & expenses CSV, one month, 4,145 rows (pages of 100) | 10 s | 0.32 s | 0.25 s |

- **Two over budget on PGlite only (reported, not hidden):** the one-year financial summary (386 ms) and students
  page 100 (52 ms). On Postgres 16 both are within budget but close (283 / 47 ms). PGlite (WASM) has been noisy
  before (5.5). Breakdown of the one-year summary on Postgres: student dues ≈ 150 ms (the same computed balance as the
  Students overview), period totals ≈ 50 ms, 12 months ≈ 50 ms. The deep page pays for the window count and the sort
  of all 10,000 rows before the offset; page 1 is 16 ms. To watch with real data; the stored-balance trigger below
  (250 ms on "with dues only" / the overview) still applies and is not reached (141–173 ms).
- No sequential scan that discards most rows on any 6b query. New indexes: `students (status)`,
  `finance_categories (code)`.
- **Queries per page (B4):** `/students-all` = layout + 3 (list, overview, institutions) + 1 when an institution is
  chosen (its classes) + 1 sign call when a row has a photo; `/financial-overview` = layout + 1;
  `/income-expenses` = layout + 3 (entries, totals, institutions) + 1 when an institution is chosen (its categories);
  `/admins` = layout + 2 (`admin_list`, institutions) + 1 sign call for profile pictures. All in one parallel wave.

### 6c additions (Institution Admin: Fee management `/fees`; migration 032)
Same seed, as the Institution Admin of the biggest institution (6,000 students), RLS on. Before timing, 60,000 other
audit rows and 3,000 `class_fee_charge` rows (far more than a college makes in years) are added to that institution's
audit log, so the history query is tested against a busy log. Median of 5 calls.
| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| `fee_overview()` (KPIs, class matrix, per-category students, sections) | 300 ms (AGG) | 46 ms | 33 ms |
| `class_charge_history(25, 0)` — recent charges, page 1 | 50 ms | 6.6 ms | 5.5 ms |
| `class_charge_history(25, 975)` — page 40 | 50 ms | 6.5 ms | 6.5 ms |

- No sequential scan on any 6c query (history explained on its body: it uses the existing audit_logs indexes from
  008/017). **No new index.**
- The run still shows the 6b one-year financial summary over budget on PGlite only (420 ms this run; Postgres 16
  within budget) — unchanged by 6c, already reported in 6b.
- **Queries per page (B4):** `/fees` = layout + 3 (fee categories, open classes with default fees, `fee_overview`) +
  1 for the tab (`school_templates` on "Fee categories", `class_charge_history` on "One-time charge") = layout + ≤ 4,
  one parallel wave. `/account/settings` drops one query (the fee-category usage moved to `/fees`): layout + 4.
- First Load JS: `/fees` 138 kB (was a redirect, 102 kB), `/account/settings` 137 kB (136 kB); shared 103 kB (102 kB).

### 6d additions (own name, CMS logo, institution info; migration 033)
Same seed (10,000 students, 100,000 payments, 63,000 audit rows after the 6c step). Reads as an Institution Admin,
writes as the Super Admin; RLS on. Median of 5 calls; each timed write changes a value, so none is refused as
`no_change`.
| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| `select logo_path from platform_settings` (CMS logo path, one row) | 5 ms | 0.1 ms | 0.1 ms |
| `update_institution_info(...)` (row lock, diff, update, one audit row) | 50 ms | 0.5 ms | 0.5 ms |
| `set_my_name(...)` (own profile, one audit row) | 50 ms | 0.3 ms | 0.5 ms |

- **+0 queries per page for the CMS logo:** the path is read with `unstable_cache` (tag `platform-logo`, revalidated
  when the logo changes, at most 1 h old otherwise) and signed in the shell's existing single Storage call. The cache
  is shared across requests, so it cannot use the user's cookies: it reads with the server-only service-role client
  (the path is not secret; the file itself is still signed per request for the signed-in user, 15 min).
- `/account/settings` (Institution Admin): the institution info card reuses the layout's cached institution row
  (5 more columns in the same select), so still layout + 4. SA `/settings` and `/institutions/[id]`: unchanged query
  counts (the edit drawer reads nothing; it saves through one RPC).
- No new index: `platform_settings` has one row; `update_institution_info` and `set_my_name` touch one row by
  primary key; the eiin / board-code unique indexes (011) already exist.
- Not caused by 6d, reported honestly: on PGlite (WASM) two 6b queries were again at their limit in this run —
  SA students page 100 (50.6 ms / 50 ms) and the one-year financial summary (407 ms / 300 ms), as in the 6b and 6c
  reports. A clean local Postgres 16 run was 89/89 within budget (45.7 ms and 263 ms). A Postgres run made while
  the PGlite run was using the same CPU showed 68 ms and 303 ms; not counted.

### 6e additions (student ID, old number, father/mother/phone, no section/roll; migration 035)
Same seed (10,000 students in 5 institutions, 100,000 payments), now with an 8-digit `student_no` on every student,
`father_name` on all and `student_phone` on every third. Reads as an Institution Admin, RLS on, median of 5 calls.
PGlite = in-memory WASM; Postgres 16 = a clean local throwaway database (nothing else running).

| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| Students list, page 1 (active) | 50 ms | 21.6 ms | 19.3 ms |
| Students list, one class (replaces "class + section") | 50 ms | 15.5 ms | 13.8 ms |
| Search: old number `2026-0251` | 50 ms | 13.6 ms | 11.2 ms |
| Search: student ID `01-26-2778` (new trigram index on `student_no`) | 50 ms | 11.4 ms | 9.0 ms |
| Search: student phone `733720` (new trigram index on `student_phone`) | 50 ms | 10.5 ms | 8.4 ms |
| Bulk previous balance: preview, 500 rows (`_opening_rows`) | 50 ms | 33.2 ms | 21.4 ms |
| Bulk previous balance: confirm, 500 rows | 2000 ms | 200 ms | 140 ms |
| Import: preview, 500 rows | 2000 ms | 606 ms | 418 ms |
| Import: confirm, 500 students (500 IDs assigned in file order) | 2000 ms | 1390 ms | 1274 ms |

- **Regression found and fixed before the PR:** the first version of `_opening_rows` chose the lookup column with a
  `CASE` inside `WHERE` (8 digits → `student_no`, else old number). The planner could not use either index:
  preview took **267 ms** (budget 50 ms; 23 ms before 6e). It is now two `UNION ALL` branches, each with a plain
  indexed equality, at **33 ms** PGlite / 21 ms Postgres.
- **Fewer queries:** `/dues` 4 → 3 and `/dues/opening` 3 → 2 (the `student_sections` call is gone with sections).
- **ID assignment:** one row-locked upsert on `student_no_counters` per new student, inside the same transaction; the
  concurrency test C21 (30 single admissions racing a 40-row import, one institution/year) gave 70 distinct,
  gap-free serials in file order, no deadlock, on real Postgres 16 (all 68 concurrency checks pass).
- **First Load JS** (all ≤ 170 kB): /students 144 kB, /students/[id] 144, /students/import 134, /collect 147,
  /dues 144, /dues/opening 132, /institutions/[id] 151; shared 103 kB.
- Result: Postgres 16 **91/91** within budget. PGlite 90/91: the only item over is the pre-existing 6b one-year
  financial summary (381 ms / 300 ms; 285 ms on Postgres), as reported in the 6b, 6c and 6d sections; not caused by 6e.

### 6f additions (owner's monthly settlement, month tag; migration 036)
Same seed, plus an approval row for each of the 300 approved remittances. Medians of 5 calls, RLS on.

| Query | Budget | PGlite median | Postgres 16 median |
|---|---|---|---|
| `settlement_statement`, one institution, 12 months (SA) | 300 ms | 164 ms | 128 ms |
| `settlement_statement`, same, as the Institution Admin | 300 ms | 199 ms | 134 ms |
| `settlement_statement`, 24 months (submit form's month room) | 300 ms | 197 ms | 132 ms |
| `settlement_month`, all 5 institutions, one month | 300 ms | **314 ms** | 189 ms |
| `remittance_history`, one institution, page 1 | 50 ms | 1.7 ms | 1.4 ms |
| `remittance_history`, all institutions, one tagged month | 50 ms | 1.5 ms | 1.4 ms |
| `remittance_review_info` incl. `tag_month` | 300 ms | 187 ms | 131 ms |

- **Over on PGlite:** `settlement_month` 314 ms / 300 ms (WASM, single thread). On Postgres 16 it is 189 ms. It reads
  every institution's whole history once (payments, incomes, expenses, approvals); on real Supabase it should sit near
  the Postgres figure. If a slow page shows up there, the next step is a monthly summary table (not done now).
- **Queries per page:** `/settlements` layout + 1; `/settlement` (IA) layout + 2; SA institution tab "settlement"
  layout + header + 2; `/submissions` 3 → 4 (month room); `/payments` unchanged (the month figure rides on
  `remittance_review_info`).
- **First Load JS** (all ≤ 170 kB): /settlement 122 kB, /settlements 121, /submissions 131, /payments 132,
  /institutions/[id] 151; shared 103 kB.
- Result: Postgres 16 **98/98** within budget. PGlite 95/98: the pre-existing 6b items (one-year financial summary
  370 ms, students page 100 at 52 ms) and `settlement_month` above.

### 6g additions (admin login by ID; migration 037)
Postgres 16 (local throwaway), `login_attempts` filled with 100,000 rows (half ID keys, half IP keys, spread over 23 h).

| Query | Budget | Postgres 16 |
|---|---|---|
| `login_prepare` (throttle check + ID → Auth email), first call / warm | 10 ms | 4.7 ms / 0.7 ms |
| `login_prepare`, email path | 10 ms | 0.5 ms |
| `login_record` failure / success (incl. the 24 h cleanup) | 5 ms | 1.1 ms / 0.4 ms |
| `admin_list`, search by ID `a042`, page 1 (cold / warm) | 50 ms | 5.6 ms / 1.4 ms |

- **Queries:** the login action makes 2 DB calls (`login_prepare`, `login_record`) + Supabase Auth + the profile
  lookup that was there before. Admin management unchanged (`admin_list` carries `login_id`). Settings, user menu and
  set/reset-password read `login_id` in the same profile query as before (no new query).
- **First Load JS** (all ≤ 170 kB): /login 129 kB (+1), /admins 132 (+1), /settings 135 (+1), /account/settings 138
  (+1), /account/security 131 (+1), /set-password and /reset-password 129 (+1), /institutions/[id] 151; shared 103 kB.
- The real sign-in test (local Supabase, `npm run test:auth-login`): 25/25.
- The real logout test (local Supabase, `npm run test:auth-logout`): 19/19 with the fix; 10 of them fail on the code before it.

### Decision (developer, after PR #20): no stored per-student balance for now
Dues stay **computed from obligations** (one source of truth: due − confirmed payments − waivers). No `students.balance`
column, no summary table: a stored copy can drift (void, waiver, concurrency) and the numbers above are within budget.

**Trigger to revisit:** if "with dues only" (Students list, also the Collect search) or the Students overview goes over
**250 ms** at the real size of any institution (production timing, or this test re-run with that institution's real
counts), propose then — not before — a **read-only, refreshed per-student summary** (written only inside the same
SECURITY DEFINER functions that move money, plus a check that compares it with the computed balance). Not built now.
The 250 ms line leaves room under the 300 ms aggregate budget; at 6,000 students these are 96–102 ms.

## 4. Who checks what, when

| Phase | Performance work |
|---|---|
| 4b | This document, the PR template check, the `sin1` region, a paginated Payment submissions page (B1, B4), and bundle sizes in the PR. |
| 4c | Reports off `recharts` (B5); Reports, Audit log and export queries paginated or aggregated in SQL (B1, B2); first Lighthouse run on the phone pass (B7). |
| Profiles/classes plan | Index and pagination strategy for students and classes, part of the plan (B1, B3). |
| 5 | PGlite load test with 10k/100k (B8); Students, Collect, Statements and Dashboard within budget (B1–B5). |
| 8 | Full re-check of B1–B8 on every page; slow-query review. |
| 9 | Lighthouse on production (B7); decide on plans (section 5). |

## 5. Limits that come from the free plans

These are as of this writing; the plans change, so check the pricing pages before you decide.

**Supabase Free**
- **Pausing:** a project with no activity for about a week is *paused* and must be restored by hand in the
  dashboard. It does **not** wake up on the next request, and until then the app is down. With daily use this
  should not happen, but holidays can trigger it. The database does *not* sleep between normal requests.
- **Small shared compute** (about 0.5 GB RAM, shared CPU): enough for 5 institutions. Heavy reports over many
  years of data will be slower than on paid compute.
- **500 MB database**: years of data for 5 institutions. The audit log grows fastest, so watch the usage page.
- **Backups:** Free has no downloadable daily backups and no point-in-time recovery. For financial data this is
  the strongest reason to upgrade before real money is recorded. It is about safety, not speed.

- **Storage 1 GB, egress 5 GB/month (+5 GB cached):** photos are ~50 KB + ~5 KB per student at most, so 6,000
  students ≈ 330 MB (worst case). Egress grows with views: a profile ≈ 50 KB, a list page ≈ 250 KB. See
  `docs/plans/phase-5-media.md` §5 for the numbers and `npm run media:cleanup` (dry run) for the real usage.

**Vercel Hobby**
- **Non-commercial use only** (Vercel's terms). A SaaS that institutions use for their business is likely to
  need Pro. This is a terms issue, not speed.
- **Cold starts:** after a few idle minutes the first request starts a new function instance and pays an extra
  ~0.5–2 s. Paid plans reduce this only partly; steady traffic matters more than the plan.
- **Function time limits** are lower on Hobby. This matters only for very large Excel/PDF exports.
- The **region** (`sin1`) can be chosen on Hobby, so that fix is free.

**Not plan limits (we fix these ourselves):** region mismatch, unpaginated queries, totals summed in JS, large
client bundles, missing indexes.

### 6a (polish)
No new queries. The Overview no longer reads `owner_net` from `overview_data` (the SQL still returns it; no migration). First Load JS: Reports 121 → 127 kB (shared period control), other changed routes ±0.
