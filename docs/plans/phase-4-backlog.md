# Phase 4 backlog — legacy page-এর UI সমস্যা

> এগুলো Phase 2-এ ঠিক করা হবে না। Phase 4 (Super Admin screens) design artboard (`design/*.dc.html`) থেকে নতুন করে বানানোর সময় সমাধান হবে।
> কাজের সময় চোখে পড়া নতুন সমস্যা এখানে যোগ হতে থাকবে। "উৎস" = কে দেখেছেন।

| # | Page | সমস্যা | উৎস |
|---|---|---|---|
| 1 | Reports | Institution select-এর পাশের কালো "দেখান" (submit) বোতামের কোনো দৃশ্যমান label নেই। | Developer (localhost) — **✅ 4c-তে সমাধান** ("রিপোর্ট দেখুন" লেখা ও icon সহ বোতাম) |
| 2 | Reports | বাংলা mode-এও date picker ইংরেজিতে দেখায় ("July 2026")। `<input type="month">` browser-এর নিজের ভাষা মানে, app-এর নয় — Phase 4-এ নিজস্ব month picker (Select) লাগবে। | Developer (localhost) — **✅ 4c-তে সমাধান** (মাস + বছর দুটি select, app-এর ভাষায়; Reports ও Audit log দুই জায়গায়) |
| 3 | Audit log | Details কলামে raw JSON দেখায়; action/actor/institution কলামের মাঝে spacing নেই। | Developer (localhost) — **✅ 4c-তে সমাধান** (পড়ার মতো লেবেল-সহ details, filter, 50-row server pagination) |
| 4 | Institutions list | টাকার cell-এ "৳" আর সংখ্যা দুই লাইনে ভেঙে যায় — **টাকা কখনো wrap হবে না** (`white-space: nowrap`, table-এ horizontal scroll)। | Developer (localhost); 800px screenshot-এও (i18n PR) — **✅ 4a-তে সমাধান** (Overview, Institutions, Institution page: সব টাকা `nowrap`, ডানে, 2 দশমিক) |
| 5 | Overview ও কয়েকটি legacy page | বাংলা mode-এ heading ইংরেজি ("Overview", "Payment Submissions", "Institutions")। | Developer (localhost) — **✅ 4a-তে Overview ও Institutions সমাধান**; **✅ 4b-তে Payment Submissions ও Settings সমাধান** |
| 6 | সব legacy page | এখনো design artboard-এর সাথে মেলে না; Phase 4 এগুলো নতুন করে বানাবে। | Developer |
| 7 | Legacy validators/actions + Dashboard/Overview chart heading | বাংলা অঙ্ক hardcoded ("কমপক্ষে ৫ অক্ষর", "সর্বোচ্চ ২ দশমিক", "০-এর বেশি", "শেষ ৬ মাস") — Latin digits rule ভাঙে। Migrate করার সময় `t()` key-তে Latin digit দিয়ে লিখতে হবে (`src/lib/validators/{finance,payment,school}.ts`, `src/actions/{payments,finance}.ts`, `dashboard/page.tsx`, `overview/page.tsx`)। bn.json-এ এখন test এটা আটকায়। | Claude (Phase 2) — `overview/page.tsx` **✅ 4a-তে সমাধান**; 4b-তে Super Admin-এর remittance review (`reviewSchema`, `reviewRemittance`) নতুন করে লেখা ও পুরনোটা মুছে ফেলা হয়েছে। বাকিগুলো (Institution Admin-এর validators/actions, `dashboard/page.tsx`) Phase 5-এ; 4c-তে `src/lib/reports.ts` allowlist থেকে বের হয়েছে |
| 8 | Overview / Institution page (phone) | Full-page screenshot-এ নিচের tab bar পাতার মাঝখানে দেখা যায় — এটা screenshot tool-এর বৈশিষ্ট্য (fixed bar), আসল ফোনে bar নিচেই থাকে। | Claude (4a) |
| 9 | Institution page | প্রোফাইল (ঠিকানা, ফোন, EIIN ইত্যাদি) এখনো সম্পাদনা করা যায় না — শুধু দেখা যায়। Edit form + `update_institution` SQL function (audited) পরের কোনো PR-এ; কোড কখনো বদলাবে না। | Claude (4a) |
| 10 | Add institution | Artboard-এ email ও logo upload আছে, কিন্তু DB-তে এই ঘর নেই — dead control না রেখে বাদ দেওয়া হয়েছে। লাগলে নতুন migration দরকার। | Claude (4a) |
| 11 | Payment submissions | Artboard-এ bank slip / document দেখানো আছে, কিন্তু file upload (Storage) এখনো নেই — dead link না রেখে অংশটি বাদ দেওয়া হয়েছে। Phase 7-এ। | Claude (4b) |
| 12 | Payment submissions | `review_remittance` নিজে balance যাচাই করে না (submit-এর সময় cap হয়)। Review panel-এ amount > available হলে সতর্কতা দেখায়। Approve-এ balance check DB-তে আনতে চাইলে নতুন migration — developer-এর সিদ্ধান্ত। | Claude (4b) — **✅ 4c-তে সমাধান** (migration 016: approve-এর সময় lock-এর ভেতরে Available − অন্য pending যাচাই; panel-ও একই সংখ্যা দেখায়) |
| 13 | Settings | নাম ও email শুধু দেখা যায় (read-only); সম্পাদনা profiles plan-এর অংশ। Receipts, Notifications ও "document বাধ্যতামূলক" setting Phase 7-এ। MFA row "শীঘ্রই" (Phase 2b)। | Claude (4b) |
| 14 | Payment submissions | ~~Remittance reversal নেই~~ → **সমাধান:** migration 018a/018b + "অনুমোদন উল্টান" (option A; `docs/plans/remittance-reversal.md`)। | Claude — reversal PR |
| 15 | Super Admin (phone) | Overview-এর period বাছাই ইংরেজিতে পাতার চেয়ে চওড়া হয়ে যেত (426px); KPI-র lakh shorthand থেকে সঠিক অঙ্ক দেখার উপায় ছিল না; ছোট বোতামে tap area < 44px। | Claude (4c) — **✅ 4c-তে সমাধান** |
| 16 | Dues report | `v_student_dues` view-এর ওপর paginate করে; অনেক ছাত্রছাত্রী হলে ধীর হতে পারে। Phase 5-এ synthetic data দিয়ে মাপতে হবে (B8)। | Claude (4c) |
| 17 | Dev previews | Phone screenshot-এ topbar-এ পাতার নাম দেখা যেত না (preview URL nav-এর সাথে মেলে না) — `NavPathOverride` দিয়ে সমাধান; production-এ এটা ব্যবহার হয় না। | Claude (4c) — **✅** |
| 18 | Institutions list (SA) | `loadInstitutionRows` সব প্রতিষ্ঠানের জন্য `v_institution_stats` পড়ে; view-টি প্রতি শিক্ষার্থীর ব্যালান্স দুবার বানায় (6,000 শিক্ষার্থীর একটি প্রতিষ্ঠানে ≈ 0.8 s)। প্রতিষ্ঠানের পাতা 5.3c-তে `institution_view` (026)-এ সরানো হয়েছে; তালিকা পাতা আজকের আকারে চলে, বড় হলে একই পথে (`student_overview`-ভিত্তিক) আনতে হবে। | Claude (5.3c) |
| 19 | Student profile (1440 px) | "পেমেন্ট" টেবিল পাশে scroll করে (অবস্থা কলাম প্রথমে আংশিক), "শেষ পেমেন্ট" KPI-র রসিদ নম্বর কার্ডের বাইরে যায়। ভাঙা নয়; ছোট CSS fix। | Claude (5.3c) |
| 20 | Super Admin Overview | পাতাটি layout + 8টি query চালায় (নিয়ম ১২: ≤ 6)। সমাধান: একটি `overview_data()` SQL function যা KPI, chart, বার-তালিকা আর মালিকের নিট একসাথে ফেরত দেয়। **Developer-এর সিদ্ধান্ত (5.4-এর পর):** পরের যে PR Overview ছোঁবে, তাতে করা হবে; আলাদা PR নয়। | Developer (5.4 review) |
