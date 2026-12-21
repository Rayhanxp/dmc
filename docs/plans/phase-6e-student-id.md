# Phase 6e — Student ID, student fields, class cards (plan)

**Status: অনুমোদিত (developer, Q1–Q4 পরামর্শ অনুযায়ী: IMP-নম্বর রাখা; key = class + নাম + বাবার নাম, না থাকলে + ফোন; সীমা ৯৯ প্রতিষ্ঠান × ৯৯৯৯/বছর মেনে নেওয়া; staging demo code 09x + reset)।**
**বাস্তবায়ন: সম্পন্ন (6e-1 migration 035 + tests, 6e-2 UI, 6e-3 perf/docs/screenshots); PR-এ review-র অপেক্ষায়, merge হয়নি।**
Branch: `main` থেকে (6d, logo fix 034 ও demo সব merged; `main` = `7a24a54`)। পরের খালি migration নম্বর: **035**।

## 0. Inventory (আজ কোথায় কী আছে)

| বিষয় | DB (সর্বশেষ সংজ্ঞা) | App / export / test |
|---|---|---|
| `student_code` (হাতে লেখা, প্রতিষ্ঠানে unique, NOT NULL, editable) | 003 table; `create_student`/`preview_admission` (028), `update_student` (022b), `_student_list_sql`/`student_list` (030), `sa_student_list` (031), `_dues_sql`/`dues_list`/`dues_export` (024), `receipt_data` (024), `student_statement`, `student_profile` (023), `dashboard_data` (029), `preview_class_waiver`, `opening_candidates` (024), import: `_import_rows`, `import_students` (028, কোড না দিলে `IMP-0001…`); trigram index `students_code_trgm_idx` | `validators/students.ts`, `actions/students.ts`, `student-dialogs.tsx` (form field), `students-view.tsx`, `student-profile-view.tsx`, `sa-students-view.tsx`, `collect-view.tsx`, `dues-view.tsx`, `opening-bulk.tsx`, `students-data.ts`, `sa-data.ts`, `dues-data.ts`, `collect-data.ts`, `dashboard-data.ts`, `receipts.ts`, `pdf/receipt.ts`, `pdf/statement.ts`, exports: `api/students/export`, `api/dues/export`, `api/export/sa-students`, `api/students/[id]/statement`; CSV `student_code` column |
| `section` | column + check (020b), index `students_inst_class_section_roll_idx`; filter param `p_section` in `student_list`, `dues_list`, `dues_export`, `charge_class_fee` (021), `preview_class_waiver`/`waive_class`/`_class_waiver_rows`, `opening_candidates` (024); `student_sections()` (024); "sections" list in `student_filters`/`student_overview` (022b) ও `fee_overview` (032); `class_charge_history` audit-এর `details->>'section'` (032); payment snapshot `payments.student_section` + immutability guard (023/024); sort order সব list-এ | Form, list column, filter (Students, Dues, opening-bulk), charge-class dialog ("শাখা" selector, `/fees` ও Students page), class-waiver dialog, exports, receipt ও statement PDF, CSV import + template |
| `roll` | একই রকম: column, index, `payments.student_roll` snapshot, sort order, import-এর **natural key** (class + section + roll + name, 028), import-এ **required** | Form, list, opening-bulk, receipt/statement, exports, CSV |
| `guardian_name` | create/update params, `student_statement` | Form, profile, statement PDF, IA export |
| `guardian_phone` | `_phone()` validation (BD `01[3-9]XXXXXXXX`), search (≥ 4 digit), trigram index; SA list এ **ফেরত দেয় না** (031) | Form, IA list/export, profile; SA list/CSV-এ নেই |
| Tests | `students`, `student-import`, `collect`, `dues-bulk`, `fee-templates`, `fee-management`, `dashboard`, `superadmin-pages`, `sa-readonly`, `expenses-both-sides`, `concurrency`, `perf/students-10k`; unit: `student-import-csv`, `pdf-text` | dev samples: `ia-students`, `ia-dues`, `ia-collect`, `ia-fees`, `sa6b-sample`; staging/demo: `demo-plan.mjs`, `demo-seed.mjs`, `staging-seed.mjs` |

