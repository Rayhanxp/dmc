# প্রস্তাব: Default classes template (শুধু design — এখনো বানানো হয়নি)

**অবস্থা:** আলোচনার জন্য। অনুমোদনের পর একটি আলাদা phase/PR-এ বানানো হবে।

## সমস্যা
প্রতিটি নতুন প্রতিষ্ঠানে admin-কে হাতে হাতে একই class (৯ম, ১০ম, একাদশ …) বানাতে হয়। বানান ও নাম প্রতিষ্ঠানভেদে আলাদা হয়ে যায়, ফলে Super Admin-এর রিপোর্টে class অনুযায়ী তুলনা করা যায় না।

## প্রস্তাবিত template (Kosh-এর সাথে আসবে, প্রতিষ্ঠান নিজে বদলাতে পারবে)

| গ্রুপ | Class (প্রস্তাবিত নাম) | Board / University |
|---|---|---|
| SSC (Vocational) | Class 9 (SSC Voc), Class 10 (SSC Voc) | কারিগরি শিক্ষা বোর্ড |
| HSC (BMT) | Class 11 (HSC BMT), Class 12 (HSC BMT) | কারিগরি শিক্ষা বোর্ড |
| Degree (Pass) | BA, BSS | National University |
| Masters | MA | National University |

## কীভাবে কাজ করবে
1. **Template = শুধু একটি তালিকা, data নয়।** কোনো প্রতিষ্ঠানে কিছু আপনা-আপনি তৈরি হবে না।
2. Institution Admin → Settings → Classes-এ একটি বোতাম: **"Template থেকে class যোগ করুন"**। Checkbox তালিকা আসবে, যেটা লাগবে সেটা বেছে নেবেন (যেমন UMC শুধু HSC + Degree)।
3. বেছে নেওয়া class `classes` টেবিলে সাধারণ class হিসেবেই তৈরি হবে। পরে নাম বদলানো, নতুন class যোগ করা বা অব্যবহৃত class archive করা যাবে।
4. একই নামের class আগে থাকলে আবার তৈরি হবে না (idempotent; `unique (institution_id, name)` ইতিমধ্যে আছে)।
5. রিপোর্টে তুলনার জন্য প্রতিটি class-এ একটি ঐচ্ছিক `level` ট্যাগ (`ssc_voc`, `hsc_bmt`, `degree`, `masters`) থাকবে। প্রতিষ্ঠান নাম বদলালেও level একই থাকে।

## DB পরিবর্তন (প্রস্তাব, migration 012 বা পরে)
- `class_templates` (global, শুধু পড়া যায়): `level`, `name`, `name_bn`, `sort_order`, `board`।
- `classes`-এ নতুন column: `level text null`, `sort_order int null`, `archived_at timestamptz null`।
- SECURITY DEFINER function `add_classes_from_template(p_levels text[])`: শুধু নিজের প্রতিষ্ঠানে, audit log সহ।
- Test: অন্য প্রতিষ্ঠানে লেখা যায় না, দুবার চালালে duplicate হয় না, archive করা class আবার যোগ হয় না।

## আপনার সিদ্ধান্ত লাগবে
- class-এর নাম ইংরেজিতে, বাংলায়, নাকি দুটোই (`name` + `name_bn`)?
- HSC (BMT)-এর পাশাপাশি HSC (Business Management) / Diploma লাগবে কি?
- Degree-তে BBS যোগ করব কি?
- Session/বর্ষ (যেমন 2025-26) class-এর অংশ, নাকি আলাদা "session" ধারণা? (আলাদা রাখার সুপারিশ, কারণ fee ও promotion session-ভিত্তিক।)
