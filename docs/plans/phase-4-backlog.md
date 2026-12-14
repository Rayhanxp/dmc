# Phase 4 backlog — legacy page-এর UI সমস্যা

> এগুলো Phase 2-এ ঠিক করা হবে না। Phase 4 (Super Admin screens) design artboard (`design/*.dc.html`) থেকে নতুন করে বানানোর সময় সমাধান হবে।
> কাজের সময় চোখে পড়া নতুন সমস্যা এখানে যোগ হতে থাকবে। "উৎস" = কে দেখেছেন।

| # | Page | সমস্যা | উৎস |
|---|---|---|---|
| 1 | Reports | Institution select-এর পাশের কালো "দেখান" (submit) বোতামের কোনো দৃশ্যমান label নেই। | Developer (localhost) |
| 2 | Reports | বাংলা mode-এও date picker ইংরেজিতে দেখায় ("July 2026")। `<input type="month">` browser-এর নিজের ভাষা মানে, app-এর নয় — Phase 4-এ নিজস্ব month picker (Select) লাগবে। | Developer (localhost) |
| 3 | Audit log | Details কলামে raw JSON দেখায়; action/actor/institution কলামের মাঝে spacing নেই। | Developer (localhost) |
| 4 | Institutions list | টাকার cell-এ "৳" আর সংখ্যা দুই লাইনে ভেঙে যায় — **টাকা কখনো wrap হবে না** (`white-space: nowrap`, table-এ horizontal scroll)। | Developer (localhost); 800px screenshot-এও (i18n PR) |
| 5 | Overview ও কয়েকটি legacy page | বাংলা mode-এ heading ইংরেজি ("Overview", "Payment Submissions", "Institutions")। | Developer (localhost) |
| 6 | সব legacy page | এখনো design artboard-এর সাথে মেলে না; Phase 4 এগুলো নতুন করে বানাবে। | Developer |
| 7 | Legacy validators/actions + Dashboard/Overview chart heading | বাংলা অঙ্ক hardcoded ("কমপক্ষে ৫ অক্ষর", "সর্বোচ্চ ২ দশমিক", "০-এর বেশি", "শেষ ৬ মাস") — Latin digits rule ভাঙে। Migrate করার সময় `t()` key-তে Latin digit দিয়ে লিখতে হবে (`src/lib/validators/{finance,payment,school}.ts`, `src/actions/{payments,finance}.ts`, `dashboard/page.tsx`, `overview/page.tsx`)। bn.json-এ এখন test এটা আটকায়। | Claude (Phase 2) |
