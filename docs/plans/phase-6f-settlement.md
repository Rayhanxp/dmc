# Phase 6f — মালিকের মাসিক হিসাব (owner's monthly settlement statement) (plan)

**Status: অনুমোদিত, একটা বদলসহ: A + C দুটোই এই phase-এ (মাস-tag এখনই)।**
Q1: এখনকার status ধরে হিসাব, সঙ্গে "পরে সংশোধিত" চিহ্ন। Q2: A + C। Q3: method/reference যেমন আছে থাকবে, ইতিহাস ও CSV-তে দেখাবে। Q4: IA নিজের হিসাব দেখবে, শুধু পড়ার জন্য।
Branch: `main` (`84bee38`, 6e merged) থেকে। পরের খালি migration নম্বর: **036**।

## 0. Inventory (আজ কী আছে)

| বিষয় | কোথায় | এখনকার অবস্থা |
|---|---|---|
| Remittance table | `remittance_submissions` (005, 011, 018a/b) | `amount`, `status` (pending / approved / rejected / reversed), `submitted_at`, `reviewed_at`, `ps_no` (PS-0001…), **`method`** (cash/bkash/nagad/bank/other), **`paid_on`**, **`reference`** (3–60 অক্ষর, duplicate আটকানো), **`period`** (মাস-tag, column আছে কিন্তু 5.4 থেকে UI `null` পাঠায়), `note` |
| Approval | `remittance_approvals` (005) | প্রতি submission-এ একটা, `approved_at`; insert-only ledger |
| Reversal | `remittance_reversals` (018b) | `reversed_at`, কারণ ≥ 10 অক্ষর; submission-এর status `reversed` হয়ে যায়, approval row থাকে |
| Available | `_financials` / `v_institution_financials` (027) | Available = collections + other income − institution-paid expenses − approved remittance (সব সময়ের, এখনকার status অনুযায়ী) |
| Cap | `submit_remittance` (018b), `review_remittance` (016) | submit-এর সময় amount ≤ Available − Pending; approve-এর সময় আবার check হয়। Head-office expense Available-এ ধরা হয় না |
| Method/reference | `remitSchema` + submit form | **method আবশ্যক, `paid_on` আবশ্যক, reference ঐচ্ছিক।** এগুলো আগে থেকেই আছে (011) |
| Financial summary (SA) | `financial_summary` (031), `/financial-overview` | বেছে নেওয়া সময়ের জন্য প্রতিষ্ঠানভিত্তিক collections / expenses / HQ / received; "cash" = আজকের Available। শুরুর (opening) বা শেষের (closing) হিসাব নেই |
| SA institution page | `/institutions/[id]`, tab: summary · classes · students · payments · expenses | `institution_view` (026)-এ ১২ মাসের KPI আছে, কিন্তু মাসভিত্তিক ব্যালান্স নেই |
| Payments (SA) | `/payments`, `remittance-data.ts` | Tabs (pending … all), প্রতিষ্ঠান filter, `period` filter (মাস-tag দিয়ে, যা এখন সব সময় null, তাই কার্যত কাজ করে না), PS/reference search, ২৫ করে page, CSV (`/api/export/payments`) |
| IA history | `/submissions` (submit-view) | নিজের submission-এর ইতিহাস, পাশে "period" column (খালি দেখায় "—") |
| Reports | `/reports`, `/statements` (017 `report_monthly`) | মাসভিত্তিক collections / expenses; remittance বা ব্যালান্স নেই |
| Index | 004/015/017 | `payments (institution_id, paid_at)`, `expenses`/`other_incomes (institution_id, date)` আছে। **`remittance_approvals (institution_id, approved_at)` নেই** → 036-এ যোগ হবে |

মূল কথা: হিসাবের সব কাঁচা data আগে থেকেই আছে। যা নেই সেটা হলো **মাসে মাসে মিলিয়ে দেখানো**: শুরুর ব্যালান্স, আয়, খরচ, পাঠানো টাকা আর শেষের ব্যালান্স।

## 1. বিকল্প

