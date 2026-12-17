# PR 5.4 — আয়-খরচ (দুই দিক থেকে) আর মালিকের কাছে টাকা জমা

Migration: `supabase/migrations/027_expenses_both_sides.sql` (একটিই ফাইল; কিছুই একা চালাতে হয় না — `paid_by` text CHECK, enum নয়)।

## ১. টাকার নিয়ম (developer-এর brief, অপরিবর্তিত)
- প্রতিটি খরচের `paid_by`: `institution` (প্রতিষ্ঠান নিজের টাকা থেকে) বা `headquarters` (হেড অফিস নিজের টাকা থেকে)।
- **হাতে থাকা টাকা (Available)** = আদায় + অন্যান্য আয় − **প্রতিষ্ঠানের** খরচ − অনুমোদিত জমা (reversed বাদ)। হেড অফিসের খরচ এটা কমায় না।
- **সর্বোচ্চ পাঠানো/খরচ (cap)** = Available − অপেক্ষমাণ জমা। Institution Admin-এর খরচ ও জমা দুটোই এই cap মানে; হেড অফিসের খরচ cap মানে না।
- **মালিকের নিট** = অনুমোদিত জমা (reversed বাদ) − হেড অফিসের খরচ (বাতিল বাদ)।
- উদাহরণ (DB test-এ হুবহু): আদায় ১,০০,০০০; বেতন (প্রতিষ্ঠান) ১০,০০০; জমা অনুমোদিত ৯০,০০০; হেড অফিসের ভাড়া ৩০,০০০ ⇒ Available ০, মালিকের নিট ৬০,০০০, মোট খরচ ৪০,০০০।

## ২. কে কী পারে (SECURITY DEFINER function-এ যাচাই)
| কাজ | Institution Admin | Super Admin |
|---|---|---|
| খরচ যোগ (`record_expense`) | শুধু `institution`, নিজের প্রতিষ্ঠান, cap-এর মধ্যে | শুধু `headquarters`, প্রতিষ্ঠান বলে দিতে হয়, cap নেই |
| অন্যান্য আয় যোগ (`record_income`) | হ্যাঁ | না |
| খরচ বাতিল (`void_expense`) | শুধু নিজে যেটা লিখেছেন | যেকোনো খরচ (developer-এর সিদ্ধান্ত) |
| আয় বাতিল (`void_income`) | শুধু নিজে যেটা লিখেছেন; জমায় টাকা আটকে থাকলে নয় | না (developer-এর সিদ্ধান্ত) |
| ক্যাটাগরি যোগ / চালু-বন্ধ | নিজের প্রতিষ্ঠানের | যে প্রতিষ্ঠানের পাতায় আছেন |

বাতিলের কারণ ≥ ১০ অক্ষর (খরচ ও আয় দুটোতেই); কিছু মোছা হয় না; সব audited। বাতিল row তালিকায় থাকে, কাটা দাগসহ, কে কেন বাতিল করেছে লেখা।

## ৩. ক্যাটাগরি (প্রতিষ্ঠান-ভিত্তিক)
- `finance_categories`: প্রতিটি প্রতিষ্ঠানের জন্য built-in — খরচ: বেতন, ভাড়া, বিদ্যুৎ-পানি-গ্যাস, সরঞ্জাম, রক্ষণাবেক্ষণ, যাতায়াত, অনুষ্ঠান, অন্যান্য; আয়: অনুদান, ভাড়া থেকে আয়, অন্যান্য। নতুন প্রতিষ্ঠানে trigger দিয়ে নিজে থেকেই তৈরি।
- নিজের নাম দিয়ে আরও যোগ করা যায় (২–৬০ অক্ষর, একই নাম দুবার নয়)। মোছা যায় না, শুধু বন্ধ; পুরনো এন্ট্রি তার ক্যাটাগরি রাখে (এন্ট্রির `category_id` বদলানো যায় না)।
- পুরনো এন্ট্রি (027-এর আগে, text `category`/`source`): built-in নামের সাথে মিললে সেটা, না মিললে ওই নামে নতুন ক্যাটাগরি। Production-এ এখন ০টি খরচ ও ০টি অন্যান্য আয় (read-only query দিয়ে দেখা), তাই কিছু বদলায় না।

