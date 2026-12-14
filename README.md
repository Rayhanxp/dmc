# Kosh

একাধিক প্রতিষ্ঠানের আর্থিক ব্যবস্থাপনা (multi-institution financial management SaaS)।
Super Admin (মালিক) সব প্রতিষ্ঠান দেখেন (নতুন প্রতিষ্ঠান অ্যাপ থেকে যোগ হয়); প্রতিটি Institution Admin শুধু নিজের প্রতিষ্ঠান দেখেন।

**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind v4 · Supabase (Postgres, Auth, RLS) · Zod · Recharts

## দ্রুত শুরু (Windows + Git Bash)
```bash
cp .env.example .env.local     # Supabase URL, anon key, service_role key বসান
npm install
npm run dev                    # http://localhost:3000
```
ডেটাবেস সেটআপ, Super Admin তৈরি, আসল প্রতিষ্ঠান bootstrap, go-live reset এবং production deploy: **[DEPLOY.md](DEPLOY.md)**।

> কোনো ডেটাবেসে ভুয়া/ডেমো ডেটা ঢোকানো হয় না। UI নমুনা শুধু `/dev/*` পেজে (production-এ থাকে না)।

## কাঠামো
| পথ | কী আছে |
|---|---|
| `supabase/migrations/` | নম্বর দেওয়া SQL migration (চালানো ফাইল কখনো বদলানো হয় না) |
| `docs/ALL-MIGRATIONS.sql` | 001 → সর্বশেষ একসাথে, খালি ডেটাবেসের জন্য (`npm run migrations:bundle`) |
| `supabase/tests/` | PGlite-এ ডেটাবেস test: RLS, ফি আদায়, remittance, রিপোর্ট, ledger guard, প্রোফাইল/বিস্তারিত (011) |
| `scripts/` | Super Admin তৈরি, আসল প্রতিষ্ঠান bootstrap (`institutions.initial.json`), migration bundle |
| `docs/proposals/` | এখনো না-বানানো ফিচারের প্রস্তাব (যেমন default classes) |
| `src/app/(super-admin)`, `src/app/(institution)` | দুই ভূমিকার পেজ |
| `src/components/ui/` | Design system component (Button, Field, DataTable, Modal, Toast …) |
| `src/components/shell/` | দুই app shell, sidebar, mobile tab bar |
| `src/lib/money.ts` | টাকার ফরম্যাট (NUMERIC string থেকে, float নয়) |
| `design/*.dc.html` | অনুমোদিত UI design (ব্রাউজারে খুলুন) |

## মূল নিয়ম
- `SUPABASE_SERVICE_ROLE_KEY` শুধু server-এ; কখনো `NEXT_PUBLIC_` নয়।
- Confirmed আর্থিক রেকর্ড মোছা হয় না — void/reversal। Ledger টেবিলে DELETE/TRUNCATE বন্ধ (migration 010)।
- প্রতিষ্ঠানের কোড তৈরির পর বদলানো যায় না (migration 011)।
- কোনো ডেটাবেসে ভুয়া ডেটা নয়।
- টাকা DB-তে `NUMERIC`; যোগফল SQL-এ, JS float-এ নয়।
- টাকা নড়ানো সব write SECURITY DEFINER SQL function দিয়ে।
- মাস/দিনের সীমা Asia/Dhaka সময়ে।

পূর্ণ নিয়ম: [CLAUDE.md](CLAUDE.md)।

## যাচাই (প্রতিটি ধাপের পর)
```bash
npx tsc --noEmit
npx next lint
npm run test:db
npm run test:unit
npx next build
```