| | কী | সুবিধা | ঝুঁকি / খরচ |
|---|---|---|---|
| **A** (পরামর্শ) | Calendar মাসের statement, **শুধু পড়ার জন্য**, টাকার কোনো নতুন নিয়ম নেই | Available-এর সংজ্ঞার সঙ্গে হুবহু মেলে (invariant)। Write নেই, তাই sa-readonly-তে কোনো বদল নেই। একটাই migration, শুধু read function আর index | মাস-tag থাকে না। "এই টাকা কোন মাসের আয় থেকে পাঠানো" এই প্রশ্নের উত্তর দেয় না, শুধু কখন পাঠানো হয়েছে সেটা দেখায় |
| B | প্রতিটি remittance একটা মাসের আয়ের সঙ্গে বাঁধা, প্রতি মাসের "বাকি" আলাদা | মালিক মাস ধরে বকেয়া দেখতে পান | নতুন টাকার নিয়ম লাগবে। মাসের বাকির চেয়ে বেশি পাঠানো যাবে না, পরের মাসে carry হবে কি না, তাও ঠিক করতে হবে। পুরোনো remittance-গুলোর মাস কে বসাবে? (`period` সব null)। Void বা reversal হলে মাসের বাকি আবার হিসাব করতে হবে। Cap-এর দুটো নিয়ম (Available − Pending এবং মাসের বাকি) পরস্পরের সঙ্গে না মিললে দুটো সংখ্যা দুই রকম সত্য বলবে। `submit_remittance`/`review_remittance` বদলাতে হবে, ফলে concurrency test ও sa-readonly আবার করতে হবে |
| C | এখন A। পরে ঐচ্ছিক, শুধু তথ্যের জন্য মাস-tag | A-এর মতোই নিরাপদ। `period` column আগে থেকেই আছে, তাই পরে শুধু form-এ একটা ঐচ্ছিক dropdown লাগবে (migration লাগবে না) | Tag হিসাব বদলায় না। মালিক এটাকে "বাঁধা" ভাবলে ভুল বুঝতে পারেন, তাই label হবে "কোন মাসের জন্য (তথ্য)" |

**সিদ্ধান্ত: A + C এখনই (§2b)।** B-তে Remittance cap-এর সিদ্ধান্ত (CLAUDE.md "Open decisions") বদলাতে হয়, তাই বেছে নিলে আলাদা phase লাগবে।

## 2. হিসাব (A): সংজ্ঞা

প্রতিষ্ঠান × মাস (Asia/Dhaka), সব টাকা `numeric`, যোগফল SQL-এ:

| ঘর | সংজ্ঞা |
|---|---|
| শুরুর ব্যালান্স (opening) | আগের মাসের closing। প্রথম মাসে, তার আগের সব কিছুর যোগফল |
| আদায় (collections) | `payments.status='confirmed'`, `paid_at` এই মাসে (Dhaka) |
| অন্য আয় | `other_incomes.status='confirmed'`, `income_date` এই মাসে |
| প্রতিষ্ঠানের খরচ | `expenses.status='confirmed' and paid_by='institution'`, `expense_date` এই মাসে |
| নিট (net) | আদায় + অন্য আয় − প্রতিষ্ঠানের খরচ |
| মালিককে পাঠানো | `remittance_approvals.approved_at` এই মাসে **এবং** submission-এর `status='approved'` (reversed হলে বাদ) |
| শেষের ব্যালান্স (closing) = প্রতিষ্ঠানের হাতে | opening + net − পাঠানো |
| Pending (শুধু তথ্য) | চলতি মাসের সারিতে: এখন pending মোট, আর "পাঠানো যায়" = closing − pending |

**Invariant (test-এ থাকবে):** সবচেয়ে নতুন মাসের closing = `v_institution_financials.available`, প্রতিটি প্রতিষ্ঠানে, পয়সা পর্যন্ত মিলবে।
Head-office expense এখানে নেই, কারণ Available-এও নেই। এটা `/financial-overview`-এর সংজ্ঞার সঙ্গে মেলে (approval-এর তারিখ ধরে, reversed বাদ)।

