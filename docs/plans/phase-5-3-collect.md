# Plan: PR 5.3 — আদায়, receipt voucher, বকেয়া + পুরনো বকেয়া, মওকুফ, ছাত্রভিত্তিক balance

**অবস্থা:** সিদ্ধান্ত হয়েছে (§৬)। **এখনো কিছু বানানো হয়নি।** ক্রম: 5.2c → 5.3a → 5.3b।
ভিত্তি: `docs/plans/phase-5-institution.md` (S4, S5, S6, §৪ক voucher Variant B), migration 004/007/011 (`record_payment`, allocation), 020b/021।

## ০. 5.3-এ যা আগে থেকেই ঠিক করা (phase-5 plan)
- **S5 ফি আদায়** (৩ ধাপ, idempotent `request_id`, server search), **S6 receipt + void**, **S4 `/dues`**, **voucher Variant B (A4, দুই কপি)**।
- নিচের চারটি বিষয় developer নতুন যোগ করেছেন; design এখানে, অনুমোদনের পর একই PR-এ (বা আকার বড় হলে 5.3a / 5.3b-তে ভাগ)।

---

## ১. পুরনো বকেয়া (opening balance) — Kosh শুরুর আগের পাওনা

> **হালনাগাদ (§৬ O1):** মূল পথ এখন 5.2c-র "ভর্তির মাস থেকে backfill"। নিচের design শুধু fallback (মাসভিত্তিক ইতিহাস অজানা)। 5.2c-তে চূড়ান্ত রূপ: একটি obligation type `opening_balance`, প্রোফাইলে "Previous balance"।

**সমস্যা:** প্রতিষ্ঠান Kosh চালু করার দিন অনেক ছাত্রের আগের মাসগুলোর বকেয়া থাকে (খাতায় বা Excel-এ)। 020b-র নিয়মে ভর্তি কখনো পেছনের মাস বানায় না (back-dues bug আর ফিরবে না) — তাই আগের পাওনা ঢোকানোর একটা **আলাদা, স্পষ্ট, audited** পথ দরকার।

### প্রস্তাব (Option A — সুপারিশ): পুরনো বকেয়া = একটি বিশেষ obligation
- প্রতিটি প্রতিষ্ঠানে একটি **system fee category** `kind = 'opening'` ("Opening balance (before Kosh)" / "পুরনো বকেয়া (Kosh-এর আগের)")। এটা Settings-এর তালিকায় দেখায় কিন্তু সম্পাদনা/archive করা যায় না, ক্লাসের default বা "ক্লাসে ফি ধার্য"-তে আসে না।
- `institutions.kosh_start_month` (নতুন column): প্রতিষ্ঠান কোন মাস থেকে Kosh-এ ফি নিচ্ছে। প্রথম opening balance লেখার সময় ঠিক হয়, তারপর **অপরিবর্তনীয়** (DB trigger, code-এর মতো)।
- `record_opening_balance(p_student, p_amount, p_note, p_request_id)`:
  - একটি assignment + **একটি obligation**, `period = kosh_start_month − 1 মাস` (মানে "এর আগের সব")। Obligation টেবিল ledger: update/delete নেই (004-এর guard)।
  - **প্রতি ছাত্রে একটিই** (partial unique index)। ভুল হলে বদলানো নয় — §৩-এর মওকুফ (কমাতে) বা একটি **দ্বিতীয় "adjustment" opening entry** (বাড়াতে, কারণসহ) — দুটোই নতুন row, audited।
  - টাকা > 0, ≤ ১ কোটি, ২ দশমিক; নোট বাধ্যতামূলক (যেমন "Tuition Jan–Jun 2026, খাতা পৃ. 14")।
  - যেকোনো status-এর ছাত্রে চলে (নিষ্ক্রিয়/পাস করা ছাত্রেরও পুরনো পাওনা থাকতে পারে)।
  - Audit: `opening_balance_set` {student, amount, note, month}।
