# Phase 4 backlog — legacy page-এর UI সমস্যা

> এগুলো Phase 2-এ ঠিক করা হবে না। Phase 4 (Super Admin screens) design artboard (`design/*.dc.html`) থেকে নতুন করে বানানোর সময় সমাধান হবে।
> কাজের সময় চোখে পড়া নতুন সমস্যা এখানে যোগ হতে থাকবে। "উৎস" = কে দেখেছেন।

| # | Page | সমস্যা | উৎস |
|---|---|---|---|
| 1 | Reports | Institution select-এর পাশের কালো "দেখান" (submit) বোতামের কোনো দৃশ্যমান label নেই। | Developer (localhost) |
| 2 | Reports | বাংলা mode-এও date picker ইংরেজিতে দেখায় ("July 2026")। `<input type="month">` browser-এর নিজের ভাষা মানে, app-এর নয় — Phase 4-এ নিজস্ব month picker (Select) লাগবে। | Developer (localhost) |
| 3 | Audit log | Details কলামে raw JSON দেখায়; action/actor/institution কলামের মাঝে spacing নেই। | Developer (localhost) |
| 4 | Institutions list | টাকার cell-এ "৳" আর সংখ্যা দুই লাইনে ভেঙে যায় — **টাকা কখনো wrap হবে না** (`white-space: nowrap`, table-এ horizontal scroll)। | Developer (localhost); 800px screenshot-এও (i18n PR) — **✅ 4a-তে সমাধান** (Overview, Institutions, Institution page: সব টাকা `nowrap`, ডানে, 2 দশমিক) |
| 5 | Overview ও কয়েকটি legacy page | বাংলা mode-এ heading ইংরেজি ("Overview", "Payment Submissions", "Institutions")। | Developer (localhost) — **✅ 4a-তে Overview ও Institutions সমাধান**; **✅ 4b-তে Payment Submissions ও Settings** |
| 6 | সব legacy page | এখনো design artboard-এর সাথে মেলে না; Phase 4 এগুলো নতুন করে বানাবে। | Developer |
| 7 | Legacy validators/actions + Dashboard/Overview chart heading | বাংলা অঙ্ক hardcoded ("কমপক্ষে ৫ অক্ষর", "সর্বোচ্চ ২ দশমিক", "০-এর বেশি", "শেষ ৬ মাস") — Latin digits rule ভাঙে। Migrate করার সময় `t()` key-তে Latin digit দিয়ে লিখতে হবে (`src/lib/validators/{finance,payment,school}.ts`, `src/actions/{payments,finance}.ts`, `dashboard/page.tsx`, `overview/page.tsx`)। bn.json-এ এখন test এটা আটকায়। | Claude (Phase 2) — `overview/page.tsx` **✅ 4a-তে সমাধান**; বাকিগুলো 4b/4c/Phase 5 |
| 8 | Overview / Institution page (phone) | Full-page screenshot-এ নিচের tab bar পাতার মাঝখানে দেখা যায় — এটা screenshot tool-এর বৈশিষ্ট্য (fixed bar), আসল ফোনে bar নিচেই থাকে। | Claude (4a) |
| 9 | Institution page | প্রোফাইল (ঠিকানা, ফোন, EIIN ইত্যাদি) এখনো সম্পাদনা করা যায় না — শুধু দেখা যায়। Edit form + `update_institution` SQL function (audited) পরের কোনো PR-এ; কোড কখনো বদলাবে না। | Claude (4a) |
| 10 | Add institution | Artboard-এ email ও logo upload আছে, কিন্তু DB-তে এই ঘর নেই — dead control না রেখে বাদ দেওয়া হয়েছে। লাগলে নতুন migration দরকার। | Claude (4a) |
| 11 | Payment submissions | Artboard-এ slip/attachment (bank-slip.pdf) আছে, কিন্তু upload এখনো নেই (Phase 7-এর সিদ্ধান্ত) — dead control না রেখে বাদ। Two-step verification (approve-এর আগে) Phase 2b-তে। | Claude (4b) |
| 12 | Settings | Notifications, Receipts, Data export, "remittance-এ document বাধ্যতামূলক" toggle এখনো কাজ করে না — দেখানো হয়নি। নাম/ইমেইল সম্পাদনা profiles plan-এ। | Claude (4b) |
| 13 | Audit log পাতা | এখনো পুরোনো ধাঁচের, raw JSON (#3) এবং 200 সারির সীমা (paginated নয়)। 4c-তে design-style + server-side pagination। | Claude (4b) |