**Q1, পুরোনো মাস কি বদলায়?** A-তে হিসাব হয় এখনকার status দিয়ে। তাই মার্চে approve হওয়া টাকা মে মাসে reverse হলে, অথবা জানুয়ারির payment মার্চে void হলে, জানুয়ারি বা মার্চের সংখ্যা পরে বদলে যায়। এভাবে Available, Financial summary আর Reports, তিনটির সঙ্গেই মেলে।
- বিকল্প: "যেমন লেখা হয়েছিল তেমনই থাকবে"। Void বা reversal তার নিজের মাসে বিয়োগ হিসেবে দেখাবে, ফলে পুরোনো মাস কখনো বদলাবে না। তবে তখন মাসের আয় অন্য পাতার সংখ্যা থেকে আলাদা হবে।
- **পরামর্শ: এখনকার status ধরে হিসাব (অন্য পাতার সঙ্গে মিলবে)।** কোনো মাসের সংখ্যা পরে বদলালে সেই মাসে একটা "পরে সংশোধিত" চিহ্ন দেখাবে (ওই মাসে void বা reversal-এর সংখ্যা দেখিয়ে)। Reversal ইতিহাসে আলাদা লাইনে থাকবে।

## 2b. মাস-tag (C), সিদ্ধান্ত অনুযায়ী

**নিয়ম:**
- প্রতিটি remittance-এ **একটা** মাস থাকে, আগে থেকে থাকা `period` column-এ।
- Form জিজ্ঞেস করে "কোন মাসের আয়ের জন্য?"
  - Default হলো `paid_on`-এর মাস।
  - আগের মাস বেছে নেওয়া যায়, ভবিষ্যতের মাস নয় (≤ `paid_on`-এর মাস)।
  - দুই মাসের টাকা পাঠাতে হলে দুটো আলাদা remittance জমা দিতে হবে।
- নতুন remittance-এ tag আবশ্যক (form ও Zod)। SQL নিশ্চিত করে যে tag কখনো খালি থাকে না: না পাঠালে `paid_on`-এর মাস বসে।
- পুরোনো যেসব remittance-এ `period` নেই, সেগুলো **`paid_on`-এর মাস** ধরা হবে। `paid_on` না থাকলে জমার দিনের মাস (Dhaka)।
  - এটা একটা generated column `for_month`, তাই ledger row-এর কোনো মান বদলায় না।
- জমা দেওয়ার পরে tag আর বদলানো যায় না। এটা আগে থেকেই `entry_guard` (027) আটকায়, নতুন trigger লাগে না। ভুল tag হলে reverse করে আবার জমা দিতে হবে।
- **Tag বাধ্যতামূলক সীমা নয়।** একমাত্র hard limit আগের মতোই Available − Pending।
  - Tag-এর পরিমাণ সেই মাসের বাকির চেয়ে বেশি হলে submit form-এ আর SA review-এ **সতর্কতা** দেখায়, কিন্তু আটকায় না।
- SA review panel-এ tag দেখাবে ("ডিসেম্বরের জন্য / for December")।

**Statement-এ অতিরিক্ত ঘর (প্রতিষ্ঠান × মাস):**

| ঘর | সংজ্ঞা |
|---|---|
| এই মাসে পাঠানো (cash view) | §২-এর "মালিককে পাঠানো": approve-এর তারিখ ধরে, reversed বাদ |
| এই মাসের আয়ের জন্য পাঠানো, এখন পর্যন্ত (tag view) | approved, reversed নয়, `for_month` = এই মাস, approve যে মাসেই হোক |
| এই মাসের বাকি, এখন পর্যন্ত | নিট − tag view (ঋণাত্মকও হতে পারে = সেই মাসের জন্য বেশি পাঠানো হয়েছে) |
| Pending (এই মাসের জন্য) | তথ্য হিসেবে। সতর্কতার হিসাবে ধরা হয়: বাকি − pending |

**দুটো invariant (test-এ থাকবে):**
1. সবচেয়ে নতুন মাসের closing = Available।
2. সব মাসের "বাকি"-র যোগফল = Available।
   - Function `remaining_before` দেয়, অর্থাৎ বেছে নেওয়া সময়ের আগের সব মাসের বাকির যোগফল। তাই যেকোনো range-এ: `remaining_before` + Σ বাকি = Available।

