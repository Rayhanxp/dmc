# Plan: Phase 5 — Institution Admin screens

**অবস্থা:** প্রস্তাব। Developer-এর OK-র আগে কোনো code বা migration লেখা হবে না।
ভিত্তি: `docs/plans/profiles-classes.md` (অনুমোদিত), `design/IA-*.dc.html`, `design/Modals.dc.html`, `design/Mobile.dc.html`, `docs/plans/performance-budget.md`।

## ০. এখন কী আছে (main `64ab59e`)
| পাতা | অবস্থা |
|---|---|
| `/statements` (Reports), `/audit`, `/account/security` | ✅ নতুন (4c / Phase 2), shared component। Phase 5-এ শুধু ছোট মিল-যাচাই |
| `/dashboard`, `/students`, `/students/[id]`, `/fees`, `/collect`, `/collect/[id]`, `/income-expense`, `/submissions` | ❌ পুরনো (legacy) পাতা, 29–60 লাইন, i18n allowlist-এ, design-এর সঙ্গে মেলে না |
| `/dues` | nav-এ `ready: false` |
| PDF receipt | ✅ harfbuzz (PR #14) |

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
| S6 | Receipt পাতা + void | IA-Collect, Modals | Receipt দেখা, PDF download, print; void modal (কারণ বাধ্যতামূলক, Modals-এর মতো) |
| S7 | আয় ও খরচ | Main + Modals | দুই tab; যোগ drawer; void modal; cap = Available − Pending (সিদ্ধান্ত অনুযায়ী) |
| S8 | HQ-তে জমা | IA-Submit | জমার form (PS নম্বর, মাস, পদ্ধতি, তারিখ, reference), cap দেখায়; তালিকা: pending/approved/rejected/reversed + কারণ |
| S9 | Settings → শ্রেণি | IA-Settings | তালিকা (ছাত্র সংখ্যা, বকেয়া SQL-এ), যোগ/নাম বদল/archive, শ্রেণির ফি (`class_fees`), "Template থেকে যোগ করুন" |
| S10 | Settings → ফি category | IA-Settings | ফি টাইপ যোগ/সম্পাদনা/archive (মাসিক / এককালীন) |
| S11 | বর্ষশেষের promotion | Main + Modals | শ্রেণি বাছাই → ছাত্র (সবাই টিক) → preview → নিশ্চিত; শেষ বর্ষে "পাশ করে বের হয়েছে"; undo (শর্তসাপেক্ষ) |
| — | Reports, Audit | ✅ আছে | Phase 5-এ শুধু IA-র দিক থেকে screenshot যাচাই |

**Phase 5-এ নয়:** আমার প্রোফাইল, প্রতিষ্ঠানের তথ্য সম্পাদনা → Phase 6 (অনুমোদিত plan অনুযায়ী)। ছবি / proof upload → Phase 7।

## ২. ছোট PR-এ ভাগ আর ক্রম
প্রতিটি PR: আলাদা branch `main` থেকে; screenshot bn/en × light/dark × 1440/390; dev-only sample পাতা (`page.dev.tsx`, কোনো DB data নয়); সব check; ওই PR-এর ফাইল i18n allowlist থেকে বের হবে।

| PR | নাম | Migration | Screen | কেন এই ক্রমে |
|---|---|---|---|---|
| **5.1** | শ্রেণি আর ফি category | `019_classes_fee_types.sql` | S9, S10 | ছাত্র, ভর্তি আর promotion সব `class_fees`-এর ওপর নির্ভর করে |
| **5.2** | ছাত্রছাত্রী | `020_students.sql` | S2, S3 | সমস্যা ১ ও ২-এর সমাধান; promotion-এর ভিত্তি (`change_student_class`, history) |
| **5.3** | আদায়, receipt, বকেয়া | হয়তো `021_collect.sql` (শুধু index/read function লাগলে) | S5, S6, S4 | ছাত্র ঠিক হলে তবেই আদায়; `/dues` nav চালু |
| **5.4** | আয়-খরচ আর HQ-তে জমা | সম্ভবত নেই | S7, S8 | পুরনো `finance.ts`, `payments.ts` সরবে |
| **5.5** | Dashboard | সম্ভবত নেই (`institution_period_totals` আছে) | S1 | সব data-র উৎস তৈরি হওয়ার পর শেষে; allowlist-এর `phase5` অংশ খালি হবে |
| **5.6** | বর্ষশেষের promotion | `022_promotion.sql` (+ `022a` enum, একা চালাতে হবে, যদি `graduated` বাছাই হয়) | S11 | সবচেয়ে ঝুঁকির; 5.2-এর class-change নিয়ম পরীক্ষিত হওয়ার পর |

> 5.6-কে 5.5-এর আগে নেওয়া যায়, যদি বছর শেষ (promotion-এর সময়) আগে আসে। আপনি তারিখ বললে ক্রম ঠিক করব।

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
- শেষ বর্ষ: "পাশ করে বের হয়েছে" (নিচে সিদ্ধান্ত D1)।
- Test: পুরনো obligation/payment/allocation-এর hash promotion-এর আগে-পরে হুবহু এক; দুবার চালালে একবারই; undo-র শর্ত; অন্য প্রতিষ্ঠান; 10k ছাত্রে সময়।

## ৩. Performance (rule 12) — প্রতিটি PR-এ
- সব তালিকা server-side 50 row (সর্বোচ্চ 100)। যোগফল SQL-এ। প্রতি পাতা ≤ 6 query, N+1 নেই।
- First Load JS ≤ 170 kB, প্রতিটি বদলানো route-এর সংখ্যা PR-এ।
- Collect-এর ছাত্র খোঁজা: debounce + server search (trigram index), সব ছাত্র browser-এ পাঠানো নয়।

## ৪. আপনার সিদ্ধান্ত দরকার
| # | প্রশ্ন | বিকল্প | আমার সুপারিশ |
|---|---|---|---|
| D1 | শেষ বর্ষের "পাশ করে বের হয়েছে" | (ক) নতুন status `graduated` (enum, `022a` আলাদা ফাইল, একা চালাতে হবে); (খ) `inactive` + কারণ "পাশ" | **(ক)**: ঝরে পড়া আর পাশ আলাদা থাকে, রিপোর্টে গোনা যায় |
| D2 | IA-Settings-এ ফি frequency "Per term / Yearly" আছে, DB-তে শুধু মাসিক/এককালীন | (ক) এখন শুধু মাসিক/এককালীন, design-এর বাকি দুটি লুকানো; (খ) নতুন frequency (enum + generator বদল) | **(ক)**: এককালীন দিয়ে বার্ষিক/পরীক্ষা ফি চলে; দরকার হলে পরে |
| D3 | IA-Collect-এ "Payment date" ঘর | (ক) সবসময় আজ (এখনকার মতো); (খ) সর্বোচ্চ 7 দিন পেছানো যায়, audit-এ চিহ্নিত | **(ক)**: পেছানো তারিখ মাসিক হিসাব আর জমার cap বদলে দেয়; দরকার হলে পরে |
| D4 | IA-Settings-এ "Receipt prefix / Next number" সম্পাদনা | (ক) শুধু দেখা (কোড-ভিত্তিক নম্বর, rule 10); (খ) সম্পাদনা | **(ক)**: rule 10 অনুযায়ী receipt নম্বরে প্রতিষ্ঠানের কোড থাকে, বদলানো যায় না |
| D5 | খরচের category | (ক) মুক্ত text + আগের category থেকে suggestion; (খ) design-এর মতো আলাদা "Expense categories" টেবিল ও settings | **(খ)**, PR 5.4-এ: রিপোর্টে একই খরচ ভিন্ন বানানে ভাগ হয় না |
| D6 | Receipt-এ "আগের ও বর্তমান বকেয়া" (IA-Settings toggle) আর "Authorized signature" | (ক) PR 5.3-এ যোগ, বকেয়া সবসময় দেখায় (toggle নয়); (খ) toggle-সহ (প্রতিষ্ঠানের setting কলাম) | **(ক)**: কম setting, পরিবার সবসময় হিসাব দেখে |

## ৫. Phase 2b MFA — অবস্থান (প্রস্তাব)
- **প্রস্তাব: Phase 5 শেষ → Phase 6 → Phase 2b MFA → Phase 7 → Phase 8।**
- কারণ:
  - আসল ঝুঁকি (টাকা approve/reject/reverse) আসবে go-live-এর পর (Phase 9); তার আগে MFA থাকলেই চলে।
  - Phase 6 Settings/Security পাতা পূর্ণ করে; MFA enrolment, recovery code আর "MFA reset" (Super Admin অন্য admin-এর জন্য) সেখানেই বসে। আগে করলে ওই পাতা দুবার বানাতে হবে।
  - Phase 8-এর hardening (RLS প্রতিটি role, rate limiting) MFA-সহ চূড়ান্ত অবস্থার ওপর চালানো উচিত।
- বিকল্প: Phase 5-এর ঠিক পরে, Phase 6-এর আগে। এতে Super Admin আগেই সুরক্ষিত হন। খরচ হলো Security পাতার একটি অংশ Phase 6-এ আবার ছুঁতে হবে।
- MFA-র scope (অনুমোদিত): Super Admin-এর approve/reject/reverse-এর আগে বাধ্যতামূলক TOTP (`aal2`), SQL function-এ `auth.jwt()->>'aal'` যাচাই (নতুন migration)।

## ৬. যা বদলাবে না
- কোনো applied migration বদলানো হবে না; সব নতুন নম্বরে।
- Remittance cap = Available − Pending; খরচও; void আটকায় যখন committed টাকা অরক্ষিত হয়। (সিদ্ধান্ত: রাখা)
- আসল database-এ কোনো dummy data নয়; visual check শুধু dev-only sample পাতায়।
