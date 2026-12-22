# Kosh – চালু করার নির্দেশিকা (Windows + Git Bash)

> নতুন migration আগে **staging**-এ (আলাদা Supabase project `dmc-staging`) চালিয়ে দেখুন: [`docs/STAGING.md`](docs/STAGING.md)। `.env.local` বদলাতে `npm run env:use -- staging | production`।

## ১. Supabase প্রজেক্ট
1. supabase.com-এ নতুন project খুলুন (Region: **Singapore / ap-southeast-1** — বর্তমান `dmc` project এখানেই)।
2. Migration চালানো — **দুটি পথ, একটিই বেছে নিন:**
   - **খালি ডেটাবেস:** SQL Editor-এ **দুটি আলাদা Run**: প্রথমে `docs/ALL-MIGRATIONS.sql` পুরোটা paste করে Run (001 → 018a), শেষ হলে **নতুন query-তে** `docs/ALL-MIGRATIONS-2.sql` paste করে Run (018b → সর্বশেষ)। দুটো একসাথে paste করবেন না: 018a enum-এ নতুন মান (`reversed`) যোগ করে, আর Postgres একই transaction-এ সেই মান ব্যবহার করতে দেয় না (`unsafe use of new value`)।
   - **আগে থেকে কিছু migration চালানো আছে:** শুধু নতুন ফাইলগুলো (`supabase/migrations/` থেকে, নম্বর অনুযায়ী) একটি একটি করে চালান। একই ফাইল দুবার চালাবেন না। যে ফাইলের মাথায় **"RUN THIS FILE ALONE"** লেখা (যেমন `018a_remittance_reversed_status.sql`) সেটা একা একটি Run-এ চালান, পরের ফাইল আলাদা Run-এ।
   - Migration যোগ হলে `npm run migrations:bundle` দিয়ে bundle আবার বানানো হয় (`docs/ALL-MIGRATIONS.sql`, আর "RUN THIS FILE ALONE" ফাইলের পরে থেকে `docs/ALL-MIGRATIONS-2.sql`, …; প্রতিটির মাথায় run order লেখা থাকে)।
3. **pg_cron** (রাতে মাসিক obligation তৈরি): Database → Extensions থেকে `pg_cron` চালু করুন, তারপর SQL Editor-এ:
   ```sql
   create extension if not exists pg_cron;
   select cron.schedule('kosh-generate-obligations', '5 18 * * *',
     $$select public._generate_obligations((date_trunc('month', now() at time zone 'Asia/Dhaka'))::date)$$);
   select jobname, schedule, active from cron.job;   -- যাচাই
   ```
   (UTC 18:05 = ঢাকা রাত 00:05। না চালালে obligation শুধু `/collect` খোলার সময় তৈরি হবে। বন্ধ করতে: `select cron.unschedule('kosh-generate-obligations');`)
4. **Authentication → URL Configuration:**
   - `Site URL` = `https://dmc-rust.vercel.app`
   - `Redirect URLs` = `http://localhost:3000/**` এবং `https://dmc-rust.vercel.app/**` (Preview URL যোগ করা হয়নি — সিদ্ধান্ত অনুযায়ী Preview-তে auth flow চলবে না)
5. **Authentication → Sign In / Providers → Email:**
   - "Confirm email" চালু রাখুন। Public signup বন্ধ (**Allow new users to sign up = off**) — ব্যবহারকারী শুধু অ্যাপের লিংক বা seed দিয়ে তৈরি হন।
   - **Email OTP Expiration = `86400`** (২৪ ঘণ্টা, সর্বোচ্চ)। Invite আর reset দুই লিংকই এই এক setting মানে।
   - **Minimum password length = `8`** (অ্যাপের নিয়মের সাথে মিল)।
6. **Project Settings → API** থেকে URL, anon key ও service_role key নিন।

## ২. লোকাল সেটআপ
```bash
cp .env.example .env.local        # মানগুলো বসান (NEXT_PUBLIC_SITE_URL=http://localhost:3000)
npm install
npm run dev
node --env-file=.env.local scripts/seed-super-admin.mjs you@example.com "আপনার নাম"
```

