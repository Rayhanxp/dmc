# Kosh — Staging ("dmc-staging") সেটআপ

Staging একটি **আলাদা, ফ্রি Supabase project**: এখানে নতুন migration আর নতুন feature আগে চালিয়ে দেখা হয়, আসল ডেটার আগে।
Production (`dmc`, ref `kbuebhmagvimmsskwavt`) কখনো staging-এর কাজে ব্যবহার হয় না।

**নিয়ম তিনটি**
1. Key কখনো chat-এ, GitHub-এ বা কোনো commit-এ যাবে না। Key থাকে শুধু আপনার কম্পিউটারের `.env.staging` / `.env.production` / `.env.local` ফাইলে। তিনটিই `.gitignore`-এ আছে (`.env*`)।
2. Synthetic (বানানো) ডেটা **শুধু staging-এ**, শুধু `npm run staging:seed` দিয়ে। স্ক্রিপ্টে চারটি guard আছে (নিচে)। Production-এ কোনো guard বন্ধ করার উপায় রাখা হয়নি।
3. Staging-এ migration চালানোর নিয়ম production-এর মতোই: নম্বর অনুযায়ী, "RUN THIS FILE ALONE" ফাইল একা।

---

## ১. Project তৈরি (একবার, আপনি নিজে)
1. supabase.com → **New project** → নাম **`dmc-staging`**, Region **Singapore (ap-southeast-1)** (production-এর মতো), একটি শক্ত database password (password manager-এ রাখুন)।
2. Project তৈরি হলে **Project Settings → General**-এ **Reference ID** দেখুন (২০ অক্ষর)। এটা গোপন নয় (URL-এরই অংশ), কিন্তু chat-এ দেওয়ার দরকার নেই।
3. **Database → Extensions**: `pg_cron` চালু করুন (pg_trgm migration 020b নিজেই চালু করে)।

## ২. Migration চালানো (খালি database, SQL Editor)
সব migration `docs/ALL-MIGRATIONS*.sql` bundle-এ আছে, ক্রম অনুযায়ী। **প্রতিটি ফাইল আলাদা Run-এ**, এই ক্রমে:

| Run | ফাইল | কী আছে |
|---|---|---|
| 1 | `docs/ALL-MIGRATIONS.sql` | 001 → 018a (শেষে 018a enum value — তাই এখানেই থামে) |
| 2 | `docs/ALL-MIGRATIONS-2.sql` | 018b → 020a (শেষে 020a enum value `graduated`) |
| 3 | `docs/ALL-MIGRATIONS-3.sql` | 020b → 022a (শেষে 022a enum value `opening_balance`) |
| 4 | `docs/ALL-MIGRATIONS-4.sql` | 022b → 032 (032-এ "RUN THIS FILE ALONE" লেখা, তাই bundle এখানেই থামে) |
| 5 | `docs/ALL-MIGRATIONS-5.sql` | 033 → সর্বশেষ (এখন 033, 034) |

প্রতিটি ফাইলের মাথায় তার run order লেখা আছে। দুটো ফাইল একসাথে paste করবেন না (Postgres একই transaction-এ নতুন enum value ব্যবহার করতে দেয় না)।

তারপর একই SQL Editor-এ:
1. **pg_cron job** — `DEPLOY.md` §১.৩-এর SQL হুবহু (`kosh-generate-obligations`)।
2. **Staging marker** — `docs/staging/staging-marker.sql` (শুধু staging-এ! এটা দেখে seed স্ক্রিপ্ট বোঝে এটা staging)।
3. যাচাই:
   ```sql
   select count(*) from fee_type_templates;          -- 4
   select name from kosh_meta.environment;           -- staging
   select jobname, active from cron.job;             -- kosh-generate-obligations | t
   ```