Class cards **আগে থেকেই আছে** (`student_overview` থেকে; count, বকেয়া/পরিশোধিত, click-এ filter, `.on` highlight)। বাকি আছে নাম ellipsis-এ কাটা পড়া আর mobile-এ horizontal scroll।

## 1. Student ID — `IIYYSSSS`

**Column:** `students.student_no text`। নাম `student_id` নয়, কারণ `student_id uuid` আগে থেকেই ১০+ table-এ FK। দেখানো হবে `II-YY-SSSS`, label "শিক্ষার্থী আইডি / Student ID"। বাকি নিয়ম:
- `check (student_no ~ '^[0-9]{8}$')`
- **globally unique index**
- update trigger বদলাতে দেয় না (immutable)

**II = প্রতিষ্ঠানের নম্বর।**
- নতুন column `institutions.id_no smallint`: `unique`, `check (id_no between 1 and 99)`, immutable। Code-এর মতোই একই immutable trigger-এ যোগ হবে।
- কীভাবে আসে: code-এর শেষ ৩ অঙ্ক (`DMC-001` → 1 → `01`)। একটা BEFORE INSERT trigger এটা বসায়, তাই `create_institution` আর bootstrap script বদলাতে হয় না।
- না পারলে (অঙ্ক `000` বা > `099`, বা অন্য প্রতিষ্ঠান একই নম্বর নিয়েছে, যেমন `ABC-001` বনাম `DMC-001`): প্রতিষ্ঠান তৈরি **refuse** হবে `institution_number_unavailable` দিয়ে। Add-institution form-এ bn/en বার্তা দেখাবে: "কোডের নম্বর 001–099 হতে হবে এবং আগে ব্যবহার হয়নি"।
- এর মানে **সর্বোচ্চ ৯৯টি প্রতিষ্ঠান**। বেশি লাগলে ID-কে ১০ অঙ্কে নিতে হবে; সেটা নতুন সিদ্ধান্ত।
- Migration-এ পুরনো প্রতিষ্ঠান: সবার `id_no` হিসাব করা হবে। কোনোটা না মিললে migration **থেমে যাবে** (raise, তালিকাসহ); চুপচাপ পাশ কাটাবে না।
  - Production (001–005): ঠিক আছে।
  - **Staging demo (PDC-901, MDP-902, KDC-903) মিলবে না।** Staging আগে reset করতে হবে, আর demo code বদলে `PDC-091 / MDP-092 / KDC-093` করব (`demo-plan.mjs`)।

**YY** = `admitted_on`-এর বছর % 100। `admitted_on` আগে থেকেই Asia/Dhaka-র দিন (`_today()`)।
- ২০২১-এ ভর্তি পুরনো শিক্ষার্থী → `21`।
- নতুন নিয়ম: `admitted_on >= 2000-01-01`, যাতে YY-তে শতাব্দীর গোলমাল না হয়। Import-এর `_try_date` এখন যেকোনো সাল নেয়, এটাই সীমা দেবে।
- পরে admission date edit করলে ID **বদলাবে না**। ID সৃষ্টির মুহূর্তের বছর বহন করে, এটা documented থাকবে।

**SSSS** = প্রতি (প্রতিষ্ঠান, YY)-এর জন্য আলাদা serial।
- নতুন table `student_no_counters (institution_id, yy smallint, last_serial int, primary key (institution_id, yy))`।
- একটা `SECURITY DEFINER` function `_next_student_no(inst, admitted_on, n default 1)` চালায়:
  `insert … values (…, n) on conflict do update set last_serial = last_serial + n returning last_serial`।
