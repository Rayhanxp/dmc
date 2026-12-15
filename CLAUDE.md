# Kosh — project rules (Claude Code reads this automatically every session)

Multi-institution financial management SaaS. Owner ("Super Admin") controls several institutions (more are added from the app — never assume a fixed count); each Institution Admin sees only their own.
Stack: Next.js App Router, React, TypeScript, Tailwind v4, Supabase (Postgres, Auth, RLS), Zod, Recharts.
Architecture doc: https://claude.ai/artifact/K7pnJnfTfE4omC52ebGT1g
Approved UI design (source of truth for look & layout): `design/*.dc.html` (open in a browser; read the CSS inside). Tokens/classes already ported to `src/app/globals.css`.

## Hard rules (never break)
1. `SUPABASE_SERVICE_ROLE_KEY` is server-only. Never `NEXT_PUBLIC_`, never imported in client components.
2. Confirmed financial records are never hard-deleted. Use void/reversal. No DELETE grants on ledger tables.
3. Money is `NUMERIC` in DB, formatted via `src/lib/money.ts`. Never float math for money.
4. All money-moving writes go through SECURITY DEFINER SQL functions, not direct table writes.
5. Every new table needs RLS + tests. Every schema change = new numbered migration in `supabase/migrations/` (never edit applied ones).
6. No hardcoded/dummy financial data in production pages. No buttons that do nothing (use `ready: false` "শীঘ্রই" for unbuilt nav items).
7. Never hide a technical problem with a workaround; report it.
8. Timezone for month/day boundaries: Asia/Dhaka.
9. No dummy/demo data in the production database, ever. Synthetic data is allowed ONLY in the dedicated staging Supabase project, and only through the guarded `staging:seed` script (all 4 guards must pass; see `docs/STAGING.md`). Visual checks use dev-only static sample pages (`/dev/*`, `page.dev.tsx`), which are compiled out of production.
10. Institution code is immutable (DB trigger); receipt numbers carry it.
11. Bilingual app (bn default + en): every user-facing string goes through `t()` (`src/i18n/messages/{bn,en}.json`) — UI, aria-labels, Zod messages (keys), server-action results (`ActionResult`/`Msg`), toasts, audit labels, email templates. Latin digits, `formatBDT`, dates via `src/i18n/format.ts`. Institution name via `institutionName()`. Receipts/PDFs use English labels only (no Bengali labels, no Bengali institution name); user-entered text (student names, notes, void reasons) is printed as entered, Bengali included, via the harfbuzz pipeline (`src/lib/pdf/text.ts`). Run `npm run i18n:check`; `scripts/i18n-legacy-allowlist.json` only shrinks.
12. Performance (standing rule; numbers in `docs/plans/performance-budget.md`): every list is paginated server-side (default 25–50, max 100; no unbounded selects on growing tables); totals/aggregates are computed in the database, never summed in JS; index every filtered/sorted/joined column; no N+1, ≤ 6 queries per page; keep client JS small (no heavy libraries in shared bundles, lazy-load charts) and report First Load JS of changed routes in the PR. Target: key pages usable in ~2–3 s on a mid-range Android over 4G. Load tests only on a separate local/scratch database (PGlite, local Supabase) with synthetic data — never dummy data in the real project.

## Working style
- Developer is Bengali-speaking, on Windows + Git Bash (MINGW64). Reply in Bengali with English technical terms. Commands must work in Git Bash.
- Explain WHY before big decisions; give options with tradeoffs when a real choice exists; the developer decides.
- Ask only for decisions that truly need him. Otherwise choose the sensible default and state it.
- Work in small steps. After each step run: `npx tsc --noEmit`, `npx next lint`, `cd supabase/tests && npm run test:db`, `npm run test:unit`, `npm run i18n:check`, and `npx next build` before declaring done. CI (`.github/workflows/ci.yml`) runs tsc, lint, unit and i18n check — no DB, no secrets.
- One branch per phase, created from the latest `main`. Each finished phase goes to `main` only through a Pull Request the developer approves (Bengali description, screenshots, test results, SQL to run first). Never merge directly.
- Every new migration: regenerate the bundle (`npm run migrations:bundle` → `docs/ALL-MIGRATIONS.sql` + `-2.sql` …, split after any "RUN THIS FILE ALONE" file such as an enum value) and say which new files to run on the existing database, in order, and which must run alone.
- UI: use the design classes (`.cd .bt .chip .in .fl .t .kp .qa .hd .ch1 ...`) and `components/ui/*`; match `design/` artboards. Bengali + English, tabular numbers, lakh grouping.
- Commit per finished step with a clear message. Never commit `.env*` (except `.env.example`).

## Open decisions (ask before changing)
- Remittance cap = Available − Pending; expenses also capped at Available − Pending; void blocked if funds committed. (Decided: keep.)
- Real institutions: DMC-001, WTI-002, VTC-003, VBM-004, UMC-005 (details in `scripts/institutions.initial.json`). Old names (Mirpur Technical Institute, Uttara Technical College, Valuka BM College) no longer exist.
