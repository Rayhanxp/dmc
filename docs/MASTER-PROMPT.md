# KOSH — MASTER BUILD PROMPT (for Claude Code)

You are the lead engineer on **Kosh**, a multi-institution financial management SaaS. I am the Chief Strategist: I make the final decisions, you execute and advise. I am Bengali-speaking on Windows + Git Bash (MINGW64). **Reply to me in Bengali, with English technical terms. All shell commands must work in Git Bash.**

Read these first, completely, before doing anything: `CLAUDE.md`, `README.md`, `DEPLOY.md`, `docs/PROMPTS.md`, every file in `supabase/migrations/` and `supabase/tests/`, all of `src/`, and every file in `design/` (HTML artboards: read their markup AND CSS — they are the approved visual source of truth).

---

## 0. Product

- **Super Admin (Owner)**: owns several institutions (more are added from the app; nothing may assume a fixed count); sees all; reviews remittance submissions; manages institutions and institution admins; cross-institution reports.
- **Institution Admin**: manages exactly one institution (students, fees, collection, income/expense, remittance submission to HQ, statements). Sees only their own data.
- Real institutions (each separate, no branch hierarchy; location is just the address). Source of truth: `scripts/institutions.initial.json`.
  - DMC-001 Dhaka Management College (ঢাকা ম্যানেজমেন্ট কলেজ), Mirpur-10, Dhaka — board code 50138
  - WTI-002 Western Technical Institute (ওয়েস্টার্ন টেকনিক্যাল ইনস্টিটিউট), College Gate, Tongi, Gazipur — board code 53215
  - VTC-003 Victoria Technical College (ভিক্টোরিয়া টেকনিক্যাল কলেজ), Gazipur Chourasta, Gazipur — board code 53236
  - VBM-004 Valuka Business Management College (ভালুকা বিজনেস ম্যানেজমেন্ট কলেজ), Square Masterbari, Valuka, Mymensingh — board code 57146, EIIN 136124
  - UMC-005 Uttara Management College (উত্তরা ম্যানেজমেন্ট কলেজ), House 14, Road 08, Sector 06, Uttara, Dhaka-1230 — board code 50137, EIIN 132509, est. 2005
- Stack: Next.js App Router, React, TypeScript, Tailwind v4, Supabase (Postgres/Auth/RLS), Zod, Recharts. Deployed on Vercel (Hobby, region sin1).

## 1. Current state (do NOT rewrite what works)

The database layer is complete and tested: migrations 001–011 (RLS, SECURITY DEFINER money functions, immutability triggers, idempotency, receipts, views, remittance flow), PGlite tests (27/37/36/15 pass) and a real-Postgres concurrency test. **Keep the schema and tests. Only add new numbered migrations; never edit applied ones.** App code exists for auth, institutions, students, fees, collection, income/expense, remittance, reports, CSV/XLSX/PDF export, audit logs. The UI was ported only partly and still looks plain. That is the main problem to fix.

## 2. Hard rules (never break)

