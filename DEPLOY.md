# Kosh – চালু করার নির্দেশিকা (Windows + Git Bash)

## ১. Supabase প্রজেক্ট
1. supabase.com-এ নতুন project খুলুন (Region: Singapore বাংলাদেশের সবচেয়ে কাছে; অন্য region-এ চলবে, শুধু latency বেশি)।
2. Migration চালানো — **দুটি পথ, একটিই বেছে নিন:**
   - **খালি ডেটাবেস:** SQL Editor-এ `docs/ALL-MIGRATIONS.sql` পুরোটা paste করে একবারে চালান (001 → সর্বশেষ, ক্রমে)।
   - **আগে থেকে কিছু migration চালানো আছে:** শুধু নতুন ফাইলগুলো (`supabase/migrations/` থেকে, নম্বর অনুযায়ী) একটি একটি করে চালান। একই ফাইল দুবার চালাবেন না।
   - Migration যোগ হলে `npm run migrations:bundle` দিয়ে `docs/ALL-MIGRATIONS.sql` আবার বানানো হয়।
3. **Database → Extensions** থেকে `pg_cron` চালু করুন, তারপর **004 ফাইলের শেষ অংশ (`do $$ ... cron.schedule`)** আবার চালান।
   (না চালালে মাসিক obligation শুধু `/collect` খোলার সময় তৈরি হবে। কাজ চলবে, কিন্তু রাতের স্বয়ংক্রিয় তৈরি হবে না।)
4. **Authentication → URL Configuration:** `Site URL` = আপনার অ্যাপের ঠিকানা (production: `https://dmc-rust.vercel.app`, লোকালে `http://localhost:3000`)।
   ⚠️ জানা সমস্যা: Admin invite-এর পর পাসওয়ার্ড সেট করার পেজ এখনো নেই (Phase 2-এ ঠিক হবে)।
5. **Authentication → Providers → Email:** "Confirm email" চালু রাখুন। Public signup বন্ধ করুন (**Allow new users to sign up = off**), কারণ ব্যবহারকারী শুধু invite বা seed দিয়ে তৈরি হবে।
6. **Project Settings → API** থেকে URL, anon key ও service_role key নিন।

## ২. লোকাল সেটআপ
```bash
cp .env.example .env.local        # তিনটি মান বসান
npm install
npm run dev
node --env-file=.env.local scripts/seed-super-admin.mjs you@example.com "আপনার নাম"
```
`SUPABASE_SERVICE_ROLE_KEY` কখনো `NEXT_PUBLIC_` দিয়ে শুরু করবেন না, GitHub-এ তুলবেন না (`.env.local` ইতিমধ্যে `.gitignore`-এ)।

## ৩. Test
```bash
npm run test:db            # PGlite, কোনো সার্ভার লাগে না (RLS, আর্থিক নিয়ম, রিপোর্ট, ledger DELETE/TRUNCATE guard)
npm run test:unit          # টাকা ফরম্যাটিং (formatBDT)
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
- Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (শুধু Server)।
- PDF receipt-এর ফন্ট `next.config.ts`-এর `outputFileTracingIncludes` দিয়ে সঙ্গে যায়। Deploy-এর পর একটি receipt PDF খুলে বাংলা ঠিক আছে কি না দেখুন।
- Supabase Pro প্ল্যানে daily backup পাওয়া যায়। আর্থিক ডেটার জন্য এটা চালু রাখা উচিত।

## ৫. Go-live checklist
- [ ] সব migration (001 → সর্বশেষ, বর্তমানে 010) ক্রমে চলেছে, কোনো error নেই
- [ ] SQL Editor-এ `select has_table_privilege('service_role','public.payments','TRUNCATE');` → `false`
- [ ] Public signup বন্ধ, Site URL ঠিক
- [ ] Seed দিয়ে Super Admin তৈরি ও লগইন হয়েছে; অস্থায়ী পাসওয়ার্ড বদলানো হয়েছে
- [ ] একটি প্রতিষ্ঠান তৈরি → Admin invite → Admin লগইন
- [ ] Admin A লগইন করে Admin B-এর প্রতিষ্ঠানের কোনো ডেটা দেখতে পায় না (দুটি অ্যাকাউন্টে নিজে দেখুন)
- [ ] একটি ফি আদায় → PDF receipt → void → বকেয়া ফেরত
- [ ] একটি remittance জমা → Super Admin approve → Available কমেছে
- [ ] `service_role` key ব্রাউজারের Network ট্যাব বা সোর্সে কোথাও নেই (DevTools-এ `service_role` খুঁজে দেখুন)

## ৬. Design ও UI
- অনুমোদিত design: `design/*.dc.html` (ব্রাউজারে খুলুন)। `design/support.js` Kosh-এর নিজের বানানো preview shim, আসল design tool-এর runtime নয়।
- Component gallery: `npm run dev` চালিয়ে `http://localhost:3000/dev/ui` (production-এ 404)।
- থিম: `kosh-theme` cookie (light / dark / system), server-এ render হয় তাই flash হয় না।
