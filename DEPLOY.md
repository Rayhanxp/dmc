# Kosh – চালু করার নির্দেশিকা (Windows + Git Bash)

## ১. Supabase প্রজেক্ট
1. supabase.com-এ নতুন project খুলুন (Region: Singapore সবচেয়ে কাছের)।
2. **SQL Editor**-এ `supabase/migrations/` ফোল্ডারের ফাইলগুলো **নম্বর অনুযায়ী ক্রমে** (001 → 008) একটি একটি করে চালান।
3. **Database → Extensions** থেকে `pg_cron` চালু করুন, তারপর **আবার 004 ফাইলের শেষ অংশ (`do $$ ... cron.schedule`)** চালান।
   (না চালালে মাসিক obligation শুধু `/collect` খোলার সময় তৈরি হবে। কাজ চলবে, কিন্তু রাতের স্বয়ংক্রিয় তৈরি হবে না।)
4. **Authentication → URL Configuration:** `Site URL` = আপনার অ্যাপের ঠিকানা (লোকালে `http://localhost:3000`)। এটা না দিলে Admin invite-এর লিংক কাজ করবে না।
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
npm run test:db            # PGlite, কোনো সার্ভার লাগে না (RLS, আর্থিক নিয়ম, রিপোর্ট)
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
- Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (শুধু Server)।
- PDF receipt-এর ফন্ট `next.config.ts`-এর `outputFileTracingIncludes` দিয়ে সঙ্গে যায়। Deploy-এর পর একটি receipt PDF খুলে বাংলা ঠিক আছে কি না দেখুন।
- Supabase Pro প্ল্যানে daily backup পাওয়া যায়। আর্থিক ডেটার জন্য এটা চালু রাখা উচিত।

## ৫. Go-live checklist
- [ ] ৮টি migration ক্রমে চলেছে, কোনো error নেই
- [ ] Public signup বন্ধ, Site URL ঠিক
- [ ] Seed দিয়ে Super Admin তৈরি ও লগইন হয়েছে; অস্থায়ী পাসওয়ার্ড বদলানো হয়েছে
- [ ] একটি প্রতিষ্ঠান তৈরি → Admin invite → Admin লগইন
- [ ] Admin A লগইন করে Admin B-এর প্রতিষ্ঠানের কোনো ডেটা দেখতে পায় না (দুটি অ্যাকাউন্টে নিজে দেখুন)
- [ ] একটি ফি আদায় → PDF receipt → void → বকেয়া ফেরত
- [ ] একটি remittance জমা → Super Admin approve → Available কমেছে
- [ ] `service_role` key ব্রাউজারের Network ট্যাব বা সোর্সে কোথাও নেই (DevTools-এ `service_role` খুঁজে দেখুন)