- Upsert row lock নেয়, তাই একসাথে দুটো ভর্তি পালা করে চলে এবং আলাদা নম্বর পায়।
- Import n টা নম্বর একবারে নেয় (প্রতি YY-তে একটা range), YY-এর ক্রমে lock নেয়, তাই deadlock হয় না।
- Gap ঠিক আছে: transaction rollback হলে counter-ও rollback হয়, তাই gap আসলে প্রায় হবেই না।
- **> 9999 হলে** ভর্তি refuse হবে `student_no_exhausted` দিয়ে (bn/en বার্তা)। কোনো wrap বা ৯ অঙ্কে যাওয়া হবে না। এক প্রতিষ্ঠানে এক বছরে ১০,০০০ ভর্তি বাস্তবে হয় না।

**Counter table-এর নিরাপত্তা:** RLS চালু, কোনো policy নেই। `anon`/`authenticated`/`service_role`-এর কোনো grant নেই। শুধু definer function ছোঁয়। RLS test আর `sa-readonly.test.mjs`-এ ইচ্ছাকৃতভাবে যোগ হবে।

**Globally unique by construction:** II আলাদা × (YY, SSSS) আলাদা। তবু unique index শেষ পাহারা হিসেবে থাকবে।

**কোথায় তৈরি হয়:** নতুন ভর্তি, পুরনো শিক্ষার্থী ভর্তি (`p_existing`), CSV import। সব একই function দিয়ে। CSV-তে ID column নেই।

**দেখানো ও খোঁজা:**
- Code এখন যেখানে দেখায় সেখানেই দেখাবে: list, profile, collect, dues, opening-bulk, dashboard, SA list, receipt, statement, সব export।
- Search: input থেকে শুধু অঙ্ক রাখা হয়, তাই `01-26-0001`, `01260001` বা `0001` সবই কাজ করে। ≥ 4 অঙ্ক হলে `student_no like %digits%`। এর জন্য নতুন trigram index `students_no_trgm_idx`।
- Format একটাই helper-এ: `src/lib/student-no.ts` (`formatStudentNo`), unit test সহ।

## 2. পুরনো code → "পুরোনো নম্বর / Old number"

- `student_code` column থাকবে, কিন্তু `drop not null` হবে। `unique (institution_id, student_code)` থাকবে (NULL একাধিক চলে)।
- এটা optional, editable, searchable (আগের মতো); identity নয়।
- Form-এ "পুরোনো নম্বর (ঐচ্ছিক)" field থাকবে।
- **পুরনো শিক্ষার্থীদের backfill** (migration-এর ভেতরে, একটা statement-এ):
  - প্রতি প্রতিষ্ঠান × YY-এ `row_number() over (order by admitted_on, created_at, id)` দিয়ে serial।
  - তারপর counter-এ সেই YY-এর সর্বোচ্চ serial বসানো হয়।
  - পুরনো `student_code` ছুঁই না: আগের নম্বর "পুরোনো নম্বর" হিসেবে থেকে যায়।
  - Backfill-এর পর `student_no set not null`।
- **Q1:** import-এর তৈরি `IMP-0001…` কোডগুলো অর্থহীন। এগুলো NULL করে দেব, নাকি রেখে দেব? আমার পরামর্শ: **রেখে দিন**, তাহলে কোনো তথ্য হারায় না, পরে হাতে মুছা যায়।

## 3. Section ও roll — UI থেকে সরানো, DB-তে রাখা

UI থেকে সরবে:
- form, list column, filter (Students, Dues, opening-bulk)
- charge-class ও class-waiver dialog-এর "শাখা" selector
- CSV, export, receipt ও statement PDF

**Column drop হবে না।** কারণ এগুলোর ওপর নির্ভর করে:
1. `payments.student_section/student_roll` snapshot ও তার immutability trigger: পুরনো রসিদের সত্য।
2. Index `students_inst_class_section_roll_idx` ও constraint।
3. উপরে তালিকাভুক্ত ~১৫টা function-এর `p_section` parameter ও sort order।
4. Audit `details->>'section'` (class_charge_history)।

