# Performance budget (Kosh)

> Standing rule (CLAUDE.md hard rule 12, MASTER-PROMPT §2 rule 13). এই ফাইলটা মাপা যায় এমন সীমা, কীভাবে মাপতে হবে, আর কোন phase কী যাচাই করবে — সেটা লিখে রাখে।
> লক্ষ্য: data বাড়লেও (10k শিক্ষার্থী, 100k পেমেন্ট) মূল পাতাগুলো **মাঝারি মানের Android ফোনে, 4G-তে, মোটামুটি 2–3 সেকেন্ডে ব্যবহারযোগ্য**।

## 1. Budgets (প্রতিটি PR এগুলো মানবে)

| # | কী | সীমা | কেন |
|---|---|---|---|
| B1 | List-এর page size | default **25**, সর্বোচ্চ **50** সারি; server-side (`.range()` + `count: "exact"` বা keyset) | পুরো table browser-এ আনা যাবে না |
| B2 | Unbounded select | **0টি**। প্রতিটি `select` হয় `.range()`/`.limit()`, নয়তো প্রমাণিতভাবে ছোট set (যেমন institutions, < 100) | data বাড়লে page ধীর হয় না |
| B3 | Totals / aggregates | **সব DB-তে** (NUMERIC, view বা SQL function)। JS-এ টাকা যোগ করা নিষেধ (exact `sumMoney` দিয়েও নয়, শুধু ছোট fixed set-এর display ছাড়া) | নির্ভুলতা + কম data transfer |
| B4 | Index | যে column-এ filter / sort / join হয়, তার index আছে; নতুন query = migration-এ index | 100k সারিতেও index scan |
| B5 | Queries per page | **≤ 8** Supabase round-trip, সব `Promise.all`-এ সমান্তরালে; **N+1 নিষেধ** (loop-এর ভেতরে query নয়) | 4G-তে প্রতিটি round-trip ~100–300 ms |
| B6 | Server time (TTFB, warm) | key page **≤ 800 ms** (p75, Vercel sin1 → Supabase) | 2–3 s লক্ষ্যের মধ্যে থাকতে |
| B7 | Client JS (first load, per route) | **≤ 200 kB gzip**; shared bundle **≤ 130 kB** | mid-range Android-এ parse/execute সময় |
| B8 | Heavy library | shared bundle-এ নয়। Chart (`recharts`), `exceljs`, `pdf-lib` শুধু server-এ বা `next/dynamic` দিয়ে lazy | প্রথম load হালকা রাখা |
| B9 | Mobile (Lighthouse, Moto G Power profile, Slow 4G) | **LCP ≤ 2.5 s**, **TBT ≤ 300 ms**, **CLS ≤ 0.1** | "2–3 s-এ usable" এর মাপকাঠি |
| B10 | Export | একবারে ≤ **20,000** সারি, 1,000-এর batch-এ পড়া; বেশি হলে filter চাইতে হবে | memory / function timeout |

## 2. কীভাবে মাপবেন

**Bundle size (প্রতিটি PR):** `npx next build` শেষে Next.js প্রতিটি route-এর "First Load JS" দেখায়। PR description-এ বদলানো route-গুলোর সংখ্যা দিন (আগে → পরে)।

**Query count / N+1 (code review):** page-এর loader পড়ে গুনুন; loop-এর ভেতরে `sb.from(...)` থাকলে বাতিল। Supabase Dashboard → *Query Performance* দিয়ে live-এ ধীর query দেখা যায় (শুধু পড়া, কিছু লেখা নয়)।

**Index:** scratch DB-তে `explain (analyze, buffers) <query>` — বড় table-এ `Seq Scan` থাকলে index লাগবে।

**Mobile:** Chrome DevTools → Lighthouse → Mobile (Slow 4G, 4× CPU throttle) Vercel preview URL-এ; বা `npx lighthouse <url> --preset=perf --form-factor=mobile`। LCP/TBT/CLS PR-এ লিখুন (যে পাতা বদলেছে)।

**Load test (Phase 8, আর বড় query বদলালে):**
- **শুধু আলাদা local বা scratch database-এ** — `supabase start` (Docker) বা একটা throwaway Postgres। **কখনো আসল Supabase project-এ synthetic/dummy data নয়** (hard rule 9)।
- সব migration চালান, তারপর একটা seed script দিয়ে synthetic data: 5 প্রতিষ্ঠান, **10k শিক্ষার্থী, 100k পেমেন্ট**, 12 মাসের obligation, কয়েকশো remittance। Script থাকবে `scripts/loadtest/` -এ, যেটা `DATABASE_URL`-এ `supabase.co` থাকলে **চলতে অস্বীকার করবে**।
- প্রতিটি key query-তে `explain analyze`; লক্ষ্য: list query ≤ 50 ms, aggregate function ≤ 200 ms (DB-র ভেতরে)।

## 3. কোন phase কী যাচাই করে