## ৩. Auth সেটিংস (staging project-এ)
`DEPLOY.md` §১.৪–৫-এর মতোই, শুধু URL আলাদা:
- **Site URL** = `http://localhost:3000` (staging-এর জন্য আলাদা Vercel deployment বানালে সেই URL)।
- **Redirect URLs** = `http://localhost:3000/**`।
- Allow new users to sign up = **off**, Email OTP Expiration = `86400`, Minimum password length = `8`।

## ৪. `.env.staging` (আপনার কম্পিউটারে, Git Bash)
```bash
cp .env.staging.example .env.staging
```
তারপর `.env.staging` editor-এ খুলে বসান (Supabase → dmc-staging → Project Settings → API, আর Connect):
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `STAGING_PROJECT_REF` = staging-এর Reference ID
- `STAGING_DATABASE_URL` = Connect → **Session pooler** URI (password সহ) — শুধু seed স্ক্রিপ্টের জন্য, না লাগলে খালি রাখুন
- `KOSH_ENV=staging`, `NEXT_PUBLIC_KOSH_ENV=staging` আগে থেকেই বসানো আছে

Production-এর জন্যও একবার একটা কপি রাখুন (এখনকার `.env.local` যদি production হয়):
```bash
cp .env.local .env.production
```

## ৫. `.env.local` বদলানো (production ⇄ staging)
`npm run dev` সবসময় `.env.local` পড়ে। হাতে কপি না করে এই কমান্ড ব্যবহার করুন — এটা key কখনো দেখায় না, শুধু project ref দেখায়:
```bash
npm run env:use                    # এখন কোনটা? (PRODUCTION / STAGING + ref)
```
```bash
npm run env:use -- staging         # .env.staging → .env.local
```
```bash
npm run env:use -- production      # .env.production → .env.local
```
তারপর `npm run dev` বন্ধ করে আবার চালু করুন। Staging-এ থাকলে প্রতিটি পাতার উপরে কমলা **"STAGING · test data"** ব্যাজ দেখাবে।

`env:use` কী আটকায়:
- `.env.staging` যদি production project-এ point করে, বা `KOSH_ENV=staging` না থাকে, বা ref `STAGING_PROJECT_REF`-এর সাথে না মেলে → কপি করে না।
- `.env.production` যদি production ref (`kbuebhmagvimmsskwavt`) না হয়, বা staging বলে → কপি করে না।
- এখনকার `.env.local` যদি দুটোর কোনোটার কপি না হয় → আগে `.env.local.backup-<সময়>`-এ রেখে দেয় (হারায় না)।

## ৬. Staging-এ প্রথম ব্যবহারকারী
```bash
npm run env:use -- staging
node --env-file=.env.local scripts/seed-super-admin.mjs you+staging@example.com "Staging Admin"
```
(আসল production email ব্যবহার না করাই ভালো — Gmail-এ `+staging` লাগালে একই inbox-এ আসে।)
তারপর লগইন করে আসল ৫টি প্রতিষ্ঠান লাগলে `DEPLOY.md`-এর bootstrap স্ক্রিপ্ট staging-এ চালাতে পারেন (dry run আগে)।

## ৭. Synthetic ডেটা (শুধু staging, ঐচ্ছিক)
```bash
npm run staging:seed                         # dry run: সব যাচাই করে, কিছু লেখে না
```
```bash
npm run staging:seed -- --confirm            # লেখে (ডিফল্ট 600 শিক্ষার্থী)
```
```bash
npm run staging:seed -- --confirm --students 5000
```
কী তৈরি হয়: একটি প্রতিষ্ঠান **`SYN-099` "Synthetic Institute (staging only)"**, template থেকে ৭টি শ্রেণি ও ৪টি ফি ক্যাটাগরি, "Synthetic Student N" নামে শিক্ষার্থী (কোড `SYN-…`, ফোন `0170000xxxx`), ৯০% সক্রিয় / ৫% নিষ্ক্রিয় / ৫% পাস, আর চলতি মাসের ফি। পেমেন্ট তৈরি হয় না — অ্যাপ থেকে নিন। একবারই যোগ হয়: আবার চালালে "already exists" বলে থামে। এক transaction-এ লেখে: ব্যর্থ হলে কিছুই থাকে না। Audit log-এ একটি `staging_seed` সারি থাকে।