**"পরে সংশোধিত" চিহ্ন:** মাস শেষ হওয়ার পরে এগুলোর কোনোটা ঘটলে সেই মাসে চিহ্ন বসে:
- সেই মাসের কোনো payment, আয় বা খরচ void হয়েছে;
- সেই মাসে approve হওয়া কোনো remittance reverse হয়েছে;
- সেই মাসের জন্য tag করা কোনো remittance পরে approve বা reverse হয়েছে।

কারণগুলোর সংখ্যা আলাদা ফেরত আসে (voids / reversals / later_tagged), tooltip-এ দেখায়।

## 3. পাতা

1. **SA → প্রতিষ্ঠান → নতুন tab "মাসিক হিসাব / Settlement"** (`?tab=settlement&year=2026`)
   - ১২টা মাসের সারি, প্রতিটিতে §২-এর ঘরগুলো। উপরে বছরের যোগফল।
   - চলতি মাস হাইলাইট থাকবে, সঙ্গে pending আর "পাঠানো যায়"।
   - নিচে remittance-এর ইতিহাস (৪ নম্বর)।
   - CSV export আর ছাপার উপযোগী layout। PDF এই phase-এ নয়।
   - Query: layout + header (`institution_view`) + `settlement_statement` + এক পাতা ইতিহাস = **৪টা**।
2. **SA → নতুন পাতা "মাসিক হিসাব" (`/settlements?month=2026-12`)**, সব প্রতিষ্ঠান একসঙ্গে
   - প্রতিষ্ঠান অনুযায়ী সারি: শুরুর ব্যালান্স, আয়, খরচ, পাঠানো, প্রতিষ্ঠানের হাতে, pending। নিচে মোট।
   - **Owner's net আর head-office expense দেখাবে না।**
   - সারিতে click করলে সেই প্রতিষ্ঠানের Settlement tab খোলে। CSV export আছে।
   - Query: layout + ১টা।
   - Sidebar-এ "টাকা" group-এ নতুন item।
3. **IA → `/statements`-এর পাশে "মাসিক হিসাব"** (`/settlement`)
   - SA-এর tab-এর মতো **একই component, একই function**, তবে শুধু নিজের প্রতিষ্ঠান আর শুধু পড়া যায়। RLS নিশ্চিত করে।
   - Query: layout + ২টা।
4. **Remittance-এর ইতিহাস** (দুই জায়গাতেই)
   - Column: PS নম্বর, জমার তারিখ, method, reference, পরিমাণ, অবস্থা, approve-এর তারিখ, reverse-এর তারিখ ও কারণ।
   - Filter: প্রতিষ্ঠান (শুধু SA), মাস (approve-এর মাস, না থাকলে জমার মাস), অবস্থা।
   - Server-side pagination, ২৫ করে, সর্বোচ্চ ১০০। CSV export থাকবে।
   - Reversed সারিও দেখাবে, কিন্তু হিসাবে ধরা হবে না।
   - SA `/payments`-এর কাজ যেমন আছে তেমনই থাকবে। সেখানের অকার্যকর `period` filter-কে "approve-এর মাস" দিয়ে বদলানো হবে।

5. **IA submit form** (`/submissions`)
   - নতুন ঘর "কোন মাসের আয়ের জন্য?"। Default `paid_on`-এর মাস, তালিকায় সেই মাস আর তার আগের ২৩ মাস।
   - বেছে নেওয়া মাসের "বাকি" form-এর পাশে দেখায়, এই পাতার settlement query থেকে।
   - পরিমাণ বাকির চেয়ে বেশি হলে হলুদ সতর্কতা দেখায়, জমা আটকায় না।
   - IA-এর ইতিহাসে "period" column এখন সত্যিকারের মান দেখাবে।
6. **SA review panel** (`/payments`)
   - "ডিসেম্বর ২০২৬-এর জন্য" দেখাবে, সঙ্গে সেই মাসের বাকি।
   - বেশি হলে সতর্কতা দেখাবে, approve আটকাবে না।
   - মাস filter এখন `for_month` ধরে কাজ করবে, পুরোনো null-tag row-ও এতে ধরা পড়বে।