পদ্ধতি:
- Function signature একই থাকবে; app `p_section` আর পাঠাবে না (null = সব)।
- 035-এ শুধু যেসব function সরাসরি বদলাতে হয় সেগুলো নতুন করে লিখব: create/update/import, list ও search।
- Sort order হবে class → নাম → ID।
- নতুন শিক্ষার্থীর section/roll NULL থাকবে, তাই `record_payment`-এর snapshot-এও NULL যাবে; ওই function বদলাতে হয় না।
- `student_sections()` ও "sections" list অব্যবহৃত থাকবে (ক্ষতি নেই)। পরে একটা cleanup migration-এ সরানো যায়।

## 4. নতুন field

| Field | Column (035) | নিয়ম |
|---|---|---|
| বাবার নাম / Father's name | `father_name text` | ঐচ্ছিক, ≤ 100 |
| মায়ের নাম / Mother's name | `mother_name text` | ঐচ্ছিক, ≤ 100 |
| শিক্ষার্থীর ফোন / Student phone | `student_phone text` | ঐচ্ছিক, `_phone()` = `01XXXXXXXXX` (11 অঙ্ক, `01[3-9]…`) |

- অভিভাবকের ফোন থাকবে। অভিভাবকের নাম form থেকে সরবে; column ও পুরনো data থাকবে, profile-এ "পুরনো তথ্য" হিসেবে দেখাব শুধু যদি মান থাকে।
- Search-এ দুই ফোনই মিলবে, তাই `student_phone`-এর trigram index লাগবে।
- **Super Admin list/CSV কোনো ফোন দেখাবে না** (031-এর নিয়ম বহাল); শুধু search-এ মেলে।
- IA list ও export-এ ফোন আগের মতো দেখাবে।
- Audit (`student_create/student_update`) নতুন field-গুলোর বদল লিখবে।

## 5. CSV import

- Template columns হবে: `name, class, father_name, mother_name, student_phone, guardian_phone, admission_date, fee_start_month, monthly_fee, previous_balance, old_number`।
- Bengali header alias থাকবে।
- `section`, `roll` বাদ। Roll আর required নয়: required শুধু `name, class, fee_start_month`।
- পুরনো header (`student_code`, `code`) `old_number`-এর alias হবে, তাই পুরনো ফাইলও চলবে। `section`/`roll` column থাকলে উপেক্ষা হবে, preview-এ একটা notice দেখাবে।
- **Natural key বদলাতে হবে** (roll চলে গেছে)। **Q2:** class + নাম + বাবার নাম (case ও space উপেক্ষা)? বাবার নাম না থাকলে class + নাম + যেকোনো ফোন? দুটোই খালি হলে duplicate ধরা যাবে না, তখন preview-এ সতর্কতা দেখাবে।
  - আমার পরামর্শ এটাই। বিকল্প হলো `old_number` থাকলে সেটাকেই key ধরা।
- Sample/template ফাইলে শুধু header থাকবে, কোনো নকল data নয় (আগের মতো)। Preview দেখাবে "ID ভর্তির সময় স্বয়ংক্রিয়ভাবে তৈরি হবে"; আসল ID commit-এর ফলাফলে আসবে।
- ≤ 500 row, এক transaction, idempotent request id (আগের মতো)।

## 6. Class cards (Students page)

প্রস্তাব (mockup পাঠালে সেটাই মানব):
- **Desktop:** grid (`minmax(180px,1fr)`), নাম পুরোটা wrap হবে (`white-space: normal; overflow-wrap: anywhere`), ellipsis থাকবে না।
- **Mobile (≤ 640px):** এক সারিতে horizontal scroll (`grid-auto-flow: column; overflow-x: auto; scroll-snap-type: x`), card-এর প্রস্থ ~160px।
- **প্রতি card-এ:**
  - শ্রেণির পুরো নাম (bn/en)
  - সক্রিয় শিক্ষার্থীর সংখ্যা
  - badge: বকেয়া থাকলে লাল `৳ amount`, না থাকলে সবুজ "পরিশোধিত"
