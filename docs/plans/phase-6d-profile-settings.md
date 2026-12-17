# Phase 6d — নিজের নাম, CMS logo, প্রতিষ্ঠানের তথ্য (plan: **অনুমোদিত, ছোট scope**)

> **Owner-এর সিদ্ধান্ত (অনুমোদন, ছোট করা scope)।** নিচের মূল plan-এর যেসব অংশ বাতিল, সেগুলোর পাশে
> **"cancelled by owner"** লেখা আছে। যা তৈরি হবে:
> 1. `set_my_name(p_full_name)`: যে কোনো সক্রিয় admin (SA বা IA), শুধু নিজের নাম, 2–100 অক্ষর, audit
>    `profile_rename` (from/to)। `nameLater` লেখা উঠে যাবে। SA Settings-এ নামের পাশে "বদলান"। IA Settings-এ
>    "আমার প্রোফাইল": নাম + profile ছবি; email **শুধু দেখা যায়** (email বদল নেই)।
> 2. CMS logo (§3, scope **A**): `platform_settings` (একটি সারি, authenticated-এর জন্য RLS select, সরাসরি লেখা
>    নেই), `set_platform_logo` / `clear_platform_logo` (definer, শুধু SA, audit, পুরোনো ফাইল মুছে যায়),
>    033-এ `_media_*` replace (`platform/` path), path cache করা (+0 query)। SA sidebar-এর brand আর IA sidebar-এর
>    footer লাইনে দেখাবে; না থাকলে "C"। Login পাতা এই PR-এ নয়।
> 3. প্রতিষ্ঠানের তথ্য (§4, বিকল্প **(a)**): `update_institution_info`, শুধু SA; code/status/logo বদলায় না;
>    audit-এ শুধু বদলানো field। IA শুধু দেখেন, সাথে "বদলাতে হলে মালিককে জানান"।
> 4. IA Settings: ভুল "খরচের ক্যাটাগরি — শীঘ্রই"-র জায়গায় `/income-expenses`-এর link card; রসিদ ও MFA
>    "শীঘ্রই" থাকবে।
> 5. `/admins`: **কোনো কার্যকর পরিবর্তন নেই।** `set_admin_active` আর invite যেমন আছে; নিরাপত্তার নিয়মের card-এর
>    লেখা অপরিবর্তিত (কোনো লাইন অসত্য হয়নি)।
>
> **Cancelled by owner (তৈরি হবে না):** কারো email বদলানো (নিজের বা অন্যের), অন্য admin-এর নাম বদলানো, admin
> সরানো ("সরানো" tab, `removed_at`/`removed_by`, `remove_admin`/`restore_admin`), `log_email_change`,
> `auth-admin.test.mjs`, service-role email-sync code, email বদলে invite আবার দেওয়া। Password: অপরিবর্তিত
> (বিদ্যমান change-password আর এককালীন reset link)।
>
> **Migration:** `033_profile_settings.sql` শুধু `platform_settings` (+RLS, একটি সারি), `_media_*` replace,
> `set_my_name`, `set_platform_logo`, `clear_platform_logo`, `update_institution_info`। Enum নেই, একা চালানোর
> দরকার নেই। Rollback-এ পুরোনো `_media_*` body।


