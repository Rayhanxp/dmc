# Phase 6c — Institution Admin "ফি ব্যবস্থাপনা" (`/fees`) — plan (অনুমোদিত: "Approve as proposed")

শাখা: `claude/phase-6c-fee-management` (main `f4afeba`, PR #30 merge থেকে)।
এখন sidebar-এ "ফি ব্যবস্থাপনা" `ready: false`, আর `/fees` সরাসরি `/account/settings#fees`-এ redirect করে।
`design/`-এ এই পাতার কোনো artboard নেই। নিচের layout আমার প্রস্তাব; আপনি mockup দিলে সেটাই মানব।

---

## 1. যা আগে থেকেই আছে (inventory)

| জিনিস | DB (migration) | এখন UI কোথায় | Server action |
|---|---|---|---|
| **ফি ক্যাটাগরি**: নাম, বাংলা নাম, মাসিক/এককালীন, default পরিমাণ, "শুধু ভর্তিতে", archive | `fee_types`; `create_fee_type`, `update_fee_type`, `set_fee_type_active` (019, 021) | Settings → ফি ক্যাটাগরি | `saveFeeType`, `setFeeTypeActive` |
| **ক্যাটাগরি template** (Tuition, Admission, Exam, Form fill-up …) | `fee_type_templates`; `add_fee_types_from_template` (021) | Settings → "Template থেকে যোগ" | `addFeeTemplates` |
| **শ্রেণির default ফি** (মাসিক + এককালীন, শ্রেণি অনুযায়ী পরিমাণ) | `class_fees`; `set_class_fees` (019) — পুরো set একবারে বদলায়, audited | Settings → শ্রেণি → "ফি" dialog | `saveClassFees` |
| **শ্রেণির সবাইকে এককালীন ফি** (exam, form fill-up) | `charge_class_fee(class, section, fee, month, amount, confirm)` (021) — preview → confirm, idempotent, audited | শিক্ষার্থী পাতা → "শ্রেণিকে ফি" | `chargeClassFee` |
| **একজন শিক্ষার্থীর নিজের ফি** (মাসিক পরিমাণ বদল পরের মাস থেকে, এককালীন যোগ/বাদ) | `fee_assignments`; `set_student_fee` (022b), `backfill_fee` | শিক্ষার্থীর profile → ফি পরিকল্পনা | `setStudentFee`, `backfillFee` |
| কোন ক্যাটাগরি কতজন শিক্ষার্থীর | `fee_type_summary()` (019) | Settings (archive/billing বদল আটকাতে) | — |
| শ্রেণির শিক্ষার্থী আর বকেয়া | `class_summary()` (022b) | Settings → শ্রেণি | — |

**গুরুত্বপূর্ণ নিয়ম যা আগে থেকেই আছে (বদলাবে না):**
- শ্রেণির default ফি পড়া হয় **শুধু** ভর্তি, শ্রেণি বদল (আর পরে promotion, 5.6)-এর সময়। Default বদলালে **বর্তমান শিক্ষার্থীর ফি বদলায় না**, আর অতীতের কোনো due কখনো বদলায় না।
- "শুধু ভর্তিতে" ক্যাটাগরি শ্রেণিকে charge করা যায় না।
- এককালীন ফি শুধু এই মাস থেকে পরের ১১ মাসের জন্য; অতীতের মাসে নয়।
- ক্যাটাগরির billing (মাসিক/এককালীন) বদলানো যায় শুধু যতক্ষণ কোনো শিক্ষার্থীর সেটা নেই।
- সব write SECURITY DEFINER function দিয়ে, audited।

**এখনকার সমস্যা:** ফি-র কাজ তিন জায়গায় ছড়িয়ে আছে (Settings, শিক্ষার্থী পাতা, profile)। কোন শ্রেণিতে কোন ফি কত, এক নজরে দেখার জায়গা নেই। আর কতজন শিক্ষার্থী শ্রেণির default-এর চেয়ে আলাদা পরিমাণ দেন, সেটাও কোথাও দেখা যায় না।

---

## 2. প্রস্তাব: একটি পাতা `/fees`, চারটি অংশ (tab)

শুরুতে পাতার মাথায়:
- Header: "ফি ব্যবস্থাপনা — ক্যাটাগরি, শ্রেণির ফি আর এককালীন charge এক জায়গায়"।
- ৩টি KPI (সব SQL-এ):
  - সক্রিয় ক্যাটাগরি (মাসিক / এককালীন)।
  - সক্রিয় শিক্ষার্থীদের এই মাসের মোট মাসিক ফি (assignment থেকে, যা আসলে charge হবে)।
  - শ্রেণির default-এর চেয়ে আলাদা পরিমাণ দেন এমন শিক্ষার্থী।

Tab (6a-র shared `Tabs`, URL-এ `?tab=`):

### Tab 1 — শ্রেণি অনুযায়ী ফি (default)
- **Matrix table:** সারি = সক্রিয় শ্রেণি, column = সক্রিয় ক্যাটাগরি (মাসিক আগে, তারপর এককালীন)।
  - ঘরে শ্রেণির default পরিমাণ, না থাকলে "—"।
  - শেষ column: সক্রিয় শিক্ষার্থী, মোট মাসিক ফি/শিক্ষার্থী, "আলাদা পরিমাণ: N জন" (ক্লিক করলে শিক্ষার্থী পাতায় সেই শ্রেণি)।
  - প্রতিটি সারিতে "সম্পাদনা" → **বিদ্যমান** শ্রেণি-ফি dialog (`ClassFeesButton` → `set_class_fees`)। নতুন logic নেই।
  - Dialog-এ স্পষ্ট লেখা: "নতুন ভর্তি ও শ্রেণি বদলে প্রযোজ্য। বর্তমান শিক্ষার্থীর ফি বদলায় না।" (সিদ্ধান্ত ১ দেখুন।)
- **ফোনে (390 px):** matrix-এর বদলে প্রতিটি শ্রেণি একটি card: ক্যাটাগরির নাম → পরিমাণ তালিকা।

### Tab 2 — ফি ক্যাটাগরি
- Settings-এর বর্তমান table **এখানে সরে আসবে** (একই component, একই dialog, একই action): নাম (দুই ভাষায়), ধরন, "শুধু ভর্তিতে", default, অবস্থা।
- নতুন column: "শিক্ষার্থী" (`fee_type_summary`, আগেই load হয়) আর "কোন শ্রেণিতে" (matrix থেকে গোনা)।
- Header-এ "Template থেকে যোগ" (বিদ্যমান) আর "নতুন ক্যাটাগরি" (বিদ্যমান)।

### Tab 3 — এককালীন ফি charge
- **বিদ্যমান** "শ্রেণিকে ফি" dialog এখানেও (একই `ChargeClassButton`, একই `charge_class_fee`)। শিক্ষার্থী পাতার বোতামও থাকবে।
- নিচে **"সাম্প্রতিক charge"** তালিকা: audit log-এর `class_fee_charge` সারি থেকে (তারিখ, শ্রেণি/section, ক্যাটাগরি, মাস, কতজন, মোট, কে)। Server-side paginated (25)। নতুন কোনো টাকার হিসাব নয়, শুধু audit পড়া।

### Tab 4 — Template ও নিয়ম
- এককালীন ফি template-এর তালিকা (global, read-only) আর কোনটি ইতিমধ্যে যোগ হয়েছে।
- ছোট "নিয়ম" card: উপরের অংশ 1-এর নিয়মগুলো সহজ ভাষায়।
- (চাইলে বাদ দিতে পারি; সিদ্ধান্ত ৪।)

**Settings পাতায় যা বদলাবে:**
- "ফি ক্যাটাগরি" অংশ সরে যাবে; তার বদলে একটা ছোট card "ফি ক্যাটাগরি এখন ফি ব্যবস্থাপনায়" + link।
- শ্রেণির তালিকা (তৈরি, নাম, archive) Settings-এ থাকবে। শুধু শ্রেণির "ফি" বোতাম `/fees`-এ যাবে।
- কোনো logic duplicate হবে না: component আর action একটাই, দুই জায়গা থেকে ব্যবহার।

---

## 3. Query (≤ 6, এক parallel wave)
`/fees` = layout + 4:
1. `fee_types` (বিদ্যমান select, ≤ 200)
2. `classes` + `class_fees` (বিদ্যমান select, ≤ 300)
3. `fee_overview()` (**নতুন, read-only**): KPI-গুলো, প্রতি শ্রেণির সক্রিয় শিক্ষার্থী, প্রতি ক্যাটাগরির শিক্ষার্থী, প্রতি শ্রেণির "আলাদা পরিমাণ" সংখ্যা। এক call-এ; `class_summary` + `fee_type_summary`-এর জায়গা নেয়।
4. Tab অনুযায়ী একটি: Tab 3-এ `class_charge_history(limit, offset)` (**নতুন, read-only**, audit থেকে); Tab 4-এ `school_templates` (বিদ্যমান); Tab 1/2-এ কিছু না।

Tab 3-এর charge dialog-এর section আর মাসের তালিকা: section = বিদ্যমান loader যেমন করে (students-এর distinct section, একটি ছোট query) → Tab 3-এ মোট layout + 5।

## 4. Migration `032_fee_management.sql` (শুধু read function; enum নেই, একা চালাতে হবে না)
| Function | ধরন | কী করে |
|---|---|---|
| `fee_overview()` | read, security invoker (RLS) | উপরে ৩ নং |
| `class_charge_history(p_limit, p_offset)` | read, invoker | audit_logs থেকে `class_fee_charge` সারি, total সহ |
| (সিদ্ধান্ত ১ = খ হলে) `apply_class_fee(p_class, p_fee_type, p_amount, p_confirm)` | **write**, definer, audited | নিচে |

Index: `audit_logs`-এ `(institution_id, created_at desc)` আর `(action, created_at desc)` আগেই আছে (008, 017)। নতুন index লাগবে কিনা load test-এর `explain` দেখে ঠিক করব।
নতুন table নেই; RLS অপরিবর্তিত। Test: PGlite (`fee-management.test.mjs`) — অন্য প্রতিষ্ঠানের data দেখা যায় না, Super Admin-এর জন্য read-only থাকে (`sa-readonly.test.mjs` জেনেশুনে আপডেট), সংখ্যা = হাতে গোনা মান, archived ক্যাটাগরি/শ্রেণি বাদ।

## 5. Load test, docs, screenshots
- PGlite + লোকাল Postgres 16, 10k seed: `fee_overview` (বাজেট 300 ms, aggregate) আর `class_charge_history` (50 ms)।
- Dev preview `/dev/ui/ia-fees` (production-এ 404), screenshot bn/en × light/dark × 1440/390।
- Docs: এই ফাইল, `performance-budget.md`, `STAGING.md` (`has_032`)।
- Sidebar: "ফি ব্যবস্থাপনা" `ready: true`; `/fees` redirect উঠে যাবে।

---

## 6. আপনার সিদ্ধান্ত লাগবে
1. **শ্রেণির মাসিক ফি বদলালে বর্তমান শিক্ষার্থীদের কী হবে?**
   - **ক (প্রস্তাব, আগের মতো):** শুধু নতুন ভর্তি ও শ্রেণি বদলে। বর্তমান শিক্ষার্থীর পরিমাণ profile থেকে একজন একজন করে বদলাতে হয়। কোনো write function যোগ হবে না। Matrix-এ "আলাদা পরিমাণ: N জন" দেখাবে।
   - **খ:** Dialog-এ ঐচ্ছিক "এই শ্রেণির বর্তমান শিক্ষার্থীদেরও পরের মাস থেকে" — preview (কতজন, আগের/নতুন মোট) → confirm। নতুন audited write function `apply_class_fee`, যা প্রতিটি শিক্ষার্থীর জন্য `set_student_fee`-এর একই নিয়ম (`_stop_monthly` + `_start_fee`, পরের মাস থেকে) ব্যবহার করবে। যাঁদের পরিমাণ ইতিমধ্যে আলাদা (হাতে বদলানো), তাঁদের বাদ দেব নাকি সবাইকে — সেটাও আপনি বলবেন। অতীতের due কখনো বদলাবে না। Concurrency test লাগবে।
2. **ফি ক্যাটাগরি Settings থেকে `/fees`-এ সরানো** (Settings-এ শুধু link থাকবে)? প্রস্তাব: হ্যাঁ, এক জায়গায় থাকাই brief-এর উদ্দেশ্য।
3. **"সাম্প্রতিক charge" তালিকা** (audit log থেকে) রাখব? প্রস্তাব: হ্যাঁ — ভুলে দুবার charge করার আগে দেখা যায়।
4. **Tab 4 (Template ও নিয়ম)** আলাদা tab, নাকি Tab 2-এর নিচে ছোট অংশ? প্রস্তাব: Tab 2-এর নিচে (পাতা সহজ থাকে, tab ৩টি)।
5. **Mockup:** আপনি দেবেন, নাকি উপরের layout দিয়ে আমি শুরু করব (dev preview-র screenshot দেখিয়ে বদলানো যাবে)?

**উত্তর (developer): "Approve as proposed"**
- ১: **ক** — শ্রেণির default শুধু নতুন ভর্তি ও শ্রেণি বদলে। কোনো নতুন write function নেই (`apply_class_fee` হবে না)।
- ২: হ্যাঁ — ফি ক্যাটাগরি `/fees`-এ; Settings-এ শুধু link।
- ৩: হ্যাঁ — "সাম্প্রতিক charge" তালিকা।
- ৪: Template ও নিয়ম ক্যাটাগরি tab-এর নিচে; পাতায় ৩টি tab।
- ৫: Mockup ছাড়া, এই layout দিয়ে শুরু; dev preview-র screenshot দেখে বদলানো যাবে।

## 7. যা বানানো হলো (6c, plan থেকে পার্থক্যসহ)
- **Query (rule 12), সব tab-এ layout + ≤ 4, এক parallel wave-এ:** ফি ক্যাটাগরি, খোলা শ্রেণি + default ফি, `fee_overview()`;
  তার সাথে tab অনুযায়ী একটি — "ফি ক্যাটাগরি"-তে `school_templates`, "এককালীন ফি ধার্য"-তে `class_charge_history`।
  উপরে লেখা "Tab 3-এ section-এর আলাদা query (+1)" লাগেনি: section-এর তালিকা `fee_overview()`-ই দেয় (`sections`,
  সক্রিয় শিক্ষার্থীদের distinct section, সর্বোচ্চ 100)। তাই Tab 3-ও layout + 4।
- **`class_charge_history` SECURITY DEFINER (plan-এ ছিল invoker):** কে charge করেছেন তাঁর নাম `profiles` থেকে আসে, আর
  Institution Admin RLS-এ শুধু নিজের profile দেখেন — invoker হলে অন্য admin-এর নাম খালি আসত। 027-এর finance entries-এর
  মতো একই সমাধান: function-এর ভেতরে `_my_inst_or_forbid()` দিয়ে নিজের প্রতিষ্ঠানে বাঁধা, শুধু পড়ে, `search_path` স্থির।
  Super Admin ও anon-কে `forbidden` দেয় (test আছে)। `fee_overview()` invoker-ই রইল।
- Template আর নিয়ম Tab 2-এর নিচে; Settings-এ ফি ক্যাটাগরির জায়গায় ছোট link card, শ্রেণির সারিতে "ফি" → `/fees`।
- নতুন index লাগেনি (load test-এর explain, `performance-budget.md` → 6c)।