### প্রতিষ্ঠান তৈরি (আসল ডেটা, একবার)
`scripts/institutions.initial.json`-এ ৫টি আসল প্রতিষ্ঠান আছে (ফোন নম্বর নেই — admin পরে Settings-এ দেবেন)। স্ক্রিপ্ট Super Admin হিসেবে লগইন করে অ্যাপের "create institution"-এর একই SQL function চালায়, তাই audit log হয়। আগে থেকে থাকা প্রতিষ্ঠান কখনো বদলায় না, দুবার চালালেও duplicate হয় না।
```bash
# ১) Dry run — শুধু দেখায় কী করবে, কিছু লেখে না
SUPER_ADMIN_EMAIL=you@example.com winpty node --env-file=.env.local scripts/bootstrap-institutions.mjs
```
```bash
# ২) ঠিক থাকলে প্রয়োগ
SUPER_ADMIN_EMAIL=you@example.com winpty node --env-file=.env.local scripts/bootstrap-institutions.mjs --confirm
```
(`winpty` দরকার যাতে Git Bash-এ পাসওয়ার্ড লুকিয়ে টাইপ করা যায়।)

### Admin লগইন: ID + password (6g, migration 037)
- প্রত্যেক admin-এর একটা **Admin ID** আছে, যেটা DB নিজে দেয় আর কখনো বদলায় না: Institution Admin `A` + প্রতিষ্ঠানের ৩ অঙ্ক + ২ অঙ্কের ক্রম (DMC-001-এর প্রথম admin `A00101`), Super Admin `S01`, `S02`…
- লগইন পাতায় ID আর password। ছোট/বড় হাত বা ফাঁকা জায়গায় সমস্যা নেই। `AUTH_LOGIN_EMAIL=off` না দেওয়া পর্যন্ত পুরোনো email দিয়েও লগইন চলে।
- ID দেখা যায়: Admin management (ID দিয়ে খোঁজাও যায়), প্রতিষ্ঠানের Admins তালিকা, admin-এর নিজের Settings, আর invite লিংকের সঙ্গে।
- নতুন admin-এর email ঐচ্ছিক। না দিলে Auth-এ একটা লুকানো `…@admin.cms.invalid` ঠিকানা থাকে (কোথাও দেখানো হয় না, কোনো mail যায় না)।
- ভুল ID, ভুল password, নিষ্ক্রিয় admin — সবক্ষেত্রে একই বার্তা। একই ID-তে ১৫ মিনিটে ৫ বার ভুল, বা একই IP থেকে ২০ বার ভুল হলে ১৫ মিনিট বন্ধ।
- Seed/recovery script এখন ID-ও print করে।

### Admin যোগ, invite আর password reset (Option A — email ছাড়া)
- **Admin যোগ:** Super Admin → প্রতিষ্ঠানের পাতা → "অ্যাডমিন যোগ করুন" → নাম + ইমেইল → একটি **এক-বারের লিংক** একবারই দেখায়। কপি করে সরাসরি admin-কে পাঠান (যেমন WhatsApp)। লিংক ২৪ ঘণ্টা কাজ করে; কোথাও সংরক্ষিত হয় না, audit log-এ শুধু "লিংক তৈরি" লেখা থাকে।
- **Admin লিংক হারালে / password ভুললে:** একই পাতায় "নতুন আমন্ত্রণ লিংক" (এখনো password ঠিক করেননি) বা "রিসেট লিংক"। নতুন লিংক তৈরি হলে আগেরটা আর কাজ করে না।
- **Admin প্রথম লগইনে** নিজের password ঠিক না করা পর্যন্ত অ্যাপের আর কিছু খোলে না। Seed করা Super Admin-ও তাই।
- **Super Admin নিজের password ভুললে** (আপনার কম্পিউটারে, `.env.local`-এ service role key থাকতে হবে):
  ```bash
  npm run auth:recovery-link -- you@example.com
  ```
  ইমেইল আবার টাইপ করে নিশ্চিত করলে লিংক print হয়; ব্রাউজারে খুলে "চালিয়ে যান"।