| Phase | যাচাই |
|---|---|
| 4b | এই নিয়ম + PR template check। Payment submissions: server-side pagination (25), tab count ও KPI DB function-এ (migration 015), নতুন index; export 1,000-এর batch-এ। |
| 4c | Reports: server-side pagination + DB aggregate; chart lazy-load; mobile pass-এ Lighthouse সংখ্যা। 4a-র JS-এ যোগফল (নিচে "জানা ঋণ") ঠিক করা। |
| 5 | Students / Collect / Fees: সব list paginated, search-এর index (`student_code`, নাম), class filter-এর index; কোনো N+1 নয়। |
| 6 | Settings/profile: ছোট পাতা, শুধু B5/B7। |
| 8 | Hardening: scratch DB-তে পূর্ণ load test (10k / 100k), প্রতিটি key query-র `explain analyze`, সব route-এর bundle টেবিল। |
| 9 | Deploy: Vercel region sin1 = Supabase region-এর কাছে কিনা যাচাই; production-এ Lighthouse। |

### জানা ঋণ (4a থেকে, 4c-তে ঠিক হবে)
- `loadInstitutionRows` / `loadPending` (Overview, Institutions) অপেক্ষমাণ remittance-এর যোগফল JS-এ `sumMoney` দিয়ে করে (exact, float নয়, কিন্তু B3 ভাঙে) এবং institutions list JS-এ paginate করে। Institution সংখ্যা ছোট (< 100), তাই এখন ঝুঁকি কম; 4c-তে DB function-এ সরানো হবে।
- `loadYearMonths` প্রতি institution-এর মাসিক সারি JS-এ যোগ করে (সর্বোচ্চ 12 × প্রতিষ্ঠান সংখ্যা)। একই সাথে 4c-তে।
- Legacy Institution Admin পাতা (`income-expense` ইত্যাদি) Phase 5-এ নতুন করে বানানোর সময় paginate হবে।

## 4. Free plan-এর সীমা (সৎ মূল্যায়ন)

এগুলো code দিয়ে পুরো ঠিক করা যায় না; plan বদলানোর সিদ্ধান্ত আপনার।

**Supabase Free**
- **Project pause:** এক সপ্তাহ যথেষ্ট database activity না থাকলে Free project pause হয়; তখন dashboard থেকে restore না করা পর্যন্ত app **পুরো বন্ধ** (ধীর নয়, বন্ধ)। ছুটির সময় এটা বাস্তব ঝুঁকি। Pro-তে pause হয় না।
- **Compute:** shared CPU, ~500 MB RAM (Nano)। 10k/100k data-তেও ঠিকমতো index থাকলে চলবে, কিন্তু একসাথে অনেক ব্যবহারকারী বা ভারী report-এ ধীর হবে।
- **Database 500 MB:** 100k পেমেন্ট + allocation + audit log মিলিয়ে কয়েক বছরে কাছাকাছি যেতে পারে; সীমা পেরোলে লেখা বন্ধ হতে পারে।
- **Backup:** Free-তে নিজে থেকে daily backup ডাউনলোডের সুবিধা নেই (Pro-তে 7 দিন)। আর্থিক data-র জন্য এটা performance-এর চেয়েও বড় ঝুঁকি।
- Pro: $25/মাস (একটা project, $10 compute credit সহ)।

**Vercel Hobby**
- **শর্ত:** Hobby plan শুধু **ব্যক্তিগত, non-commercial** ব্যবহারের জন্য। প্রতিষ্ঠানগুলোর টাকা পরিচালনার SaaS সম্ভবত commercial গণ্য হবে — go-live-এর আগে Pro ($20/মাস/সদস্য) বিবেচনা করুন। এটা performance নয়, শর্তের বিষয়।
- **Cold start:** কিছুক্ষণ কেউ না খুললে প্রথম request-এ server function আবার চালু হতে বাড়তি সময় লাগে (সাধারণত কয়েকশো ms থেকে ~1–2 s)। Fluid compute এটা কমায়, কিন্তু পুরো দূর করে না; Hobby ও Pro দুটোতেই থাকে, তাই plan বদলালেও এটা পুরো যাবে না।
- **Usage limit:** Hobby-তে সীমা পেরোলে বিল হয় না, feature **30 দিনের জন্য বন্ধ** হয়ে যেতে পারে।
- Function সময়সীমা 300 s, memory 2 GB — আমাদের export/PDF-এর জন্য যথেষ্ট।

**Region:** Vercel function `sin1` (Singapore)। Supabase project-ও Singapore-এ থাকলে প্রতি query ~1–5 ms; অন্য region-এ থাকলে প্রতি query-তে 50–200 ms যোগ হয় (B5-এর 8টা query-তে অনেক)। Phase 9-এ যাচাই হবে।

সূত্র (2026-12-15-এ দেখা): [Supabase: free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing), [Supabase: database-only cost](https://supabase.com/kb/faqs/platform/database-only-cost), [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Vercel function limits](https://vercel.com/docs/functions/limitations)।
