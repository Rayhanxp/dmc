# Plan: Phase 5 — Institution Admin screens

**অবস্থা:** অনুমোদিত (developer), নিচের সিদ্ধান্তসহ। 5.1 merged (PR #16), 5.2 merged (PR #17)। 5.2b চলছে। **Voucher: Variant B (A4, দুটি কপি)** — developer-এর সিদ্ধান্ত (§৪ক); বানানো হবে PR 5.3-এ।
ভিত্তি: `docs/plans/profiles-classes.md` (অনুমোদিত), `design/IA-*.dc.html`, `design/Modals.dc.html`, `design/Mobile.dc.html`, `docs/plans/performance-budget.md`।

## ০. এখন কী আছে (main `64ab59e`)
| পাতা | অবস্থা |
|---|---|
| `/statements` (Reports), `/audit`, `/account/security` | ✅ নতুন (4c / Phase 2), shared component। Phase 5-এ শুধু ছোট মিল-যাচাই |
| `/dashboard`, `/students`, `/students/[id]`, `/fees`, `/collect`, `/collect/[id]`, `/income-expense`, `/submissions` | ❌ পুরনো (legacy) পাতা, 29–60 লাইন, i18n allowlist-এ, design-এর সঙ্গে মেলে না |
| `/dues` | nav-এ `ready: false` |
| PDF receipt | ✅ harfbuzz shaping (PR #14); layout নতুন voucher হবে PR 5.3-এ (§৪ক) |

### পড়তে গিয়ে পাওয়া দুটি সমস্যা (rule 7: লুকানো হচ্ছে না)
1. **ছাত্র পুনরায় সক্রিয় করলে পুরনো মাসের বকেয়া তৈরি হয়ে যায়।**
   - `_generate_obligations` assignment-এর `start_month` থেকে বর্তমান মাস পর্যন্ত প্রতিটি মাসের বকেয়া বানায়। কোনো মাস বাদ যায় শুধু তখন, যখন বানানোর মুহূর্তে ছাত্রটি নিষ্ক্রিয়।
   - তাই কেউ মার্চ–মে নিষ্ক্রিয় থেকে জুনে আবার সক্রিয় হলে, জুনের প্রথম run-এই মার্চ–মে-র বকেয়াও তৈরি হয়।
   - সমাধান PR 5.2-এ: status বদল শুধু `set_student_status` function দিয়ে হবে। নিষ্ক্রিয় করার সময় assignment-এর `end_month` বসবে, আর সক্রিয় করলে নতুন assignment শুরু হবে সক্রিয় হওয়ার মাস থেকে।
   - পুরনো migration বদলাবে না।
2. **টাকার হিসাব ঠিক করে এমন টেবিলে সরাসরি লেখা যায়।**
   - `students`, `classes`, `fee_types`, `fee_assignments`-এ Institution Admin-এর insert/update RLS policy আছে, আর `src/actions/school.ts` সরাসরি insert করে।
   - `fee_assignments` থেকেই বকেয়া তৈরি হয়, অথচ সরাসরি লেখায় audit হয় না। এটা rule 4-এর আত্মার বিরুদ্ধে। যেমন `start_month` পিছিয়ে দিলে পুরনো মাসের বকেয়া তৈরি হয়ে যায়।
   - সমাধান: নতুন migration-এ এই policy সরানো হবে, সব লেখা SECURITY DEFINER function দিয়ে হবে audit-সহ। এটা PR 5.1 (classes, fee_types) আর 5.2 (students, assignments)-এ।

## ১. Screen তালিকা (Institution Admin)
| # | Screen | Design | কী করে |
|---|---|---|---|
| S1 | Dashboard | IA-Dashboard | Quick actions (ফি আদায়, ছাত্র যোগ, খরচ যোগ); দুই সারি KPI (এই মাস: আদায়/আয়/খরচ/বকেয়া; Available balance, Pending জমা, অনুমোদিত, মোট বকেয়া ছাত্র); সাম্প্রতিক payment, খরচ, জমা |
| S2 | ছাত্রছাত্রী তালিকা | Main design system (artboard নেই) | Filter: শ্রেণি, শাখা, status; খোঁজা: নাম, কোড, অভিভাবকের ফোন; 50 row; "ছাত্র যোগ করুন" drawer; রোল duplicate হলে সতর্কতা |
| S3 | ছাত্রের প্রোফাইল | Main | প্রোফাইল card + সম্পাদনা; শ্রেণি বদল (কার্যকর মাস আর নতুন ফি আগে দেখায়); নিষ্ক্রিয়/সক্রিয় (কারণসহ); ফি (assignment) তালিকা আর ছাত্রভিত্তিক ফি বদল; শ্রেণির ইতিহাস; বকেয়া মাস অনুযায়ী; payment তালিকা (paginated) |
| S4 | বকেয়া (`/dues`) | Main | যাদের বকেয়া আছে: শ্রেণি/শাখা filter, পুরনো-আগে sort, মোট SQL-এ; সারি থেকে সরাসরি "আদায়" |
| S5 | ফি আদায় | IA-Collect | ৩ ধাপ: ছাত্র খোঁজা → কোন বকেয়া (পুরনো-আগে, আংশিক চলে) → পদ্ধতি/reference → নিশ্চিত modal; idempotent `request_id` |
| S6 | Receipt পাতা + void | IA-Collect, Modals | Receipt দেখা, PDF voucher download (§৪ক), print; void modal (কারণ বাধ্যতামূলক, Modals-এর মতো) |
| S7 | আয় ও খরচ | Main + Modals | দুই tab; যোগ drawer; void modal; cap = Available − Pending (সিদ্ধান্ত অনুযায়ী) |
| S8 | HQ-তে জমা | IA-Submit | জমার form (PS নম্বর, মাস, পদ্ধতি, তারিখ, reference), cap দেখায়; তালিকা: pending/approved/rejected/reversed + কারণ |
| S9 | Settings → শ্রেণি | IA-Settings | তালিকা (ছাত্র সংখ্যা, বকেয়া SQL-এ), যোগ/নাম বদল/archive, শ্রেণির ফি (`class_fees`), "Template থেকে যোগ করুন" |
| S10 | Settings → ফি category | IA-Settings | ফি টাইপ যোগ/সম্পাদনা/archive (মাসিক / এককালীন); design-এর "Per term / Yearly" disabled, "শীঘ্রই" (D2); receipt prefix / পরের নম্বর শুধু দেখা (D4) |
| S11 | বর্ষশেষের promotion | Main + Modals | শ্রেণি বাছাই → ছাত্র (সবাই টিক) → preview → নিশ্চিত; শেষ বর্ষে "পাশ করে বের হয়েছে"; undo (শর্তসাপেক্ষ) |
| — | Reports, Audit | ✅ আছে | Phase 5-এ শুধু IA-র দিক থেকে screenshot যাচাই |

**Phase 5-এ নয়:** আমার প্রোফাইল, প্রতিষ্ঠানের তথ্য সম্পাদনা → Phase 6 (অনুমোদিত plan অনুযায়ী)। ছবি / proof upload → Phase 7।

## ২. ছোট PR-এ ভাগ আর ক্রম
প্রতিটি PR: আলাদা branch `main` থেকে; screenshot bn/en × light/dark × 1440/390; dev-only sample পাতা (`page.dev.tsx`, কোনো DB data নয়); সব check; ওই PR-এর ফাইল i18n allowlist থেকে বের হবে।

| PR | নাম | Migration | Screen | কেন এই ক্রমে |
|---|---|---|---|---|
| **5.1** | শ্রেণি আর ফি category | `019_classes_fee_types.sql` | S9, S10 | ছাত্র, ভর্তি আর promotion সব `class_fees`-এর ওপর নির্ভর করে |
| **5.2** | ছাত্রছাত্রী | `020a_student_graduated.sql` (**একা চালাতে হবে**), `020b_students.sql`, `020c_rls_initplan.sql` | S2, S3 | সমস্যা ১ ও ২-এর সমাধান; promotion-এর ভিত্তি (`change_student_class`, history); `graduated` status এখানে (D1) |
| **5.2b** | ফি ক্যাটাগরি template, বাংলা নাম, "শুধু ভর্তির সময়", পুরো ক্লাসে এককালীন ফি | `021_fee_templates.sql` | S10, S2 | developer-এর addendum (§৮) |
| **5.3** | আদায়, receipt voucher, বকেয়া + পুরনো বকেয়া, মওকুফ | `022_collect.sql` (খসড়া) | S5, S6, S4 | ছাত্র ঠিক হলে তবেই আদায়; `/dues` nav চালু; voucher (§৪ক); বিস্তারিত প্রস্তাব: `docs/plans/phase-5-3-collect.md` |
| **5.4** | আয়-খরচ (খরচের category সহ, D5) আর HQ-তে জমা | `0xx_expense_categories.sql` | S7, S8 | পুরনো `finance.ts`, `payments.ts` সরবে |
| **5.6** | বর্ষশেষের promotion | `0xx_promotion.sql` (`graduated` আগেই 5.2-এ এসেছে) | S11 | সবচেয়ে ঝুঁকির; 5.2-এর class-change নিয়ম পরীক্ষিত হওয়ার পর |
| **5.5** | Dashboard | সম্ভবত নেই (`institution_period_totals` আছে) | S1 | সব data-র উৎস তৈরি হওয়ার পর শেষে; allowlist-এর `phase5` অংশ খালি হবে |

> **অনুমোদিত ক্রম: 5.1 → 5.2 → 5.3 → 5.4 → 5.6 → 5.5।** Go-live তারিখে ক্রম বদলালে developer জানাবেন।
> Migration নম্বর কাজ শুরুর সময় main-এর পরের নম্বর থেকে নেওয়া হবে (019, 020, …); টেবিলের নম্বরগুলো আনুমানিক।

### PR 5.1 — বিস্তারিত (DB)
- `classes`: `name_bn`, `level`, `sort_order`, `archived_at`। `class_templates` (seed: SSC Voc 9/10, HSC BMT 11/12, BA, BSS, MA)। `class_fees`।
- Function: `add_classes_from_template`, `create_class`, `update_class`, `set_class_fees`, `create_fee_type`, `update_fee_type`। সব audit হয়।
- `classes`, `fee_types`-এর insert/update policy সরানো হবে।
- `class_summary(p_inst)`: প্রতি শ্রেণির ছাত্র সংখ্যা আর বকেয়া, একটি query-তে।
- Test: অন্য প্রতিষ্ঠানে লেখা যায় না, Super Admin শুধু পড়ে, template idempotent, archive।

### PR 5.2 — বিস্তারিত (DB)
- `students`: `section`, `roll`, `address`, `updated_at`। `student_class_history` (append-only, no update/delete)।
- Function: `create_student` (শ্রেণির `class_fees` থেকে ভর্তির মাস থেকে assignment), `update_student` (`changes` audit-এ), `set_student_status` (সমস্যা ১), `change_student_class`, `set_student_fee` (ছাত্রভিত্তিক ছাড়/বদল: পুরনো assignment শেষ, পরের মাস থেকে নতুন)।
- কার্যকর মাস নিয়ম (সব জায়গায় এক): ছাত্রের সর্বশেষ তৈরি হওয়া বকেয়া মাসের পরের মাস। ফলে **কোনো তৈরি হওয়া বকেয়া বা payment কখনো বদলায় না**।
- `students`, `fee_assignments`-এর insert/update policy সরানো হবে।
- Index ও `pg_trgm` খোঁজা (profiles-classes plan অনুযায়ী)।
- **Load test** (B8, `performance-budget.md`): PGlite-এ synthetic 10k ছাত্র / 100k payment; তালিকা, খোঁজা, `/dues`, `class_summary`-এর সময় PR-এ। আসল DB-তে কিছু নয়।

### PR 5.6 — বর্ষশেষের promotion (অনুমোদিত design, সংক্ষেপে)
- `promotion_preview` (শুধু পড়ে) → `promote_students` (একটি transaction, set-based, ≤ 500 id, `request_id` idempotent, `batch_id`) → `undo_promotion(batch_id)` (কার্যকর মাসের বকেয়া তৈরি হওয়ার আগেই শুধু)।
- পুরনো বকেয়া পুরনো মাসেই থাকে; promotion আটকায় না।
- যাদের টিক তোলা হয়নি তারা আগের শ্রেণিতে থাকে।
- শেষ বর্ষ: status `graduated` (D1): ভবিষ্যৎ assignment বন্ধ, পুরনো বকেয়া থাকে। Enum মান আলাদা ফাইলে, যা একা চালাতে হবে (018a-র মতো)।
- Test: পুরনো obligation/payment/allocation-এর hash promotion-এর আগে-পরে হুবহু এক; দুবার চালালে একবারই; undo-র শর্ত; অন্য প্রতিষ্ঠান; 10k ছাত্রে সময়।

## ৩. Performance (rule 12) — প্রতিটি PR-এ
- সব তালিকা server-side 50 row (সর্বোচ্চ 100)। যোগফল SQL-এ। প্রতি পাতা ≤ 6 query, N+1 নেই।
- First Load JS ≤ 170 kB, প্রতিটি বদলানো route-এর সংখ্যা PR-এ।
- Collect-এর ছাত্র খোঁজা: debounce + server search (trigram index), সব ছাত্র browser-এ পাঠানো নয়।

## ৪. সিদ্ধান্ত (developer, অনুমোদিত)
| # | বিষয় | সিদ্ধান্ত |
|---|---|---|
| D1 | শেষ বর্ষ | নতুন status `graduated`; enum-এর জন্য আলাদা SQL ফাইল `020a_student_graduated.sql`, **একা চালাতে হবে** (PR 5.2-এ আনা হয়েছে, developer-এর নির্দেশে) |
| D2 | ফি frequency | শুধু মাসিক আর এককালীন। Design-এর "Per term / Yearly" disabled অবস্থায় "শীঘ্রই" লেখা থাকবে |
| D3 | Payment-এর তারিখ | সবসময় আজ; v1-এ পেছানো যায় না। পরে বিকল্প: একই মাসের মধ্যে কারণসহ পেছানো |
| D4 | Receipt prefix / নম্বর | শুধু দেখা (rule 10) |
| D5 | খরচের category | হ্যাঁ, আলাদা টেবিল + settings (PR 5.4) |
| D6 | Receipt-এ আগের ও বর্তমান বকেয়া, "Authorized signature" | হ্যাঁ |
| D7 | Receipt-এর ভাষা | **শুধু ইংরেজি label** (বাংলা label নেই, প্রতিষ্ঠানের বাংলা নাম নেই)। ব্যবহারকারীর লেখা (ছাত্রের নাম, নোট, void-এর কারণ) যেমন লেখা হয়েছে তেমনই ছাপা হয়, বাংলাসহ, harfbuzz pipeline দিয়ে (#14)। CLAUDE.md আর MASTER-PROMPT সেই অনুযায়ী বদলানো হয়েছে |

## ৪ক. Receipt voucher (PR 5.3-এ বানানো হবে)
- **সিদ্ধান্ত (developer): Variant B — A4, দুটি কপি** (Student copy / Office copy, মাঝে cut line)। Variant A বাদ।
- **Sample:** `docs/samples/` — সিদ্ধান্তের জন্য fixture থেকে বানানো ছিল (script 5.3a-তে মুছে গেছে; এখন dev-only `/dev/pdf/receipt`, `?void=1`, `?many=1`); কাল্পনিক প্রতিষ্ঠান `SMP-000`।
  - **Variant A:** A5, একটি কপি — `receipt-A-a5.pdf`, `receipt-A-a5-void.pdf`
  - **Variant B:** A4-এ দুটি কপি (Student copy / Office copy, মাঝে cut line) — `receipt-B-a4-two-copies.pdf`, `receipt-B-a4-two-copies-void.pdf`
- **দুটিতেই থাকে:** প্রতিষ্ঠানের নাম ও ঠিকানা (ফোন, EIIN); receipt নম্বর ও তারিখ; "Received from" (নাম), Student ID, class/section/roll; ফি-র সারি (বিবরণ, মাস, টাকা); মোট; ইংরেজিতে কথায় টাকা ("… taka only", lakh/crore, paisa থাকলে "and … paisa"); payment method ও reference; আগের বকেয়া → এবার দেওয়া → বর্তমান বকেয়া; নোট; "Received by" (আদায়কারীর নাম) আর "Authorized signature" লাইন; void হলে VOID watermark আর কারণ; footer (computer-generated, ছাপার সময়)।
- **এখনো নয়:** QR code (যাচাইয়ের link) — পরের বিকল্প হিসেবে রাখা।
- **PR 5.3-এ:** Variant B `src/lib/pdf/receipt.ts`-এ; `amountInWords` unit test-সহ `src/lib`-এ; "আগের বকেয়া" = এই payment-এর আগের outstanding, "বর্তমান বকেয়া" = পরের (void হলে payment-এর সময়ের মান ছাপা হয়, আজকের নয়); sample script মুছে যাবে।

## ৫. Phase 2b MFA — অবস্থান (অনুমোদিত)
- **অনুমোদিত: Phase 5 → Phase 6 → Phase 2b MFA → Phase 7 → Phase 8।**
- **শর্ত (developer):** MFA শেষ হতে হবে go-live-এর আগে, আর কোনো আসল remittance approve/reject/reverse-এর আগে।
- কারণ:
  - আসল ঝুঁকি (টাকা approve/reject/reverse) আসবে go-live-এর পর (Phase 9); তার আগে MFA থাকলেই চলে।
  - Phase 6 Settings/Security পাতা পূর্ণ করে; MFA enrolment, recovery code আর "MFA reset" (Super Admin অন্য admin-এর জন্য) সেখানেই বসে। আগে করলে ওই পাতা দুবার বানাতে হবে।
  - Phase 8-এর hardening (RLS প্রতিটি role, rate limiting) MFA-সহ চূড়ান্ত অবস্থার ওপর চালানো উচিত।
- MFA-র scope (অনুমোদিত): Super Admin-এর approve/reject/reverse-এর আগে বাধ্যতামূলক TOTP (`aal2`), SQL function-এ `auth.jwt()->>'aal'` যাচাই (নতুন migration)।

## ৬. যা বদলাবে না
- কোনো applied migration বদলানো হবে না; সব নতুন নম্বরে।
- Remittance cap = Available − Pending; খরচও; void আটকায় যখন committed টাকা অরক্ষিত হয়। (সিদ্ধান্ত: রাখা)
- আসল database-এ কোনো dummy data নয়; visual check শুধু dev-only sample পাতায়।

## ৭. PR 5.2 — ছাত্রছাত্রী: যা হলো (DB নিয়ম)
- **মাসের নিয়ম (সব SQL ঠিক করে, client নয়; মাস = Asia/Dhaka):**
  - ভর্তি: ফি এই মাস বা পরের মাস থেকে (`p_fees_next`); কখনো পেছনের মাস নয়। ভর্তির তারিখ শুধু তথ্য।
  - শ্রেণি বদল ও ছাত্রের নিজের মাসিক ফি বদল: **পরের মাস** থেকে (এই মাস আগে ধার্য হয়ে যায়); আগের মাস কখনো বদলায় না।
  - নিষ্ক্রিয় / উত্তীর্ণ: এই মাস ধার্য থাকে, এরপর মাসিক ফি বন্ধ (`end_month` = এই মাস, `ended_reason = 'status'`); ভবিষ্যতের এককালীন ফি বন্ধ।
  - আবার সক্রিয়: মাসিক ফি **এই মাস** থেকে আবার; নিষ্ক্রিয় মাসগুলোর কোনো বকেয়া নয় (back-dues bug-এর সমাধান)।
- **লেখা শুধু audited SECURITY DEFINER function দিয়ে:** `create_student`, `update_student`, `set_student_status`, `change_student_class`, `set_student_fee`। `students` / `fee_assignments`-এ app-এর সরাসরি insert/update অধিকার নেই।
- **পড়া:** `student_list` (server-side page, filter, search — trigram index), `student_filters`, `student_profile` (মোট হিসাব SQL-এ)।
- **020c:** RLS policy-র helper (`is_super_admin()`, `my_institution_id()`, `auth.uid()`) `(select …)`-এ মোড়া → প্রতি query-তে একবার (আগে প্রতি row-এ)। Predicate হুবহু এক। Load test-এ ধরা পড়েছে।
- **Load test:** `npm run test:perf` — PGlite বা throwaway local Postgres-এ synthetic 10,000 ছাত্র / 100,000 payment; আসল database কখনো নয়।

### Rollback (PR 5.2)
- **Code:** Vercel-এ আগের deployment-এ "Promote to production" (বা PR revert)। পুরনো code নতুন DB-র সঙ্গে চলে না (পুরনো `/students` সরাসরি insert করত, 020b-র পর তা বন্ধ) — তাই code rollback করলে নিচের DB rollback-ও লাগবে, অথবা code-ই সামনে রাখুন।
- **020c (শুধু performance):** ফেরানো নিরাপদ, data ছোঁয় না — প্রতিটি policy আগের রূপে: `alter policy <name> on <table> using (is_super_admin() or institution_id = my_institution_id());` (institutions: `id = my_institution_id()`, profiles: `id = auth.uid() or is_super_admin()`, institution_admins: `user_id = auth.uid() or is_super_admin()`) আর `class_summary` 019-এর সংজ্ঞায়।
- **020b:** নতুন column/টেবিল/function শুধু যোগ হয়েছে; পুরনো data বদলায়নি। ফেরাতে: `grant insert, update on students, fee_assignments to authenticated;` + 003-এর `students_ins/upd`, `fee_assignments_ins/upd` policy আবার তৈরি; নতুন function drop। নতুন column ও `student_class_history` রেখে দেওয়া নিরাপদ (পুরনো code সেগুলো পড়ে না)। কোনো ledger row (obligation/payment) মোছা হয় না।
- **020a:** Postgres-এ enum মান মোছা যায় না; থাকলে ক্ষতি নেই। কোনো ছাত্র `graduated` হয়ে থাকলে rollback-এর আগে তাকে `inactive` করুন (audited function দিয়ে)।


## ৮. PR 5.2b — ফি ক্যাটাগরি template ও পুরো ক্লাসে এককালীন ফি (developer-এর addendum)
- **ক্যাটাগরি (template, কিছুই নিজে থেকে তৈরি হয় না):** (১) Admission & Registration Fee / ভর্তি ও রেজিস্ট্রেশন ফি — এককালীন, **শুধু ভর্তির সময়**; (২) Form Fill-up Fee / ফরম ফিলআপ ফি — এককালীন, নির্দিষ্ট শ্রেণিতে; (৩) Monthly Tuition Fee / মাসিক বেতন — মাসিক; (৪) Exam Fee / পরীক্ষা ফি — এককালীন, বছরে কয়েকবার। Receipt-এ ইংরেজি নাম।
- **021:** `fee_types.name_bn`, `template_key`, `admission_only` (শুধু এককালীন — DB check); `fee_type_templates` (read-only); `add_fee_types_from_template` (admin প্রতিটির টাকা লেখেন; একই key বা একই ইংরেজি/বাংলা নাম থাকলে বাদ; audited); `create/update_fee_type`-এ বাংলা নাম ও admission-only (audited)।
- **"শুধু ভর্তির সময়":** ভর্তিতে (শ্রেণির default বা বাছাই করা তালিকা) ধার্য হয়। শ্রেণি বদলে নয় (020b আগে থেকেই শুধু মাসিক ফি শুরু করে), পুরো ক্লাসে নয়, promotion-এ নয় (5.6-কে এই নিয়ম মানতে হবে)। হাতে যোগ: শুধু যে ছাত্র **এই মাসে** Kosh-এ ভর্তি হয়েছে (ভর্তির সময় ভুলে গেলে ঠিক করার জন্য)।
- **`charge_class_fee(class, section, fee, month, amount, confirm)`:** সক্রিয় ছাত্র মাত্র; এককালীন ও admission-only নয় এমন ক্যাটাগরি; মাস = এই মাস … +11 (আগের মাস কখনো নয়); টাকা না দিলে শ্রেণির default, না থাকলে ক্যাটাগরির default; `confirm = false` = preview (কিছু লেখে না: ছাত্র সংখ্যা, আগেই আছে, প্রোফাইলে বাতিল করা, নতুন, মোট — সব SQL-এ); confirm = একটি set-based insert, ছাত্র/ক্যাটাগরি/মাস-প্রতি idempotent, এই মাস হলে সাথে সাথে বকেয়া; একটি audit row (`class_fee_charge`)। প্রোফাইলে কারো ওই মাসের ফি বাতিল করা থাকলে সেটা আবার চালু হয় না।
- **Rollback (5.2b):** code আগের deployment-এ; DB: `drop function charge_class_fee(uuid, text, uuid, date, numeric, boolean), add_fee_types_from_template(jsonb), school_templates();` তারপর `create/update_fee_type` 019-এর ৩/৪-parameter রূপে ফেরানো (019 ফাইল থেকে দুটো function + grant), `set_student_fee` ও `student_profile` 020b-র রূপে। নতুন column (`name_bn`, `template_key`, `admission_only`) আর `fee_type_templates` রেখে দেওয়া নিরাপদ (পুরনো code পড়ে না)। ক্লাসে ধার্য করা ফি **ledger** — মোছা হয় না; ভুল হলে ভবিষ্যৎ মাসেরটা প্রোফাইল থেকে বাতিল, ধার্য হয়ে গেলে 5.3-এর মওকুফ।

## ৯. ছবি / media (আলাদা PR, 5.3a-র পরে — এখন বানানো হবে না)
- এখন: প্রোফাইলের মাথায় শুধু photo slot (placeholder, কোনো upload বোতাম নেই)।
- পরিকল্পনা: Supabase Storage-এ **private** bucket `student-photos`, path `{institution_id}/{student_id}/{uuid}.webp`; Storage RLS — শুধু নিজের প্রতিষ্ঠান পড়তে/লিখতে পারে, Super Admin পড়তে পারে; ছবি দেখানো হয় স্বল্পমেয়াদি signed URL দিয়ে (public URL নয়)।
- Upload-এর আগে browser-এ resize (সর্বোচ্চ 512 px, WebP, ≤ 150 kB); server-এ MIME/আকার যাচাই; `students.photo_path` (নতুন migration) শুধু SECURITY DEFINER function দিয়ে বদলায়, audited; পুরনো ছবি মোছা হয় না যতক্ষণ না retention নিয়ম ঠিক হয়।
- তালিকায় ছবি নয় (performance) — initials avatar; শুধু প্রোফাইলে ছবি।

## ১০. PR 5.2c — ভর্তির তারিখ, পেছনের মাসের বকেয়া, আগের বকেয়া, মওকুফ, নতুন তালিকা ও প্রোফাইল
- **ভর্তির তারিখ** = `students.admitted_on` (003 থেকেই আছে): default আজ (Asia/Dhaka), ভবিষ্যৎ নয়, ৫ বছরের বেশি পুরনো নয় (DB check, সেট বা বদলের সময়)। ফি শুরু ভর্তির মাস থেকে (default), কখনো তার আগে নয়।
- **পেছনের মাস (backfill) — মূল পথ:** শুরুর মাস অতীতে হলে সেখান থেকে এই মাস পর্যন্ত প্রতিটি মাস একবারে তৈরি হয় — কিন্তু আগে preview (`preview_admission` / `preview_backfill`: "৫ মাস × ১,৫০০.০০ = ৭,৫০০.০০"), তারপর admin-এর স্পষ্ট Confirm। Confirm call preview-র মোট টাকা সাথে নিয়ে যায়; এর মধ্যে কিছু বদলালে (`backfill_changed`) বাতিল — যা দেখানো হয়েছে ঠিক তাই লেখা হয়। Idempotent: একই ছাত্র + ক্যাটাগরি + মাসের দ্বিতীয় obligation DB trigger-এ অসম্ভব (nightly job-ও তাই নিরাপদ)। প্রোফাইলের "আরও → পেছনের মাস যোগ" একই নিয়মে।
- **Admission-only ফি হাতে:** এই মাসে ভর্তি হলে সরাসরি; আগের মাসে ভর্তি হলে ভর্তির মাস থেকে preview/confirm dialog খোলে (PR #18-এর সিদ্ধান্ত)।
- **আগের বকেয়া (opening balance) — বিকল্প পথ:** `add_opening_balance` — system ক্যাটাগরি "Previous balance / আগের বকেয়া" (frequency `opening_balance`, 022a enum, settings-এ দেখায় না, নাম/ধরন বদলানো যায় না), ছাত্র-প্রতি একবার, নোট ≥ ৩ অক্ষর, audited। শুধু যার মাসভিত্তিক ইতিহাস অজানা। ভুল হলে মওকুফ — edit/delete নয়।
- **মওকুফ (waiver):** `waive_obligation` — একটি obligation-এর যা এখনো বাকি তার পুরোটা; কারণ ≥ ১০ অক্ষর; append-only টেবিল `fee_waivers` (RLS, update/delete trigger-এ বন্ধ); audited (Super Admin audit log-এ দেখেন)। মাস মোছা হয় না, গ্রিডে "Waived" দেখায়। সব জায়গায় বাকি = ধার্য − পরিশোধ − মওকুফ (`v_obligation_balances`), তাই মওকুফ মাসে টাকা যায় না।
- **সব মোট SQL-এ:** `student_overview` (শ্রেণি কার্ড, মোট বকেয়া, বকেয়া আছে এমন ছাত্র), `student_list(..., p_dues_only)` (due_items, oldest_due, last_paid_at), `student_profile` (totals, due_summary, due_items ≤ ৩৬, last_payment), `student_payments` (022c: এক পাতা payment, প্রতিটি কী-র জন্য)। আগের মাস কখনো বদলায় না (020b থেকে)।
- **UI:** mockup "Kosh: Student list and profile" (`design/5-2c/`) অনুযায়ী তালিকা (শ্রেণি কার্ড, "শুধু বকেয়া", avatar, শেষ পরিশোধ) ও প্রোফাইল (photo slot, বকেয়া banner, ৪ কার্ড, এককালীন ফি, ১২ মাসের গ্রিড `?year=`, কী বাকি + মওকুফ, payment history, details, fee plan, class history)। Export / Print statement বোতাম রাখা হয়নি (কাজ না করা বোতাম নয় — নিয়ম ৬); 5.3a-তে।
- **Rollback (5.2c):**
  - Code: Vercel-এ আগের deployment-এ "Promote to production"। পুরনো code নতুন DB-র সঙ্গে চলে: নতুন parameter-গুলোর default আছে। একটাই পার্থক্য — পুরনো Add student ফর্মে অতীতের ভর্তির তারিখ দিলে DB `backfill_changed` বলে ফিরিয়ে দেয় (ভুল data লেখে না; preview ছাড়া পেছনের মাস তৈরি হয় না)। তাই সাধারণত শুধু code rollback-ই যথেষ্ট।
  - **022c:** `drop function student_payments(uuid, int, int);` — data ছোঁয় না।
  - **022b:** কোনো মওকুফ বা আগের বকেয়া **লেখা হয়ে গেলে rollback করবেন না** — `v_obligation_balances` আগের রূপে গেলে মওকুফ মাস আবার বকেয়া দেখাবে; তখন সামনে ঠিক করুন। না লেখা হলে: নতুন function drop (`preview_admission, _backfill_plan, _backfill_json, preview_backfill, backfill_fee, add_opening_balance, waive_obligation, student_overview, _check_admitted_on, _admission_plan, _fees_from`), trigger `fee_obligations_unique_guard` ও `fee_types_system_guard` drop, তারপর বদলানো function (`create_student, update_student, set_student_fee, _generate, class_summary, student_list, _student_list_sql, student_profile`) আর `v_obligation_balances` তাদের আগের migration ফাইল (020b / 020c / 021) থেকে আবার চালান। `fee_waivers` টেবিল খালি থাকলে রেখে দেওয়া নিরাপদ। কোনো ledger row মোছা হয় না।
  - **022a:** enum value মোছা যায় না; ব্যবহার না হলে ক্ষতি নেই।
