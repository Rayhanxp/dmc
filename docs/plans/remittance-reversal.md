# Plan: ভুলে approve হওয়া remittance উল্টানো (reversal)

**অবস্থা:** অনুমোদিত (developer, 4c merge-এর পর)। নিজের PR-এ, profiles-এর **আগে**।
**সিদ্ধান্ত:** Option A — জমার status `reversed`; সব যোগফল থেকে বাদ; `remittance_approvals`-এর row আর audit log থেকে যায়।

## কেন
এখন approve চূড়ান্ত। ভুল approve হলে (টাকা আসেনি, ভুল পরিমাণ, ভুল প্রতিষ্ঠান) ঠিক করার কোনো নিরাপদ পথ নেই।
এটা go-live-এর আগে বাধ্যতামূলক (`DEPLOY.md` → Phase 9)।

## হিসাবের নিয়ম (Option A)
- ভুল approve মানে টাকা আসেইনি। তাই উল্টানো জমা কোনো মাসেই "প্রাপ্ত" হিসেবে গোনা হয় না।
- ফলে পুরনো মাসের "প্রাপ্ত" সংখ্যা কমতে পারে। ইতিহাস audit log আর `remittance_approvals`-এ থেকে যায়।
- প্রতিষ্ঠানের Available উল্টানো পরিমাণ পরিমাণে **বাড়ে**, কারণ টাকা প্রতিষ্ঠানেই আছে বলে গণ্য হয়।
- আসল টাকা ফেরত দেওয়া (refund) এর আওতায় নয়। লাগলে পরে আলাদা entry (Option B ধরনের)।

## Database
### 018a_remittance_reversed_status.sql — **একা চালাতে হবে**
- শুধু `alter type remittance_status add value if not exists 'reversed'`।
- একা চালানোর কারণ: Postgres-এ নতুন enum মান যে transaction-এ যোগ হয়, সেখানে ব্যবহার করা যায় না। Supabase SQL Editor পুরো ফাইল একটি transaction-এ চালায়।
- তাই 018a চালিয়ে শেষ হওয়ার পর **আলাদাভাবে** 018b।

### 018b_remittance_reversal.sql
- **নতুন টেবিল `remittance_reversals`:**
  - কলাম: `id`, `submission_id` unique, `institution_id`, `amount`, `reason` (trim-এর পর ≥ 10 অক্ষর), `reversed_by`, `reversed_at`, `client_request_id` (প্রতি প্রতিষ্ঠানে unique)।
  - RLS: Super Admin সব দেখেন; Institution Admin শুধু নিজের প্রতিষ্ঠানের।
  - কারো সরাসরি insert, update, delete বা truncate অনুমতি নেই (ledger)। Update/delete guard trigger আর truncate block থাকবে।
- **`reverse_remittance(p_id uuid, p_reason text, p_ps_no text, p_request_id uuid)` (SECURITY DEFINER):**
  1. `is_super_admin()` যাচাই।
  2. `_lock_institution`, তারপর জমার row `FOR UPDATE` (016-এর মতো একই lock ক্রম)।
  3. `p_ps_no` জমার PS নং-এর সাথে না মিললে `ps_mismatch`। Server-এও যাচাই হয়, UI-তে টাইপ করা যথেষ্ট নয়।
  4. status `approved` না হলে `not_approved`। আগে উল্টানো হলে `already_reversed`।
  5. কারণ < 10 অক্ষর হলে `reason_required`।
  6. একই `p_request_id` আবার এলে নতুন কিছু লেখে না, আগের reversal-ই ফেরত দেয় (idempotent)।
  7. status `reversed` করা, reversal row লেখা, audit `reverse_remittance` (amount, ps_no, reason, approved_at)।
