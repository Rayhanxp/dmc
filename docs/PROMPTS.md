# Claude Code prompts for Kosh (paste one at a time, in order)

## PROMPT 0 — Kickoff (paste first, once)
Read CLAUDE.md, README.md, DEPLOY.md, everything in supabase/migrations/, supabase/tests/, src/ and open the files in design/ (they are HTML artboards: read their CSS and markup). Do NOT change code yet.
Then give me, in Bengali:
1. A summary of what already works (with file paths).
2. A gap list: every screen in design/ that is missing or not matching in the app (SA: Overview, Institutions, Payments, Settings; IA: Dashboard, Collect, Submit, Settings; Modals; Mobile; Flows).
3. A proposed build order in small steps, each with: goal, files touched, DB migration needed (yes/no), tests to add, risk.
4. Any bug, security issue, or spec violation you find (RLS, service-role key, float money, dead buttons).
Wait for my approval before step 1.

## PROMPT 1 — Auth completion (Institution Admin must be able to log in)
Implement: invite-accept + set-password page, forgot-password + reset-password pages, change-password in a Settings page, graceful handling of invalid/expired links. Match design/Flows.dc.html. Use Supabase Auth; service role only in server actions. Validate NEXT_PUBLIC_SUPABASE_URL (http/https, trim trailing slash) in middleware and login with a friendly error. Add tests where DB logic is touched. Finish with the checklist in CLAUDE.md and tell me how to test the invite flow manually.

## PROMPT 2 — Port the remaining Institution Admin screens to the design
Restyle and complete: Students (list, add, edit, detail), Fees, Collect (design/IA-Collect.dc.html), Income & Expense, Submit to HQ (design/IA-Submit.dc.html), Statements/Reports, Audit. Use design classes and components/ui. Mobile layout per design/Mobile.dc.html. Modals per design/Modals.dc.html (void payment, confirm remittance, etc.). Keep all existing validations and idempotency. Show before/after screenshots using Playwright against dev-only static sample pages (/dev/*, no database; never insert fake data into any database).

## PROMPT 3 — Port the remaining Super Admin screens + Settings
Institutions (list, create with admin invite, detail with financials and status change), Payments review (design/SA-Payments.dc.html), Reports with export (CSV/XLSX/PDF), Audit log, and both Settings pages (design/SA-Settings.dc.html, design/IA-Settings.dc.html). Only implement settings that actually do something; hide the rest.

## PROMPT 4 — Proof attachments + notifications (optional, needs my approval of the design first)
Propose (do not build yet) how to add: payment-proof file upload with Supabase Storage + RLS, and in-app notifications for remittance approved/rejected. Give options with tradeoffs and cost. Wait for my choice.

## PROMPT 5 — Dark mode + polish
Add dark mode using the dark tokens in design/Main.dc.html (CSS variables in globals.css, `prefers-color-scheme` + a working toggle persisted per user). Audit contrast (WCAG AA), keyboard focus, empty/loading/error states on every page.

## PROMPT 6 — Hardening before real data
Security review: RLS on every table (test as each role + anon), no service-role leakage (grep the client bundle), rate-limit login, audit-log coverage, backups note, env var checklist. Run the real-Postgres concurrency test. Produce a short report: what passed, what is risky, what I must do manually.

## PROMPT 7 — Deploy
Prepare GitHub + Vercel deploy: verify .gitignore, env vars list, Supabase Auth URL config, Vercel region sin1, verify PDF receipt (Bengali font) works in the Vercel serverless runtime. Give me the exact Git Bash commands.
