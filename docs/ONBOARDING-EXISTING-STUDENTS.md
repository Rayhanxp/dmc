# পুরোনো শিক্ষার্থী Kosh-এ তোলা — Existing students onboarding

Institution Admin-এর জন্য ধাপে ধাপে নির্দেশিকা। বাংলা প্রথমে, ইংরেজি নিচে।
A step-by-step guide for the Institution Admin. Bengali first, English below.

---

## বাংলা

### কাদের জন্য
এটা তাদের জন্য, যারা Kosh ব্যবহার শুরুর **আগে থেকেই** আপনার প্রতিষ্ঠানে পড়ছে এবং ভর্তি/রেজিস্ট্রেশন ফি আগেই দিয়ে দিয়েছে। এদের ক্ষেত্রে Kosh:
- **ভর্তি ফি ধরবে না।**
- মাসিক ফি ধরবে আপনার বলে দেওয়া মাস থেকে।
- আগের অপরিশোধিত টাকা থাকলে সেটা একবার "আগের বকেয়া" হিসেবে যোগ করবে।

দুটি উপায় আছে:
- **কয়েকজন হলে:** একজন একজন করে (ধাপ A)।
- **অনেকজন হলে:** CSV দিয়ে একসাথে, এক ফাইলে সর্বোচ্চ 500 জন (ধাপ B)।

### শুরুর আগে
1. **সেটিংস → শ্রেণি:** সব শ্রেণি তৈরি আছে কি না দেখুন। CSV-তে শ্রেণির নাম ঠিক এভাবেই লিখতে হবে (ইংরেজি বা বাংলা নাম)।
2. **সেটিংস → ফি খাত:** প্রতিটি শ্রেণির মাসিক ফি বসানো আছে কি না দেখুন। ভর্তি ফি যেন "শুধু ভর্তির সময়" (admission-only) চিহ্নিত থাকে।
3. ঠিক করুন **কোন মাস থেকে** Kosh ফি ধরবে। সাধারণত এই মাস থেকে।
   - আগের মাসগুলোর টাকা যদি খাতায় বাকি থাকে, সেটা "আগের বকেয়া" কলামে মোট হিসেবে দিন।
   - এর চেয়ে ভালো, ফি শুরুর মাস আগের মাসে দিন। তবে কেবল তখনই, যখন সত্যিই ওই মাসগুলো অপরিশোধিত।

### ধাপ A — একজন শিক্ষার্থী
1. **শিক্ষার্থী → শিক্ষার্থী যোগ**।
2. "ভর্তির ধরন"-এ **পুরোনো শিক্ষার্থী** বাছুন।
   - ভর্তি ফি-র ঘর বন্ধ হয়ে যাবে ("আগেই পরিশোধিত")।
   - "মাসিক ফি শুরু" এই মাসে চলে যাবে।
3. **ভর্তির তারিখ**-এ আসল তারিখ দিন। এটা শুধু রেকর্ডের জন্য, এতে কোনো ফি ধরা হয় না।
4. কোড, নাম, শ্রেণি, শাখা, রোল ও অভিভাবকের তথ্য দিন। তারপর **শিক্ষার্থী যোগ করুন**।
5. আগের বকেয়া থাকলে: শিক্ষার্থীর পাতা → **আগের বকেয়া যোগ**।

### ধাপ B — CSV দিয়ে অনেকজন
1. **শিক্ষার্থী → CSV থেকে যোগ**।
2. **CSV টেমপ্লেট ডাউনলোড** করুন এবং Excel বা Google Sheets-এ খুলুন। প্রথম সারিতে কলামের নাম আছে, সেটা মুছবেন না।
3. প্রতি সারিতে একজন শিক্ষার্থী লিখুন:

| কলাম | আবশ্যক? | কী লিখবেন | উদাহরণ |
|---|---|---|---|
| `name` | হ্যাঁ | পূর্ণ নাম | নুসরাত জাহান |
| `class` | হ্যাঁ | সেটিংসে যে নাম আছে | Class 10 (SSC Voc) |
| `section` | না | শাখা | A |
| `roll` | হ্যাঁ | রোল নম্বর | 12 |
| `guardian_phone` | না | 01XXXXXXXXX | 01712345678 |
| `admission_date` | না | ভর্তির আসল তারিখ | 10/01/2025 বা 2025-01-10 |
| `fee_start_month` | হ্যাঁ | Kosh যে মাস থেকে ফি ধরবে (সর্বোচ্চ পরের মাস) | 2026-12 বা 12/2026 |
| `monthly_fee` | না | শ্রেণির চেয়ে আলাদা হলে এই শিক্ষার্থীর মাসিক ফি | 1200 |
| `previous_balance` | না | Kosh-এর আগের অপরিশোধিত মোট | 2500 |
| `student_code` | না | নিজস্ব আইডি। না দিলে Kosh বানাবে: IMP-0001 … | 2024-0031 |

4. **File → Download → CSV** দিয়ে সেভ করুন। ফাইলটি আপলোড করুন, অথবা সারিগুলো কপি করে বক্সে পেস্ট করুন।
5. **যাচাই করুন**। প্রতিটি সারির পাশে ফল দেখাবে:
   - **নতুন**: যোগ হবে।
   - **বাদ**: আগেই Kosh-এ আছে (একই শ্রেণি, শাখা, রোল ও নাম)।
   - **লাল লেখা**: সমস্যা আছে। ফাইলে ঠিক করে আবার যাচাই করুন। একটি সারিতেও সমস্যা থাকলে কিছুই যোগ হবে না।