- **আচরণ:** click করলে list filter হয়; আবার click করলে filter ওঠে। বাছাই করা card highlighted (`.on`, `aria-current`), keyboard focus ring থাকবে।
- **Data:** আগের মতোই `student_overview`-এর এক query থেকে। নতুন query লাগবে না।

## 7. Migration 035 (`035_student_id.sql`, এক ফাইল, একসাথে চালানো যায়; enum নেই)

1. `institutions.id_no`: যোগ, হিসাব, না মিললে raise, `not null unique check`, trigger।
2. `student_no_counters` table, RLS, revoke।
3. `students`-এ যোগ: `student_no`, `father_name`, `mother_name`, `student_phone` (checks)। তারপর `student_code drop not null`।
4. Backfill `student_no` ও counters → `set not null`, unique index, trgm index, immutable trigger।
5. `_next_student_no`; create/preview/update/import function-গুলো drop + create (নতুন signature, পুরনো call shape ভাঙবে বলে app একই PR-এ বদলাবে); list/search/SA list/dues/receipt/statement/profile/dashboard-এর output-এ `student_no`।
6. Bundle: `npm run migrations:bundle` (035 যাবে নতুন ফাইলে বা `-5.sql`-এ)।

**চালানোর ক্রম:** staging (reset-এর পর) → test → production।

**Rollback SQL** (035-এর শেষে comment হিসেবে থাকবে; data ফেরত আনে না, শুধু schema):
```sql
-- functions: 028/024/030/031 সংজ্ঞাগুলো আবার চালাতে হবে (bundle থেকে) — rollback ফাইলে তালিকা দেওয়া থাকবে
drop trigger if exists students_no_immutable on students;
drop index if exists students_no_trgm_idx, students_student_no_key, students_phone2_trgm_idx;
update students set student_code = coalesce(student_code, student_no);   -- NOT NULL ফেরত দেওয়ার আগে
alter table students alter column student_code set not null,
  drop column student_no, drop column father_name, drop column mother_name, drop column student_phone;
drop table if exists student_no_counters;
drop trigger if exists institutions_id_no_set on institutions;
alter table institutions drop column id_no;
```

## 8. Tests

- **PGlite (`test:db`), নতুন `student-id.test.mjs`:**
  - format `^\d{8}$`; II ঠিক (`01`, `02`); YY = admission year (2021 → `21`); প্রথম serial `0001`; পরের ভর্তি `0002`; অন্য বছর আবার `0001`।
  - "পুরনো শিক্ষার্থী" ও import (500 row, একাধিক বছর) একই counter থেকে নেয়।
  - 9999-এর পর refuse; `admitted_on < 2000` হলে refuse।
  - ID update refuse (IA, SA, service_role); অন্য প্রতিষ্ঠানের ID অন্য, global unique।
  - প্রতিষ্ঠানের নম্বর: `ABC-001` (duplicate) ও `XYZ-100` refuse; `id_no` update refuse।
  - Backfill: পুরনো row-এ ID, ক্রম ঠিক, counter = max।
  - Counter table-এ IA/SA/anon কেউ select/insert/update করতে পারে না।
  - নতুন field: phone format, length; SA list-এ phone নেই কিন্তু phone দিয়ে search কাজ করে।