- **একসাথে অনেক:** শ্রেণি বাছাই → ছাত্রদের টেবিল (নাম, কোড, টাকার ঘর) → **Preview** (কতজন, মোট — SQL-এ) → নিশ্চিত। একটি function call, ≤ 200 row, `request_id` idempotent, আগে থেকে যার আছে সে বাদ (preview-তে দেখায়)। CSV import পরে (Phase 7), কারণ এখানে ভুলের দাম বেশি।
- **"খোলা জানালা" (§৬ O2):** opening balance শুধু প্রথম `N` দিন / যতক্ষণ না admin "পুরনো বকেয়া লক" করেন (audited)। লক হওয়ার পর শুধু adjustment (কারণসহ, আলাদা audit action)।
- **কেন এই পথ:** পুরো আদায়-যন্ত্র (allocation, oldest-first, overpayment block, receipt-এর "আগের বকেয়া") কোনো বদল ছাড়াই কাজ করে; পুরনো বকেয়া সবসময় আগে শোধ হয় (period সবচেয়ে পুরনো)। Receipt-এ সারি: "Opening balance (before Kosh)"।
- **রিপোর্টে:** এটা আয় নয় — শুধু পাওনা। আদায় হলে তখন আদায় (cash basis, যেমন এখন)। "এই মাসে ধার্য" (billed) হিসাবে `kind = 'opening'` বাদ যাবে; "মোট বকেয়া"-তে থাকবে, আলাদা লাইনে "এর মধ্যে পুরনো বকেয়া"।

### বিকল্প (Option B — সুপারিশ নয়): আলাদা `opening_balances` টেবিল
- `payment_allocations` এখন শুধু `obligation_id` চেনে; নতুন টেবিলে টাকা বসাতে allocation model, `v_obligation_balances`, রিপোর্ট সব বদলাতে হবে। ঝুঁকি বেশি, লাভ কম।

## ২. নিষ্ক্রিয় / পাস করা ছাত্রের বকেয়া আদায়
- **এখন:** `record_payment` শুধু `status = 'active'` ছাত্র নেয় (011) — চলে যাওয়া ছাত্র বকেয়া দিতে এলে নেওয়া যায় না। এটা ভুল।
- **প্রস্তাব:** নতুন migration-এ `record_payment` বদল: যেকোনো status, শর্ত একটাই — বকেয়া > 0 (overpayment আগের মতোই বন্ধ)। নতুন কোনো obligation তৈরি হয় না (status-এর নিয়ম 020b-র মতোই), শুধু বিদ্যমান বকেয়ায় বসে।
- **UI:** আদায়ের খোঁজে নিষ্ক্রিয়/পাস করা ছাত্রও আসে, **শুধু যার বকেয়া আছে**, status chip-সহ ("নিষ্ক্রিয়", "পাস করেছে")। প্রোফাইলে বকেয়া থাকলে যেকোনো status-এ "আদায়" বোতাম।
- **Receipt:** একই voucher; status ছাপা হয় না (অপ্রয়োজনীয়)।
- Test: নিষ্ক্রিয় ছাত্রের আদায়ে কোনো নতুন obligation নয়; পুরনো obligation-এর hash অপরিবর্তিত; overpayment বন্ধ; অন্য প্রতিষ্ঠান বন্ধ।

## ৩. ভুল করে ধার্য ফি — মওকুফ (waiver) আর credit

**নীতি:** obligation কখনো বদলায় না বা মোছে না (rule 2)। সংশোধন = নতুন append-only row।

### ৩ক. মওকুফ (অপরিশোধিত অংশ)
- নতুন ledger টেবিল `fee_waivers` (id, institution, obligation, amount, reason ≥ 10 অক্ষর, request_id, created_by, created_at) — update/delete guard (004-এর `ledger_guard`), RLS, শুধু SECURITY DEFINER function দিয়ে লেখা।
- `waive_obligation(p_obligation, p_amount, p_reason, p_request_id)`: টাকা ≤ **এখনকার অপরিশোধিত অংশ** (lock নিয়ে), নইলে `exceeds_outstanding`। আংশিক মওকুফ চলে (যেমন ছাড়)।
- `v_obligation_balances` (নতুন সংজ্ঞা, নতুন migration): outstanding = due − paid − waived। ফলে বকেয়া তালিকা, আদায়, receipt-এর "বর্তমান বকেয়া" সব নিজে থেকেই ঠিক।
- **মওকুফ ফেরানো:** `reverse_waiver(p_waiver, p_reason)` — আরেকটি row (`fee_waiver_reversals`, প্রতি waiver-এ একটিই), কখনো delete নয়। শর্ত: ফেরানোর পর outstanding ঋণাত্মক হবে না (মাঝে কেউ শোধ করে থাকলে আটকায়)।
- **একসাথে (ক্লাসে ভুল ধার্য):** "ক্লাসে ফি ধার্য"-র উল্টো — শ্রেণি + ক্যাটাগরি + মাস → **preview** (কতজন, অপরিশোধিত মোট, কারা আংশিক/পুরো শোধ করেছে) → নিশ্চিত। যারা শোধ করেছে তারা বাদ (তাদের জন্য ৩খ)। যে মাস এখনো আসেনি, সেখানে মওকুফ নয় — assignment বন্ধ (কোনো obligation নেই, তাই ledger ছোঁয় না)।
- Audit: `fee_waive`, `fee_waive_reverse`, `class_fee_waive` {class, fee, month, students, total, reason}।
- **রিপোর্টে:** ধার্য (gross) আগের মতো; "মওকুফ" আলাদা কলাম; আদায়ের হার = আদায় ÷ (ধার্য − মওকুফ)।