**Guard (চারটিই পাস করতে হবে, না হলে কিছুই লেখে না):**
1. ফাইল `.env.staging` থেকে পড়ে — `.env.local` নয়, তাই ভুল করে production-এ switch করা থাকলেও কিছু হয় না।
2. `KOSH_ENV=staging` এবং `STAGING_PROJECT_REF` বসানো, এবং সেটা production ref নয়।
3. `NEXT_PUBLIC_SUPABASE_URL` আর `STAGING_DATABASE_URL` দুটোই ঠিক সেই staging project-এ; কোনোটা production হলে থামে।
4. Database-এ `kosh_meta.environment` marker সারি আছে (শুধু staging-এ হাতে চালানো `docs/staging/staging-marker.sql`)।

Production ref (`kbuebhmagvimmsskwavt`) কোডে লেখা (`scripts/lib/env-guard.mjs`), env দিয়ে বদলানো যায় না। Guard-এর unit test: `tests/env-guard.test.mjs`।

Synthetic ডেটা মুছতে: ledger টেবিল থেকে DELETE বন্ধ (ইচ্ছা করে)। Staging পরিষ্কার করতে Supabase → dmc-staging → **Database → Reset**/project মুছে নতুন করে §১–২ আবার — production-এ কখনো নয়।

## ৮. নতুন migration-এর নিয়ম (staging আগে)
1. PR-এ যে নতুন SQL ফাইলগুলো আছে, আগে **staging**-এ চালান (একই ক্রম, "ALONE" ফাইল একা)।
2. Staging-এ PR-এর manual checklist করুন (`npm run env:use -- staging` → `npm run dev`)।
3. সব ঠিক থাকলে PR merge, তারপর একই ফাইল production-এ।
4. Staging আর production-এ কোন migration পর্যন্ত চলেছে মেলাতে, দুই জায়গায়:
   ```sql
   select to_regclass('public.fee_type_templates') is not null as has_021,
          to_regclass('public.fee_waivers') is not null as has_022b,
          to_regprocedure('public.student_payments(uuid,integer,integer)') is not null as has_022c,
          to_regprocedure('public.collect_options(uuid)') is not null as has_023,
          to_regclass('public.bulk_requests') is not null as has_024,
          to_regprocedure('public.waive_class(uuid,text,uuid,date,date,text,numeric,uuid)') is null as has_025,
          to_regprocedure('public.institution_view(uuid)') is not null as has_026,
          to_regclass('public.finance_categories') is not null as has_027,
          to_regprocedure('public.import_students(jsonb,text,numeric,boolean,uuid)') is not null as has_028,
          to_regprocedure('public.dashboard_data(uuid)') is not null as has_029,
          to_regprocedure('public.set_student_photo(uuid,text,text)') is not null as has_030,
          to_regprocedure('public.admin_list(text,text,integer,integer)') is not null as has_031,
          to_regprocedure('public.fee_overview()') is not null as has_032,
          to_regclass('public.platform_settings') is not null as has_033;
   ```

## ৯. যা staging-এ নেই / সীমা
- ফ্রি project এক সপ্তাহ নিষ্ক্রিয় থাকলে Supabase pause করে দেয়; dashboard থেকে Restore করলেই চলে।
- Vercel-এ staging deployment: আলাদা Vercel project (production project ছুঁয়ে নয়) — ধাপ, env-এর নাম, deployment protection: `docs/STAGING-DEMO.md` §১। Client demo-র data, accounts, reset ও script-ও সেখানে।
- Load test (১০k শিক্ষার্থী) staging-এ নয় — সেটা লোকাল PGlite/Postgres-এ (`npm run test:perf`), নিয়ম ১২ অনুযায়ী।
