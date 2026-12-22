# Phase 6g: admin login by ID (instead of email)

**Status:** খসড়া, অনুমোদনের অপেক্ষায়। Code বা SQL কিছুই লেখা হয়নি।
**Branch:** `main` (`458adf3`, 6f merged) থেকে।
**Migration:** পরের খালি নম্বর **037** (`037_admin_login_id.sql`)।

**ক্লায়েন্টের চাওয়া:** সব admin (Super Admin ও Institution Admin) **ID + password** দিয়ে ঢুকবে, কারণ মানুষ email ভুলে যায়। ID দেবেন মালিক।

## 0. Inventory (এখন যা আছে)

| জায়গা | এখন | 6g-তে যা বদলাবে |
|---|---|---|
| Login page (`(auth)/login`) | email + password, server action `login()` → `signInWithPassword({email,password})` | ঘর হবে "ID" (অথবা email, §3 Q3) |
| `loginSchema` | `email` (email format), `password` ≥ 8 | `login` (ID বা email) + `password` |
| Invite (`createAdminAccount`, `admin-invite.ts`) | email আবশ্যক। `AUTH_EMAIL_MODE=link` হলে `generateLink(invite)` (কোনো email যায় না), link একবার দেখানো হয়। `smtp` হলে Supabase email পাঠায়। | email ঐচ্ছিক। ID তৈরি হয় এবং link-এর সঙ্গে দেখায়। |
| Profile link functions | `link_institution_admin` (002), `link_super_admin` (031), service role দিয়ে ডাকা | 037-এ নতুন করে লেখা: ভেতরে ID বরাদ্দ |
| `profiles` | id, full_name, role, is_active, password_set_at, preferred_language, avatar, status_reason | নতুন `login_id` (unique, immutable) |
| `admin_list` (031) | Auth email দেখায়, নাম/email দিয়ে খোঁজে | ID দেখাবে, ID দিয়েও খুঁজবে |
| Deactivate (`setAdminActive`) | `set_admin_active` + Auth ban (`876000h`); middleware inactive profile sign out করে | বদলাবে না। ID login-ও আটকাবে (§2) |
| Reset (SA → "নতুন link") | `getUserById` → Auth email → `generateLink(recovery)`। link mode-এ কোনো email যায় না | বদলাবে না (synthetic email দিয়েও কাজ করে) |
| Forgot password page | link mode-এ form নেই ("Super Admin-কে বলুন") | বদলাবে না |
| Change password (Settings) | বর্তমান password যাচাই: `signInWithPassword({ email: me.email })` | বদলাবে না (Auth email থাকেই) |
| Email দেখানোর জায়গা | user menu, SA Settings, IA account settings, security page, set/reset-password subtitle, admins list, institution admins panel | ID দেখাবে। Email থাকলে ছোট করে "যোগাযোগ"। |
| Service role (`createAdminClient`) | invite, ban/unban, seed, CMS logo path | **নতুন:** login-এর সময় ID → Auth email খোঁজা (server action-এ, server-only) |
| Rate limit | App-এ নিজের কিছু নেই। শুধু Supabase Auth-এর নিজের limit (`429` → "অনেকবার চেষ্টা") | নতুন: DB-তে ID ও IP অনুযায়ী (§2) |
| `AUTH_EMAIL_MODE` | `link`: **কোনো email কখনো যায় না** | তাই synthetic email-এ কোনো বার্তা যাওয়ার ঝুঁকি নেই (`smtp`-এর জন্য §2-এর নিয়ম দেখুন) |

**একটা বিদ্যমান ঝুঁকি (রিপোর্ট করছি, লুকাচ্ছি না):**
- Login আগে থেকেই server action থেকে Supabase-এ যায়। তাই Supabase সব চেষ্টাকে Vercel server-এর IP থেকে আসা হিসেবে দেখে।
- Supabase-এর sign-in limit যদি per IP হয়, তাহলে একজন আক্রমণকারী সবার login সাময়িক আটকে দিতে পারে।
- আমাদের নিজের limit (§2) Supabase-এ যাওয়ার **আগেই** চেষ্টা আটকায়, তাই এই ঝুঁকি অনেক কমে। 6g-1-এ Supabase docs আর local Supabase দিয়ে আসল আচরণ যাচাই করে PR-এ লিখব।