### পরে SMTP চালু করা (কোড বদলাতে হবে না)
1. Supabase → Authentication → SMTP Settings-এ provider বসান (Gmail App Password, বা Resend + নিজের domain)।
2. `npm run email:templates` → `docs/auth-email-templates/invite.html` ও `recovery.html` Supabase → Authentication → Emails-এ "Invite user" ও "Reset password" template-এ paste করুন; subject `subjects.txt` থেকে। (এক email-এ দুই ভাষা।)
3. Vercel env-এ `AUTH_EMAIL_MODE=smtp` → redeploy। তখন "অ্যাডমিন যোগ" email পাঠাবে আর `/forgot-password`-এ email form আসবে। লিংক তৈরির বোতাম আগের মতোই থাকবে।

> ⛔ **কোনো ডেটাবেসে কখনো ভুয়া/ডেমো শিক্ষার্থী বা পেমেন্ট ঢোকানো হবে না।** Demo seed নেই। UI যাচাই হয় শুধু `/dev/*` স্ট্যাটিক নমুনা পেজে (production build-এ থাকে না)।
`SUPABASE_SERVICE_ROLE_KEY` কখনো `NEXT_PUBLIC_` দিয়ে শুরু করবেন না, GitHub-এ তুলবেন না (`.env.local` ইতিমধ্যে `.gitignore`-এ)।

## ৩. Test
```bash
npm run test:db            # PGlite, কোনো সার্ভার লাগে না (RLS, আর্থিক নিয়ম, রিপোর্ট, ledger DELETE/TRUNCATE guard)
npm run test:unit          # টাকা ফরম্যাটিং (formatBDT), প্রতিষ্ঠান bootstrap-এর পরিকল্পনা
```
আসল concurrency test-এর জন্য একটি **আলাদা, ফেলনা** Postgres ডেটাবেস লাগবে (নামে `test` থাকতে হবে):
```bash
# Docker থাকলে:
docker run -d --name kosh-pg -p 5499:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16
docker exec kosh-pg createdb -U postgres kosh_test
TEST_DATABASE_URL=postgres://postgres@localhost:5499/kosh_test npm run test:concurrency
```
**সতর্কতা:** এই test ওই ডেটাবেসের `public` ও `auth` schema মুছে ফেলে। Supabase বা আসল ডেটাবেসে চালাবেন না (নামে `test` না থাকলে স্ক্রিপ্ট নিজেই থামে)।

## ৪. Production (যেমন Vercel)
- Vercel `main` branch থেকে auto-deploy করে। Phase branch অনুমোদনের আগে `main`-এ merge হয় না।
- Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (শুধু Server), **`NEXT_PUBLIC_SITE_URL=https://dmc-rust.vercel.app`** (এটা ছাড়া লিংক তৈরি হবে না), আর ঐচ্ছিক `AUTH_EMAIL_MODE` (`link` default; SMTP চালু হলে `smtp`)।
- **`LOGIN_HASH_SALT`** (6g, শুধু Server, অন্তত 16 অক্ষর, random): লগইন throttle-এ IP hash করার জন্য। **এটা না থাকলে কেউ লগইন করতে পারবে না** ("সার্ভারে লগইন পুরোপুরি সেট করা নেই")। ঐচ্ছিক `AUTH_LOGIN_EMAIL=off` দিলে শুধু Admin ID দিয়ে লগইন।
- PDF receipt বাংলা shaping-এর জন্য `harfbuzzjs` (wasm) ব্যবহার করে। ৪টি ফন্ট (`@fontsource` woff) আর `harfbuzz.wasm` + `harfbuzz-subset.wasm` `next.config.ts`-এর `outputFileTracingIncludes` দিয়ে function-এর সঙ্গে যায়। ওই key-তে `[id]` অবশ্যই `\\[id\\]` লিখতে হবে (key একটি glob, escape না করলে কিছুই trace হয় না)।
- Deploy-এর পর একটি receipt PDF Chrome-এ আর একটি Android ফোনে খুলে যুক্তাক্ষর (ক্ষ, ন্ট, স্ত্র) ঠিক আছে কি না দেখুন, আর লেখা copy করে দেখুন।
- Supabase Pro প্ল্যানে daily backup পাওয়া যায়। আর্থিক ডেটার জন্য এটা চালু রাখা উচিত।