## ৪. Screens
- **Institution Admin → আয় ও ব্যয়** (mockup অনুযায়ী): ৪ কার্ড, সব/ব্যয়/অন্যান্য আয় tab, মাস/খাত/কে দিয়েছে filter, মাসের সারাংশ (প্রতিষ্ঠান, হেড অফিস, মোট, আয়), তালিকা (তারিখ, ধরন, খাত, নোট, কে দিয়েছে + কে লিখেছে, পরিমাণ, বাতিল), CSV, server pagination (২৫)।
- **Super Admin → প্রতিষ্ঠান → ব্যয় tab:** একই তালিকা component; হেড অফিসের খরচ যোগ, যেকোনো খরচ বাতিল, ক্যাটাগরি। সারসংক্ষেপ tab-এ মালিকের নিট কার্ড (৩ লাইন)।
- **Super Admin → সারসংক্ষেপ:** মোট (পাওয়া, হেড অফিস, নিট) + প্রতিষ্ঠানভিত্তিক সারি (`owner_net_overview`)।
- **Institution Admin → মালিকের কাছে টাকা জমা:** হিসাবের লাইন (আদায় + আয় − খরচ − অনুমোদিত = Available; অপেক্ষমাণ; এখন পাঠানো যায়), ফর্ম (পরিমাণ, তারিখ, মাধ্যম, রেফারেন্স, নোট; request id দিয়ে idempotent; cap-এর বেশি নয়), ইতিহাস (অপেক্ষমাণ/অনুমোদিত/প্রত্যাখ্যাত/ফেরত নেওয়া)।
- **Super Admin → পেমেন্ট জমা → review:** প্রতিষ্ঠানের Available/অপেক্ষমাণ/cap আর মালিকের নিট (হেড অফিসের খরচসহ)।
- **রিপোর্ট:** "প্রতিষ্ঠানের খরচ" ও "হেড অফিস দিয়েছে" আলাদা column; নিট = আয় − দুটোই। প্রতিষ্ঠান রিপোর্টে মালিকের নিট।
- একই মাসের সংখ্যা দুই দিকেই এক: দুই পাতাই একই `finance_summary` function পড়ে (DB test এটা মিলিয়ে দেখে)।

## ৫. Rollback
- **Code আর DB একসাথে যায়:** 027 পুরনো `record_expense(text, …)` / `record_income(text, …)` signature drop করে। তাই 027 চালানোর পরপরই এই PR-এর app deploy করুন; পুরনো app 027-এর সাথে খরচ/আয় লিখতে পারবে না (ভুল data লেখে না — function না পেয়ে error দেয়)।
- **ফেরাতে (কোনো হেড অফিসের খরচ লেখা না হয়ে থাকলে):** code আগের deployment-এ, তারপর DB-তে একটি নতুন migration (আগের সংজ্ঞাগুলো এই ফাইলগুলো থেকে):
  - drop: `owner_net_overview()`, `finance_summary(uuid, date)`, `finance_entries(...)`, `add_finance_category`, `set_finance_category_active`, `_entry_category`, `_category_inst`, `_can_read_institution`, `institution_period_totals(date, date, uuid)`, নতুন `record_expense(uuid, …)` ও `record_income(uuid, …)`।
  - আবার তৈরি: `_financials`, `void_expense`, `void_income` ← 005; `record_income` ← 007; `record_expense` ← 011; `report_monthly` ← 017; `institution_period_totals(date, date)` ← 018b; `institution_view` ← 026; `v_monthly_summary` ← 006; `v_institution_financials` ← 005 (027 শেষে দুটো column যোগ করেছে, তাই `create or replace` চলবে না — আগে নির্ভরশীল object সহ drop করে আবার তৈরি)।
  - নতুন column (`paid_by`, `category_id`), `finance_categories` আর trigger রেখে দেওয়া নিরাপদ (পুরনো code পড়ে না; `category_id`-এর NOT NULL থাকলে পুরনো `record_*` insert আটকাবে, তাই NOT NULL তুলে দিতে হবে)।