- **Real Postgres (`test:concurrency`):** দুই connection একই প্রতিষ্ঠান-বছরে একসাথে ২০০ ভর্তি করবে, আর একটা import চলাকালীন single ভর্তি হবে। সব ID আলাদা হতে হবে, deadlock নয়।
- **বদলাবে:** `students`, `student-import` (নতুন natural key, columns), `collect`, `dues-bulk`, `fee-templates`, `fee-management`, `dashboard`, `superadmin-pages`, `sa-readonly` (counter table ও `_next_student_no` ইচ্ছাকৃতভাবে যোগ), `rls`।
- **Unit:** `student-import-csv` (template, alias, `section/roll` উপেক্ষা), `student-no` formatter, `pdf-text` (receipt-এ ID)।
- **Dev samples:** `ia-students`, `ia-dues`, `ia-collect`, `ia-fees`, `sa6b`। **Demo:** `demo-plan.mjs` (code 09x, নতুন field)।

## 9. Load targets (নিয়ম ১২, `performance-budget.md`)

| মাপ | লক্ষ্য |
|---|---|
| 10k শিক্ষার্থী (PGlite `perf/students-10k`): list, ID search, phone search | ≤ 150 ms DB, প্রতি পাতা ≤ 6 query (Students page এখন 2 + layout) |
| একটি ভর্তি (`create_student`) | ≤ 50 ms; counter lock ছোট |
| 500-row import | ≤ 3 s (এখনকার মাপের মধ্যে) |
| Backfill 10k শিক্ষার্থী | ≤ 2 s, এক statement |
| First Load JS (`/students`, `/students/import`, `/fees`, `/dues`) | ≤ 170 kB, PR-এ সংখ্যা দেখাব |

## 10. ধাপ (অনুমোদনের পর)

- **6e-1:** 035 + PGlite tests + concurrency + `sa-readonly` + bundle।
- **6e-2:** UI: form, list, filters, profile, collect, dues, charge-class, exports, receipt/statement, SA list, CSV, class cards, bn/en।
- **6e-3:** perf, screenshots (1440/390, light/dark), docs (`ONBOARDING`, `STAGING-DEMO`), সব check, PR (বাংলা; কোন SQL আগে চালাতে হবে)।

## 11. Future: Student Portal (এখন বানানো হবে না)

ID design-কে যা সমর্থন করতে হবে:
- **Login:** Student ID (৮ অঙ্ক, globally unique, immutable) + password। ID-টাই login name।
  - Auth-এ সম্ভাব্য রূপ: synthetic email `<student_no>@students.invalid`, বা `students.auth_user_id`। ID immutable বলে এটা নিরাপদ।
- **দেখবে শুধু নিজের অর্থ:**
  - মাসিক ফি: কোনটা দেওয়া, কোনটা বাকি
  - চলতি মাসের অবস্থা
  - ভর্তি ও রেজিস্ট্রেশন ফির অবস্থা
  - কোনো বিষয় বা ফলাফল নয়
  - নতুন role `student`, RLS নিজের `student_id`-এ সীমিত, আলাদা read-only function।
- **Account:** Institution Admin তৈরি ও reset করবে (audited)।
- **পরে সিদ্ধান্ত নিতে হবে (ঝুঁকি):**
  - temporary password নাকি এককালীন link
  - login rate limiting ও lockout (৮ অঙ্কের ID অনুমানযোগ্য)
  - নাবালক শিক্ষার্থী (অভিভাবকের সম্মতি, ফোন কার)
  - paid plan কিনা
  - ID ফাঁস হলে কী দেখা যায়: password ছাড়া কিছুই না

## খোলা প্রশ্ন

- **Q1:** `IMP-xxxx` পুরনো নম্বর রাখব? (পরামর্শ: রাখুন)
- **Q2:** import duplicate key = class + নাম + বাবার নাম, না থাকলে + ফোন? (পরামর্শ: হ্যাঁ)
- **Q3:** সর্বোচ্চ ৯৯ প্রতিষ্ঠান ও প্রতি বছরে ৯৯৯৯ ভর্তি: মেনে নিচ্ছেন?
- **Q4:** Staging demo code `PDC-091/MDP-092/KDC-093` করে staging reset: ঠিক আছে?
