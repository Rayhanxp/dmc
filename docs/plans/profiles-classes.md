# Plan: Profiles আর শ্রেণিভিত্তিক ছাত্রছাত্রী

**অবস্থা:** অনুমোদিত (developer, 4c merge-এর পর)। কাজ শুরু reversal PR ও harfbuzzjs PDF PR-এর পরে।
বিস্তারিত screen তালিকা আর ছোট PR-এ ভাগ আলাদা Phase 5 plan-এ আসবে; সেটাও developer-এর OK-র পর।
সংশ্লিষ্ট: `docs/proposals/default-classes.md`, `docs/plans/performance-budget.md`।

## সিদ্ধান্ত (developer)
| বিষয় | সিদ্ধান্ত |
|---|---|
| শ্রেণির নাম | ইংরেজি ও বাংলা দুটোই (`name`, `name_bn`); UI ভাষা অনুযায়ী দেখায় |
| Super Admin ও ছাত্রের তথ্য | **শুধু দেখা** — কোনো ছাত্র-সম্পাদনা নেই |
| শাখা (section) | text কলাম; একই শ্রেণি ও শাখায় একই রোল হলে **শুধু সতর্কতা** |
| Class template | ঠিক প্রস্তাবমতো: SSC Voc (Class 9, 10), HSC BMT (Class 11, 12), BA, BSS, MA। প্রতিষ্ঠান নিজের শ্রেণিও যোগ করতে পারে |
| Session (যেমন 2025-26) | পরে, আলাদা ধারণা হিসেবে |
| বর্ষশেষের promotion | Phase 5-এ, নিচের design অনুযায়ী; পুরনো বকেয়া কখনো বদলাবে না |
| ছবি | এখন নয় (পরে Storage দিয়ে, Phase 7-এর document upload-এর সাথে) |

## এখন কী আছে
- **`students`:** `student_code`, `full_name`, `guardian_name`, `guardian_phone`, `class_id`, `status`, `admitted_on`।
- **`classes`:** শুধু `name`।
- **ফি:** ছাত্রভিত্তিক `fee_assignments`। মাসিক `fee_obligations`, যা তৈরি হওয়ার পর আর বদলায় না।
- **`profiles`:** নাম, role, ভাষা। Email থাকে `auth.users`-এ।
- **`institutions`:** 011-এ পূর্ণ প্রোফাইল, কোড immutable। সম্পাদনার function নেই।

## Database (নতুন migration; কোনো পুরনো migration বদলানো হবে না)
### শ্রেণি
- `classes`-এ নতুন কলাম: `name_bn`, `level` (`ssc_voc` / `hsc_bmt` / `degree` / `masters`, ঐচ্ছিক), `sort_order`, `archived_at`।
- Archive করা শ্রেণিতে নতুন ভর্তি বা promotion হয় না; পুরনো তথ্য থাকে।
- নতুন টেবিল `class_templates` (global, শুধু পড়া যায়, seed): `level`, `name`, `name_bn`, `sort_order`, `board`।
- `add_classes_from_template(p_levels text[])`:
  - শুধু নিজের প্রতিষ্ঠানে।
  - Idempotent: একই নামের শ্রেণি আগে থাকলে বা archive করা থাকলে আবার বানায় না।
  - Audit হয়।
- `create_class` / `update_class` (নাম, বাংলা নাম, ক্রম, archive): audit হয়।
- নতুন টেবিল `class_fees (class_id, fee_type_id, amount)`: শ্রেণির default ফি। ভর্তি, শ্রেণি বদল আর promotion-এ ছাত্রের assignment এখান থেকেই তৈরি হয়।

### ছাত্রছাত্রী
- নতুন কলাম: `section text`, `roll text`, `address text`, `updated_at`।
- রোল duplicate হলে function সতর্কতা ফেরত দেয়, কিন্তু সংরক্ষণ করে।
- `create_student` / `update_student`:
  - শুধু নিজের প্রতিষ্ঠানের Institution Admin।
  - Audit-এর details-এ `changes: {ঘর: [আগে, পরে]}`।
- `change_student_class(p_student, p_class, p_reason)` (একজন ছাত্র):
  1. কার্যকর মাস = ওই ছাত্রের সর্বশেষ তৈরি হওয়া বকেয়া মাসের **পরের মাস**।
  2. পুরনো assignment-এর `end_month` = কার্যকর মাসের আগের মাস।
  3. কার্যকর মাস থেকে নতুন শ্রেণির `class_fees` অনুযায়ী নতুন assignment।
  4. `fee_obligations`, payments আর allocations-এ হাত দেয় না।
- নতুন টেবিল `student_class_history` (append-only): ছাত্র, আগের ও নতুন শ্রেণি, শাখা, কার্যকর মাস, কারণ, কে, কখন, `batch_id` (promotion হলে)।

### বর্ষশেষের promotion (যেমন Class 11 → Class 12) — Phase 5
1. **Preview** — `promotion_preview(p_from_class, p_to_class, p_student_ids)`, শুধু পড়ে। দেখায়:
   - কতজন যাবে।
   - প্রত্যেকের কার্যকর মাস।
   - নতুন শ্রেণির ফি।
   - কার বকেয়া আছে। বকেয়া পুরনো মাসেই থেকে যায়, promotion আটকায় না।