### ৩খ. যা ইতিমধ্যে শোধ হয়েছে (credit)
- **সুপারিশ (v1): credit balance রাখা হবে না।** ভুল ফি শোধ হয়ে থাকলে → সেই payment **void** (বিদ্যমান void flow, কারণসহ; committed টাকা থাকলে void আটকায় — আগের সিদ্ধান্ত) → ফি মওকুফ → বাকিটা নতুন receipt-এ আবার নেওয়া। সবকিছু audit-এ, হিসাব সরল।
- **পরের বিকল্প (Option C):** `student_credits` ledger + payment method "credit" — অগ্রিম/ফেরতযোগ্য টাকা ধরে রাখা যায়, কিন্তু রিপোর্ট, remittance cap, receipt সব জটিল হয়। দরকার হলে Phase 7+।

## ৪. ছাত্রভিত্তিক balance — প্রস্তাব
- **সংজ্ঞা (এক জায়গায়, SQL):** balance = Σ ধার্য (obligation) − Σ আদায় (confirmed allocation) − Σ মওকুফ (+ মওকুফ ফেরানো)। ধনাত্মক = বকেয়া। ঋণাত্মক হতে পারে না (overpayment ও মওকুফ-সীমা বন্ধ)।
- **সংরক্ষিত নয়, প্রতিবার হিসাব (সুপারিশ):** `students.balance` column + trigger রাখলে drift-এর ঝুঁকি (void, waiver reversal, concurrency) — একটা ভুল মানেই টাকার ভুল। এখনকার মাপে দরকার নেই:
  - ১০k ছাত্রে (6k একটি প্রতিষ্ঠানে) তালিকার পাতা 13–24 ms, প্রোফাইল 5 ms (`docs/plans/performance-budget.md`)।
  - পুরো প্রতিষ্ঠানের যোগফল (`/dues`-এর মাথায় মোট) 130–170 ms — budget 300 ms-এর মধ্যে।
- **`/dues` (S4):** `student_dues_list(class, section, status, min_amount, sort, limit, offset)` — শুধু যাদের balance > 0, পুরনো-আগে (`oldest_unpaid_month`), এক query-তে পাতা + মোট সংখ্যা + মোট টাকা (window)। Index: `fee_obligations (institution_id, student_id, period)` আগে থেকেই আছে (004); নতুন লাগবে `fee_waivers (obligation_id)`।
- **Materialize শুধু যদি দরকার হয় (পরে):** কোনো প্রতিষ্ঠানে `/dues` 300 ms ছাড়ালে প্রতি-ছাত্র summary টেবিল, যা **শুধু** একই transaction-এ function থেকে বদলায় + রাতে পুরো হিসাবের সাথে মিলিয়ে দেখার job (মিল না হলে alert)। আগে load test, তারপর সিদ্ধান্ত।
- **অগ্রিম (advance) আদায়:** এখন বন্ধ (overpayment)। থাকবে — দরকার হলে "ভবিষ্যৎ মাসের ফি আগে ধার্য করে নেওয়া" (021-এর এককালীন / পরের মাস) দিয়ে।