- **যা আবার সংজ্ঞায়িত হবে** (নতুন migration-এ `create or replace`; 014/015/016 ফাইল অপরিবর্তিত):
  - `institution_period_totals` আর `v_monthly_remittance` (014): এখন `remittance_approvals` যোগ করে; reversed জমার approval বাদ দেবে।
  - `remittance_overview`: "উল্টানো" সংখ্যা ও যোগফল যোগ হবে।
  - `remittance_review_info`: reference-এর পুনর্ব্যবহার গোনায় reversed বাদ। Reversal-এর তথ্যও দেবে (কারণ, কে, কখন)।
  - `_financials` / `v_institution_financials` আগে থেকেই `status = 'approved'` দেখে, তাই বদল লাগবে না। Test দিয়ে যাচাই হবে।
- Index: `remittance_reversals (institution_id, reversed_at desc)`।

## Screen (Payment submissions-এর design system দিয়ে; artboard নেই)
- **Super Admin, approved জমার review panel:**
  - লাল "Approve উল্টান" বোতাম।
  - Approve 30 দিনের বেশি পুরনো হলে আলাদা হলুদ সতর্কতা।
- **Reverse dialog** (Modals.dc.html-এর reject dialog-এর ধাঁচে):
  - দ্রুত কারণ: "টাকা আসেনি", "ভুল পরিমাণ", "ভুল প্রতিষ্ঠান"।
  - লিখিত কারণ বাধ্যতামূলক (≥ 10 অক্ষর)।
  - PS নং টাইপ করে নিশ্চিত করতে হবে; না মিললে বোতাম বন্ধ থাকে।
  - পরিষ্কার প্রভাব লেখা থাকবে: "প্রতিষ্ঠানের Available ৳X বাড়বে; পরিবর্তনটি audit log-এ থাকবে।"
- **তালিকা:** নতুন tab "উল্টানো" (নতুনগুলো আগে) আর "উল্টানো" chip।
- **Institution Admin-এর জমার তালিকা:** status "উল্টানো" আর কারণ দেখায়। এটা legacy `/submissions`; এই PR-এ শুধু status আর কারণ যোগ হবে, পুরো পাতা Phase 5-এ নতুন হবে।
- **Audit log:** লেবেল "রেমিট্যান্স উল্টানো"; action filter-এর "রেমিট্যান্স" দলে।

## নিরাপত্তা
- Phase 2b MFA এলে approve, reject আর reverse তিনটিতেই MFA বাধ্যতামূলক হবে (`DEPLOY.md`)।
- সময়সীমা নেই; শুধু 30 দিনের সতর্কতা।

## Test
- **PGlite:**
  - Institution Admin বা anon উল্টাতে পারে না।
  - pending বা rejected জমা উল্টানো যায় না; দুবার উল্টানো যায় না।
  - PS নং না মিললে, বা কারণ ছোট হলে refuse।
  - একই request id দুবার পাঠালে একটিই reversal হয়।
  - উল্টানোর পর Available, `institution_period_totals`, `v_monthly_remittance` আর `remittance_overview` — সবগুলো সঠিক।
  - Approval row অক্ষত থাকে; audit row লেখা হয়।
  - Reversal row মোছা, বদলানো বা truncate করা যায় না।
  - RLS: Institution Admin শুধু নিজের reversal দেখেন।
- **আসল Postgres (concurrency):**
  - একই জমায় 10টি parallel reverse — ঠিক 1টি সফল।
  - Reverse আর একই প্রতিষ্ঠানের নতুন submit একসাথে — submit-এর সীমা ঠিক থাকে।
  - Reverse আর অন্য একটি জমার approve একসাথে — 016-এর ব্যালেন্স যাচাই সঠিক থাকে।

## Supabase-এ চালানোর ক্রম
1. `supabase/migrations/018a_remittance_reversed_status.sql` — **একা**, Run। শেষ হওয়া পর্যন্ত অপেক্ষা করুন।
2. `supabase/migrations/018b_remittance_reversal.sql` — আলাদাভাবে, তারপর।