6. সারাংশ দেখুন: নতুন শিক্ষার্থী, এখন তৈরি হওয়া মাসিক ফি, আগের বকেয়া, মোট।
7. কারও ফি এই মাসের **আগে** থেকে শুরু হলে হলুদ সতর্কতা আসবে। তাতে লেখা থাকবে কোন মাস থেকে কোন মাস, আর ওই মাসগুলোর মোট কত।
   - মাসগুলো সত্যিই অপরিশোধিত হলে তবেই টিক দিন।
   - না হলে ফাইলে `fee_start_month` এই মাস করে দিন।
8. "আগের বকেয়ার নোট" দেখে নিন। তারপর "তালিকা দেখেছি" টিক দিয়ে **… জন শিক্ষার্থী যোগ করুন**।
9. ভুল করে দুবার চাপলে বা একই ফাইল আবার দিলেও কেউ দুবার যোগ হবে না।

### ভুল হলে
- নাম, রোল, শাখা, ফোন বা কোড: শিক্ষার্থীর পাতা → **সম্পাদনা**।
- ভুল মাস বা আগের বকেয়া: শিক্ষার্থীর পাতা → ওই বকেয়ার পাশে **মওকুফ** (কারণসহ)। কিছু মোছা হয় না, সব অডিট লগে থাকে।
- শ্রেণি ভুল: শিক্ষার্থীর পাতা → **শ্রেণি বদল**।

### সাধারণ সমস্যা
| বার্তা | করণীয় |
|---|---|
| এই নামে শ্রেণি নেই | সেটিংসে যেভাবে আছে ঠিক সেই নাম লিখুন (কলামের সাহায্যে তালিকা দেখানো আছে) |
| শ্রেণিতে একাধিক মাসিক ফি | `monthly_fee` ফাঁকা রাখুন; পরে শিক্ষার্থীর পাতা থেকে ফি বদলান |
| ফি শুরুর মাস: YYYY-MM | `2026-12` বা `12/2026` লিখুন; পরের মাসের বেশি নয় |
| ভর্তির আগে ফি শুরু | ভর্তির তারিখ বা ফি শুরুর মাস ঠিক করুন |
| কোড আগেই ব্যবহৃত | অন্য কোড দিন বা ঘরটি ফাঁকা রাখুন |

---

## English

### Who this is for
Students who were **already studying** at your institution before you started using Kosh, and who already paid admission/registration. For them, Kosh:
- **charges no admission fee**;
- charges monthly fees from the month you choose;
- adds any unpaid amount from before as one "Previous balance".

There are two ways:
- **A few students:** one at a time (step A).
- **Many students:** a CSV file, up to 500 per file (step B).

### Before you start
1. **Settings → Classes:** make sure every class exists. The CSV must use these names exactly (English or Bangla name).
2. **Settings → Fee categories:** make sure each class has its monthly fee. The admission fee must be marked "only at admission".
3. Decide **from which month** Kosh charges fees, usually this month.
   - If older months are still unpaid in your paper ledger, put their total in the "previous balance" column.
   - Better still, start the fees in that earlier month, but only if those months really are unpaid.

### Step A — one student
1. **Students → Add student**.
2. Under "Admission type", choose **Existing student**.
   - Admission-only fees are locked ("already paid").
   - "Monthly fees start" moves to this month.
3. Enter the **real admission date**. It is kept for records and charges nothing.
4. Fill in code, name, class, section, roll and guardian, then **Add student**.
5. Previous balance: on the student's page → **Add previous balance**.

### Step B — many students with a CSV
1. **Students → Import (CSV)**.
2. **Download the CSV template** and open it in Excel or Google Sheets. Keep the first row (the column names).
3. Fill in one student per row:

| Column | Required? | What to write | Example |
|---|---|---|---|
| `name` | yes | full name | Nusrat Jahan |
| `class` | yes | the class name as in Settings | Class 10 (SSC Voc) |
| `section` | no | section | A |
| `roll` | yes | roll number | 12 |
| `guardian_phone` | no | 01XXXXXXXXX | 01712345678 |
| `admission_date` | no | real admission date | 10/01/2025 or 2025-01-10 |
| `fee_start_month` | yes | first month Kosh charges (at most next month) | 2026-12 or 12/2026 |
| `monthly_fee` | no | this student's monthly fee if different | 1200 |
| `previous_balance` | no | unpaid total from before Kosh | 2500 |
| `student_code` | no | own ID; if empty Kosh makes IMP-0001 … | 2024-0031 |

4. Save with **File → Download → CSV**. Upload the file, or copy the rows and paste them into the box.
5. Press **Check**. Each row shows its result:
   - **New**: it will be added.
   - **Skipped**: the student is already in Kosh (same class, section, roll and name).
   - **Red text**: there is a problem. Fix it in the file and check again. Nothing is added while any row has a problem.
6. Read the summary: new students, monthly fees created now, previous balances, and the total.
7. If anyone's fees start **before** this month, a yellow warning shows the months (from – to) and their total.
   - Tick the box only if those months really are unpaid.
   - Otherwise set `fee_start_month` to this month in the file.
8. Check the note for previous balances. Then tick "I checked the list" and press **Import … students**.
9. A double click, or uploading the same file again, never adds anyone twice.

### If something is wrong
- Name, roll, section, phone or code: the student's page → **Edit**.
- A wrong month or previous balance: the student's page → **Waive** that due, with a reason. Nothing is deleted, and everything is in the audit log.
- Wrong class: the student's page → **Change class**.

### Common messages
| Message | What to do |
|---|---|
| No such class | Use the exact name from Settings (the column help lists them) |
| Class has several monthly fees | Leave `monthly_fee` empty; change the fee later on the student's page |
| Fee start month: YYYY-MM | Write `2026-12` or `12/2026`; not later than next month |
| Fees start before admission | Fix the admission date or the fee start month |
| Code already used | Use another code or leave it empty |