## 1. Options

**(A) `profiles.login_id` + server-side lookup** (আপনার ঝোঁক, আমারও পরামর্শ)
- Server action ID নেয় → service role দিয়ে DB function ডাকে → Auth email পায় → `signInWithPassword(email, password)`।
- যে admin-এর email নেই, তার Auth-এ একটা লুকানো synthetic email থাকে, যেমন `a00101@admin.cms.invalid`। এটা কাউকে দেখানো হয় না।
- পুরোনো admin-রা নিজেদের আসল email রাখেন, আর একটা ID পান।
- **সুবিধা:** Supabase Auth, session, reset link, ban, ভবিষ্যতের MFA সব আগের মতো চলে। Data migration লাগে না। দুই পথই (ID/email) চালানো যায়।
- **অসুবিধা:** login-এ service role লাগে (একটা নতুন জায়গা)। Lookup function কখনো `anon`/`authenticated`-কে দেওয়া যাবে না, নইলে যে কেউ ID দিয়ে email বের করতে পারবে। তাই এটা শুধু `service_role`-এর জন্য।

**(B) সবাইকে synthetic email-এ সরানো**
- **সুবিধা:** একটাই নিয়ম।
- **অসুবিধা:** প্রত্যেক বিদ্যমান admin-এর Auth email বদলাতে হয় (`updateUserById`, অর্থাৎ Auth-এ data migration)। আসল email হারায়, তাই পরে `smtp` চালু করলে নিজে নিজে reset অসম্ভব। ভুল হলে ফেরানো কঠিন।
- **পরামর্শ:** না।

*(Supabase-এ username login নিজে থেকে নেই। Custom auth নিজে বানানো rule 7-এর ঝুঁকি, তাই সেটা প্রস্তাবে রাখিনি।)*

**সিদ্ধান্ত প্রস্তাব: A।**

## 2. Design (A)

**ID**
- `profiles.login_id text unique`, সবসময় বড় হাতের অক্ষরে রাখা। Format check আর immutable trigger থাকবে (institution code-এর মতো)।
- বরাদ্দ হয় `link_institution_admin` / `link_super_admin`-এর ভেতরে, row-lock করা counter দিয়ে (student ID-এর মতো)। তাই একসঙ্গে দুইজন যোগ করলেও কখনো একই ID হয় না।
- একবার দেওয়া ID আর কাউকে দেওয়া হয় না। Deactivate হলেও না।
- Input-এ ছোট-বড় হাত বা ফাঁকা জায়গায় সমস্যা নেই: `a00101`, ` A00101 ` সব চলে।
- **Backfill:** 037 বিদ্যমান সব admin-কে ID দেয়। Super Admin-রা `created_at` ক্রমে, Institution Admin-রা প্রতিষ্ঠান অনুযায়ী `created_at` ক্রমে।

**Login flow** (server action, একটা ঘর)
1. Zod: `login` text, `password`। ঘরে `@` থাকলে email পথ (Q3), না থাকলে ID পথ।
2. `login_prepare(p_key, p_ip_hash)`: SECURITY DEFINER, **শুধু service_role**। এক round trip-এ দুইটা কাজ করে:
   - throttle যাচাই;
   - active admin হলে Auth email ফেরত দেয়। না হলে null (ID নেই, inactive, বা student)।