## ৫. Go-live checklist
- [ ] সব migration (001 → সর্বশেষ, বর্তমানে 021) ক্রমে চলেছে, কোনো error নেই
- [ ] প্রতিটি প্রতিষ্ঠানের Admin সেটিংস → শ্রেণি ও গ্রুপে নিজের শ্রেণি (টেমপ্লেট থেকে বা হাতে) আর ফি ক্যাটাগরি নিজে যোগ করেছেন — আমরা কোনো শ্রেণি বা ফি আগে থেকে ঢোকাই না (migration 019 থেকে শ্রেণি/ফি ক্যাটাগরি শুধু audited function দিয়ে লেখা যায়)
- [ ] SQL Editor-এ `select has_table_privilege('service_role','public.payments','TRUNCATE');` → `false`
- [ ] Public signup বন্ধ, Site URL + Redirect URLs ঠিক, Email OTP Expiration = 86400, password minimum = 8
- [ ] Vercel-এ `NEXT_PUBLIC_SITE_URL` বসানো
- [ ] Vercel-এ `LOGIN_HASH_SALT` (Server only) বসানো, migration 037 চলেছে, প্রত্যেক admin নিজের Admin ID দিয়ে একবার লগইন করেছেন; তারপর চাইলে `AUTH_LOGIN_EMAIL=off`
- [ ] Seed দিয়ে Super Admin তৈরি; প্রথম লগইনে নিজের পাসওয়ার্ড ঠিক করেছেন
- [ ] `bootstrap-institutions.mjs` dry run → --confirm; ৫টি প্রতিষ্ঠান তৈরি, audit log-এ দেখা যাচ্ছে
- [ ] প্রতিষ্ঠানের পাতায় Admin যোগ → লিংক → Admin password ঠিক করে লগইন
- [ ] Admin A লগইন করে Admin B-এর প্রতিষ্ঠানের কোনো ডেটা দেখতে পায় না (দুটি অ্যাকাউন্টে নিজে দেখুন)
- [ ] একটি ফি আদায় → PDF receipt → void → বকেয়া ফেরত
- [ ] **Phase 2b MFA must be done before any real remittance is approved.** (Super Admin-এর two-step verification চালু ও approve/reject/reverse-এর আগে বাধ্যতামূলক — না হলে আসল টাকার কোনো remittance approve করবেন না।)
- [ ] একটি remittance জমা → Super Admin approve → Available কমেছে
- [ ] Payments-এ "উল্টানো" ট্যাব দেখা যায় (০টি)। আসল ডেটাবেসে পরীক্ষার জন্য কোনো অনুমোদন উল্টাবেন না — reversal শুধু সত্যিকারের ভুল approve হলে। পুরো flow (PS নম্বর লিখে নিশ্চিত, কারণ, Available ফেরত, প্রতিষ্ঠান কারণ দেখে, audit log) local/scratch ডেটাবেসে পরীক্ষিত (reversal PR)।

### Phase 9 — আসল ডেটা/টাকার আগে যে সিদ্ধান্ত ও কাজ বাকি (Phase 4c-তে যোগ)
- [ ] **Supabase প্ল্যান — আসল ডেটা ঢোকানোর আগে সিদ্ধান্ত নিন।** Free-এ কোনো downloadable backup বা point-in-time recovery নেই, আর প্রায় এক সপ্তাহ নিষ্ক্রিয় থাকলে project *pause* হয়ে যায় (হাতে restore না করা পর্যন্ত app বন্ধ)। বিকল্প: (ক) Pro প্ল্যান (daily backup, pause হয় না), অথবা (খ) Free-এ থেকে নিয়মিত `pg_dump` নিজের নিরাপদ জায়গায় (scheduled, restore একবার পরীক্ষা করা)। বিস্তারিত: `docs/plans/performance-budget.md` → Hosting limits।
- [ ] **Vercel প্ল্যান — প্রতিষ্ঠান থেকে টাকা নেওয়ার আগে সিদ্ধান্ত নিন।** Hobby শুধু non-commercial ব্যবহারের জন্য (Vercel-এর শর্ত)। প্রতিষ্ঠানগুলোকে charge করা শুরু করলে Pro (বা অন্য host) লাগবে। Region `sin1` থাকবে।
- [x] **Approve-এর সময় DB-তে Available আবার যাচাই** — migration 016 (`review_remittance` lock-এর ভেতরে Available − অন্য pending দেখে; কম হলে `insufficient_balance_at_approval`)। যাচাই: Free-এর চেয়ে বড় একটি pending জমা approve করলে পরিষ্কার error আসে, কিছু বদলায় না।
- [x] **ভুলে approve হওয়া remittance-এর reversal flow** — migration 018a + 018b ও Payments-এর "অনুমোদন উল্টান" (option A: status `reversed`, মোট থেকে বাদ; approval row ও audit থাকে; PS নম্বর টাইপ করে নিশ্চিত, কারণ বাধ্যতামূলক, 30 দিনের পুরনো হলে সতর্কতা)। পরিকল্পনা: `docs/plans/remittance-reversal.md`। Phase 2b MFA এলে reverse-এও MFA লাগবে।
- [ ] `service_role` key ব্রাউজারের Network ট্যাব বা সোর্সে কোথাও নেই (DevTools-এ `service_role` খুঁজে দেখুন)

