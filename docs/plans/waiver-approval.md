# Plan: মওকুফে Super Admin অনুমোদন (threshold) — শুধু নকশা, এখনো বানানো হয়নি

> অবস্থা: **প্রস্তাব**। Developer-এর সিদ্ধান্ত (5.3b): আগে এই plan, অনুমোদনের পর আলাদা PR-এ setting + pending flow।
> এখন কোনো setting নেই (কাজ না করা setting রাখা হবে না)। নিচের "প্রশ্ন" অংশের উত্তর লাগবে।
> **পিছিয়ে রাখা (developer, PR #22-এর পরে):** Q1–Q6 এখন নয় — একটি প্রতিষ্ঠানের pilot-এ লাগবে না।
> **শ্রেণিভিত্তিক মওকুফ সরানো হয়েছে (5.3b-fix, migration 025)** — ভবিষ্যতের threshold শুধু **একক মওকুফে** (`waive_obligation`) প্রযোজ্য।

## ১. লক্ষ্য
প্রতিষ্ঠান অ্যাডমিন একটি নির্দিষ্ট অঙ্কের বেশি মওকুফ করলে তা সাথে সাথে কার্যকর হবে না; Super Admin অনুমোদন করলে তবেই হবে।
ডিফল্ট **বন্ধ** — বন্ধ থাকলে আজকের মতোই সাথে সাথে মওকুফ।

## ২. কোন কাজ এর আওতায়
| কাজ | এখন | threshold চালু থাকলে |
|---|---|---|
| একটি মাস/ফি মওকুফ (`waive_obligation`, 022b) | সাথে সাথে | অঙ্ক > threshold হলে pending |
| পুরনো বকেয়া যোগ | মওকুফ নয় | আওতার বাইরে |
| Void | মওকুফ নয় | আওতার বাইরে (আলাদা নিয়ম আগে থেকেই) |

ভাগ করে threshold এড়ানো (যেমন ১০টি ছোট মওকুফ): প্রস্তাব — দিনে একই ছাত্রের মোট মওকুফ গোনা হবে (Asia/Dhaka দিন)।
এটাও প্রশ্ন (§৭)।

## ৩. Setting
- কোথায়: `institutions.waiver_approval_threshold numeric(12,2) null` — null = বন্ধ। প্রতিষ্ঠানভিত্তিক, কারণ প্রতিষ্ঠানের
  আকার আলাদা। শুধু Super Admin বদলাতে পারেন (SECURITY DEFINER function + audit)। বিকল্প: একটি global setting — সহজ, কিন্তু
  ছোট আর বড় প্রতিষ্ঠানে একই অঙ্ক মানায় না।
- UI: Super Admin → Institutions → প্রতিষ্ঠান → Settings-এ একটি ঘর ("এর বেশি মওকুফে আমার অনুমোদন লাগবে", খালি = বন্ধ)।

## ৪. Pending flow
1. **নতুন টেবিল `waiver_requests`** (append-only, RLS: অ্যাডমিন নিজের প্রতিষ্ঠানের, Super Admin সব):
   `id, institution_id, obligation_id, student_id, preview jsonb, total,
   reason, requested_by, requested_at, status (pending|approved|rejected|cancelled|stale), decided_by, decided_at,
   decision_note, result jsonb`। মোছা যায় না (ledger_guard); status শুধু function দিয়ে বদলায়।
2. **অনুরোধ:** `waive_obligation` threshold-এর বেশি দেখলে মওকুফ না করে একটি pending সারি লেখে আর
   `{pending: true, request_id}` ফেরত দেয়। Audit: `waiver_requested`। কোনো টাকার হিসাব বদলায় না।
3. **Pending থাকাকালীন:** মাসগুলো বকেয়াই থাকে; অভিভাবক টাকা দিলে আদায় চলবে (আদায় আটকানো হবে না)। ছাত্রের প্রোফাইল আর
   `/dues`-এ "মওকুফের অনুরোধ অপেক্ষায়" chip। একই obligation-এ দ্বিতীয় pending অনুরোধ বন্ধ।
4. **অনুমোদন (Super Admin):** `approve_waiver_request(id, note)` — একই transaction-এ আবার হিসাব করে (record_payment-এর মতো lock ক্রম):
   - এখনকার বকেয়া = অনুরোধের সময়ের সমান → মওকুফ কার্যকর (সাধারণ `fee_waivers` সারি, audit `waiver_approved` + আসল waive audit)।
   - এর মধ্যে কিছু শোধ হয়েছে → **প্রস্তাব:** শুধু যা এখনো বকেয়া তা মওকুফ, ফলাফলে পার্থক্য দেখায় (মোট কখনো বাড়ে না)।
     বিকল্প: পুরো অনুরোধ `stale`, অ্যাডমিন নতুন করে পাঠাবেন। (প্রশ্ন §৭)
   - Idempotent (একই id দুবার অনুমোদন = একই ফল)।
5. **প্রত্যাখ্যান:** `reject_waiver_request(id, note ≥ 10 অক্ষর)` — কিছু বদলায় না, audit।
6. **বাতিল:** অনুরোধকারী অ্যাডমিন pending অনুরোধ বাতিল করতে পারেন (`cancelled`)।
7. **Super Admin-এর queue:** নতুন পাতা "মওকুফের অনুরোধ" (Payment submissions-এর মতো): pending আগে, প্রতিষ্ঠান filter, server-side
   পাতা, প্রতি সারিতে preview (কতজন, কত মাস, মোট, কারণ), Approve / Reject। Sidebar-এ pending সংখ্যা।
8. **Threshold পরে বদলালে:** আগের pending অনুরোধ যেমন আছে থাকে (নতুন নিয়ম শুধু নতুন অনুরোধে)।

## ৫. 5.3c-র সাথে সম্পর্ক
5.3c-তে Super Admin কিছু লিখতে পারেন না। এই অনুমোদন একমাত্র ব্যতিক্রম হবে — শুধু `approve/reject_waiver_request` দিয়ে,
অ্যাডমিনের পাঠানো অনুরোধে। Super Admin নিজে মওকুফ শুরু করতে পারবেন না।

## ৬. Test (বানানোর সময়)
- Threshold বন্ধ → আজকের আচরণ, কোনো pending সারি নয়।
- Threshold-এর বেশি → pending, টাকার হিসাব অপরিবর্তিত; সমান বা কম → সাথে সাথে।
- অনুমোদন: আবার হিসাব; মাঝে শোধ হলে শুধু বাকি অংশ; idempotent; concurrency (অনুমোদন বনাম পেমেন্ট, দুই Super Admin একসাথে)।
- RLS: অ্যাডমিন অন্য প্রতিষ্ঠানের অনুরোধ দেখেন না; অ্যাডমিন অনুমোদন করতে পারেন না; anon কিছুই না; মোছা যায় না।
- Performance: queue পাতা ≤ 6 query, পাতা ধরে, মোট SQL-এ।

## ৭. প্রশ্ন (developer-এর সিদ্ধান্ত লাগবে)
1. Setting প্রতিষ্ঠানভিত্তিক (প্রস্তাব) না global?
2. Threshold কিসের ওপর: প্রতি অনুরোধের মোট (প্রস্তাব), নাকি দিনে প্রতি ছাত্রের মোটও?
3. অনুমোদনের আগে কিছু শোধ হলে: বাকি অংশ মওকুফ (প্রস্তাব) নাকি পুরো অনুরোধ `stale`?
4. Pending অবস্থায় আদায় চলবে (প্রস্তাব), নাকি সেই মাসগুলো আটকে থাকবে?
5. অনুরোধ কতদিন পরে নিজে থেকে বাতিল হবে (যেমন ৩০ দিন), নাকি কখনো না?
6. নোটিফিকেশন: শুধু অ্যাপের ভেতরে সংখ্যা (প্রস্তাব), নাকি ইমেইলও?