3. Block হলে: "অনেকবার ভুল হয়েছে, ১৫ মিনিট পরে চেষ্টা করুন।" এই বার্তা ID থাকুক বা না থাকুক একই, কারণ limit লাগে লেখা ID-র ওপর, account-এর ওপর নয়।
4. Email null হলেও একটা নির্দিষ্ট ভুয়া email দিয়ে `signInWithPassword` চলে, যাতে সময় আর উত্তর একই থাকে। ভুল ID আর ভুল password দুটোতেই **একই বার্তা**: "ID বা password ভুল।"
5. `login_record(p_key, p_ip_hash, ok)`: ব্যর্থ হলে একটা row লেখে। সফল হলে সেই ID-র ব্যর্থতাগুলো মুছে দেয়।
6. তারপর আগের মতোই: profile, inactive বা institution নেই → sign out, language sync, redirect। ভবিষ্যতের MFA (TOTP) এখানে বসবে: password-এর পরে `aal2` challenge। ID login এতে কোনো বাধা দেয় না।

**Rate limit** (প্রস্তাব, Q5)
- একই ID-তে ১৫ মিনিটে ৫টা ব্যর্থ চেষ্টা হলে ১৫ মিনিট বন্ধ।
- একই IP থেকে ১৫ মিনিটে ২০টা ব্যর্থ চেষ্টা হলে ১৫ মিনিট বন্ধ।
- IP-টা SHA-256 hash করে রাখা হয়, salt থাকে server env-এ (`LOGIN_HASH_SALT`, server-only)। কাঁচা IP জমা হয় না।
- টেবিল `login_attempts(key_kind, key_hash, at)`: RLS চালু, `anon`/`authenticated`-এর কোনো grant নেই।
- প্রতিটা record-এর সময় ২৪ ঘণ্টার পুরোনো row মুছে যায়, তাই টেবিল বাড়তে থাকে না। Index আছে `(key_kind, key_hash, at)`।

**Logging**
- Password কখনো log হয় না।
- ভুল ID-ও log হয় না (শুধু hash যায় `login_attempts`-এ)।
- Supabase-এর অপ্রত্যাশিত error হলে শুধু code log হয়।

**Synthetic email**
- Format: `<id lowercase>@admin.cms.invalid`। `.invalid` হলো reserved TLD, কোনো mail server-এ পৌঁছায় না।
- 6g-1-এ local Supabase-এ যাচাই করব যে GoTrue এটা নেয়। না নিলে বিকল্প domain প্রস্তাব করে আপনাকে জানাব, চুপচাপ বদলাব না।
- `smtp` mode-এ email নেই এমন admin-এর জন্য invite/reset সবসময় link mode-এ যায়, যাতে কখনো synthetic ঠিকানায় mail পাঠানোর চেষ্টা না হয়।

**Deactivated admin:** তিন স্তরে আটকায়।
- `login_prepare` null দেয়;
- Auth ban আছে;
- middleware inactive profile sign out করে।
- বার্তা: সাধারণ "ID বা password ভুল"। কে deactivated, তা ফাঁস হয় না।

**UI**
- Login page: label "Admin ID"। placeholder `A00101`। নিচে ছোট লেখা: "ID না জানলে Super Admin-কে জিজ্ঞেস করুন।"
- Invite form (Admin management + প্রতিষ্ঠানের Admins panel): নাম, ভূমিকা/প্রতিষ্ঠান, **email ঐচ্ছিক**। সফল হলে LinkModal-এ ID বড় করে আর link দেখায়, সঙ্গে "ID ও link দুটোই admin-কে দিন।"
- Admin management: ID column, ID দিয়ে খোঁজা। Email থাকলে নিচে hint হিসেবে।
- নিজের Settings (SA ও IA): "আপনার Admin ID" (শুধু পড়া, copy button)।
- User menu, set-password ও reset-password-এর subtitle, security page: email-এর জায়গায় ID।
- কোনো মৃত button থাকবে না। ID বদলানোর কোনো button থাকবে না, কারণ ID immutable।

**Scripts:** `seed-super-admin`, `bootstrap-institutions`, staging/demo seed নতুন link function দিয়ে ID পায়। Demo accounts-এর ID `docs/STAGING.md`-এ লেখা থাকবে।

