# Client demo — STAGING only

শুধু **staging** Supabase project আর আলাদা একটা **staging Vercel project**। Production (Vercel project `dmc`, Supabase
`kbuebhmagvimmsskwavt`) এবং তার env কখনো ছোঁয়া হয় না। সব synthetic data যায় guarded `npm run staging:seed`
দিয়ে: চারটা guard (docs/STAGING.md §7), সঙ্গে demo-র জন্য পঞ্চম একটা check (service-role key-ও staging project-এর হতে হবে)।

> কাল demo হবে শুধু একটা link দিয়ে (ফোন, ট্যাবলেট বা যেকোনো ব্রাউজার)। কিন্তু **আজ** নিচের ধাপ ১–৪ PC থেকে
> (Git Bash) একবার করতে হবে, কারণ seed script চলে আপনার PC থেকে।

> **6e (migration 035, শিক্ষার্থী আইডি) থেকে:** প্রতিষ্ঠানের কোডের শেষ ৩ অঙ্ক 001–099 এবং ইউনিক হতে হবে।
> আগের demo কোড (PDC-901, MDP-902, KDC-903, SYN-901) এই সীমার বাইরে, তাই ওগুলো থাকা অবস্থায় 035 চালালে
> migration থেমে যায় (কিছুই বদলায় না) এবং কোন প্রতিষ্ঠান সমস্যা, সেটা লেখে। তাই ক্রম:
> 1. staging পুরো **Reset** (নিচে), Run 1 → 5 (`-5`-এ 035 আছে)।
> 2. তারপর `--demo --confirm`: এখন কোড **PDC-091 / MDP-092 / KDC-093**, ছোট seed **SYN-099**।
> আইডি যেমন হবে: PDC-091-এর প্রথম শিক্ষার্থী `91-26-0001`।

## ১. Staging Vercel project (একবার)

এখনকার অবস্থা (Vercel API থেকে পড়া, কিছু বদলানো হয়নি): Vercel-এ মাত্র একটা project আছে, `dmc`। এটাই production:
তার env শুধু Production target-এ, আর `NEXT_PUBLIC_KOSH_ENV` নেই। **কোনো staging deployment এখনো নেই।**

নতুন project (production project-এর কোনো setting বা env বদলাবেন না):

1. vercel.com → **Add New… → Project** → GitHub repo `Rayhanxp/dmc` → **Import**।
2. **Project Name**: `cms-staging` (বা পছন্দমতো; URL হবে `https://<name>.vercel.app`)। Framework: Next.js (নিজেই ধরবে)।
   Root directory আর build command যেমন আছে থাক।
3. একই পাতায় **Environment Variables** খুলে নিচের ৭টা নাম দিন। মান আপনি নিজে paste করবেন; সব মান **staging**
   Supabase project-এর (Project Settings → API), production-এর নয়।

   | Name | কী দেবেন |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | staging project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | staging anon / publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | staging service_role / secret key (Vercel-এ **Sensitive** চিহ্ন দিন) |
   | `NEXT_PUBLIC_SITE_URL` | `https://<name>.vercel.app` (ধাপ ২-এর নাম) |
   | `AUTH_EMAIL_MODE` | `link` |
   | `NEXT_PUBLIC_KOSH_ENV` | `staging` (এটাই কমলা STAGING badge চালু করে) |
   | `KOSH_ENV` | `staging` |

   `STAGING_DATABASE_URL` আর `STAGING_PROJECT_REF` Vercel-এ **দেবেন না**: এগুলো শুধু PC-র seed script-এর জন্য।
4. **Deploy**। `NEXT_PUBLIC_*` মান build-এর সময় app-এ বসে যায়। তাই পরে কোনো env বদলালে **Deployments → … → Redeploy** করতে হবে।
5. **Deployment Protection** (Settings → Deployment Protection): production project-এ "Vercel Authentication — Standard
   Protection" চালু আছে; নতুন project-এও সাধারণত এটাই থাকে। Standard-এ `https://<name>.vercel.app` (production domain)
   login ছাড়া খোলে, কিন্তু প্রতিটা deployment-এর লম্বা URL (`<name>-abc123-….vercel.app`) Vercel login চায়।
   **Demo-তে সবসময় ছোট `https://<name>.vercel.app` link দিন।** "All Deployments" বা Password Protection বেছে নেবেন না।