2. **Promote** — `promote_students(p_from_class, p_to_class, p_student_ids, p_section_map, p_request_id)`:
   - একটি transaction-এ, set-based (প্রতি ছাত্রের জন্য loop-এ query নয়)।
   - প্রতি ছাত্রের জন্য `change_student_class`-এর একই নিয়ম: কার্যকর মাস সর্বশেষ তৈরি হওয়া বকেয়ার পরের মাস। ফলে **কোনো পুরনো বকেয়া বা payment কখনো বদলায় না**।
   - যাদের বাছাই করা হয়নি তারা আগের শ্রেণিতেই থাকে (আটকে রাখা)।
   - একটি `batch_id`: history-তে প্রতিটি ছাত্রের row, audit-এ একটি সারাংশ row (সংখ্যা, শ্রেণি, batch)।
   - একই `p_request_id` আবার এলে কিছু হয় না।
3. **শেষ বর্ষ (Class 10, Class 12, BA/BSS, MA):**
   - "পাশ করে বের হয়েছে": ছাত্র নিষ্ক্রিয় হয়, ভবিষ্যৎ assignment বন্ধ হয়, পুরনো বকেয়া থেকে যায়।
   - আলাদা status (`passed_out`) চাইলে enum-এর জন্য আলাদা ফাইল লাগবে (018a-র মতো); সিদ্ধান্ত Phase 5 plan-এ।
4. **Undo** — `undo_promotion(batch_id)`:
   - শুধু তখনই চলে, যখন batch-এর কোনো ছাত্রের কার্যকর মাসের বকেয়া এখনো তৈরি হয়নি। তৈরি হয়ে গেলে refuse করে।
   - Assignment আগের অবস্থায় ফেরে; history-তে "undo" row যোগ হয় (কিছু মোছা হয় না)।
5. **Performance:**
   - একটি শ্রেণির (শত শত ছাত্র) promotion = কয়েকটি set-based statement।
   - ছাত্রের id তালিকা সর্বোচ্চ 500, বড় হলে ভাগ করে।
   - Synthetic 10k ছাত্রে PGlite-এ মাপা হবে।

### প্রোফাইল
- `update_institution`: কোড বাদে সব ঘর; শুধু Super Admin; audit হয়।
- `update_my_profile`: নিজের নাম আর ফোন। `profiles`-এ নতুন কলাম `phone`।
- Email বদল পরে আলাদা নিরাপদ flow-তে।
- **RLS:**
  - Institution Admin শুধু নিজের class ও student পড়েন; লেখা শুধু function দিয়ে।
  - Super Admin সব **পড়েন**, ছাত্রের কিছু লেখেন না।
  - প্রতিটি নতুন টেবিলে RLS আর test।

## Screen (artboard নেই; বিদ্যমান design system)
**Institution Admin (Phase 5):**
1. ছাত্রছাত্রী তালিকা:
   - Filter: শ্রেণি, শাখা, status; নাম, কোড বা অভিভাবকের ফোন দিয়ে খোঁজা।
   - 50 row করে।
   - "ছাত্র যোগ করুন" drawer।
2. ছাত্রের প্রোফাইল:
   - প্রোফাইল card ও সম্পাদনা।
   - শ্রেণি বদল: কার্যকর মাস আর নতুন ফি আগে দেখায়।
   - শ্রেণির ইতিহাস, বকেয়া, payment।
3. Settings → শ্রেণি:
   - তালিকা: ছাত্র সংখ্যা ও বকেয়া, যোগফল SQL-এ।
   - যোগ, নাম বদল, archive; শ্রেণির ফি।
   - "Template থেকে যোগ করুন"।
4. বর্ষশেষের promotion: শ্রেণি বাছাই → ছাত্র তালিকা (সবাই আগে থেকে টিক দেওয়া) → preview → নিশ্চিত করা।
5. আমার প্রোফাইল।

**Super Admin (Phase 6, শুধু দেখা):**
- প্রতিষ্ঠানের পাতা: প্রোফাইল সম্পাদনা, শ্রেণি অংশ।
- সব ছাত্রছাত্রী: একই তালিকা component, সম্পাদনা ছাড়া, বাড়তি প্রতিষ্ঠান filter।
- Admin management।

## Performance (rule 12)
- **Pagination:** সব তালিকা 50 row, সর্বোচ্চ 100, server-side।
- **নতুন index:**
  - `students (institution_id, class_id, status, full_name)`
  - `students (institution_id, class_id, section, roll)`
  - `students (status, full_name)`
  - খোঁজা: `pg_trgm` GIN (`full_name`, `student_code`, `guardian_phone`)
  - `student_class_history (student_id, changed_at desc)` আর `(batch_id)`
- **যোগফল SQL-এ:** `class_summary(p_inst)` একটি query-তে প্রতিটি শ্রেণির ছাত্র সংখ্যা আর বকেয়া দেয়।
  - `v_student_dues` synthetic 10k ছাত্র / 100k payment দিয়ে মাপা হবে (B8)। ধীর হলে সারাংশ কলাম, নতুন migration-এ।
- **Query সংখ্যা:** প্রতি পাতা ≤ 6, N+1 নেই।
- **Bundle:** প্রতি route ≤ 170 kB।
- **Load test:** শুধু PGlite বা লোকাল Postgres-এ। আসল database-এ কোনো dummy data নয়।

## Phase ভাগ
| Phase | কী থাকবে |
|---|---|
| 5 | শ্রেণি + template + `class_fees`, ছাত্রের ঘর + history + শ্রেণি বদল + promotion; Institution Admin screen; legacy IA পাতা allowlist থেকে বের হবে। ছোট PR-এ ভাগ — আলাদা Phase 5 plan-এ |
| 6 | `update_institution`, `update_my_profile`; Super Admin screen (শুধু দেখা) |