## 3. আপনার সিদ্ধান্ত লাগবে

- **Q1: ID format**
  - **(a) পরামর্শ:** Institution Admin `A` + প্রতিষ্ঠানের ৩ অঙ্কের নম্বর (code-এর `-001` অংশ) + ২ অঙ্কের serial, যেমন DMC-001-এর প্রথম admin **`A00101`**। Super Admin **`S01`**, `S02`।
    - ID দেখেই প্রতিষ্ঠান বোঝা যায়। প্রতি প্রতিষ্ঠানে ৯৯ admin পর্যন্ত চলে।
    - Student ID ৮ অঙ্কের (শুধু সংখ্যা), আর এটা অক্ষর দিয়ে শুরু। তাই পরে একটা login box দুইটাই চিনতে পারবে।
  - **(b)** আপনার উদাহরণ `A0101` (প্রতিষ্ঠান ২ অঙ্ক)। ছোট, কিন্তু ১০০তম প্রতিষ্ঠানে আটকে যায়, আর institution code-এর ৩ অঙ্কের সঙ্গে মেলে না।
  - **(c)** প্রতিষ্ঠানের সঙ্গে সম্পর্ক ছাড়া ক্রমিক `A0001`। সহজ, কিন্তু ID দেখে কিছু বোঝা যায় না।
  - Admin অন্য প্রতিষ্ঠানে সরানোর কোনো উপায় এখন নেই। তাই (a)-র ID কখনো ভুল প্রতিষ্ঠান দেখাবে না।
- **Q2: ID স্বয়ংক্রিয় আর immutable:** হ্যাঁ।
  - ID গোপন কিছু নয় (গোপন হলো password)। তাই "শুধু একবার দেখানো" দরকার নেই।
  - Invite-এর সময় link-এর সঙ্গে দেখাবে, আর পরে Admin management ও admin-এর নিজের Settings-এ সবসময় দেখা যাবে।
  - ঠিক আছে?
- **Q3: Email দিয়ে login চলবে কি না**
  - **পরামর্শ:** একটা ঘরে ID **অথবা** email দুটোই চলবে, যতদিন না আপনি বন্ধ করতে বলেন (`AUTH_LOGIN_EMAIL=off` env flag; code বদলানো লাগবে না)।
  - বিদ্যমান admin-দের কেউ আটকে যাবেন না। দুই পথেই একই rate limit আর একই সাধারণ বার্তা।
- **Q4: Invite form-এ email**
  - **পরামর্শ:** ঐচ্ছিক "যোগাযোগের email"। দিলে সেটাই Auth email হয়, ফলে পরে `smtp` চালু করলে নিজে নিজে reset সম্ভব। না দিলে synthetic।
  - বিকল্প: email ঘরটাই সরিয়ে দেওয়া।
- **Q5: Rate limit সংখ্যা:** ID-তে ৫ বার / ১৫ মিনিট, IP-তে ২০ বার / ১৫ মিনিট, বন্ধ থাকবে ১৫ মিনিট। ঠিক আছে?

## 4. Migration 037 (`037_admin_login_id.sql`, একা চালাতে হবে না)
- `profiles.login_id`: column, check `^(A[0-9]{5}|S[0-9]{2})$` (Q1 অনুযায়ী বদলাবে), unique index, immutable trigger (`login_id_guard`)।
- `admin_id_counters(scope text primary key, last int)`: RLS চালু, কোনো grant নেই। শুধু definer function ব্যবহার করে।
- `link_institution_admin`, `link_super_admin`: একই signature, ভেতরে ID বরাদ্দ, audit details-এ ID।
- **Backfill** বিদ্যমান admin-দের (deterministic ক্রমে), তারপর `login_id not null` (admin role-এর জন্য check দিয়ে)।
- `login_attempts`: table, index, RLS, কোনো grant নেই।
- `login_prepare(text, text)`, `login_record(text, text, boolean)`: SECURITY DEFINER, `revoke all from public, anon, authenticated`; `grant execute to service_role`।
- `admin_list`: `login_id` ফেরত দেয় আর তা দিয়ে খোঁজে।

