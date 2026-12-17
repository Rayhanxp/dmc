# Phase 6b — Super Admin-এর চারটি পাতা (plan: অনুমোদিত, "Approve as proposed"; নিচে §8-এ যা বাস্তবে বদলেছে)

শাখা: `claude/phase-6b-superadmin` (main `5b64ecb`, PR #29 merge থেকে)।
Mockup: আপনার দেওয়া চারটি board (Students, Financial summary, Income & expenses, Admin management)। নকশা হুবহু সেগুলোর মতো হবে, CMS look, bn/en, light/dark, 390 px।

**নিয়ম যা বদলাবে না**
- Super Admin শুধু দেখবেন। ব্যতিক্রম দুটি: হেড অফিসের খরচ (আগের মতোই প্রতিষ্ঠানের ভেতর থেকে) আর Admin management।
- প্রতি পাতায় query ≤ 6, গোনা হয় "layout + N" হিসেবে।
- সব list server-side paginated, আর সব মোট SQL-এ হিসাব হবে।
- টাকা `NUMERIC`। মাস ও দিনের সীমা Asia/Dhaka অনুযায়ী।
- কোনো demo data লাগবে না। Dev preview থাকবে শুধু `/dev/ui/*`-এ।

---

## 0. ছোট fix আগে: Reports → প্রতিষ্ঠান তুলনা থেকে মালিকের নিট সরানো
- Column আর CSV/Excel export থেকে `owner_net` বাদ যাবে (`src/lib/reports.ts`, `reports-view.tsx`)।
- View `v_institution_financials` আর তার test অপরিবর্তিত থাকবে; migration লাগবে না।
- Payments review panel-এর "এই প্রতিষ্ঠান থেকে আপনার নিট" থাকবে (আপনার সিদ্ধান্ত)।
- Unit/DB test আর `phase-5-4-money.md`-তে নোট যোগ হবে।

---

## 1. শিক্ষার্থী (সব প্রতিষ্ঠান) — `/students-all`
**Layout (mockup):**
- Header: শিরোনাম, "সব প্রতিষ্ঠান · শুধু দেখা", আর Export CSV।
- KPI তিনটি:
  - সক্রিয় শিক্ষার্থী (কয়টি প্রতিষ্ঠানে)
  - মোট বকেয়া (কতজন বকেয়াদার)
  - নিষ্ক্রিয় / পাস করা
- Status tab: সক্রিয় · নিষ্ক্রিয় · পাস করা · সব। প্রতিটিতে count, 6a-র shared Tabs component দিয়ে।
- Filter row:
  - Search: নাম, ID বা **ফোন**। ফোন দিয়ে খোঁজা যাবে, কিন্তু list-এ দেখাবে না।
  - প্রতিষ্ঠান
  - শ্রেণি: শুধু একটি প্রতিষ্ঠান বাছলে চালু হবে, কারণ শ্রেণি প্রতিষ্ঠানভেদে আলাদা। তার আগে disabled থাকবে, সঙ্গে "আগে প্রতিষ্ঠান বাছুন" hint।
  - "শুধু বকেয়া আছে"
- Table columns: শিক্ষার্থী (ছবি/initials, নাম, ID) · প্রতিষ্ঠান (নাম + code) · শ্রেণি (+ section) · শেষ পরিশোধ · বকেয়া (লাল / "পরিশোধিত") · দেখুন।
  - **অভিভাবকের ফোন নেই।**
  - ফোনে প্রতিটি সারি card হয়ে যাবে।
- "দেখুন" আগের read-only প্রোফাইলেই নিয়ে যাবে (`/institutions/[id]/students/[sid]`); প্রতিষ্ঠান-পাতার মতো একই view।
- Pagination: 50/পাতা (max 100), URL-এ state থাকবে।

**Query (layout + 4, ছবি থাকলে + 1 = 5):**
1. `sa_student_list(...)`: পাতার সারি, প্রতিটির বকেয়া SQL-এ, `total` window count।
2. `sa_student_overview(p_inst)`: status count, মোট বকেয়া, বকেয়াদার সংখ্যা, প্রতিষ্ঠান সংখ্যা।
3. প্রতিষ্ঠানের তালিকা (filter-এর জন্য; ছোট, ≤ শত)।
4. শুধু প্রতিষ্ঠান বাছলে: সেই প্রতিষ্ঠানের শ্রেণির তালিকা।
5. Storage: পাতার সব thumbnail একসঙ্গে sign (একটি call)।

**CSV:** `/api/students/export` সব প্রতিষ্ঠানের জন্য বাড়ানো হবে। আগের মতোই 1000 করে পড়বে, `EXPORT_MAX` পর্যন্ত, থামলে জানাবে। Column-এ প্রতিষ্ঠান code থাকবে।

---

## 2. আর্থিক সারসংক্ষেপ — `/financial-overview`
**Layout (mockup):**
- Header-এ 6a-র **PeriodControl**: আজ / এই সপ্তাহ / এই মাস / এই বছর / নিজে বাছুন। সঙ্গে সক্রিয় সময়সীমা আর Export CSV।
- KPI পাঁচটি:
  - আদায় করা ফি
  - প্রতিষ্ঠানের খরচ
  - হেড অফিসের খরচ ("আপনি দিয়েছেন")
  - প্রাপ্ত (অনুমোদিত জমা)
  - শিক্ষার্থীর বকেয়া (কতজন)
- "প্রতিষ্ঠান অনুযায়ী" table:
  - Columns: প্রতিষ্ঠান (link → প্রতিষ্ঠান-পাতা) · আদায় · প্রতিষ্ঠানের খরচ · হেড অফিসের খরচ · প্রাপ্ত · **প্রতিষ্ঠানের হাতে টাকা** (Cash still with institution) · শিক্ষার্থীর বকেয়া।
  - শেষে মোট সারি।
  - শিরোনামের পাশে নোট: "মালিকের নিট প্রতিটি প্রতিষ্ঠানের নিজের পাতায় দেখানো হয়, এখানে নয়।" **মালিকের নিট এ পাতায় নেই।**
- "মাস অনুযায়ী আদায় বনাম খরচ": CSS bar, chart library নয়, আর প্রতিটি মাসের নিচে অঙ্ক লেখা থাকবে। সময়সীমা এক মাসের কম হলে chart লুকানো থাকবে।

**কোন অঙ্ক কোন সময়ের:**
- আদায়, প্রতিষ্ঠানের খরচ, হেড অফিসের খরচ আর প্রাপ্ত: **বাছাই করা সময়ের**। বাতিল/voided আর reversed বাদ যাবে, আগের সব হিসাবের মতোই।
- **"প্রতিষ্ঠানের হাতে টাকা" আর "শিক্ষার্থীর বকেয়া": আজ পর্যন্ত মোট** (সময়-নিরপেক্ষ)। Header-এর নিচে ছোট লেখায় এটা বলা থাকবে।
  - "প্রতিষ্ঠানের হাতে টাকা" = Available = আদায় + অন্যান্য আয় − প্রতিষ্ঠানের খরচ − অনুমোদিত জমা। এটা আগের `v_institution_financials.available`; হেড অফিসের খরচ এখান থেকে কমে না।

**Query (layout + 1):** `financial_summary(p_from, p_to)`। এটি একটি SQL function, যা ফেরত দেয়:
- প্রতিষ্ঠানভিত্তিক সারি (`institution_period_totals` + `v_institution_financials.available` + বকেয়া, `institution_rows`-এর একই dues CTE ব্যবহার করে)
- মোট
- মাসভিত্তিক অঙ্ক (`report_monthly`-এর একই যোগফল, সব প্রতিষ্ঠান)

CSV-ও একই function থেকে আসবে।

---

## 3. আয় ও ব্যয় (সব প্রতিষ্ঠান) — `/income-expenses`
**Layout (mockup):**
- Header: "সব প্রতিষ্ঠান · শুধু দেখা। হেড অফিসের খরচ যোগ করুন প্রতিষ্ঠানের ভেতর থেকে।" সঙ্গে Export CSV।
- KPI চারটি (filter অনুযায়ী, SQL-এ হিসাব):
  - প্রতিষ্ঠানের খরচ (মাস · entry সংখ্যা)
  - হেড অফিসের খরচ ("আপনি দিয়েছেন")
  - অন্যান্য আয়
  - মোট খরচ (দুই দিকই)
- Tab: সব · খরচ · অন্যান্য আয় (count সহ)।
- Filter: প্রতিষ্ঠান · মাস · ক্যাটাগরি · কে দিয়েছে (যে কেউ / প্রতিষ্ঠান / হেড অফিস)।
  - ক্যাটাগরি: সব প্রতিষ্ঠানের ক্ষেত্রে seed করা **code** দিয়ে (যেমন বেতন, ভাড়া)। প্রতিষ্ঠান বাছলে সেই প্রতিষ্ঠানের নিজের ক্যাটাগরিগুলোও দেখাবে।
- Table columns: তারিখ · প্রতিষ্ঠান (code) · ধরন chip · ক্যাটাগরি · নোট · কে দিয়েছে chip · কে লিখেছে · পরিমাণ (− লাল / + সবুজ)।
  - বাতিল entry কাটা দাগসহ দেখা যাবে; মোট থেকে বাদ থাকবে।
- Pagination: 25/পাতা। **কোনো লেখার বোতাম নেই।**

**Query (layout + 3):**
1. `sa_finance_entries(...)`: পাতা + `total_count`।
2. `sa_finance_totals(...)`: চার KPI আর tab count, একই filter দিয়ে।
3. প্রতিষ্ঠান + ক্যাটাগরির তালিকা (filter-এর জন্য, একটি call)।

---

## 4. Admin management — `/admins`
**Layout (mockup):**
- Header: "কারা লগইন করতে পারবেন, আমন্ত্রণ দিন ও পরিচালনা করুন। পাসওয়ার্ড কখনো দেখানো বা রাখা হয় না।" সঙ্গে "Admin আমন্ত্রণ" বোতাম (ফোনে ফর্ম খোলে)।
- Tab: সব · প্রতিষ্ঠান admin · Super admin · নিষ্ক্রিয় (count সহ)।
- Table columns: ব্যক্তি (initials/ছবি, নাম, email) · ভূমিকা · প্রতিষ্ঠান (code; Super Admin হলে "সব") · অবস্থা · শেষ লগইন · কাজ।
  - অবস্থা: সক্রিয় · আমন্ত্রিত (পাসওয়ার্ড এখনো দেননি) · নিষ্ক্রিয়।
  - **কাজ:**
    - আমন্ত্রিত: "নতুন লিংক"। পুরোনো লিংক আর দেখানো সম্ভব নয়, কারণ লিংক কোথাও রাখা হয় না। mockup-এর "Copy"-র বদলে তাই নতুন লিংক তৈরি হবে।
    - সক্রিয়: "Reset লিংক" আর "নিষ্ক্রিয় করুন"।
    - নিষ্ক্রিয়: "আবার সক্রিয় করুন"।
    - নিজের সারিতে কোনো কাজ নেই। নিজের পাসওয়ার্ড বদল settings থেকে।
- ডান panel "নতুন admin-কে আমন্ত্রণ":
  - পুরো নাম, email, ভূমিকা, প্রতিষ্ঠান (শুধু Institution Admin হলে)।
  - "আমন্ত্রণ লিংক তৈরি" বোতাম। লিংক **একবারই দেখানো হয়**, শুধু Super Admin-কে, Copy বোতাম আর মেয়াদের লেখাসহ। SMTP mode-এ আগের মতো email যায়।
- "নিরাপত্তার নিয়ম" note: শেষ সক্রিয় Super Admin নিষ্ক্রিয় করা যায় না; প্রতিটি আমন্ত্রণ, reset আর অবস্থা বদল audit log-এ লেখা হয়।
- **Admin-কে অন্য প্রতিষ্ঠানে সরানো: এখন নেই** (পরে আপনাকে জিজ্ঞেস করব)।
- নিষ্ক্রিয় করতে confirm dialog-এ কারণ লাগবে (ঐচ্ছিক, ≤ 200 অক্ষর)।

**নিরাপত্তা:**
- নিষ্ক্রিয় admin প্রতিটি request-এ `is_active` check-এ আটকে sign-out হন (আগের নিয়ম)।
- নিষ্ক্রিয় admin-এর জন্য নতুন লিংক তৈরি করা যায় না।
- কোনো পাসওয়ার্ড বা লিংক DB-তে রাখা হয় না।
- Service role key শুধু server action-এ, role check-এর পরে (আগের মতো)।

**Query (layout + 2):**
1. `admin_list(p_tab, p_q, p_limit, p_offset)`: SECURITY DEFINER, শুধু Super Admin। `auth.users` থেকে email, শেষ লগইন আর email confirmed পড়ে। সারি, tab count আর `total` এক call-এ।
2. প্রতিষ্ঠানের তালিকা (dropdown)।

---

## 5. Migration `031_superadmin_pages.sql` (একটি; enum নেই, তাই আলাদা করে চালাতে হবে না)
| Function | ধরন | কী করে |
|---|---|---|
| `sa_student_list(p_inst, p_class, p_status, p_q, p_dues_only, p_limit, p_offset)` | read, invoker + SA check | `student_list`-এর একই বকেয়া হিসাব, সঙ্গে প্রতিষ্ঠান ও শ্রেণির নাম; guardian phone ফেরত দেয় না (শুধু search-এ মেলায়) |
| `sa_student_overview(p_inst)` | read | status count, মোট বকেয়া, বকেয়াদার |
| `financial_summary(p_from, p_to)` | read | সারি + মোট + মাস (অংশ 2 দেখুন) |
| `sa_finance_entries(...)`, `sa_finance_totals(...)` | read, definer + SA check | `finance_entries`-এর মতো, প্রতিষ্ঠান ঐচ্ছিক |
| `admin_list(...)` | read, definer + SA check | উপরে |
| `set_admin_active(p_user, p_active, p_reason)` | **write**, definer, audited | শুধু SA; নিজেকে নয়; Super Admin row `for update` lock করে **শেষ সক্রিয় Super Admin-কে নিষ্ক্রিয় করা যায় না** (দুই SA একসঙ্গে একে অপরকে নিষ্ক্রিয় করলেও) |
| `link_super_admin(p_user, p_full_name, p_actor)` | **write**, definer, audited | শুধু প্রশ্ন ১-এ "হ্যাঁ" হলে |

নতুন index: দরকার হলে `students (institution_id, status)` আর `expenses/other_income (entry date)`। আগে PGlite-এ `explain` করে দেখব, তারপর ঠিক করব।
কোনো নতুন table নেই; RLS অপরিবর্তিত।

**Test (PGlite, `supabase/tests/superadmin-pages.test.mjs`):**
- প্রতিটি function Institution Admin বা anon হলে `forbidden`।
- মোট = সারির যোগফল। বাতিল/voided/reversed বাদ যায়। Dhaka মাসের সীমা ঠিক থাকে।
- Search-এ ফোন মেলে, কিন্তু ফলাফলে ফোন নেই।
- শেষ Super Admin রক্ষা পায়: একা নিজেকে বা অন্যকে নিষ্ক্রিয় করা যায় না, আর concurrency test-এ দুই SA একসঙ্গে চেষ্টা করলেও একজন সক্রিয় থাকে।
- Audit row লেখা হয়। নিষ্ক্রিয় admin-এর `my_institution_id()` null হয়।

`sa-readonly.test.mjs` **জেনেশুনে আপডেট হবে**: অনুমোদিত write-এর তালিকায় শুধু `set_admin_active` (আর হ্যাঁ হলে `link_super_admin`) যোগ হবে। বাকি সব নতুন function read-only হিসেবে পরীক্ষিত হবে।

**SQL চালানোর ক্রম:** `031_superadmin_pages.sql` একটাই। আগে staging-এ, তারপর production-এ। `docs/ALL-MIGRATIONS*.sql` আবার তৈরি হবে।

## 6. অন্যান্য
- Sidebar: চারটি item-এর `ready: true` হবে। বাকি "শীঘ্রই" যেমন আছে থাকবে।
- `/dev/ui/sa-students`, `sa-finance`, `sa-income-expenses`, `sa-admins`: নমুনা দিয়ে mockup-এর সঙ্গে মিলিয়ে দেখার জন্য (production-এ 404)।
- Screenshot: bn/en × light/dark × 1440/390।
- Docs: এই ফাইল, `performance-budget.md` (প্রতি পাতার query সংখ্যা আর সময়), `STAGING.md`।
- Load test (PGlite): 10,000 শিক্ষার্থী আর 20,000 খরচ/আয়ের সারি দিয়ে প্রতিটি নতুন function-এর সময় মাপা হবে।

## 7. আপনার সিদ্ধান্ত লাগবে
1. **App থেকে নতুন Super Admin আমন্ত্রণ দেওয়া যাবে?** Mockup-এ ভূমিকা বাছার ঘর আছে।
   - প্রস্তাব: হ্যাঁ, তবে আলাদা confirm dialog থাকবে ("এই ব্যক্তি সব প্রতিষ্ঠানের সব কিছু দেখতে পারবেন")।
   - না হলে ঘরে শুধু Institution Admin থাকবে, আর নতুন Super Admin আগের মতো script দিয়ে যোগ করতে হবে।
2. **Students CSV-তে অভিভাবকের ফোন থাকবে?**
   - প্রস্তাব: না, list-এর মতোই। দরকারে প্রতিষ্ঠানের নিজের export-এ থাকে।
3. **নিষ্ক্রিয় করলে Supabase Auth-এও sign-in বন্ধ (ban) করব?**
   - প্রস্তাব: হ্যাঁ। এতে লগইনই হবে না; শুধু app-এর check-এর ওপর ভরসা থাকবে না।
   - আবার সক্রিয় করলে ban উঠে যাবে।
4. আর্থিক সারসংক্ষেপে "প্রতিষ্ঠানের হাতে টাকা" আর "বকেয়া" আজ পর্যন্ত মোট, বাকিগুলো বাছাই করা সময়ের। এভাবে ঠিক আছে?

**উত্তর (developer): "Approve as proposed"** — ১ হ্যাঁ (আলাদা confirm সহ), ২ না, ৩ হ্যাঁ (ban/unban), ৪ হ্যাঁ।

## 8. বাস্তবায়নে plan থেকে যা আলাদা হলো
- **CSV export:** `/api/students/export` বাড়ানো হয়নি। তিনটি আলাদা route, প্রতিটি শুরুতেই Super Admin check করে:
  `/api/export/sa-students` (100 করে পড়ে, সর্বোচ্চ 50,000 সারি, ফোন নেই), `/api/export/financial-summary`
  (সারি + মোট + সময়ের লেখা), `/api/export/sa-finance` (100 করে, সর্বোচ্চ 20,000)। সীমা ছুঁলে CSV-র শেষে লেখা থাকে।
  কারণ: পুরোনো route Institution Admin-এর RLS-নির্ভর; তাকে দুই ভূমিকার জন্য বাড়ালে ভুলে অন্য প্রতিষ্ঠানের সারি বেরোনোর ঝুঁকি।
- **Admin table:** "ভূমিকা" আর "প্রতিষ্ঠান" এক column-এ ("ভূমিকা · প্রতিষ্ঠান"), আর "নিষ্ক্রিয় করুন" শুধু icon (aria-label/title সহ)।
  1440 px-এ ডান panel-সহ table না ভেঙে আঁটানোর জন্য।
- **নিষ্ক্রিয়:** DB-তে `set_admin_active` আগে, তারপর Auth ban। Ban ব্যর্থ হলে DB বদল থাকে (app প্রতিটি request-এ
  আটকায়), আর toast-এ সতর্কবার্তা দেখায় — লুকানো হয় না।
- **Index:** `students (status)` আর `finance_categories (code)` যোগ হয়েছে (load test-এ seq scan নেই)।
- **Load test:** 10,000 শিক্ষার্থী আর 50,000 খরচ/আয়ের সারি (5.4-এর seed); ফল `performance-budget.md`-এ।