## ৫. 5.3-এর migration (খসড়া, নম্বর কাজ শুরুর সময় ঠিক হবে)
| ফাইল | কী | একা চালাতে হবে? |
|---|---|---|
| `022a_fee_kind.sql` | enum বা check: `fee_types.kind` ('regular', 'opening') — enum হলে **একা** | enum হলে হ্যাঁ (text + check হলে না — সুপারিশ: text + check, তাহলে একা লাগবে না) |
| `022_collect.sql` | `record_payment` যেকোনো status; `kosh_start_month` + guard; `record_opening_balance(s)`; `fee_waivers` + reversals + guard + RLS; `v_obligation_balances` নতুন সংজ্ঞা; `waive_*`; `student_dues_list`; index | না |
- **Test:** প্রতিটি নিয়মের জন্য PGlite test (ledger hash অপরিবর্তিত, idempotent, অন্য প্রতিষ্ঠান, Super Admin শুধু দেখে, anon বন্ধ); concurrency: একই obligation-এ একসাথে payment + waiver (মোট কখনো due ছাড়ায় না); 10k load test-এ `/dues`, আদায়ের খোঁজ, waiver preview।
- **Rollback:** নতুন টেবিল/column শুধু যোগ; `v_obligation_balances` আগের সংজ্ঞায় ফেরানো যায় (waiver row থাকলে বকেয়া বেশি দেখাবে — তাই rollback-এর আগে waiver আছে কিনা দেখতে হবে, PR-এ SQL দেওয়া হবে)।

## ৬. Developer-এর সিদ্ধান্ত (PR #18-এ দেওয়া, চূড়ান্ত)
| # | প্রশ্ন | সিদ্ধান্ত |
|---|---|---|
| O1 | পুরনো বকেয়া কীভাবে? | **মূল পথ: ভর্তির মাস থেকে স্বয়ংক্রিয় backfill** (5.2c: `admitted_on`, preview → confirm, প্রতিটি মাস আলাদা obligation)। **Opening balance শুধু fallback** — যে পুরনো ছাত্রের মাসভিত্তিক ইতিহাস জানা নেই: একটি মোট টাকা + নোট ("Previous balance")। |
| O2 | পুরনো বকেয়া কতদিন লেখা যাবে? | Append-only, audited, কখনো edit নয়; ভুল হলে মওকুফ (কারণসহ) তারপর নতুন entry। আলাদা "লক" এখন নেই। |
| O3 | মওকুফ কে করবে? | Institution Admin, **লিখিত কারণ ≥ 10 অক্ষর** বাধ্যতামূলক, audited, Super Admin দেখতে পান। টাকার সীমার ওপরে Super Admin-এর অনুমোদন **পরে** (আলাদা PR)। |
| O4 | Credit balance? | v1-এ নয় (void + মওকুফ + নতুন receipt)। |
| O5 | পুরনো বকেয়া "এই মাসে ধার্য"-তে? | না; "মোট বকেয়া"-য় আলাদা লাইনে। |
| O6 | 5.3 ভাগ? | **দুই PR।** **5.3a** = ফি আদায়, receipt/voucher (Variant B, দুই কপি), void, মোট বকেয়া, আংশিক ও পুরনো-আগে allocation, "Take payment" মোট বকেয়া দিয়ে আগে থেকে ভরা, receipt-এ আগের বকেয়া / এই পেমেন্ট / বাকি। **5.3b** = opening balance, মওকুফ, নিষ্ক্রিয়/পাস করা ছাত্রের আদায়। |
| — | পেমেন্টের তারিখ | **সবসময় আজ** (v1-এ back-dating নেই)। |
| — | ছবি/media | আলাদা PR, 5.3a-র পরে। এখন শুধু প্রোফাইলে photo slot (placeholder)। Storage plan: `docs/plans/phase-5-institution.md`। |

**ক্রম:** #18 → 5.2c (admission date + বহু-মাসের বকেয়া + তালিকা/প্রোফাইল redesign) → 5.3a → 5.3b → media।

## ৭. 5.3a-তে যা হলো (বাস্তবায়ন, migration 023)
- **একটি migration:** `supabase/migrations/023_collect.sql` (একা চালানোর দরকার নেই)। আগের সব (022c পর্যন্ত) চলা থাকতে হবে।
- **`record_payment` (নতুন signature):** `p_reference`, `p_obligations` (টিক দেওয়া আইটেম; না দিলে সব), `p_allow_repeat`।
  ক্রম: যাচাই → idempotency (একই `request_id` = একই পেমেন্ট) → ছাত্র `FOR SHARE` (waiver-এর সাথে deadlock এড়াতে) →
  obligation `FOR UPDATE` → আবার idempotency → overpayment/selection যাচাই → ২ মিনিটের মধ্যে একই ছাত্র + একই টাকা হলে
  `possible_duplicate` (UI "তবুও সংরক্ষণ" দেখায়) → receipt নম্বর → পুরনো-আগে allocation → audit। মওকুফ করা অংশ বাদ
  (`v_obligation_balances`)।