- **হেড অফিসের খরচ লেখা হয়ে গেলে rollback করবেন না:** পুরনো `_financials` সেগুলোকে প্রতিষ্ঠানের খরচ ধরবে, Available ভুল কমবে। তখন সামনে ঠিক করুন। কোনো ledger row মোছা হয় না।

## ৬. Load test-এ পাওয়া (নিয়ম ৭, এই PR-এ ঠিক করা)
Perf seed-এ এবার প্রতিটি প্রতিষ্ঠানে ৮,০০০ খরচ, ২,০০০ আয়, ৬০টি অনুমোদিত জমা যোগ হয়েছে। তাতে তিনটি পুরনো অদক্ষতা ধরা পড়ল। 027 এখনো কোথাও চালানো হয়নি, তাই 027-এর মধ্যেই ঠিক করা হলো:
- `_financials` (005 থেকে): CTE inline হয়ে payments-এর sum প্রতিটি column-এর জন্য আবার চলছিল → `materialized`। এক প্রতিষ্ঠানে ৫৬ থেকে ১৩ ms (Postgres)। এর ফলে void payment, খরচ লেখা আর জমা — সবই দ্রুত হলো।
- `v_institution_financials`: একই সমস্যা (collections তিনবার) → `offset 0` fence। ৩৫ থেকে ১২ ms।
- `institution_period_totals` (014/026): `institution_view` এক প্রতিষ্ঠান চাইলেও সব প্রতিষ্ঠানের হিসাব করত → নতুন optional `p_inst`। আগের ২-argument call যেমন ছিল তেমনই চলে।
- ফল: `institution_view` Postgres-এ ৩০৫ থেকে ১৯৯ ms। বাকির বেশিরভাগ `student_overview` (৫.৩c থেকেই, budget-এর মধ্যে)।

## ৭. যা জানা আছে (নিয়ম ৭)
- Super Admin overview আগে থেকেই ৬-এর বেশি query চালায় (`loadInstitutionRows` ৪ + আগের মাসের আদায় + অপেক্ষমাণ + মাসগুলো); মালিকের নিট আরও ১টি (একই parallel wave)। মোট layout + ৮। কমানো backlog-এ (একটি `overview_data` function), এই PR-এ নয়।
- Institution Admin dashboard (`dashboard/page.tsx`) এখনো legacy (i18n allowlist-এ শেষ ফাইল); "মোট ব্যয়" সেখানে প্রতিষ্ঠানের খরচ মাত্র — 027-এর সংজ্ঞার সাথে মেলে।

> **6a আপডেট:** Super Admin Overview-তে মালিকের নিট আর দেখানো হয় না (card ও table সরানো; `loadOverview` আর পড়ে না)। শুধু প্রতিষ্ঠানের নিজের পাতায় (সারসংক্ষেপ ও ব্যয় tab)। SQL ও test অপরিবর্তিত। দেখুন `phase-6-polish.md`।

> **6b আপডেট:** রিপোর্ট → প্রতিষ্ঠান তুলনা (পাতা ও CSV/Excel) থেকেও মালিকের নিট সরানো হয়েছে, কারণ এটা একাধিক প্রতিষ্ঠানের পাশাপাশি তুলনা। থাকে: প্রতিষ্ঠানের নিজের পাতা (সারসংক্ষেপ, ব্যয় tab) আর পেমেন্ট জমা → review panel (একটি প্রতিষ্ঠানের প্রসঙ্গে)। `v_institution_financials.owner_net` ও test অপরিবর্তিত।