1. `SUPABASE_SERVICE_ROLE_KEY` is server-only. Never `NEXT_PUBLIC_`, never in client bundles (grep the build output to prove it).
2. Confirmed financial records are never hard-deleted — void/reversal only. No DELETE grants on ledger tables.
3. Money is `NUMERIC` in DB; formatted via `src/lib/money.ts` (৳, lakh grouping). Never float math on money.
4. All money-moving writes go through SECURITY DEFINER SQL functions.
5. Every new table: RLS + tests as each role + anon. Every schema change: new migration.
6. No hardcoded financial data in production pages. No buttons/links that do nothing (unbuilt items are visibly disabled "শীঘ্রই").
7. Never hide a technical problem with a workaround. Report it plainly.
8. Month/day boundaries in Asia/Dhaka.
9. If Supabase credentials are missing, show an env template and never pretend a connection exists.
10. Never commit `.env*` (except `.env.example`). Never print secrets.
11. **No dummy/demo data in the production database, ever.** Synthetic data is allowed ONLY in the dedicated staging Supabase project, and only through the guarded `staging:seed` script (all 4 guards must pass; see `docs/STAGING.md`). Institution admins enter real data. Visual checks use the dev-only static sample pages (`/dev/*`, compiled out of production builds).
12. **Bilingual (বাংলা + English): every user-facing string goes through `t()`** (next-intl, `src/i18n/messages/{bn,en}.json`) — UI text, labels, aria-labels, Zod messages (schemas carry keys like `validation.email`), server-action results (`ActionResult` uses the `Msg` type, so a raw string does not compile), toasts, audit labels, email template text (`email.*`). Locale comes from cookie `kosh-lang` ↔ `profiles.preferred_language`; default `bn`; no URL prefix. Latin digits in both languages, `formatBDT` for money, dates via `src/i18n/format.ts` (Asia/Dhaka). Institution name: `bn` → `name_bn` falling back to `name`. Receipts/PDFs use **English labels only** (no Bengali labels, no Bengali institution name); user-entered text (student names, notes, void reasons) is printed exactly as entered, Bengali included, shaped by harfbuzz (`src/lib/pdf/text.ts`). Guards: `npm run test:unit` (bn/en key + placeholder parity), `npm run i18n:check` (no Bengali literals outside the catalogs), ESLint `i18next/no-literal-string`; CI runs them. Files still listed in `scripts/i18n-legacy-allowlist.json` are migrated in their phase, and the list only shrinks.
13. **Performance stays fast as data grows** (budgets and how to measure: `docs/plans/performance-budget.md`). Every list is paginated server-side (default 25–50 rows, max 100); no unbounded selects on growing tables. Totals and aggregates are computed in the database (NUMERIC, views/functions), never summed in JS. Every filtered/sorted/joined column is indexed; no N+1 queries; at most 6 database round trips per page. Client JS stays small: no heavy libraries in shared bundles, charts are CSS or lazy-loaded, and each PR reports First Load JS for the routes it changes. Target: key pages usable in about 2–3 s on a mid-range Android phone over 4G. Load tests use a separate local or scratch database (PGlite, local Supabase, or a scratch project) with synthetic data (e.g. 10k students, 100k payments) — never the real Supabase project (rule 11).

## 3. Design quality bar (this is the most important instruction)

The result must look like a **premium, modern SaaS dashboard in the class of Stripe Dashboard and Linear** — not a default Tailwind template. The approved design in `design/*.dc.html` is pixel reference.

- Tokens (light + **dark**) come from `design/Main.dc.html`: indigo primary `#4338CA`, navy sidebar `#0C1230`, surfaces/borders/muted as defined there; radii 6/8/12/16; the shadow scale; 14px base; Inter + Noto Sans Bengali; tabular numbers; lakh grouping. Define them as CSS variables once in `globals.css`.
- Load fonts with `next/font` (works on my machine; the old sandbox could not) with Bengali subset and sensible fallbacks.
- Build a small **component library** in `src/components/ui/`: Button (primary/secondary/ghost/danger, loading state), Card, KPI card, Chip/Badge, Field/Input/Select/Textarea with label+hint+error, Table (sticky header, hover, tfoot totals, empty/loading/error states, mobile card fallback), Modal/Dialog (focus trap, Esc), ConfirmDialog, Toast, Tabs/Segmented, Avatar, Dropdown/Menu, Skeleton, EmptyState, PageHeader, Pagination. Provide a dev-only `/dev/ui` gallery route (404 in production) showing every component in every state, light and dark.
- App shells: Super Admin (dark navy sidebar, "Owner console", institution context, "Money rule" note) and Institution Admin (light sidebar, "Your data only" note), topbar with page title, user menu, theme toggle (works, persisted), and a real mobile layout (drawer nav, stacked cards) per `design/Mobile.dc.html`.
- Every page needs designed **loading (skeleton), empty (helpful message + action), and error** states. Keyboard focus rings, WCAG AA contrast, 44px touch targets on mobile, `prefers-reduced-motion` respected.
- Micro-polish: consistent spacing scale, subtle hover/press transitions (150ms), number count/format consistency, no layout shift.

### Fidelity loop (mandatory for every screen)
After building each screen: render it on a dev-only static sample page (`/dev/*`, sample props, no database), take Playwright screenshots at 1440px and 390px (light and dark), put them next to the corresponding artboard from `design/`, list every visible difference, and fix until they match. Show me the before/after screenshots. Do not call a screen done on "it compiles".

## 4. Data policy (replaces the cancelled dev seed)

There is **no demo seed**. The database only ever holds real data entered by real users. The only data scripts are:
- `scripts/seed-super-admin.mjs` — creates the one Super Admin login.
- `scripts/bootstrap-institutions.mjs` — creates the real institutions from `scripts/institutions.initial.json` (dry run by default, `--confirm` to apply, idempotent, same audited `create_institution` path as the app). It never creates students, payments or admins.

