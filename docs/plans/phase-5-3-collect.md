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