- **পেমেন্টে snapshot:** `dues_before`, শ্রেণি/শাখা/রোল — receipt-এ "আগের বকেয়া / এই পেমেন্ট / বাকি" পরে বদলায় না
  (trigger দিয়ে immutable)। 023-এর আগের পেমেন্টে এগুলো নেই — receipt-এ "Not recorded" ছাপা হয়।
- **`void_payment`:** কারণ 10–300 অক্ষর; পেমেন্ট মোছে না, `voided` করে; balance শুধু confirmed পেমেন্ট গোনে, তাই মাসগুলো
  আবার বকেয়া হয়। রেমিট্যান্সে গোনা টাকা হলে বন্ধ (`funds_committed`, আগের নিয়ম)।
- **পড়ার function:** `collect_options` (আদায় পাতা), `receipt_data` (receipt + voucher), `student_statement` (PDF)।
- **UI সিদ্ধান্ত (design থেকে ভিন্ন):** design-এ প্রতি সারিতে "Pay now" ঘরে আলাদা টাকা লেখা যায়; এখানে টিক + একটি মোট
  টাকা, যা পুরনো-আগে ভাগ হয় ("Pay now" কলাম শুধু দেখায়)। কারণ: SQL-এর allocation-এর সাথে সবসময় মেলে, ভুল ভাগের সুযোগ নেই।
- **সরানো:** GET-এ `generate_my_obligations` (পুরনো `/collect` প্রতিবার লিখত) — obligation এখন শুধু pg_cron বানায়।
- **5.3b-তে বাকি:** নিষ্ক্রিয়/পাস করা ছাত্রের আদায়, `/dues` (S4)।

### Rollback (023)
023 শুধু column/function/trigger/index যোগ করে আর `record_payment`/`void_payment` বদলায়; কোনো ডেটা মোছে না।
1. App আগের version-এ ফেরান (Vercel → আগের deployment → Promote) — পুরনো app পুরনো `record_payment` signature খোঁজে।
2. তারপর SQL: `drop function collect_options(uuid), receipt_data(uuid), student_statement(uuid), record_payment(uuid, numeric, payment_method, text, uuid, text, uuid[], boolean);` এবং 011-এর
   `record_payment(uuid, numeric, payment_method, text, uuid, text)` ও 005-এর `void_payment` আবার তৈরি (`docs/ALL-MIGRATIONS.sql`
   থেকে কপি) — **নতুন** numbered migration হিসেবে, পুরনো ফাইল edit নয়। নতুন column (`dues_before` ইত্যাদি) থেকে যাক —
   মুছলে receipt-এর ইতিহাস হারায়।

## ৮. 5.3b-তে যা হলো (বাস্তবায়ন, migration 024)
- **একটি migration:** `supabase/migrations/024_dues_bulk.sql` (একা চালানোর দরকার নেই)। 023 আগে চলা থাকতে হবে।
- **নিষ্ক্রিয় / পাস করা ছাত্রের আদায়:** `record_payment` যেকোনো অবস্থার ছাত্র নেয়; ছাত্র আবার সক্রিয় হয় না, নতুন মাস তৈরি হয় না —
  শুধু যা বকেয়া তা শোধ হয়। পেমেন্টের সময়ের অবস্থা `payments.student_status`-এ থাকে (immutable), audit-এ লেখা থাকে, receipt-এ
  আলাদা "Status" লাইন (PDF) আর অ্যাপে notice ("পরিশোধের সময় … ; এখন …")। `/collect` search-এ অবস্থা filter (ডিফল্ট সক্রিয়)।
- **`/dues` (প্রতিষ্ঠান অ্যাডমিন):** `dues_list` — শ্রেণি/শাখা/অবস্থা/মাস filter, বেশি বকেয়া বা পুরনো মাস আগে, ৫০টি করে পাতা;
  মোট ছাত্র, মোট বকেয়া, সবচেয়ে পুরনো মাস একই query-তে (window function)। মাস filter = শুধু সেই মাসের বকেয়া।
  `EXECUTE … USING` দিয়ে (student_list-এর মতো), যাতে প্রতি call আসল মান দিয়ে plan হয় — সাধারণ SQL function-এ generic
  plan 6,000 ছাত্রে 1.6 s নিচ্ছিল, এখন ≈ 125 ms। CSV: `dues_export` — একই সারি ও ক্রম, এক call-এ (≤ 20,000, jsonb), কারণ
  `dues_list` পাতা ধরে নিলে প্রতি পাতায় পুরো প্রতিষ্ঠানের হিসাব আবার হয় (6,000 সারিতে ≈ 40 s → এখন ≈ 0.3 s)।