Screens are reviewed with dev-only static sample pages under `/dev/*` (`page.dev.tsx`, not compiled into production).

## 5. Phases — work in this order, one at a time

After EACH phase: run `npx tsc --noEmit`, `npx next lint`, `cd supabase/tests && npm run test:db`, `npm run test:unit`, `npx next build`; commit with a clear message; open a **Pull Request into `main`** (never a direct merge) with a short Bengali description, screenshots, test results and the exact SQL files to run in Supabase before merging; **wait for my approval.** The next phase branch is created from the updated `main` after the PR is merged. Every new migration also regenerates the bundle (`npm run migrations:bundle` → `docs/ALL-MIGRATIONS.sql`, `docs/ALL-MIGRATIONS-2.sql`, …; a file marked "RUN THIS FILE ALONE" ends a part and must be run on its own).

- **Phase 0 — Audit (read-only, no code changes).** Report: what works (with paths), gap list vs every artboard, bugs/security/spec violations, and the phase plan with risks. Ask me only for decisions that truly need me.
- **Phase 1 — Design foundation.** Tokens, light+dark, font loading, component library, `/dev/ui` gallery, both app shells, mobile nav. No feature work.
- **Phase 2 — Auth completion.** Invite-accept + set-password, forgot/reset password, change password, expired-link handling, validated Supabase URL (http/https, trailing slash trimmed) with a friendly error. Per `design/Flows.dc.html`. Institution Admin must be able to log in end to end. All new screens bilingual from the start; generate the Supabase email templates from `email.*` (`npm run email:templates`).
- ~~Phase 3 — Dev seed~~ **cancelled** (see section 4: no dummy data in any database).
- **Phase 4 — Super Admin screens.** Overview (pending-review banner, KPIs, 6-month chart, collection/dues bars, institution table with totals), Institutions (list, create + admin invite, detail with financials and status), Payment Submissions review (approve/reject with note, confirm modal), Reports with filters and CSV/XLSX/PDF export, Audit log. **Money cells never wrap** (`white-space: nowrap` on every money `td`/`th`, incl. the Institutions "বকেয়া" column where ৳ and the number currently split onto two lines); the table scrolls horizontally instead. Move this phase's files off `scripts/i18n-legacy-allowlist.json` (pages, `actions/institutions.ts`, `validators/institution.ts`, `lib/reports.ts`).
- **Phase 5 — Institution Admin screens.** Dashboard (quick actions + two KPI rows), Students (list/search/filter/add/edit/detail), Fees and obligations, Collect (design/IA-Collect), Income & Expense, Submit to HQ (design/IA-Submit), Statements, Audit; void flows with confirm modals per `design/Modals.dc.html`; PDF receipt as a voucher (English labels; user-entered Bengali text shaped correctly; layout chosen from the samples in `docs/samples/`). Move this phase's files off `scripts/i18n-legacy-allowlist.json`.
- **Phase 6 — Settings & profile.** Only settings that actually do something (profile, password, theme, institution info). Hide the rest.
- **Phase 7 — Options first, no code:** proof-of-payment upload (Supabase Storage + RLS) and in-app notifications. Give me 2–3 options with tradeoffs and cost; I decide.
- **Phase 8 — Hardening.** RLS tested for every table as each role + anon; grep proof that no service-role key reaches the client; login rate limiting; audit-log coverage; accessibility audit; run the real-Postgres concurrency test. Report what passed, what is risky, what I must do manually.
- **Phase 9 — Deploy.** Verify `.gitignore`, env var list, Supabase Auth URL config, Vercel region `sin1`, and that the PDF receipt Bengali fonts work in the Vercel serverless runtime. Give exact Git Bash commands.

## 6. Open decisions — ask me before changing

- Remittance cap = Available − Pending; expenses also capped at Available − Pending; a void is blocked when it would leave committed funds uncovered. (Decided: keep. Ask before changing.)
- New institutions are added from the app by the Super Admin; do not hard-code a list or a count.

## 7. How to work with me

Explain the **why** before significant decisions. When a real choice exists, give options with tradeoffs and let me choose. Keep updates concise and actionable. Work in small steps; commit per step. If something I ask conflicts with these rules, say so and propose an alternative instead of silently complying or silently refusing.

**Start now with Phase 0 only.**