**Rollback (হাতে চালাতে হলে):**
```sql
drop function if exists login_record(text, text, boolean);
drop function if exists login_prepare(text, text);
drop table if exists login_attempts;
-- link_institution_admin (002) ও link_super_admin, admin_list (031) আবার চালান
drop trigger if exists login_id_guard on profiles; drop function if exists _login_id_guard();
drop table if exists admin_id_counters;
alter table profiles drop column if exists login_id;
```
App rollback করতে হবে আগে (না হলে login ID খুঁজবে)। Email login সবসময় চলে, তাই rollback-এর সময় কেউ আটকাবেন না।

## 5. Tests
- **PGlite** (`supabase/tests/admin-login-id.test.mjs`)
  - **Backfill:** ৩টা প্রতিষ্ঠানে ২ + ১ + ০ admin আর ২ জন Super Admin থাকলে ID হবে `A00101, A00102, A00201, S01, S02`। Unique, format ঠিক।
  - **নতুন admin:** পরের ID `A00103`। Deactivated বা মুছে যাওয়া ID আর কাউকে দেওয়া হয় না।
  - **Immutable:** owner হিসেবেও `update profiles set login_id` করলে refused।
  - **`login_prepare`:**
    - active admin `a00101` (ছোট হাত, ফাঁকা) → email;
    - ভুল ID → null;
    - deactivated admin → null;
    - student number → null।
  - **Rate limit:**
    - একই ID-তে ৪টা ব্যর্থ চেষ্টায় খোলা, ৫ম-এর পরে blocked;
    - ১৫ মিনিট পরে (fixture-এ `at` পিছিয়ে) খোলা;
    - IP-তে ২০টার পরে অন্য ID-ও blocked;
    - সফল login ID-র counter মুছে দেয়;
    - ২৪ ঘণ্টার পুরোনো row মুছে যায়।
  - **Access:** `anon`/`authenticated` `login_prepare`, `login_record`, `login_attempts`, `admin_id_counters` কিছুই ব্যবহার করতে পারে না (permission denied)।
  - **`admin_list`:** ID দেখায়, ID দিয়ে খোঁজে।
- **`sa-readonly.test.mjs`:** নতুন function `authenticated`-কে দেওয়া হয় না, তাই allowlist বদলাবে না। Test-এ শুধু একটা যাচাই যোগ হবে যে এগুলো `authenticated`-এর জন্য বন্ধ। কিছু বদলালে আলাদা করে PR-এ লিখব।
- **Concurrency** (local Postgres 16): একই প্রতিষ্ঠানে ২০টা admin একসঙ্গে link হলে ২০টা আলাদা, ফাঁকা-ছাড়া ID। ৫০টা একসঙ্গে ব্যর্থ login হলে counter ঠিক থাকে।
- **Real Auth (local Supabase, M-4-এর মতো script)**
  - ID দিয়ে login হয়;
  - ভুল ID আর ভুল password-এ একই বার্তা;
  - ৫ বার ভুলের পরে blocked বার্তা;
  - deactivated (banned) admin ঢুকতে পারে না;
  - email দিয়ে login (Q3 on) চলে, `off` হলে চলে না;
  - synthetic email GoTrue নেয়;
  - email ছাড়া admin-এর জন্য reset link কাজ করে।
- **Unit:** ID normalize (`trim`, uppercase), ID/email চেনা, Zod বার্তা।

## 6. Load target
| Query | Budget |
|---|---|
| `login_prepare` (unique index lookup + ২টা indexed count) | 5 ms |
| `login_record` | 5 ms |
| `admin_list`, ID দিয়ে খোঁজা, page 1 | 50 ms |
| `login_prepare`, `login_attempts`-এ ১,০০,০০০ row থাকলে | 10 ms |