সব লেখা bn/en (`t()`), টাকা দেখাবে `formatBDT`, তারিখ `src/i18n/format.ts` দিয়ে। Mobile ৩৯০-এ টেবিল পাশে scroll হবে, প্রথম column স্থির থাকবে।

## 4. Migration `036_settlement.sql` (এক ফাইল, একা চালাতে হবে না)

**Write function বদলায় একটাই: `submit_remittance`** (signature একই, শুধু IA চালাতে পারে, টাকার কোনো নতুন নিয়ম নেই):
- প্রতিটি নতুন remittance-এ মাস **সব সময় জমা থাকে**। Form-এ এটা আবশ্যক। কোনো API caller মাস না পাঠালে SQL `paid_on`-এর মাস বসায় (`paid_on` না থাকলে চলতি মাস), যেটা form-এর default-ও। তাই পুরোনো caller-রা ভাঙে না, আর কোনো নতুন row মাস ছাড়া থাকে না।
- মাসের প্রথম দিন হতে হবে, এবং ≤ `paid_on`-এর মাস (`paid_on` না থাকলে ≤ চলতি মাস); না হলে `invalid_period`।
- Cap (Available − Pending), idempotency আর duplicate reference-এর check যেমন ছিল তেমনই থাকে।

`period` আগে থেকেই immutable (027-এর `entry_guard`), তাই নতুন trigger লাগে না।
নতুন column `for_month date generated always as (coalesce(period, paid_on-এর মাস, জমার মাস)) stored` আর index `(institution_id, for_month)`।
`sa-readonly.test.mjs` বদলাবে না: SA আগেও `submit_remittance` চালাতে পারত না, এখনও পারে না। এই test আবার চালিয়ে নিশ্চিত করা হবে।


- `create index remittance_approvals_inst_at_idx on remittance_approvals (institution_id, approved_at)`
- `expenses (institution_id, expense_date)` আর `other_incomes (institution_id, income_date)`-এর index আগে থেকেই আছে (017), তাই নতুন লাগবে না।
- `settlement_statement(p_inst uuid, p_from date, p_to date) returns jsonb`: **security invoker**, তাই RLS নিজেই IA-কে তার প্রতিষ্ঠানে আটকে রাখে।
  - সর্বোচ্চ ৩৬ মাস।
  - Opening হিসাব হয় `p_from`-এর আগের এক aggregate থেকে, তারপর মাসে মাসে window sum।
  - চলতি মাস থাকলে সঙ্গে pending।
- `settlement_month(p_month date) returns jsonb`: SA only (`_require_super_admin`), security invoker।
- `remittance_history(p_inst uuid, p_month date, p_status text, p_limit int, p_offset int) returns jsonb`: সারি, মোট সংখ্যা আর যোগফল একসঙ্গে, security invoker।
- সব function-এ `revoke … from public, anon` আর `grant execute … to authenticated`।
- নতুন read function-গুলো কিছু লেখে না, এটা test দিয়ে দেখা হবে। কোনো table বা টাকার নিয়ম বদলায় না।

**Rollback** (036-এর শেষে comment হিসেবে, data-য় হাত দেয় না):
```sql
drop function if exists remittance_history(uuid, date, text, int, int);
drop function if exists settlement_month(date);
drop function if exists settlement_statement(uuid, date, date);
drop index if exists remittance_approvals_inst_at_idx;
drop index if exists remittance_inst_for_month_idx; alter table remittance_submissions drop column if exists for_month;
-- submit_remittance: 018b-র সংজ্ঞা আবার চালাতে হবে (bundle-এ আছে)
```

## 5. Test (PGlite, `supabase/tests/settlement.test.mjs`), হাতে হিসাব করা সংখ্যা

প্রতিষ্ঠান X, ২০২৬ সাল (সব তারিখ Dhaka সময়ে):