6. Staging Supabase → **Authentication → URL Configuration**: Site URL = `https://<name>.vercel.app`, Redirect URLs-এ
   `https://<name>.vercel.app/**` যোগ করুন (`http://localhost:3000/**` রাখতে পারেন)। Sign-ups বন্ধই থাকবে।
7. যাচাই: ফোনে **private / incognito** window-এ `https://<name>.vercel.app/login` খুলুন।
   - Vercel login চাইলে protection বেশি কড়া। Standard-এ নামিয়ে আনুন।
   - পাতার নিচে কোণে কমলা **"STAGING · test data"** badge থাকতে হবে (`src/app/layout.tsx`, শুধু `NEXT_PUBLIC_KOSH_ENV=staging` হলে দেখায়)।
     না থাকলে env-টা ঠিক করে Redeploy করুন।

> Staging Vercel `main` থেকে deploy করে, তাই staging DB-তে 034 পর্যন্ত সব migration লাগবে (dry run না থাকলে থামে)। আগে Run 1–4 চালিয়ে থাকলে শুধু `docs/ALL-MIGRATIONS-5.sql` (033 + 034) চালান।
> পরে `main`-এ নতুন migration-ওয়ালা phase merge হলে staging Vercel-ও নিজে নিজে নতুন code deploy করবে। তাই
> merge-এর পরে staging DB-তেও সেই SQL চালাতে হবে। Production-এর মতো একই নিয়ম।

## ২. Staging DB পরিষ্কার শুরু (একবার, destructive: আপনি নিজে করবেন)

Client-এর সামনে শুধু demo-র ৩টা প্রতিষ্ঠান দেখানো উচিত। staging-এ আগের SYN-099 বা আসল ৫টার কপি থাকলে সেগুলোও Super
Admin পাতায় দেখা যাবে; dry run সেটা "Note: staging also has …" লিখে জানায়। পরিষ্কার শুরু = নিচের **Reset** অংশ।

## ৩. Demo data (PC, Git Bash, repo folder-এ)

```bash
git fetch origin && git checkout claude/gracious-darwin-ke0awx && git pull
```

```bash
npm ci
```

```bash
npm run staging:seed -- --demo
```

Dry run চলে: guard, marker, migration (034 পর্যন্ত), staging Super Admin আছে কিনা সব দেখে plan দেখায়, কিছু লেখে না। এরপর:

```bash
npm run staging:seed -- --demo --confirm
```

এটা যা তৈরি করে, সব একটা transaction-এ:
- Demo accounts (Auth-এ, password ছাড়া)।
- ৩টা প্রতিষ্ঠান, ৭৬ জন ছাত্র, জুলাই থেকে এখন পর্যন্ত মাসিক fee।
- Payment, expense আর remittance।

শেষে database-এর নিজের হিসাব (`v_institution_financials`) script-এর হিসাবের সঙ্গে মেলায়। না মিললে পুরোটা rollback করে।

## ৪. Demo accounts আর password

| ভূমিকা | Email (reserved domain, কোনো mail যায় না) |
|---|---|
| Super Admin (demo) | `demo.owner@example.com` |
| Institution Admin — PDC-091 Padma Demo College | `demo.padma@example.com` |
| Institution Admin — MDP-092 Meghna Demo Polytechnic | `demo.meghna@example.com` |
| Institution Admin — KDC-093 Karnaphuli Demo School & College | `demo.karnaphuli@example.com` |

6g থেকে প্রত্যেক demo account-এর একটা Admin ID-ও আছে (migration 037 নিজে দেয়; demo Super Admin সাধারণত `S0x`,
প্রতিষ্ঠানের admin `A09101`, `A09201`, `A09301`)। `--demo-password` শেষে প্রতিটা account-এর ID print করে; লগইন পাতায় সেটা দিয়ে ঢুকুন।

এগুলো আপনার আসল account থেকে আলাদা। Script এই ৪টা ছাড়া অন্য কোনো email-এর password ছোঁয় না। Password আপনি নিজে টাইপ করবেন;
এটা screen-এ দেখা যায় না, কোথাও print বা file-এ লেখা হয় না:

```bash
read -s -p "Demo password: " DEMO_PASSWORD; echo; export DEMO_PASSWORD
```

```bash
npm run staging:seed -- --demo-password all
```

প্রতিটা account-এ password বসায়, একবার sign-in করে পরীক্ষা করে, তারপর `mark_password_set` ডাকে, যাতে প্রথম login-এ নতুন password না চায়।
একটা account আলাদা করে: `--demo-password demo.padma@example.com`।
শেষে `unset DEMO_PASSWORD`।

## ৫. প্রত্যাশিত সংখ্যা (screen-এ মিলিয়ে নিন)

Local Postgres-এ পুরো seed চালিয়ে নিচের সংখ্যা পাওয়া গেছে, আর database-এর হিসাবের সঙ্গে মিলেছে।
Staging-এ `--demo --confirm` চালালে একই সংখ্যা আসবে, যে মাসেই চালান।
যেকোনো সময় শুধু-পড়া check: `npm run staging:seed -- --demo-totals`।

| | PDC-091 | MDP-092 | KDC-093 | মোট |
|---|---:|---:|---:|---:|
| ছাত্র | 26 | 22 | 28 | 76 |
| Collections (আদায়) | ৳ 2,62,300 | ৳ 1,68,200 | ৳ 3,02,500 | ৳ 7,33,000 |
| Other income | ৳ 12,500 | ৳ 3,000 | ৳ 18,000 | ৳ 33,500 |
| Expenses (প্রতিষ্ঠান দিয়েছে) | ৳ 94,700 | ৳ 57,100 | ৳ 1,03,700 | ৳ 2,55,500 |
| Remitted (approved) | ৳ 95,000 | ৳ 60,000 | ৳ 1,45,000 | ৳ 3,00,000 |
| Pending | ৳ 25,000 | — | — | ৳ 25,000 |
| **Available** | ৳ 85,100 | ৳ 54,100 | ৳ 71,800 | ৳ 2,11,000 |
| **Can remit (cap = Available − Pending)** | ৳ 60,100 | ৳ 54,100 | ৳ 71,800 | ৳ 1,86,000 |
| HQ expense | — | — | ৳ 8,000 | ৳ 8,000 |
| **Owner's net (approved − HQ)** | ৳ 95,000 | ৳ 60,000 | ৳ 1,37,000 | ৳ 2,92,000 |
| বকেয়া (dues) | ৳ 34,000 | ৳ 21,300 | ৳ 34,900 | ৳ 90,200 |

যা যা আছে:
- PDC-091-এ: একটা **VOID** receipt (৳ 1,000, "Wrong amount entered by mistake"); একটা **waiver** (এই মাসের tuition ৳ 1,500, কারণ "family hardship");
  এই মাসের exam fee (একটা class); একটা **PENDING** remittance ৳ 25,000 (live approve-এর জন্য)।
- MDP-092-এ একটা **reversed** remittance (PS-0002, ৳ 20,000)।
- KDC-093-এ একটা **head-office expense** ৳ 8,000।
- ৬ জনের opening balance (প্রতি প্রতিষ্ঠানে ২ জন)।
- বিভিন্ন ধরনের ছাত্র: পুরো পরিশোধ, ১–২ মাস বাকি, আংশিক বাকি, শুধু ভর্তির টাকা দিয়েছে।

নিয়ম ৪-এর কারণে একটা সীমা আছে, যা আগেই ঠিক করা: সব money-write app-এর নিজস্ব function দিয়ে হয়, আর সেগুলো `now()` ব্যবহার করে।
- তাই সব receipt আর approval-এর তারিখ **seed চালানোর দিন**।
- মাসিক চার্টে আদায় আর remittance-received শুধু এই মাসে দেখাবে।
- Expense-এর মাসগুলো ছড়ানো থাকবে।
- Fee-র মাস, বকেয়ার "oldest" মাস আর remittance-এর period সঠিকভাবে পেছনের মাসের।

## ৬. Live demo-র জন্য ফাঁকা রাখা জিনিস