## ৬. Design ও UI
- অনুমোদিত design: `design/*.dc.html` (ব্রাউজারে খুলুন)। `design/support.js` Kosh-এর নিজের বানানো preview shim, আসল design tool-এর runtime নয়।
- Component gallery: `npm run dev` চালিয়ে `http://localhost:3000/dev/ui` (production-এ 404)।
- থিম: `kosh-theme` cookie (light / dark / system), server-এ render হয় তাই flash হয় না।

## ৭. Go-live: আসল ডেটা শুরুর আগে ডেটাবেস খালি করা

> # ⚠️ DESTRUCTIVE — অপরিবর্তনীয়
> নিচের ধাপ **সব টেবিল, সব ডেটা, সব লগইন** মুছে দেয়। ফেরত আনা যায় না।
> শুধু তখনই চালাবেন যখন নিশ্চিত যে ডেটাবেসে রাখার মতো কিছু নেই (আসল ডেটা শুরুর **আগে**)।
> Claude বা কোনো script এটা নিজে চালাবে না — আপনি নিজে Supabase Dashboard-এ চালাবেন।

**০. নিশ্চিত হোন ঠিক project-এ আছেন:** Dashboard-এর উপরে project নাম `dmc`, region Singapore (ap-southeast-1)। চাইলে আগে **Database → Backups** থেকে একটি backup নিন।

**১. সব লগইন মুছুন:** Authentication → Users → সব user নির্বাচন → Delete।
(বা SQL Editor-এ: `delete from auth.users;` — DESTRUCTIVE)

**২. pg_cron job থাকলে বন্ধ করুন** (pg_cron চালু না থাকলে এই ধাপ বাদ):
```sql
select cron.unschedule(jobid) from cron.job;   -- DESTRUCTIVE
```

**৩. public schema মুছে নতুন করে বানান** (SQL Editor, একবারে):
```sql
-- ⚠️ DESTRUCTIVE: সব টেবিল, view, function ও ডেটা মুছে যাবে
drop schema public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
```
(এগুলো Supabase-এর নতুন project-এর default অনুমতি। Migration-গুলো নিজেরাই পরে অপ্রয়োজনীয় অনুমতি সরিয়ে দেয়।)

**৪. সব migration আবার চালান:** SQL Editor-এ `docs/ALL-MIGRATIONS.sql` পুরোটা paste করে Run; শেষ হলে নতুন query-তে `docs/ALL-MIGRATIONS-2.sql` paste করে আলাদা Run (দুটো একসাথে নয়, কারণ ওপরে ১.২-এ)।

**৫. যাচাই** (সব `false` / সংখ্যা ঠিক আসা উচিত):
```sql
select has_table_privilege('service_role','public.payments','TRUNCATE') as svc_truncate,  -- false
       (select count(*) from pg_trigger where tgname like '%_no_truncate') as truncate_guards,  -- 9
       (select count(*) from institutions) as institutions;  -- 0
```

**৬. Super Admin আবার তৈরি করুন:**
```bash
node --env-file=.env.local scripts/seed-super-admin.mjs you@example.com "আপনার নাম"
```

**৭. প্রতিষ্ঠান তৈরি করুন:** উপরের "প্রতিষ্ঠান তৈরি" অংশের dry run → `--confirm`।

**৮. পরের ধাপ:** অ্যাপ থেকে প্রতিটি প্রতিষ্ঠানের Admin যোগ করে লিংক পাঠান। এরপর থেকে শুধু আসল ডেটা।