| মাস | ঘটনা |
|---|---|
| জানু | আদায় ১০,০০০; অন্য আয় ২,০০০; প্রতিষ্ঠানের খরচ ৩,০০০; HQ খরচ ১,০০০ (ধরা হবে না); remittance ৫,০০০ (২০ জানু approve) |
| ফেব্রু | আদায় ৮,০০০, এর মধ্যে ১টা payment `2026-01-31T20:00Z` = Dhaka-য় ১ ফেব্রু; ৫০০-এর একটা payment void (ধরা হবে না); খরচ ২,৫০০; remittance ৬,০০০ জমা ২৮ ফেব্রু, approve ২ মার্চ |
| মার্চ | অন্য আয় ১,৫০০; ৬,০০০ approve (মার্চে ধরা হবে); ২,০০০ approve ১০ মার্চ, reverse ১৫ মার্চ (ধরা হবে না, ইতিহাসে দেখাবে); ১,০০০ pending |

প্রত্যাশিত ফল:
- **জানু:** opening ০ · নিট ৯,০০০ · পাঠানো ৫,০০০ · **closing ৪,০০০**
- **ফেব্রু:** opening ৪,০০০ · নিট ৫,৫০০ · পাঠানো ০ · **closing ৯,৫০০**
- **মার্চ:** opening ৯,৫০০ · নিট ১,৫০০ · পাঠানো ৬,০০০ · **closing ৫,০০০** · pending ১,০০০ · পাঠানো যায় ৪,০০০
- **Invariant:** Available = (১০,০০০ + ৮,০০০ + ২,০০০ + ১,৫০০) − (৩,০০০ + ২,৫০০) − (৫,০০০ + ৬,০০০) = **৫,০০০** = মার্চের closing ✔

**Tag-এর উদাহরণ** (প্রতিষ্ঠান Z):
- ডিসেম্বর ২০২৫: নিট ৩৬,০০০; ২০,০০০ পাঠানো হয়েছে, tag ডিসেম্বর।
- জানুয়ারি ২০২৬: নিট ৪০,০০০; ১৬,০০০ পাঠানো tag ডিসেম্বর, আর ২৫,০০০ tag জানুয়ারি (দুটোই জানুয়ারিতে approve)।

প্রত্যাশিত ফল:
- **ডিসেম্বর:** এই মাসে পাঠানো ২০,০০০ · মাসের জন্য পাঠানো ৩৬,০০০ · **বাকি ০** · closing ১৬,০০০ · "পরে সংশোধিত" (later_tagged ১)
- **জানুয়ারি:** এই মাসে পাঠানো ৪১,০০০ · মাসের জন্য পাঠানো ২৫,০০০ · **বাকি ১৫,০০০** · closing ১৫,০০০
- Σ বাকি = ০ + ১৫,০০০ = ১৫,০০০ = Available = জানুয়ারির closing ✔

Submit-এর test:
- tag না দিলে `paid_on`-এর মাস জমা হয় (null কখনো নয়);
- `paid_on`-এর মাসের পরের মাস দিলে `invalid_period`;
- আগের মাস দিলে চলে;
- বাকির চেয়ে বেশি পাঠালেও চলে (শুধু cap আটকায়);
- `period` update করলে refused;
- পুরোনো null-tag row-এর `for_month` = `paid_on`-এর মাস।

আর যা test হবে:
- `p_from` = ফেব্রু দিলে opening ৪,০০০ (আগের মাসগুলোর যোগ)।
- প্রতিষ্ঠান Y-এর data X-এ ঢোকে না।
- IA অন্য প্রতিষ্ঠান চাইলে `forbidden` error পায় (খালি ফল নয়, যাতে ভুল বোঝার সুযোগ না থাকে)। IA `settlement_month` চাইলে refused।
- ইতিহাস: reversed সারি থাকে; মাস ও অবস্থা filter, page আর মোট ঠিক থাকে।
- ৩৬ মাসের বেশি চাইলে `invalid_range`।
- ৩টা প্রতিষ্ঠানে random ২০০টা ঘটনা, তারপর invariant সব প্রতিষ্ঠানে।
- ফলাফল numeric string-এ, float নয়।

## 6. Load target (`students-10k.mjs`-এ যোগ: ১০,০০০ শিক্ষার্থী, ১,০০,০০০ payment)

| Query | Budget |
|---|---|
| `settlement_statement`, এক প্রতিষ্ঠান, ১২ মাস | 300 ms (aggregate) |
| `settlement_month`, সব প্রতিষ্ঠান | 300 ms |
| `remittance_history`, page ১, ২৫টা | 50 ms |