- PDC-091-এ এই মাসের **বেতন (salary) expense** রেকর্ড করা হয়নি।
- নতুন ছাত্র ভর্তি, partial payment আর নতুন remittance জমা: সবই খালি রাখা।
- Local DB-তে এই ধাপগুলো চালিয়ে দেখা হয়েছে (rollback করে):
  - নতুন ছাত্র ভর্তি, তারপর ৳ 2,000 আংশিক payment।
  - ৳ 14,000 বেতন খরচ।
  - ৳ 30,000 remittance জমা।
  - Super Admin দুটো pending (৳ 25,000 আর ৳ 30,000) approve করেছে।
  - ফল: PDC-091 Available ৳ 18,100, owner's net (মোট) ৳ 3,47,000।

## ৭. Demo script (৫–৭ মিনিট)

দুটো tab বা দুটো ডিভাইস রাখুন: A = `demo.padma@example.com`, B = `demo.owner@example.com`। Link: `https://<name>.vercel.app`।

1. **(০:০০) Login** (A, Institution Admin)। কোণে STAGING badge দেখিয়ে বলুন: "এটা test data"।
   বাংলা/English toggle একবার দেখান।
2. **(০:৩০) Dashboard**: আজকের আদায়, বকেয়া, কার কাছে সবচেয়ে বেশি বাকি।
3. **(১:১৫) Students → Add student**: নতুন ছাত্র ভর্তি, class বেছে নিলে fee নিজে বসে যায়।
4. **(২:০০) সেই ছাত্রের Take payment**: আংশিক টাকা নিন, receipt খুলুন (PDF, receipt number `PDC-…`)।
   - Payments তালিকায় আগের VOID receipt-টা দেখান: "ভুল হলে মুছে ফেলা যায় না, কারণসহ void হয়"।
5. **(৩:০০) Dues**: বকেয়ার তালিকা, waiver-টা দেখান।
6. **(৩:৩০) Income & expenses → Add expense**: এই মাসের বেতন ৳ 14,000। "Can remit" কমে গেল, সেটা দেখান।
7. **(৪:১৫) Submit remittance**: ৳ 30,000 (cap-এর বেশি দিলে app থামায়, চাইলে দেখাতে পারেন)।
8. **(৪:৪৫) B-তে Super Admin Overview**: ৩টা প্রতিষ্ঠান একসঙ্গে, pending remittance।
   - Payment submissions-এ গিয়ে দুটো approve করুন। Owner's net বেড়ে গেল।
   - Reversed tab-এ MDP-092-এর reversal দেখান।
9. **(৫:৪৫) Institutions → KDC-093**: head-office expense, owner's net। তারপর Reports / Audit log, সব কাজ কে কখন করেছে।

## Reset (demo আবার নতুন করে: ~১৫ মিনিট, destructive, শুধু staging)

1. Supabase dashboard-এ **staging** project খুলুন। উপরে project নাম আর ref দেখে নিশ্চিত হোন যে এটা production `kbuebhmagvimmsskwavt` নয়।
2. পুরো DB খালি করুন। দুটো উপায়:
   - **Project Settings → General → Delete project**, তারপর STAGING.md §১ অনুযায়ী নতুন project। নতুন হলে ref আর key বদলাবে:
     - `.env.staging` আর staging Vercel project-এর env (ধাপ ১.৩) আপডেট করুন।
     - তারপর Redeploy করুন।
   - অথবা Supabase-এর database reset (যদি আপনার plan-এ থাকে)।
3. STAGING.md §২: SQL Editor-এ Run 1 → 5 (`docs/ALL-MIGRATIONS.sql`, `-2`, `-3`, `-4`, `-5`), cron SQL, তারপর `docs/staging/staging-marker.sql`।
4. Auth settings (STAGING.md §৩ + ওপরের ধাপ ১.৬)।
5. STAGING.md §৬: staging Super Admin (আপনার নিজের staging account)।
6. ওপরের ধাপ ৩ আর ৪ (`--demo --confirm`, `--demo-password all`)।

ছোট rehearsal-এর পরে reset লাগে না। Live demo-তে যোগ হওয়া জিনিস (নতুন ছাত্র, payment ইত্যাদি) রয়ে যায়, আর `--demo-totals` তখনকার সংখ্যা দেখায়।
Demo ঠিক শুরুর অবস্থায় ফিরিয়ে আনতে চাইলে পুরো Reset করতে হবে, কারণ ledger-এর কিছু মোছা যায় না (নিয়ম ২)।
