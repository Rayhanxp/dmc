# Kosh — project rules (Claude Code reads this automatically every session)

Multi-institution financial management SaaS. Owner ("Super Admin") controls ~10 institutions; each Institution Admin sees only their own.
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

## Working style
- Developer is Bengali-speaking, on Windows + Git Bash (MINGW64). Reply in Bengali with English technical terms. Commands must work in Git Bash.
- Explain WHY before big decisions; give options with tradeoffs when a real choice exists; the developer decides.
- Ask only for decisions that truly need him. Otherwise choose the sensible default and state it.
- Work in small steps. After each step run: `npx tsc --noEmit`, `npx next lint`, `cd supabase/tests && npm run test:db`, and `npx next build` before declaring done.
- UI: use the design classes (`.cd .bt .chip .in .fl .t .kp .qa .hd .ch1 ...`) and `components/ui/*`; match `design/` artboards. Bengali + English, tabular numbers, lakh grouping.
- Commit per finished step with a clear message. Never commit `.env*` (except `.env.example`).

## Open decisions (ask before changing)
- Remittance cap = Available − Pending; expenses also capped at Available − Pending; void blocked if funds committed.
- 5 institution names are still placeholders (only DMC-001, MTI-002, UTC-003, WTI-006, VBM-004 are real).
