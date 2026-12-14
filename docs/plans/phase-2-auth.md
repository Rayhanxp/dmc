# Phase 2 — Auth: PLAN v2 (অনুমোদনের অপেক্ষায়)

> Status: **শুধু plan।** আপনার OK-এর আগে কোনো কোড, migration বা Supabase setting বদলানো হবে না।
> Branch: `claude/phase-2-auth` (base: `main` @ `2f58a8a`, i18n PR #6 merge-এর পরে)।
> v1 থেকে যা বদলেছে: আপনার সিদ্ধান্ত (email Option A, 24 ঘণ্টা মেয়াদ, MFA আলাদা Phase 2b, preview URL নয়, migration 013) আর দ্বিভাষিক নিয়ম (hard rule 11)।

## আপনার সিদ্ধান্ত (লক করা)

| বিষয় | সিদ্ধান্ত |
|---|---|
| Email | **Option A:** Super Admin app-এর ভেতরে invite/reset link তৈরি করেন। Link **একবারই** দেখানো হয়, সাথে "কপি" বোতাম; "নতুন link তৈরি করুন" আগেরটা বাতিল করে। Link একবারই ব্যবহার করা যায়। এখন কোনো SMTP নেই। পরে SMTP চালু করা যাবে **শুধু config দিয়ে**, কোড বদলাতে হবে না (§৭)। |
| মেয়াদ | ২৪ ঘণ্টা: Dashboard → Authentication → Sign In / Providers → Email → **Email OTP Expiration = 86400** (সর্বোচ্চ)। Invite আর reset দুটোই এই এক setting থেকে। |
| MFA | আলাদা **Phase 2b** PR। |
| URL | Site URL `https://dmc-rust.vercel.app`; Redirect URLs `http://localhost:3000/**` আর `https://dmc-rust.vercel.app/**`। **Preview URL যোগ হবে না।** |
| Migration | `013_auth_password_state.sql` (012 হলো `preferred_language`)। |

## 0. এখনকার অবস্থা

| বিষয় | এখন | সমস্যা |
|---|---|---|
| Login | `signInWithPassword`, role অনুযায়ী redirect; দ্বিভাষিক (PR #6) | ঠিক আছে |
| Admin invite | `inviteUserByEmail` → `link_institution_admin` | `redirectTo` নেই, link ধরার page নেই, আর built-in SMTP আসল admin-দের email পাঠায় না। **ফলে invite পাওয়া admin এখন ঢুকতেই পারেন না।** |
| Forgot / reset / change password | নেই | — |
| Super Admin প্রথম login | seed script temporary password print করে | পরে বদলাতে বাধ্য করা হয় না |
| ভাষা | `actions/institutions.ts`, `validators/institution.ts`, institutions page legacy (শুধু বাংলা) | এই phase-এ যেটুকু ছুঁবো, সেটুকু `t()`-তে আনব (§৮) |

## 1. মূল নকশা: `token_hash` + server-side verify

1. Link তৈরি হয় server-এ, `auth.admin.generateLink()` দিয়ে (service role, **শুধু server action-এ**, hard rule 1)। ফেরত আসা `properties.hashed_token` দিয়ে আমরা নিজের link বানাই:
   `${NEXT_PUBLIC_SITE_URL}/auth/confirm?token_hash=…&type=invite|recovery`
   Supabase-এর নিজের `action_link` ব্যবহার করব না, তাই Redirect URL allowlist-এর উপর নির্ভরতাও নেই।
2. **`/auth/confirm`:**
   - GET-এ **verify করে না।** শুধু "চালিয়ে যান / Continue" বোতাম দেখায়। কারণ WhatsApp/Outlook-এর link preview আর mail scanner link আগেই GET করে ফেলে; তাতে এক-বারের link নষ্ট হয়।
   - বোতাম চাপলে (POST, server action) `verifyOtp({ token_hash, type })`।
3. কোথায় যাবে তা ঠিক হয় **`type` থেকে**, URL-এর কোনো `next` param থেকে নয় (open redirect নেই):
   `invite` → `/set-password` · `recovery` → `/reset-password`।
4. Link-টা চাবির মতো: যার হাতে থাকবে সে ঢুকতে পারবে। তাই
   - **DB-তে বা log-এ link সংরক্ষণ হয় না।** শুধু একবার Super Admin-এর screen-এ দেখানো হয়।
   - Audit log-এ শুধু ঘটনা যায় ("link তৈরি হয়েছে", কার জন্য, কে), link নয়।

## 2. Pages / routes (সব দ্বিভাষিক, `t()` দিয়ে)

| Route | কে | কাজ |
|---|---|---|
| `/auth/confirm` | public | §১ |
| `/auth/link-error?reason=expired\|used\|invalid` | public | পরিষ্কার বার্তা আর পরের ধাপ: "Super Admin-এর কাছে নতুন link চান"। |
| `/set-password` | invite session | নতুন password + confirm → `updateUser({ password })` → `mark_password_set('set')` → home। |
| `/reset-password` | recovery session | একই form → `signOut({ scope: 'others' })` → `mark_password_set('reset')` → home। |
| `/forgot-password` | public | **SMTP বন্ধ থাকলে** (এখন): email form নয়, বার্তা দেখাবে — "আপনার প্রতিষ্ঠানের Super Admin-এর কাছে reset link চান।" **SMTP চালু হলে** (config): email form → `resetPasswordForEmail`; account থাকুক বা না থাকুক একই বার্তা (enumeration বন্ধ); 429 → "একটু পরে চেষ্টা করুন"। |
| `/login` (বদল) | সবাই | "পাসওয়ার্ড ভুলে গেছেন?" link |
| Settings → Security → "পাসওয়ার্ড বদলান" (SA আর IA) | logged in | বর্তমান password যাচাই (`signInWithPassword`) → `updateUser` → `mark_password_set('changed')`; "অন্য device থেকে sign out" checkbox; "শেষ বদল: …" (design অনুযায়ী)। |

**জোর করে password set:** `profiles.password_set_at` null হলে `requireRole()` সোজা `/set-password`-এ পাঠায়; app-এর আর কিছু খোলে না। Invite-এ আসা admin আর seed করা Super Admin — দুজনের ক্ষেত্রেই।

**Password নিয়ম:** কমপক্ষে ৮ অক্ষর (Zod key `validation.passwordMin`); Dashboard-এও minimum 8। Confirm না মিললে `validation.passwordMismatch`।

## 3. Super Admin-এর link তৈরি (Option A)

প্রতিষ্ঠানের page-এ admin তালিকা, প্রতিটি admin-এর status: **Invite pending** (`password_set_at` null) / **Active** / **Inactive**।

| কাজ | কখন | ভেতরে |
|---|---|---|
| **Admin যোগ করুন** (নাম, email) | নতুন admin | `generateLink({ type: 'invite', email, options: { data } })` → user তৈরি হয় → `link_institution_admin` (ব্যর্থ হলে আগের মতো user মুছে ফেলা) → link modal-এ দেখানো |
| **নতুন invite link** | pending admin | আবার `generateLink({ type: 'invite' })` → নতুন token আগেরটার জায়গা নেয় |
| **Reset link তৈরি করুন** | active admin (password ভুলে গেলে) | `generateLink({ type: 'recovery' })` → নতুন token আগের recovery token-এর জায়গা নেয় |

**Link modal:** link একবার দেখায়, "কপি" বোতাম (কপি হলে toast), মেয়াদ ("২৪ ঘণ্টা, একবারই ব্যবহারযোগ্য"), আর সতর্কতা "যার হাতে link থাকবে সে এই account-এ ঢুকতে পারবে — শুধু admin-কে সরাসরি পাঠান।" Modal বন্ধ করলে link আর দেখা যায় না; দরকারে "নতুন link" — তাতে আগেরটা বাতিল।

**"নতুন link আগেরটা বাতিল করে" — কেন, আর কী যাচাই করতে হবে:** Supabase প্রতি user-এর প্রতি ধরনের (invite/recovery) একটাই token রাখে; নতুন link তৈরি করলে পুরনো token মুছে যায়। এটা Supabase-এর ভেতরের আচরণ, তাই আমি শুধু docs-এর উপর ভরসা করব না: PR-এর manual checklist-এ থাকবে "পুরনো link খুললে 'used/invalid' আসে কিনা"। না মিললে আমি রিপোর্ট করব, workaround দিয়ে ঢাকব না (rule 7)।

**Super Admin নিজের password ভুলে গেলে:** app-এ কাউকে বলার নেই, তাই local script `scripts/recovery-link.mjs <email>` — আপনার PC-তে `.env.local`-এর service role key দিয়ে চলে, একই `/auth/confirm` recovery link print করে। কোনো data লেখে না (শুধু recovery token বদলায়); তবু চালানোর আগে email নিশ্চিত করতে বলবে।

**Audit** (`audit.actions.*` দুই ভাষায়): `invite_admin` (আছে), `invite_link_created`, `reset_link_created`, `password_set`, `password_reset`, `password_changed`।

## 4. DB: migration `013_auth_password_state.sql`

- `profiles.password_set_at timestamptz`। Backfill: যাঁরা আগে login করেছেন (`auth.users.last_sign_in_at` আছে) তাঁদের `now()` — ফলে আপনার বর্তমান Super Admin আটকাবেন না।
- `mark_password_set(p_kind text)`: SECURITY DEFINER; শুধু `auth.uid()`-এর নিজের row; `p_kind` ∈ `set` / `reset` / `changed`; audit লেখে। Client-কে `profiles`-এ সরাসরি UPDATE grant দেওয়া হবে না।
- `log_auth_link(p_user uuid, p_kind text)`: SECURITY DEFINER, শুধু Super Admin; `p_kind` ∈ `invite` / `recovery`; শুধু ঘটনা লেখে, link নয়।
- PGlite test (`supabase/tests/auth-password.test.mjs`): backfill; অন্যের row বদলানো যায় না; অজানা `p_kind` প্রত্যাখ্যাত; anon ডাকতে পারে না; IA `log_auth_link` ডাকতে পারে না; audit row তৈরি হয়।
- `docs/ALL-MIGRATIONS.sql` regenerate।

## 5. URL আর env

| জায়গা | মান |
|---|---|
| Supabase → Auth → URL Configuration → Site URL | `https://dmc-rust.vercel.app` |
| Redirect URLs | `http://localhost:3000/**`, `https://dmc-rust.vercel.app/**` |
| Email OTP Expiration | `86400` |
| `.env.local` | `NEXT_PUBLIC_SITE_URL=http://localhost:3000` |
| Vercel → Production env | `NEXT_PUBLIC_SITE_URL=https://dmc-rust.vercel.app` |
| `AUTH_EMAIL_MODE` (server-only) | `link` (default, এখন) অথবা `smtp` (পরে) |

`NEXT_PUBLIC_SITE_URL` যাচাই: http/https হতে হবে, শেষের `/` বাদ; ভুল হলে link তৈরি না করে Super Admin-কে স্পষ্ট বার্তা।
Preview deploy-এ link কাজ করবে না (allowlist-এ নেই) — আপনার সিদ্ধান্ত অনুযায়ী; Preview-তে auth flow পরীক্ষা হবে না।

## 6. Error handling (সব বার্তা `t()` থেকে)

| ঘটনা | ইউজার কী দেখেন |
|---|---|
| মেয়াদ শেষ (`otp_expired`) | "Link-এর মেয়াদ শেষ। Super Admin-এর কাছে নতুন link চান।" |
| আগেই ব্যবহার হয়েছে / ভুল / নতুন link তৈরি হয়ে গেছে | "Link আর কাজ করছে না।" + একই পথ |
| `token_hash`/`type` নেই বা অজানা `type` | invalid |
| Verify হলো কিন্তু profile বা প্রতিষ্ঠান inactive | sign out + বার্তা (`/auth/signout?reason=`) |
| Session ছাড়া `/set-password` বা `/reset-password` | `/login` |
| Rate limit (429) | "অনেকবার চেষ্টা হয়েছে, কয়েক মিনিট পর আবার করুন" |
| `generateLink` ব্যর্থ / site URL ভুল | Super Admin-কে আসল কারণসহ বার্তা; চুপচাপ কিছু নয় |
| `smtp` mode-এ email ব্যর্থ | "Email যায়নি" + "Link তৈরি করুন" বিকল্প |

## 7. পরে SMTP চালু করা — শুধু config

1. Supabase → Auth → SMTP Settings-এ provider বসান (তখন B: Gmail, বা C: Resend + domain)।
2. Email template বসান: `npm run email:templates` `src/i18n/messages/{bn,en}.json`-এর `email.*` থেকে **এক email-এ দুই ভাষার** HTML বানায় (`docs/auth-email-templates/invite.html`, `recovery.html`), link হবে `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite|recovery`। Supabase template প্রতি-user ভাষা বোঝে না, তাই দুই ভাষা একসাথে।
3. Vercel env-এ `AUTH_EMAIL_MODE=smtp`।

তখন: "Admin যোগ করুন" email-ও পাঠাবে (link modal-ও থাকবে fallback হিসেবে), আর `/forgot-password` email form দেখাবে। কোড একই।

## 8. দ্বিভাষিক (hard rule 11)

- নতুন সব page, form, modal, toast, error, audit label → `t()`; নতুন namespace `auth.*` (বাড়বে), `password.*`, `links.*`, `settings.security.*`; Zod schema-তে key।
- Server action → `ActionResult` (`Msg`), raw string compile হবে না।
- এই phase-এ যে legacy ফাইল ছুঁবো সেটা পুরো migrate করে allowlist থেকে সরাব: `actions/institutions.ts`, `validators/institution.ts`, `(super-admin)/institutions/[id]/page.tsx` (admin তালিকা এখানে)। বাকি institutions পাতা Phase 4-এ।
- Email template text আগেই catalog-এ আছে (`email.invite.*`, `email.reset.*`, PR #6); generator এই phase-এ।
- Screenshot: bn/en × light/dark × 1440/390।

## 9. যা এই phase-এ নেই

- **TOTP MFA** → Phase 2b (আলাদা PR): Super Admin-এর জন্য payment approve/reject-এর আগে বাধ্যতামূলক।
- "Active sessions" তালিকা: Supabase client API-তে নেই; শুধু "অন্য device থেকে sign out"।
- Admin deactivate/মুছে ফেলা: Admin Management phase-এ।
- SMTP চালু করা: আপনার সময়মতো, §৭।

## 10. Test আর যাচাই

- `tsc`, `lint`, `test:db` (+`auth-password`), `test:unit` (type → destination, error code → message key, password schema, site URL validator, email template generator output-এ দুই ভাষা + placeholder), `i18n:check`, `next build`।
- Playwright (dev, DB ছাড়া): প্রতিটি page দুই ভাষায় render; validation; `/auth/confirm` GET-এ verify call হয় না; link modal-এ কপি; 390px + dark।
- **Live পরীক্ষা আমি করব না** (DB-তে user তৈরি হয়)। PR-এ আপনার জন্য manual checklist:
  1. Admin যোগ → link কপি → incognito-তে খুলে Continue → password set → dashboard
  2. Logout → login
  3. Super Admin "Reset link" → **পুরনো link আর কাজ করে না** + নতুনটা দিয়ে reset
  4. "নতুন invite link" দিয়ে একই যাচাই
  5. Settings থেকে password বদল
  6. ২৪ ঘণ্টা পার হওয়া link → "মেয়াদ শেষ" (ঐচ্ছিক, সময় লাগে)

## 11. ধাপ (প্রতিটির পরে commit)

1. Migration 013 + test + bundle
2. `/auth/confirm`, `/auth/link-error`, middleware public paths
3. `/set-password`, `/reset-password`, `requireRole`-এ জোর করে password set
4. Super Admin link তৈরি (add admin, নতুন invite link, reset link, modal) + legacy institutions ফাইল migrate
5. `/forgot-password` (link/smtp mode) + login link
6. Settings → Security → change password (SA, IA)
7. `scripts/recovery-link.mjs`, `npm run email:templates`
8. Docs: `DEPLOY.md` (URL config, 86400, env, SMTP ধাপ, pg_cron), `.env.example`
9. Screenshot, সব check, PR into `main` (চালানোর SQL: `013_auth_password_state.sql`)

## আপনার OK চাই

এই plan অনুযায়ী Phase 2 শুরু করব কি? খেয়াল করবেন: **Settings → Security** এখন nav-এ "শীঘ্রই"; এই phase-এ শুধু Security অংশ চালু হবে, বাকি Settings Phase 6-এ।