- ~~**শ্রেণিভিত্তিক মওকুফ**~~ — **5.3b-fix-এ সরানো (migration 025, §৮ক দেখুন)।** যা ছিল: শ্রেণি (+ ঐচ্ছিক শাখা) + একটি ফি category + মাসের পরিসর; এখন শ্রেণিতে থাকা সব অবস্থার ছাত্র।
  প্রতিটি বকেয়া মাস পুরো মওকুফ, শোধ করা মাস বাদ। আগে preview (কতজন, কত মাস, মোট), তারপর কারণ (≥ 10 অক্ষর) + "নিশ্চিত"
  টিক → confirm। Confirm preview-এর মোট আবার মেলায় (বদলালে `stale`, নতুন preview লাগে); এক transaction, এক audit সারি
  (`class_fee_waive`), একই request id = একই ফল (`bulk_requests`)। কিছু মোছে না।
- **একসাথে পুরনো বকেয়া:** শ্রেণির টেবিলে টাকা লেখা অথবা CSV (Student ID, Amount, ঐচ্ছিক Note; ≤ 500 সারি)। একটি সাধারণ নোট
  বাধ্যতামূলক, সারির নোট থাকলে সেটা। Preview-এ প্রতি সারির ভুল; একটিও ভুল থাকলে confirm বন্ধ (সব বা কিছুই না)। প্রতি ছাত্রে
  একটি পুরনো বকেয়া (022b-র নিয়ম)। Audit: প্রতি ছাত্রে `opening_balance_add` (একক entry-র মতো) + একটি `opening_balance_bulk`।
- **Lock ক্রম:** পুরনো বকেয়া (একক ও একসাথে): আগে প্রতিষ্ঠান `FOR NO KEY UPDATE` (পেমেন্টের FK check আটকায় না), তারপর ছাত্র। Concurrency test C17।
- **আগে থেকে থাকা সমস্যা, ঠিক করা:** receipt PDF-এ ১২টি লাইন হলে নিচের অংশ (In words, বকেয়ার ঘর) টেবিলের ওপর পড়ত (5.3a থেকে)।
  এখন জায়গা মেপে যতগুলো সারি ধরে ততগুলো, বাকিগুলো এক লাইনে "N more items" (মোট ঠিক থাকে)।

### Rollback (024)
024 column/table/function যোগ করে আর `record_payment`, `receipt_data`, `add_opening_balance` একই signature-এ বদলায়; কিছু মোছে না।
1. App আগের version-এ ফেরান (Vercel → আগের deployment → Promote)।
2. তারপর **নতুন** numbered migration (পুরনো ফাইল edit নয়; শ্রেণিভিত্তিক মওকুফের function 025-এ আগেই মোছা): `drop function dues_list(uuid, text, student_status, date, text, int, int, uuid), dues_export(uuid, text, student_status, date, text, uuid, int), _dues_sql(uuid, text, student_status, date, text, boolean), student_sections(uuid), opening_candidates(uuid, text), preview_opening_balances(jsonb), add_opening_balances(jsonb, text, numeric, uuid);`
   এবং 023-এর `record_payment` / `receipt_data`, 022b-র `add_opening_balance` আবার তৈরি (`docs/ALL-MIGRATIONS-4.sql` থেকে কপি)।
   তখন নিষ্ক্রিয়/পাস করা ছাত্রের আদায় আবার বন্ধ হবে।
3. `payments.student_status` আর `bulk_requests` থেকে যাক — মুছলে receipt আর bulk কাজের ইতিহাস হারায়।