- **Query সংখ্যা:** Login action ২টা DB call (`login_prepare`, `login_record`) + Auth + profile। এটা পাতা নয়, তবু ≤ ৬।
- **Admin management:** query বাড়বে না (`admin_list` একই call)।
- **First Load JS:** `/login` প্রায় একই থাকবে, ≤ 170 kB।

## 7. ধাপ (অনুমোদনের পরে)
1. **6g-1:** migration 037, PGlite test, concurrency, sa-readonly যাচাই, bundle।
2. **6g-2:**
   - login action ও form, rate limit, invite (email ঐচ্ছিক, ID দেখানো);
   - ID দেখানো: admins, Settings, user menu;
   - scripts, bn/en, dev preview।
3. **6g-3:**
   - local Supabase real-Auth test, perf;
   - screenshot (bn/en × light/dark × 1440/390);
   - docs (STAGING, go-live checklist: `LOGIN_HASH_SALT` env);
   - সব check, তারপর PR (merge নয়)।

## 8. বাস্তবায়নের নোট (অনুমোদিত plan থেকে যা আলাদা বা নতুন)
- **ID কোথায় দেওয়া হয়:** link function-এর ভেতরে নয়, trigger দিয়ে: Super Admin-এর জন্য `profiles` insert-এ, আর Institution Admin-এর জন্য `institution_admins` insert-এ। ফলে seed script-এর সরাসরি insert-ও ID পায়। Link function-গুলো বদলাতে হয়নি।
- **Synthetic email:** `<id>@…` নয়, একটা random `u-<16 hex>@admin.cms.invalid`। কারণ Auth user তৈরি হয় ID বরাদ্দের **আগে**। Random ঠিকানা থাকলে পরে email বদলানোর আলাদা ধাপ লাগে না, ব্যর্থ হওয়ার জায়গাও থাকে না। Local Supabase-এ যাচাই করা হয়েছে যে GoTrue এটা নেয়, invite আর recovery link দুটোই তৈরি হয়।
- **প্রতিষ্ঠানে ৯৯ জনের বেশি admin হলে** `admin_id_full` error আসে, কিছুই লেখা হয় না। Test-এ এটা দেখানো আছে।
- **আগে থেকে থাকা bug, এখানে ঠিক করা হয়েছে:** Admin management থেকে Institution Admin invite করলে সবসময় "Invalid input" আসত। কারণ form-এর hidden `confirmSuper` ঘর `""` পাঠাত, আর schema শুধু `"1"` বা কিছুই-না মানত। আসল sign-in test এটা ধরেছে। Unit test যোগ হয়েছে।
- **Supabase-এর নিজের rate limit (plan §0-এর ঝুঁকি, docs দিয়ে নিশ্চিত):** `/auth/v1/token` IP অনুযায়ী সীমিত, ঘণ্টায় 1800, burst 30। Token refresh-ও একই bucket ব্যবহার করে। আমাদের সব sign-in Vercel server থেকে যায়।
  - আমাদের throttle প্রতি IP-তে ১৫ মিনিটে ২০টা ব্যর্থ চেষ্টার পরে Supabase-এ যাওয়াই বন্ধ করে দেয়। তবু অনেক IP থেকে আক্রমণ হলে Vercel-এর IP-র bucket খালি হতে পারে।
  - পুরো সমাধান হলো Supabase-এর "IP address forwarding" (`Sb-Forwarded-For` header, `sb_secret_…` key লাগে, Dashboard-এ চালু করতে হয়)। এটা settings-এর সিদ্ধান্ত, তাই এই PR-এ করা হয়নি; ডেভেলপারের সিদ্ধান্তের জন্য রাখা আছে।
- **ID দিয়ে এক account আটকে রাখা যায়:** কেউ জেনে-বুঝে ১৫ মিনিটে ৫ বার ভুল password দিলে সেই admin ১৫ মিনিট ঢুকতে পারবেন না। Per-ID limit-এর স্বাভাবিক দাম এটা। Password কখনো ফাঁস হয় না।