Branch: `claude/phase-6d-profile-settings` (main `fcbe435` থেকে, PR #31 merge-এর পর)।
এই ফাইল অনুমোদনের আগে কোনো code বা migration লেখা হবে না। যেখানে "বিকল্প" আছে, সেখানে আমার সুপারিশ দেওয়া আছে; সিদ্ধান্ত আপনার (§10-এ এক জায়গায় সব প্রশ্ন)।

---

## 0. এখন যা আছে (inventory)

| বিষয় | এখন কী আছে | কোথায় |
|---|---|---|
| Admin তালিকা | `admin_list(tab, q, limit, offset)`: সব / প্রতিষ্ঠান / সুপার / নিষ্ক্রিয় tab, নাম বা email দিয়ে search, 50 করে pagination। Email আসে `auth.users` থেকে (definer)। | 031, `/admins`, `admins-view.tsx` |
| Invite | `inviteAdmin`: এককালীন link (link mode) অথবা Supabase email (SMTP mode)। Super Admin invite-এ দ্বিতীয় নিশ্চিতকরণ লাগে। | `src/actions/admins.ts`, `src/lib/admin-invite.ts` |
| Password reset | `newAdminLink`: এককালীন reset link, একবারই দেখানো হয়, কোথাও রাখা হয় না, `log_auth_link` দিয়ে audit হয়। Super Admin কখনো অন্যের password দেখেন বা সেট করেন না। | `src/actions/institutions.ts` |
| নিষ্ক্রিয় / সক্রিয় করা | `set_admin_active(user, active, reason)`: নিজেকে নয়, শেষ সক্রিয় Super Admin-কে নয় (সব সক্রিয় SA row lock করে, নির্দিষ্ট ক্রমে)। Audit হয়। তারপর service role দিয়ে Auth-এ ban/unban। | 031 + `setAdminActive` |
| নাম / email বদলানো | **নেই।** `profiles`-এ client-এর UPDATE grant নেই। Email আছে শুধু `auth.users`-এ (profiles-এ email column নেই)। | — |
| সরানো (remove) | **নেই।** শুধু নিষ্ক্রিয় করা যায়; "সব" tab-এ নিষ্ক্রিয়রাও দেখা যায়। | — |
| "নিরাপত্তার নিয়ম" card | ৪টি লাইন: শেষ SA, নিজে নয়, সব audit হয়, password কখনো দেখানো হয় না। | `adminMgmt.rules.*` |
| SA Settings | নাম ও email শুধু দেখা যায় (`nameLater`: "পরে বদলানো যাবে")। ভাষা, profile ছবি, password বদল (বর্তমান password যাচাই, "অন্য device থেকে sign out" ঘর default চালু), "অন্য সব device থেকে sign out", MFA "শীঘ্রই"। | `settings-view.tsx`, `security-section.tsx`, `src/actions/password.ts` |
| Media pipeline | একটি private bucket `media`, signed URL, client-এ compress করা হয়। `logos/<inst>/…` (SA + সেই প্রতিষ্ঠানের admin), `avatars/<user>/…`। নতুন ছবি দিলে পুরোনো file মুছে যায়। Path লেখে শুধু definer function। | 030, `src/actions/media.ts`, `src/lib/media/*` |
| Sidebar-এর "C" চিহ্ন | SA sidebar-এর brand (`.lo` "C")। Login card-এও একই "C"। IA sidebar-এর brand-এ **প্রতিষ্ঠানের** logo (030), আর নিচে "CMS · College Management System" লেখা। | `app-shell.tsx`, `auth-card.tsx` |
| প্রতিষ্ঠানের তথ্য | Field: name, name_bn, address, phone, eiin, board_college_code, established_year (011)। শুধু **তৈরির সময়** দেওয়া যায় (`create_institution`)। এখন **কেউই বদলাতে পারে না**: কোনো update function নেই, client update policy নেই। Code বদলানো DB trigger দিয়ে বন্ধ। | 011, 002 |
| IA Settings-এ "শীঘ্রই" | খরচের ক্যাটাগরি · রসিদ · আমার প্রোফাইল (বাঁ দিকের nav-এ)। Security-তে দুই-ধাপ যাচাই (MFA) "শীঘ্রই" (SA আর IA দুজনেরই)। Sidebar nav-এ আর কোনো `ready: false` নেই। | `school-settings-view.tsx`, `security-section.tsx` |
| sa-readonly test | `SA_OWN` allowlist + `record_expense` (শুধু headquarters)। বাকি প্রতিটি write function SA হিসেবে আসল argument দিয়ে চালিয়ে refused হওয়া আর কোনো table না বদলানো যাচাই হয়। নতুন write function classify না করলে test fail করে। | `supabase/tests/sa-readonly.test.mjs` |

একটা জরুরি তথ্য, §1c-র জন্য: `profiles.id` → `auth.users(id) on delete cascade`। আর এই column-গুলো `profiles(id)`-কে refer করে **`on delete` ছাড়া**, মানে delete আটকে দেয়:
- payments: `created_by`, `voided_by`
- other_incomes, expenses: `created_by`, `voided_by`
- remittance: `submitted_by`, `reviewed_by`, `approved_by`, `reversed_by`
- `student_class_history.changed_by`
- dues / bulk: `created_by`
- `audit_logs.actor_id`

তাই যে admin কখনো কিছু করেছেন, তাঁর Auth user delete করতে গেলে Postgres নিজেই আটকাবে।

---

## 1. Admin management (Super Admin, `/admins`)

### 1a. নাম ও email বদলানো — **cancelled by owner**
- **কোথায়:** প্রতিটি সারিতে নতুন "সম্পাদনা" বোতাম, যা একটি drawer খোলে। Drawer-এ: নাম, email, আর email বদলালে "আপনার নিজের password" ঘর আসে। নিজের সারিতে বোতাম নেই; নিজের নাম আর email বদলান Settings থেকে (§2)।
- **নাম বদল:** নতুন definer function `update_admin_name(p_user, p_full_name)`।
  - শুধু সক্রিয় SA পারেন, নিজের জন্য নয়, নাম 2–100 অক্ষর।
  - Audit `admin_rename`, details-এ `{from, to}`।
  - নাম যেখানে দেখায় (payment-এর "কে নিলেন", audit) সেখানে নতুন নাম দেখাবে, কারণ রেকর্ডে নাম নয়, id রাখা থাকে। পুরোনো নাম audit-এ থেকে যায়।
- **Email বদল:** server action, ধাপে ধাপে:
  1. `requireRole("super_admin")`। Target নিজে হলে বাতিল।
  2. Zod দিয়ে যাচাই: email format, ছোট হাতের অক্ষরে রূপান্তর, সর্বোচ্চ 200 অক্ষর।
  3. **নিজের password আবার যাচাই:**
     - একটি আলাদা Supabase client (cookie ছাড়া, session জমায় না) দিয়ে `signInWithPassword(নিজের email, password)`।
     - এতে বর্তমান session বা cookie বদলায় না। (এখনকার `changePassword` একই কাজ cookie client দিয়ে করে; সেটা বদলাব না।)
     - 429 এলে "অনেকবার চেষ্টা" বার্তা দেখাবে।
     - Password কোথাও log, return বা store হয় না: action-এর ফলাফলে, `console.error`-এ বা audit-এ কোথাও থাকে না।
  4. **Service role (server-only):** `auth.admin.updateUserById(target, { email, email_confirm: true })`।
     - Service-role client শুধু `src/lib/supabase/admin.ts`-এ, যেটা `server-only` import করে। `NEXT_PUBLIC_` কখনো নয়।
  5. **Audit:** নতুন function `log_email_change(p_actor, p_user, p_old)`।
     - **Service role only**, `authenticated` চালাতে পারে না (`link_super_admin`-এর মতো)।
     - Function নিজে `auth.users` থেকে **বর্তমান** email পড়ে "to" হিসেবে লেখে, আর `p_actor` একজন সক্রিয় SA কিনা (বা নিজের বদলে `p_actor = p_user`) যাচাই করে। তাই কেউ মিথ্যা audit লিখতে পারবে না।
     - Audit `admin_email_change`, details-এ `{from, to}`।
     - Audit-এর ধাপ ব্যর্থ হলে বদল থেকে যায় আর warning দেখানো হয় (`setAdminActive`-এর ban warning-এর মতো, লুকানো হয় না)।
- **Email unique:**
  - Supabase Auth নিজেই unique রাখে (`auth.users`-এর email-এ unique index; GoTrue ছোট হাতের অক্ষরে রাখে)।
  - একই email আগে থেকে থাকলে `email_exists` আসে, যা আমরা "এই email আগে থেকেই আছে" বার্তায় বদলাই।
  - দুজন SA একই সময়ে দুজন admin-কে একই email দিলে Auth-এর unique index-এর জন্য একজনই পারবেন (concurrency test, §7)।
  - আমরা নিজেরা আগে "আছে কিনা" check করে race-এ ভরসা করব না: শেষ রক্ষা Auth-এর index।
- **Invite অবস্থার admin-এর email বদলালে:** পুরোনো ঠিকানায় যাওয়া invite link অকেজো করতে হবে (SMTP mode-এ ভুল email-এ link গিয়ে থাকতে পারে)। তাই email বদলের পর action নিজেই নতুন invite link বানাবে (GoTrue নতুন token দিলে পুরোনোটা বাতিল হয়) এবং link mode-এ সেটা একবার দেখাবে। Test-এ যাচাই হবে যে পুরোনো link আর কাজ করে না।
- **Session:** Target admin-এর চালু session চলতে থাকবে (একই মানুষ, শুধু sign-in-এর ঠিকানা বদলেছে)। পরেরবার নতুন email দিয়ে sign in করতে হবে।
- **সৎভাবে একটি ঝুঁকি:** একজন SA অন্য SA-র email বদলে তারপর reset link বানিয়ে account নিতে পারেন। তবে আজও একজন SA অন্যের reset link বানাতে পারেন, তাই এটা বিদ্যমান বিশ্বাসের মধ্যেই পড়ে। প্রতিরোধ: password আবার যাচাই + audit। (SMTP চালু হলে পুরোনো ঠিকানায় "আপনার email বদলেছে" নোটিশ পাঠানো একটা ভবিষ্যৎ উন্নতি; এখন নয়।)

### 1b. Password reset
যেমন আছে তেমন থাকবে: এককালীন link, 24 ঘণ্টা, একবারই দেখানো হয়, আপনি নিজে গোপনে পাঠান। কোনো "password সেট করুন" ঘর SA-কে কখনো দেওয়া হবে না। UI-তে শুধু বোতামটা drawer আর সারির মেনুতেও থাকবে।

### 1c. Admin সরানো (remove): বিকল্প — **cancelled by owner**

| | কী করে | রেকর্ডে প্রভাব | Audit-এ প্রভাব | ফেরানো যায়? |
|---|---|---|---|---|
| **A** (আপনার ঝোঁক, **আমার সুপারিশ**) | নিষ্ক্রিয় (যদি সক্রিয় থাকেন) + `removed_at`/`removed_by` + Auth ban। "সব", "প্রতিষ্ঠান", "সুপার", "নিষ্ক্রিয়" tab থেকে লুকানো; শুধু নতুন "সরানো" tab-এ দেখা যায়। | কিছুই বদলায় না। profile row থেকে যায়, তাই প্রতিটি payment, expense, income, remittance-এ নাম ঠিক থাকে। | `admin_remove` / `admin_restore` যোগ হয়। পুরোনো সব audit (actor সহ) অক্ষত থাকে। | হ্যাঁ: "ফিরিয়ে আনুন" করলে নিষ্ক্রিয় অবস্থায় ফেরে, তারপর আলাদাভাবে "সক্রিয় করুন" (দুটি সচেতন ধাপ)। |
| **B** | A, তার সাথে যিনি **কিছুই রেকর্ড করেননি** (উপরের সব FK column-এ শূন্য, `audit_logs.actor_id`-এও শূন্য) তাঁর জন্য আসল delete (`auth.admin.deleteUser`, cascade-এ profiles আর institution_admins মুছে যায়)। | রেকর্ডে প্রভাব নেই, কারণ রেকর্ডই নেই। এমন admin বাস্তবে প্রায় সবসময় এমন invite যা কখনো ব্যবহার হয়নি। | Invite-এর audit (`invite_admin`, details-এ নাম) থেকে যায়, actor = SA। মুছে ফেলার একটা audit (`admin_delete`, নাম ও email সহ) **আগে** লেখা হয়। তবে মুছে ফেলার পর সেই user id আর কোনো profile-এর সাথে মেলে না। | না। |
| **C** (আপনি চান না) | সবার জন্য আসল delete। | যিনি কিছু রেকর্ড করেছেন তাঁর জন্য Postgres FK delete আটকাবে। চালাতে হলে `created_by` null করতে হবে বা রেকর্ড মুছতে হবে, যা নিয়ম ২ ভাঙে ("confirmed financial records never hard-deleted") আর "কে নিলেন" চিরতরে হারায়। | Actor-এর FK-এর জন্য audit রাখা যাবে না, বা actor হারাবে। | না। |

**সুপারিশ A।**
- আমার যুক্তি: B যে সমস্যা মেটায় (ভুল email-এ পাঠানো invite) সেটা §1a-র email edit দিয়েই মেটে। B আরেকটা অপরিবর্তনীয় পথ যোগ করে, যা রাখার মতো লাভ দেখি না।
- **নিয়ম (A-তে):**
  - শেষ সক্রিয় SA-কে সরানো যাবে না। একই row lock ব্যবহার হয়, তাই দুজন SA একে অপরকে একসাথে সরালে একজনই পারবেন।
  - SA এখানে নিজেকে সরাতে বা reset করতে পারবেন না। Function আর UI দুই জায়গাতেই আটকানো, নিজের সারিতে "আপনি" লেখা।
  - সরানো admin sign in করতে পারবেন না (Auth ban + প্রতিটি request-এ নিষ্ক্রিয় profile হলে sign out, যা এখনই আছে)।
  - কারণ লেখা ঐচ্ছিক, সর্বোচ্চ 200 অক্ষর (`status_reason`-এই থাকবে)।
  - প্রতিষ্ঠানের detail পাতার admin তালিকা থেকেও সরানো admin লুকানো থাকবে, তবে "প্রতিষ্ঠান" link-টা রেকর্ডের জন্য থাকবে।
- **Function (033):**
  - `remove_admin(p_user, p_reason)`: যদি সক্রিয় থাকেন, `set_admin_active`-এর একই check আর lock ব্যবহার করে; তারপর `removed_at = now()`, `removed_by = auth.uid()`।
  - `restore_admin(p_user)`: `removed_at = null`, নিষ্ক্রিয় অবস্থায় থাকেন।
  - `set_admin_active(true)` সরানো admin-এর জন্য refuse করবে (`removed`), যাতে আগে ফিরিয়ে আনতে হয়।
  - `admin_list` বদলায় (`removed` tab, অন্য tab থেকে বাদ, counts-এ `removed`)।

### 1d. "নিরাপত্তার নিয়ম" card (চূড়ান্ত লেখা, A ধরে) — **cancelled by owner**
1. শেষ সক্রিয় সুপার অ্যাডমিনকে নিষ্ক্রিয় করা বা সরানো যায় না।
2. নিজেকে এখানে নিষ্ক্রিয়, সরানো বা reset করা যায় না। নিজের নাম, email আর password বদলান সেটিংস থেকে।
3. সরানো মানে মুছে ফেলা নয়: সরানো admin sign in করতে পারেন না, তবে তাঁর নাম প্রতিটি payment, খরচ আর আয়ের রেকর্ডে থেকে যায়। "সরানো" tab থেকে ফিরিয়ে আনা যায়।
4. Email বদলাতে আপনার নিজের password লাগে। প্রতিটি email আলাদা হতে হবে।
5. Password কখনো দেখানো, রাখা বা সেট করা হয় না। শুধু এককালীন reset link (24 ঘণ্টা), যা আপনি নিজে গোপনে পাঠান।
6. প্রতিটি পরিবর্তন audit log-এ যায় (আগে → পরে, কে, কখন)।

(en লেখাও একই অর্থে যোগ হবে।)

---

## 2. Super Admin-এর নিজের account (Settings)
- **নাম:** "অ্যাকাউন্ট" অংশে নামের ঘরের পাশে "বদলান"। নতুন function `set_my_name(p_full_name)`, যে কোনো সক্রিয় admin (SA বা IA) নিজের জন্য। Audit `profile_rename` `{from, to}`। `nameLater` লেখা উঠে যাবে।
- **Email:** (**cancelled by owner** — email শুধু দেখা যায়) "বদলান" চাপলে modal খোলে: নতুন email + বর্তমান password + "অন্য device থেকে sign out" ঘর (default চালু)।
  - Server-এ: আলাদা client দিয়ে password যাচাই, তারপর service role `updateUserById(me, {email, email_confirm: true})`, তারপর `log_email_change(me, me, old)`।
  - তারপর ঘরে টিক থাকলে `signOut({scope: "others"})`।
  - Confirm-এর আগে নতুন email বড় করে দেখানো হবে, কারণ ভুল টাইপ করলে পরেরবার sign in করা যাবে না। (সারানোর পথ: অন্য একজন SA §1a দিয়ে ঠিক করবেন। আপনি একমাত্র SA হলে `scripts/`-এর service-role script দিয়ে, যা `docs/STAGING.md`/ONBOARDING-এ লিখে রাখব।)
- **Email confirm link নয়, কেন:** Supabase-এর সাধারণ পথ (`updateUser({email})`) দুই ঠিকানায় confirm email পাঠায়, যার জন্য SMTP লাগে। আমাদের link mode-এ SMTP নেই, তাই সেটা কাজ করবে না। Password আবার যাচাই করাই এখানে নিরাপত্তা। এটা একটা সিদ্ধান্ত (§10 প্রশ্ন ৬)।
- **Password:** যেমন আছে।
- **Session-এ কী হয়:**

| ঘটনা | এই device | অন্য device |
|---|---|---|
| নিজের password বদল | চালু থাকে | ঘরে টিক থাকলে (default) সব sign out; টিক না দিলে চালু থাকে |
| নিজের email বদল | চালু থাকে, পরেরবার নতুন email দিয়ে sign in | ঘরে টিক থাকলে (default) sign out; না দিলে চালু থাকে, তবে পরেরবার নতুন email লাগবে |
| SA অন্যের email বদলালেন | — | সেই admin-এর চালু session চলতে থাকে; পরেরবার নতুন email লাগবে |
| Reset link দিয়ে নতুন password | চালু থাকে | সব sign out (এখনই আছে) |
| নিষ্ক্রিয় / সরানো | — | পরের request-এই sign out (Auth ban + profile check) |

---

## 3. CMS logo (sidebar-এর "C" চিহ্নের জায়গায়)
**Pipeline (030-এর পুনর্ব্যবহার):**
- একই private `media` bucket। নতুন path: `platform/<uuid>.webp|jpg` (একটাই ফাইল; PDF-এ লাগে না, তাই `-pdf.png` নেই)।
- Client-এ crop আর compress হবে ≈256 px WebP-তে (logo editor-এর একই setting, `media-card` `kind="platform"`)।
- Server-এ magic bytes আর মাপ আবার যাচাই হবে।
- 033-এ `_media_name_ok` / `_media_can_read` / `_media_can_write` replace হবে (`create or replace`, নতুন migration-এ; 030 বদলানো হবে না):
  - পড়তে পারবেন: যে কোনো signed-in admin।
  - লিখতে বা মুছতে পারবেন: শুধু SA।
- **কোথায় রাখা:** নতুন table `platform_settings` (একটাই সারি, `id boolean primary key default true check (id)`)।
  - Column: `logo_path`, `updated_at`, `updated_by`।
  - RLS: `authenticated` select করতে পারে। কারো insert, update বা delete grant নেই।
  - লেখে শুধু `set_platform_logo(p_path)` / `clear_platform_logo()` (definer, SA only, file আছে কিনা যাচাই করে, row lock, audit `platform_logo_set`/`platform_logo_clear`)। পুরোনো path ফেরত দেয়, server তারপর পুরোনো file মুছে দেয় (030-এর মতো)।
- **কোনো query বাড়বে না:**
  - Path পড়া হবে cross-request cache-এ (`unstable_cache`, tag `platform`; logo বদলালে `revalidateTag`)।
  - Sign করা হবে layout-এর বিদ্যমান `shellMedia`-র একই Storage call-এ। তাই layout-এ +0 query, +0 Storage call।
  - Signed URL নিজে cache হয় না (মেয়াদ শেষ হয়), শুধু path cache হয়।
- **Logo না থাকলে:** এখনকার "C" চিহ্ন দেখাবে।

**Scope-এর বিকল্প:**

| | কী | ঝুঁকি / খরচ |
|---|---|---|
| **A** (আপনার ঝোঁক, **আমার সুপারিশ**) | SA sidebar-এর brand-এ (C-এর জায়গায়) আর IA sidebar-এর নিচের "CMS · College Management System" লাইনে ছোট logo। IA sidebar-এর উপরে প্রতিষ্ঠানের logo যেমন আছে তেমনই থাকবে। Login পাতা পরে। | কম: সব signed-in, private bucket, signed URL। |
| **B** | A + login পাতা। Login-এর আগে কেউ signed-in নয়, তাই private bucket থেকে sign করা যায় না। দুটো পথ: (১) আলাদা **public** bucket `brand` (শুধু এই একটা ফাইল, public URL); (২) server route `/brand/logo`, যা service role দিয়ে ফাইল পড়ে cache header সহ পাঠায় (bucket private থাকে)। | (১) ভুল করে অন্য ফাইল public bucket-এ গেলে সবার জন্য খোলা হয়ে যায়; bucket policy দিয়ে শুধু `platform/` path অনুমতি দিলে ঝুঁকি কমে। (২) একটা public endpoint, যা service role ব্যবহার করে (server-only, তবে ভুল code-এ অন্য path পড়ার ঝুঁকি); CDN cache ছাড়া বারবার request-এ Storage খরচ হয়। Logo গোপন কিছু নয়, তাই (২) cache সহ ঠিক আছে, তবে এটা আলাদা PR-এ ভালো। |
| **C** | শুধু SA sidebar। | সবচেয়ে কম, তবে IA-রা CMS logo দেখবেন না। |

---

## 4. প্রতিষ্ঠানের তথ্য বদলানো (নাম, বাংলা নাম, ঠিকানা, ফোন, EIIN, বোর্ড কোড, প্রতিষ্ঠার সাল)
**এখন কেউই বদলাতে পারে না।** যা যা বদলাবে:
- নাম রসিদ, PDF আর সব পাতায় দেখায়। রসিদ সবসময় **বর্তমান** নাম দিয়ে তৈরি হয়, তাই নাম বদলালে পুরোনো রসিদ আবার print করলে নতুন নাম আসবে।
- রসিদ নম্বর বদলাবে না, কারণ code অপরিবর্তনীয় (trigger, 011)।

**বিকল্প:**

| | কে বদলান | সুবিধা | অসুবিধা |
|---|---|---|---|
| **(a)** (**আমার সুপারিশ**) | শুধু SA (প্রতিষ্ঠানের detail পাতায় "তথ্য সম্পাদনা" drawer)। IA Settings-এ তথ্য শুধু দেখা যায়, সাথে "বদলাতে হলে মালিককে জানান"। | Owner পরিচয় নিয়ন্ত্রণ করেন (নাম রসিদে যায়)। তৈরিও তিনিই করেন। Writer একজন, তাই test আর ঝুঁকি কম। | ফোন বা ঠিকানার মতো ছোট বদলের জন্যও IA-কে SA-কে বলতে হয়। |
| **(b)** | শুধু IA (নিজের প্রতিষ্ঠান); SA শুধু দেখেন। | স্থানীয় তথ্য যিনি জানেন তিনিই বদলান। | রসিদে যাওয়া নাম owner-এর অজান্তে বদলাতে পারে। SA-র write-এর তালিকা ছোট থাকে। |
| **(c)** | দুজনেই। | নমনীয়। | দুই writer, তাই একই সারিতে দুজনের একসাথে বদল (শেষ লেখাটাই থাকে; row lock + audit-এ দুটোই দেখা যায়) আর বেশি test। |
| (d) মিশ্র | নাম, বাংলা নাম, EIIN, বোর্ড কোড শুধু SA; ফোন আর ঠিকানা IA (বা দুজনেই)। | পরিচয় owner-এর হাতে, যোগাযোগের তথ্য স্থানীয়। | দুটো function আর বেশি নিয়ম। |

- **Function ((a) ধরে):** `update_institution_info(p_inst, p_name, p_name_bn, p_address, p_phone, p_eiin, p_board_code, p_year)`।
  - Definer, SA only।
  - Code-এর কোনো argument নেই, আর trigger তো আছেই।
  - 011-এর check constraint আর unique index (EIIN, বোর্ড কোড) কাজ করবে; ডুপ্লিকেট হলে বোঝা যায় এমন বার্তা আসবে।
  - Audit `institution_update`, details-এ শুধু **বদলানো** field-গুলোর `{from, to}`।
- `status` (সক্রিয়/নিষ্ক্রিয়) আগের মতো `set_institution_status` দিয়েই।
- নতুন field (email, website) যোগ করছি না; চাইলে বলবেন।

---

## 5. IA Settings: "শীঘ্রই" যা আছে, প্রতিটির প্রস্তাব
| Item | এখন | প্রস্তাব |
|---|---|---|
| খরচের ক্যাটাগরি | "শীঘ্রই" লেখা, অথচ 5.4 থেকে **আসলে তৈরি আছে**: আয় ও ব্যয় পাতার "ক্যাটাগরি" বোতাম (`add_finance_category` / `set_finance_category_active`)। | **6d-তে:** "শীঘ্রই" সরিয়ে `/income-expenses`-এ link দেওয়া (ফি-এর মতো ছোট card, "আয় ও ব্যয়-এ আছে")। DB-তে কিছু বদলায় না। |
| আমার প্রোফাইল | "শীঘ্রই"। | **সিদ্ধান্ত: নাম + ছবি, email শুধু দেখা যায়।** মূল প্রস্তাব ছিল: নিজের নাম (`set_my_name`) আর email (বর্তমান password সহ, §2-এর একই component আর action)। এটা একটা সিদ্ধান্ত (§10 প্রশ্ন ৫): IA নিজের email বদলাতে পারবেন, নাকি শুধু নাম বদলাবেন আর email SA বদলাবেন। আমার সুপারিশ: দুটোই, password আবার যাচাই করে, audit সহ। |
| রসিদ | "শীঘ্রই"। | **শীঘ্রই থাকুক।** কী বদলানো যাবে (footer লেখা, স্বাক্ষর, কপি সংখ্যা) তা ঠিক হয়নি, আর এতে PDF pipeline বদলায়। আলাদা plan লাগবে। |
| দুই-ধাপ যাচাই (MFA, SA ও IA) | "শীঘ্রই", disabled switch। | **শীঘ্রই থাকুক।** (Phase 2b; Supabase TOTP, আলাদা কাজ।) |
| প্রতিষ্ঠানের তথ্য (নতুন অংশ) | নেই। | §4-এর সিদ্ধান্ত অনুযায়ী: (a)/(c)/(d) হলে শুধু দেখা যাবে বা সম্পাদনাসহ; (b) হলে সম্পাদনাসহ। |

কোনো অকেজো বোতাম থাকবে না: যা তৈরি হবে না, তা disabled "শীঘ্রই" থাকবে।

---

## 6. 6d-র পর Super Admin কী কী লিখতে পারবেন (পুরো তালিকা)
**আগে থেকে (অপরিবর্তিত):**

| Function | কী |
|---|---|
| `create_institution` / `set_institution_status` | প্রতিষ্ঠান তৈরি / সক্রিয়-নিষ্ক্রিয় |
| `review_remittance` / `reverse_remittance` | জমা অনুমোদন / ফেরত |
| `record_expense` (শুধু `paid_by='headquarters'`) / `void_expense` | Head office-এর নিজের খরচ |
| `add_finance_category` / `set_finance_category_active` | আয় ও ব্যয়ের ক্যাটাগরি |
| `set_institution_logo` / `clear_institution_logo` | প্রতিষ্ঠানের logo |
| `set_my_avatar` / `clear_my_avatar` / `set_my_language` / `mark_password_set` / `log_auth_link` | নিজের profile ও auth-এর হিসাব |
| `set_admin_active` | Admin নিষ্ক্রিয় / সক্রিয় |

**6d-তে নতুন (§10-এর সিদ্ধান্ত অনুযায়ী):** — সিদ্ধান্তের পর শুধু `set_my_name`, `set_platform_logo`, `clear_platform_logo`, `update_institution_info`; `update_admin_name`, `remove_admin`/`restore_admin`, `log_email_change`, `admin_delete_check` **cancelled by owner**।

| Function | কে চালায় | কী লেখে |
|---|---|---|
| `update_admin_name(p_user, p_name)` | SA, নিজে নয় | `profiles.full_name` + audit |
| `remove_admin(p_user, p_reason)` / `restore_admin(p_user)` | SA, নিজে নয়, শেষ SA নয় | `profiles.is_active/removed_at/removed_by/status_reason` + audit |
| `set_my_name(p_name)` | যে কোনো সক্রিয় admin, শুধু নিজের | `profiles.full_name` + audit |
| `set_platform_logo(p_path)` / `clear_platform_logo()` | SA | `platform_settings` + audit |
| `update_institution_info(...)` | SA ((a)/(c)/(d) হলে) | `institutions`-এর তথ্যের column (code নয়, logo বা status নয়) + audit |
| `log_email_change(p_actor, p_user, p_old)` | **শুধু service role**, `authenticated` পারে না | audit |
| (B বেছে নিলে) `admin_delete_check(p_user)` | SA | কিছু লেখে না (stable); শুধু "কিছু রেকর্ড করেছেন কিনা" বলে। Delete হয় service role দিয়ে Auth-এ। |

এগুলোর কোনোটিই কোনো প্রতিষ্ঠানের শিক্ষার্থী, ফি, payment, waiver, আয়, ব্যয় বা remittance ছোঁয় না।

**`sa-readonly.test.mjs` যেভাবে বদলাবে (জেনেশুনে, PR-এ দেখানো হবে):**
1. `SA_OWN`-এ একটি নতুন block, comment সহ: "033 (6d, approved plan docs/plans/phase-6d-profile-settings.md): …"। এতে থাকবে `update_admin_name`, `remove_admin`, `restore_admin`, `set_my_name`, `set_platform_logo`, `clear_platform_logo`, আর সিদ্ধান্ত অনুযায়ী `update_institution_info`।
2. "service role only" check-এ `log_email_change(uuid, uuid, text)` যোগ হবে: `has_function_privilege('authenticated', …) = false`।
3. `TABLES`-এ `platform_settings` যোগ হবে, যাতে snapshot-এ ধরা পড়ে।
4. নতুন শেষ block "033":
   - SA প্রতিটি নতুন function **আসল argument** দিয়ে একবার চালাবেন: A-র admin-এর নাম বদল; একজন admin সরানো ও ফেরানো; নিজের নাম; platform logo (stub storage-এ file রেখে); প্রতিষ্ঠান A-র ফোন।
   - তারপর snapshot তুলনা: **শুধু** `profiles`, `audit_logs`, `platform_settings`, `institutions` বদলেছে; বাকি সব (students, fee_*, payments, payment_allocations, waivers, other_incomes, expenses, remittance_*, classes, class_fees, student_class_history, bulk_requests, finance_categories, receipt_counters) হুবহু একই।
   - `institutions`-এর বদল শুধু তথ্যের column-এ: `code`, `status`, `logo_path` একই আছে, সারি ধরে তুলনা।
5. আগের অংশ অপরিবর্তিত থাকবে: সব টাকা আর প্রতিষ্ঠান-data-র write (CALLS-এর ২৯টি) SA হিসেবে refused হয় আর কিছু বদলায় না; সরাসরি table write refused হয়। "প্রতিটি write function classify হয়েছে" check চলতেই থাকবে, তাই 033-এর কোনো function বাদ পড়লে test fail করবে।
6. IA-র দিক থেকে: `update_admin_name`, `remove_admin`, `restore_admin`, `set_platform_logo`, `update_institution_info` IA হিসেবে refused হয় (নতুন suite, §7)।

---

## 7. Migration, rollback, test
**Migration (একটি):** `supabase/migrations/033_profile_settings.sql`। (সিদ্ধান্তের পর ছোট: `removed_*` column, `admin_list`/`set_admin_active` replace, email/remove test — **cancelled by owner**; শুরুর block দেখুন।)
- কোনো enum নেই (audit action হলো text), তাই **একা চালানোর দরকার নেই**।
- 032-এর পর যে কোনো ক্রমে চালানো যায়। আবার চালালেও নিরাপদ (`if not exists`, `create or replace`)। কোনো applied migration বদলাবে না।
- এতে থাকবে:
  1. `profiles` + `removed_at timestamptz`, `removed_by uuid references profiles(id)` (A)।
  2. `platform_settings` table + RLS (select to authenticated) + একটি খালি সারি।
  3. `_media_name_ok`, `_media_can_read`, `_media_can_write` replace (`platform/` path)।
  4. Function: §6-এর নতুনগুলো, আর `admin_list` + `set_admin_active` replace (removed)।
  5. Grant: revoke from public, anon; `authenticated`-কে execute, শুধু `log_email_change` service role-কে।
- Index:
  - `profiles (removed_at)` লাগবে না: admin অল্প (কয়েক ডজন)। Load test-এ explain দেখে তবেই, আর আগে আপনাকে জানিয়ে।
  - `platform_settings`-এ একটাই সারি।

**Rollback SQL (PR-এও থাকবে):**
```sql
drop function if exists public.update_admin_name(uuid, text), public.remove_admin(uuid, text), public.restore_admin(uuid),
  public.set_my_name(text), public.set_platform_logo(text), public.clear_platform_logo(),
  public.update_institution_info(uuid, text, text, text, text, text, text, int), public.log_email_change(uuid, uuid, text);
drop table if exists public.platform_settings;
-- admin_list, set_admin_active আর তিনটি _media_* function-এর 031/030-এর আগের body হুবহু
-- (rollback ফাইলে copy করে দেব; 030/031 পুরো আবার চালাবেন না, কারণ পরের migration-এ বদলানো function পুরোনো হয়ে যাবে)
alter table public.profiles drop column if exists removed_by, drop column if exists removed_at;
-- storage: platform/ ফোল্ডারের ফাইল scripts/media-cleanup.mjs দিয়ে (dry run আগে)
```
Rollback-এর আগে কোনো admin "সরানো" অবস্থায় থাকলে, column মুছলেও তিনি নিষ্ক্রিয়ই থাকবেন (`is_active = false`), তাই sign in করতে পারবেন না।

**Test:**

| ফাইল | কী যাচাই করে |
|---|---|
| `profile-settings.test.mjs` (নতুন, PGlite) | নাম বদল (SA → অন্য; নিজে নয়; IA পারে না; 2–100 অক্ষর; audit from→to); `set_my_name` (SA ও IA, শুধু নিজের, নিষ্ক্রিয় হলে নয়); remove/restore (শেষ SA নয়, নিজে নয়, A-তে সরানো admin প্রতিটি tab থেকে লুকানো আর "সরানো" tab-এ আছে, counts ঠিক, তাঁর payment, expense আর income-এ নাম এখনো আসে, restore করলে নিষ্ক্রিয়, `set_admin_active(true)` সরানো admin-এর জন্য refused); `log_email_change` `authenticated`-এর জন্য বন্ধ আর `auth.users` থেকে বর্তমান email লেখে; platform logo (SA পারে, IA পারে না, file না থাকলে refused, পুরোনো path ফেরত দেয়, IA পড়তে পারে, anon পারে না); প্রতিষ্ঠানের তথ্য (সিদ্ধান্ত অনুযায়ী অনুমতি; code বদলায় না; EIIN ডুপ্লিকেট হলে বার্তা; audit-এ শুধু বদলানো field); প্রতিটি function-এর security flag আর `search_path`। |
| `sa-readonly.test.mjs` | §6-এর মতো। |
| `media.test.mjs` | `platform/` path-এর read/write policy (stub storage)। |
| `concurrency.test.mjs` (লোকাল Supabase PG) | (১) দুজন SA একে অপরকে একসাথে `remove_admin` করলে ঠিক একজন সফল, আর একজন সক্রিয় SA থেকে যায়। (২) `remove_admin` আর `set_admin_active(false)` একসাথে, শেষ SA-র উপর। (৩) দুজন SA একসাথে একই admin-এর নাম বদলালে দুটো audit, শেষ মানটাই থাকে। |
| `auth-admin.test.mjs` (নতুন, লোকাল Supabase stack: auth + db, `test:storage`-এর মতো; `npm run test:auth-admin`) | (১) **Email uniqueness, concurrency:** দুটো `updateUserById` একসাথে একই email-এ গেলে ঠিক একটি সফল, অন্যটি `email_exists`। বড়-ছোট হাতের অক্ষর আলাদা হলেও একই ধরা হয়। (২) Email বদলের পর পুরোনো email দিয়ে sign in ব্যর্থ, নতুন দিয়ে সফল। (৩) Invite-এর email বদলালে পুরোনো link অকেজো। (৪) ভুল password দিলে action কিছু বদলায় না। (৫) সরানো admin sign in করতে পারেন না। এই test real Supabase project-এ কখনো চলবে না; চলে শুধু লোকাল stack-এ। Stack না পেলে test স্পষ্টভাবে "skipped" বলবে (লুকানো pass নয়), আর PR-এ সেটা জানাব। |
| unit | Zod schema (email, নাম); `log`-এ password থাকে না (action-এর error path-এ `console.error`-এর argument-এ password না থাকার test)। |

---

## 8. Performance (নিয়ম ১২)
- **Query সংখ্যা:**
  - `/admins` = layout + 2 (admin_list, institutions) + 1 sign call, অপরিবর্তিত।
  - SA Settings অপরিবর্তিত (layout + 1 + cached sign)।
  - IA Settings অপরিবর্তিত, অথবা (a)-তে প্রতিষ্ঠানের তথ্য যোগ হলে `institutionShell`-এর cached row-এ আরো column, তাই +0।
  - প্রতিষ্ঠান detail: +0 (`institution_view` আগেই তথ্য দেয়)।
  - Layout-এ platform logo: +0 query, +0 Storage call (§3)।
- **Load test target** (`students-10k.mjs`-এ 6d অংশ, PGlite + Postgres 16): 500 জন admin seed (যার 100 জন সরানো)।
  - `admin_list` সব / সরানো / search: ≤ 50 ms
  - `remove_admin`: ≤ 50 ms (lock সহ)
  - `update_institution_info`: ≤ 50 ms
  - `platform_settings` পড়া: ≤ 5 ms
- **First Load JS:** নতুন drawer আর modal আগের `components/ui`-ই ব্যবহার করবে; image editor আগের মতোই lazy। লক্ষ্য: `/admins`, `/settings`, `/account/settings`, `/institutions/[id]` সব ≤ 170 kB (main-এর সাথে তুলনা PR-এ)।

---

## 9. Layout প্রস্তাব (mockup নেই, এই layout দিয়ে শুরু; dev preview দেখে বদলানো যাবে)
- **`/admins` সারি:**
  - [সম্পাদনা] [reset link] [⋯ মেনু: নিষ্ক্রিয় করুন / সরান]।
  - নিষ্ক্রিয় সারি: [সক্রিয় করুন] [⋯ সরান]।
  - "সরানো" tab-এর সারি: [ফিরিয়ে আনুন]।
  - Mobile-এ একটিই [⋯] মেনু।
- **সম্পাদনা drawer (ডানে, mobile-এ নিচ থেকে):**
  - নাম; email।
  - Email বদলালেই নিচে আসবে: হলুদ notice ("পরেরবার নতুন email দিয়ে sign in করতে হবে") + "আপনার password" ঘর।
  - নিচে ধূসর লেখা: "Password বদলাতে reset link দিন" আর reset link বোতাম।
  - Footer: বাতিল / সংরক্ষণ।
- **সরান confirm:** লাল dialog, তিনটি বুলেট (sign in বন্ধ; নাম রেকর্ডে থাকবে; "সরানো" tab থেকে ফেরানো যাবে) + ঐচ্ছিক কারণ।
- **SA Settings → অ্যাকাউন্ট:** নাম [বদলান]; email [বদলান]; ভূমিকা; ভাষা। Email modal: নতুন email, বর্তমান password, "অন্য device থেকে sign out" ঘর।
- **SA Settings → নতুন "CMS logo" অংশ:** বিদ্যমান MediaCard (logo-র মতো), preview-তে sidebar-এর brand যেমন দেখাবে।
- **IA Settings:**
  - "আমার প্রোফাইল" (নাম, email, profile ছবি একসাথে)।
  - "প্রতিষ্ঠানের তথ্য" card (শুধু দেখা যায় বা সম্পাদনাসহ, §4)।
  - "খরচের ক্যাটাগরি" link card।
  - রসিদ "শীঘ্রই"।
- **প্রতিষ্ঠান detail (SA):** header-এ [তথ্য সম্পাদনা] (a/c/d হলে), drawer-এ সব field। Code ঘর disabled, পাশে "কখনো বদলায় না"।

---

## 10. আপনার সিদ্ধান্ত লাগবে (উত্তর উপরে, শুরুতে: ১ = বাতিল, ২ = A, ৩ = (a), ৪ = সুপারিশমতো, ৫ = শুধু নাম + ছবি, ৬ = বাতিল, ৭ = একটি PR)
1. **Admin সরানো:** A (সুপারিশ) / B / C?
2. **CMS logo scope:** A (সুপারিশ) / B / C?
3. **প্রতিষ্ঠানের তথ্য:** (a) শুধু SA (সুপারিশ) / (b) শুধু IA / (c) দুজনেই / (d) মিশ্র?
4. **IA Settings:** খরচের ক্যাটাগরি → link (সুপারিশ: হ্যাঁ, 6d-তে); রসিদ → শীঘ্রই থাকুক (সুপারিশ); MFA → শীঘ্রই থাকুক (সুপারিশ)।
5. **IA "আমার প্রোফাইল":** নাম + email দুটোই (password আবার যাচাই করে; সুপারিশ), নাকি শুধু নাম?
6. **Email বদল কোন পথে:** service-role দিয়ে সাথে সাথে, password আবার যাচাই করে (সুপারিশ; link mode-এ SMTP নেই), নাকি SMTP চালু হলে confirm email-এর পথ?
7. **PR ভাগ:** একটি PR, ধাপে ধাপে commit (033 + test → admin management → নিজের profile + IA Settings → logo → প্রতিষ্ঠানের তথ্য → perf, screenshot, docs; সুপারিশ), নাকি দুটি PR (6d: admin + profile; 6e: logo + প্রতিষ্ঠানের তথ্য)?

## 11. Screenshot আর docs
- **Screenshot** (bn/en × light/dark × 1440/390, dev preview থেকে, `docs/screenshots/6d/`):
  - `/admins`: সব tab; "সরানো" tab; সম্পাদনা drawer, email বদল সহ; সরান dialog।
  - SA Settings: অ্যাকাউন্ট, email modal, CMS logo।
  - IA Settings: আমার প্রোফাইল, প্রতিষ্ঠানের তথ্য।
  - SA sidebar logo সহ ও ছাড়া; IA sidebar-এর footer।
  - প্রতিষ্ঠান detail, তথ্য সম্পাদনা।
- **Dev preview:** `/dev/ui/sa-admins` (`?v=removed`, `?edit=1`), `/dev/ui/sa-settings`, `/dev/ui/ia-settings`, `/dev/ui/sa-institution`। শুধু নমুনা data; production-এ 404।
- **Docs:**
  - এই ফাইল ("যা বানানো হলো" অংশ)।
  - `docs/STAGING.md`: bundle-এর লেখা "এখন 033", আর `has_033` = `to_regclass('public.platform_settings') is not null`।
  - `docs/plans/performance-budget.md`: 6d অংশ।
  - ONBOARDING বা go-live checklist: "একমাত্র SA নিজের email ভুল করলে কী করবেন" (service-role script)।
  - `npm run migrations:bundle` (033 যাবে `ALL-MIGRATIONS-4.sql`-এ; একা চালানোর ফাইল নয়)।
- **SQL-এর ক্রম (PR-এ):** আগে staging-এ শুধু `033_profile_settings.sql`, তারপর `has_033` check, তারপর production-এ।

## 12. যা বানানো হলো (as built)
- **Migration 033** (`033_profile_settings.sql`, একা চালাতে হয় না; 032-এর পরে): `platform_settings` (এক row, RLS: সব signed-in user শুধু পড়তে পারে, সরাসরি লেখা বন্ধ), `_media_name_ok/_can_read/_can_write`-এ `platform/` নিয়ম, `set_platform_logo` / `clear_platform_logo` (শুধু SA, audited, পুরনো ফাইল মুছে যায়), `set_my_name` (যেকোনো active admin, শুধু নিজের নাম, 2–100 অক্ষর, audited `profile_rename {from,to}`), `update_institution_info` (শুধু SA; code/status/logo অপরিবর্তিত; শুধু বদলানো ঘর audit হয় `institution_update {field:{from,to}}`)। Bundle-এ এটা `docs/ALL-MIGRATIONS-5.sql`-এ (032 "RUN THIS FILE ALONE", তাই নতুন ভাগ)।
- **SA Settings:** নামের পাশে "নাম বদলান"; ইমেইল শুধু দেখা ("এখানে বদলানো যায় না"); পুরনো "পরের ধাপে" লেখা সরানো; নতুন "CMS লোগো" কার্ড।
- **CMS লোগো:** SA sidebar-এর brand-এ, IA sidebar-এর নিচের CMS লাইনে ছোট করে; না থাকলে "C"। Path cross-request cache-এ (+0 query), shell-এর একটাই Storage sign call-এ। Login page এই PR-এ নয়।
- **SA প্রতিষ্ঠানের পাতা:** Profile কার্ডে "তথ্য সম্পাদনা" drawer (code locked দেখায়)।
- **IA Settings:** "খরচের ক্যাটাগরি" এখন আয় ও ব্যয় পাতার link card; "প্রতিষ্ঠানের তথ্য" শুধু দেখা + "মালিককে বদলাতে বলুন"; "আমার প্রোফাইল" (নাম বদল, ইমেইল শুধু দেখা) + প্রোফাইল ছবি। রসিদ এখনো "শীঘ্রই"।
- **/admins:** কোনো পরিবর্তন নেই।
- **Tests:** `profile-settings.test.mjs` (61), `media.test.mjs` 033 block (87 মোট), `sa-readonly.test.mjs` 033 block (123 মোট), unit `image-check` (platform path)। Load: performance-budget.md "6d additions"।