পাতা ≤ ৬ query। First Load JS ≤ 170 kB (নতুন route-এ chart থাকবে না, শুধু টেবিল)।

## 7. ধাপ (অনুমোদনের পরে)
1. **6f-1:** migration 036, PGlite test, bundle (`-5`-এর শেষে)।
2. **6f-2:** UI (SA tab, SA `/settlements`, IA `/settlement`, ইতিহাস, CSV), i18n, dev preview।
3. **6f-3:** perf, screenshot (bn/en × light/dark × 1440/390), docs, check, তারপর PR (merge নয়)।

## 8. আপনার সিদ্ধান্ত লাগবে
সব উত্তর দেওয়া হয়েছে (উপরের Status দেখুন)। নিচে মূল প্রশ্নগুলো রেকর্ড হিসেবে রাখা আছে।
- **Q1:** পুরোনো মাস কি বদলায়? (§২) পরামর্শ: এখনকার status ধরে হিসাব, সঙ্গে "পরে সংশোধিত" চিহ্ন।
- **Q2:** A / B / C? পরামর্শ: A এখন, C পরে চাইলে।
- **Q3: Method ও reference:** এগুলো **আগে থেকেই আছে** (011)। Method আবশ্যক, reference ঐচ্ছিক, `paid_on` আবশ্যক। নতুন কিছু রাখতে হবে না।
  - প্রশ্ন শুধু: ইতিহাসে আর CSV-তে এগুলো দেখাব কি না। পরামর্শ: হ্যাঁ, দেখাব।
  - Method ঐচ্ছিক করে দেওয়ার পক্ষে: জমা দিতে এক ঘর কম লাগে। বিপক্ষে: মালিকের মেলানো কঠিন হয়, আর এর জন্য নতুন migration লাগে।
  - তাই পরামর্শ: **যেমন আছে তেমনই রাখা।**
- **Q4:** IA-তেও "মাসিক হিসাব" দেখাবে কি না। পরামর্শ: হ্যাঁ, আপনার প্রস্তাব অনুযায়ী, শুধু পড়া যাবে।

## 9. বাস্তবায়নে যা বদলেছে বা ঠিক হয়েছে (6f-2/6f-3)
- **Route:** SA-এর সব প্রতিষ্ঠানের পাতা `/settlements` (বহুবচন), IA-এর নিজের পাতা `/settlement`। দুই route group একই path নিতে পারে না।
- **IA অন্য প্রতিষ্ঠান চাইলে:** `settlement_statement` `forbidden` দেয় (খালি নয়)। Test আছে।
- **Period না পাঠালে (API caller):** SQL `paid_on`-এর মাস বসায়, `paid_on` না থাকলে এই মাস। Form ও Zod-এ মাস আবশ্যক; action সবসময় `p_period` পাঠায়। আগের ~৪৫টা test call না বদলেই চলে।
- **`period` immutable:** নতুন trigger লাগেনি। 027-এর `entry_guard` আগে থেকেই `period` বদলাতে দেয় না। Test আছে।
- **SA `/payments`-এর মাস filter:** এখন `for_month` দিয়ে ("কোন মাসের জন্য"), approve-এর মাস নয়। এতে list আর review panel একই মাস দেখায়। Approve-এর মাস দিয়ে খুঁজতে settlement-এর ইতিহাসে "অনুমোদনের মাস" tab আছে।
- **Review panel-এর মাসের বাকি:** নতুন query না বাড়িয়ে 036-এ `remittance_review_info`-তে `tag_month` column যোগ হয়েছে (সেই মাসের statement row)। `/payments` তাই ≤ ৬ query-তেই থাকে। Approve-এর সময় দেখায়: সেই মাসের বাকি থেকে অন্য অপেক্ষমাণগুলো বাদ দিয়ে এটা আঁটে কি না। শুধু নির্দেশিকা; আটকায় না।
- **Submit form-এর মাসের বাকি:** `/submissions`-এ শেষ ২৪ মাসের `settlement_statement` (একটা call) → query ৩ থেকে ৪।
- **মোট (totals):** প্রতি মাসের `income` আর পুরো সময়ের `totals` SQL থেকে আসে, JS-এ যোগ হয় না।