## ৮ক. 5.3b-fix: শ্রেণিভিত্তিক মওকুফ সরানো (migration 025)
Developer-এর সিদ্ধান্ত (PR #22-এর পরে): শ্রেণিভিত্তিক মওকুফ এখন লাগবে না। থাকছে: **একক মওকুফ** (`waive_obligation`, 022b) আর
**একসাথে পুরনো বকেয়া** (শ্রেণির টেবিল + CSV, 024)।
- **025** (`025_drop_class_waiver.sql`, একা চালাতে হবে না, আবার চালালেও নিরাপদ — `drop function if exists`): `waive_class`,
  `preview_class_waiver`, আর শুধু এদের helper `_class_waiver_rows`, `_class_waiver_args`, `_lock_student_dues` মোছে। 024 বদলানো হয়নি।
- **রেখে দেওয়া, ইচ্ছা করে:** আগে কেউ শ্রেণিভিত্তিক মওকুফ করে থাকলে তার `fee_waivers` সারি থাকবে (হিসাবের রেকর্ড মোছা হয় না; একক
  মওকুফের মতোই দেখায়)। Audit-এর `class_fee_waive` সারি আর তার label থাকবে। `bulk_requests`-এর kind check-এ `class_waive`
  থাকবে (আগের সারি থাকতে পারে; নতুন করে আর কেউ লিখতে পারে না)।
- **App:** `/dues`-এর "শ্রেণিভিত্তিক মওকুফ" বাটন, dialog, server action, validator, i18n key আর screenshot সরানো। `/dues` এখন 3 query
  (fee category আর লাগে না)। কোনো menu item বা link এর ওপর নির্ভর করত না।
- **Test:** মোছা function-গুলো আর নেই, ডাকলে "does not exist"; 025 দুবার চালালে ঠিক থাকে; একক মওকুফ চলে (আংশিক শোধ মাসে শুধু বাকিটা),
  Super Admin পারেন না। Concurrency: পেমেন্ট বনাম একক মওকুফ C15 থাকছে; C17-এ শুধু একসাথে পুরনো বকেয়ার অংশ।
- **Rollback (025):** দরকার হলে 024-এর ওই ৫টি function আবার তৈরি (একটি নতুন migration-এ, `docs/ALL-MIGRATIONS-4.sql` থেকে কপি) আর
  আগের app version। ডেটা কিছু বদলায়নি, তাই অন্য কিছু লাগবে না।

## ৯. মওকুফে Super Admin অনুমোদন (threshold) — শুধু নকশা
আলাদা ফাইল: `docs/plans/waiver-approval.md`। Developer-এর সিদ্ধান্ত: এই PR-এ শুধু plan; অনুমোদনের পর আলাদা PR-এ setting +
pending flow। এখন কোনো setting বানানো হয়নি (কাজ না করা setting রাখা হবে না)।

## ১০. পরের PR: 5.3c — Super Admin-এর read-only প্রতিষ্ঠান view (5.3b-র পরে, 5.4-এর আগে)
লক্ষ্য: Super Admin Institutions পাতা থেকে একটি প্রতিষ্ঠান খুলে তার ছাত্র আর টাকার হিসাব দেখবেন, কিন্তু আদায় বা কিছু বদলাতে পারবেন
না। আদায় শুধু প্রতিষ্ঠান অ্যাডমিন।
1. প্রতিষ্ঠানের পাতায় tab: **Summary** (ছাত্র, এ বছরের আদায়, মোট বকেয়া, খরচ, পাঠানো টাকা), **Classes** (প্রতি শ্রেণিতে ছাত্র +
   বকেয়া), **Students** (server-side পাতা, বকেয়া, filter, search)।
2. ছাত্রে click → **একই** প্রোফাইল component, read-only mode: header, summary card, এককালীন ফি, ১২ মাসের grid, পেমেন্টের ইতিহাস,
   তথ্য, শ্রেণির ইতিহাস। সব লেখার কাজ (আদায়, void, মওকুফ, পুরনো বকেয়া, মাস যোগ, edit, শ্রেণি বদল, অবস্থা বদল, ভর্তি) লুকানো বা
   "শুধু দেখা" লেখা disabled — কোনো অকেজো বাটন নয়।
3. Database-এও: test — Super Admin `record_payment`, `void_payment`, `waive_obligation`, `add_opening_balance`, ছাত্র create/update
   ইত্যাদি ডাকলে প্রত্যাখ্যাত; প্রতিষ্ঠান অ্যাডমিন অন্য প্রতিষ্ঠান দেখতে পারেন না।
4. Receipt: Super Admin আগের receipt PDF খুলতে/নামাতে পারবেন (শুধু পড়া)।
5. Statement/Export: অনুমোদিত (পড়া), স্পষ্টভাবে বাছাই করা প্রতিষ্ঠানের।
6. ছাত্রের ছবি এখন নয় (media PR পরে); তখন Super Admin শুধু দেখবেন।
7. **Super Admin-এর প্রোফাইল দেখা audit-এ লেখা হবে কি না — কাজ শুরুর আগে developer-কে জিজ্ঞেস করা হবে** (ডিফল্ট বন্ধ)।
8. Performance: একই budget; মোট SQL-এ; প্রতি পাতায় ≤ 6 query; First Load JS ≤ 170 kB।
- পুনর্ব্যবহার: `student_list`, `student_profile`, `class_summary`, আর 5.3b-র `dues_list` / `dues_export` / `student_sections` —
  সবগুলো আগে থেকেই `p_inst` নেয় আর RLS মানে (024-এর test: Super Admin বাছাই করা প্রতিষ্ঠান পড়তে পারেন, অন্য অ্যাডমিন পারেন না)।
  লজিক নকল হবে না। Migration শুধু দরকার হলে; SQL ক্রম PR-এ; আগে staging।

### ১০ক. 5.3c যেভাবে তৈরি হলো (PR 5.3c)
- **সিদ্ধান্ত (developer):** Super Admin-এর প্রোফাইল দেখা audit-এ **লেখা হয় না** (বন্ধ)। দ্বিতীয় Super Admin বা support staff এলে
  আবার ভাবা হবে। Waiver approval (waiver-approval.md Q1–Q6) পিছিয়ে দেওয়া হয়েছে — single-institution pilot-এ লাগবে না।
- **পাতা:** `/institutions/[id]?tab=summary|classes|students|payments`। Header card (কোড · ঠিকানা · অ্যাডমিন, "শুধু দেখা" chip),
  ৪টি KPI (সক্রিয় শিক্ষার্থী + শ্রেণি, এ বছরের আদায় + এ মাস, মোট বকেয়া + কতজন, খরচ / পাঠানো)। প্রতি tab শুধু নিজের data পড়ে।
  - Summary: আগের চার্ট, প্রোফাইল, অ্যাডমিন (Super Admin-এর নিজের কাজ — সক্রিয়/নিষ্ক্রিয় আর অ্যাডমিন — থাকল)।
  - Classes: `student_overview` (শ্রেণিপ্রতি সক্রিয় শিক্ষার্থী + বকেয়া) → click করলে Students tab সেই শ্রেণিতে।
  - Students: প্রতিষ্ঠান অ্যাডমিনের **একই** `StudentsView` (read-only mode): খোঁজ, শ্রেণি, শাখা, অবস্থা, শুধু বকেয়া, পাতা,
    CSV export (`?inst=`, ফাইলের নামে প্রতিষ্ঠানের কোড)। Add/charge বাটন নেই।
  - Payments: নতুনগুলো আগে, ২৫টি করে, সব/নিশ্চিত/বাতিল; রসিদ PDF খোলা/নামানো; শিক্ষার্থীর নামে click → প্রোফাইল।
- **প্রোফাইল:** `/institutions/[id]/students/[sid]` — একই `StudentProfileView` (`ro`): আদায়, edit, শ্রেণি বদল, অবস্থা, ফি, মওকুফ,
  পুরনো বকেয়া, মাস যোগ — সব বাদ; "শুধু দেখা" chip + notice; রসিদ = PDF; statement print থাকল (পড়া)। শিক্ষার্থী অন্য
  প্রতিষ্ঠানের হলে 404।
- **Mockup থেকে পার্থক্য:** "Paid (year)" কলাম নেই — শিক্ষার্থীপ্রতি এ বছরের আদায় কোনো function দেয় না, শুধু এর জন্য নতুন
  SQL না লিখে প্রতিষ্ঠান অ্যাডমিনের তালিকার কলামই (অভিভাবক, শেষ পেমেন্ট, বকেয়া) রাখা হলো।
- **Migration 026 `institution_view(p_inst)`:** header + Summary এক query-তে (আগে ≈ 9 query)। শুধু পড়ে, security invoker,
  existing function/view থেকে (`student_overview`, `report_monthly`, `institution_period_totals`, `v_institution_financials`,
  `v_monthly_remittance`) — টাকার কোনো লজিক নকল নয়।
- **Database প্রমাণ:** `supabase/tests/sa-readonly.test.mjs` — `authenticated`-এর চালানো যায় এমন প্রতিটি লেখার function হয়
  Super Admin-এর নিজের allowlist-এ, নয়তো Super Admin-কে `forbidden` দেয় (২৭টি আসল argument-সহ call; ২১টি টেবিলের snapshot
  অপরিবর্তিত); নতুন লেখার function যোগ হলে test fail করবে যতক্ষণ না এখানে শ্রেণিভুক্ত হয়। প্রতিষ্ঠান অ্যাডমিন B অন্য প্রতিষ্ঠানের
  কিছু দেখেন না, বদলাতেও পারেন না।
- **Rollback (026):** `drop function if exists institution_view(uuid);` (তার আগে app-এর আগের version deploy)। কোনো data নেই।
