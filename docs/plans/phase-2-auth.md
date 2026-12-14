# Phase 2 — Auth: PLAN (অনুমোদনের অপেক্ষায়)

> Status: **শুধু plan।** অনুমোদনের আগে কোনো কোড, migration বা Supabase setting বদলানো হবে না।
> Branch: `claude/phase-2-auth` (base: `main` @ `dd872b1`).

## 0. এখনকার অবস্থা (audit)

| বিষয় | এখন কী আছে | সমস্যা |
|---|---|---|
| Login | `signInWithPassword`, role অনুযায়ী redirect | ঠিক আছে |
| Admin invite | `inviteUserByEmail(email, { data })`, তারপর `link_institution_admin` | **`redirectTo` দেওয়া নেই, invite link ধরার মতো কোনো page-ও নেই।** তাই invite পাওয়া admin এখন password set করতে পারেন না। |
| Forgot / reset password | নেই | — |
| Change password | নেই (design-এ আছে: SA-Settings, IA-Settings) | — |
| Super Admin প্রথম login | seed script temporary password print করে | পরে password বদলাতে বাধ্য করা হয় না |
| Email পাঠানো | Supabase-এর built-in SMTP | শুধু org team member-দের কাছে যায়; আসল admin-রা invite পাবেন না (§৭ দেখুন) |

## 1. মূল নকশা: `token_hash` + server-side verify (PKCE-এর ঝামেলা ছাড়া)

`inviteUserByEmail` আর `resetPasswordForEmail` server থেকে ডাকা হয়। তাই default implicit link (`#access_token=…`) server দেখতে পায় না। Supabase-এর SSR নির্দেশনা অনুযায়ী এভাবে করব:

1. **Email template** (Dashboard → Auth → Email Templates)। Link হবে
   `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite`। Reset-এর জন্য `type=recovery`। টেমপ্লেট বাংলা আর English দুই ভাষায় থাকবে; HTML `docs/auth-email-templates.md`-এ দেব।
2. `redirectTo` সবসময় হবে `${NEXT_PUBLIC_SITE_URL}/auth/confirm`। এটা নতুন env var।
3. **`/auth/confirm`** page:
   - GET-এ **verify করবে না।** শুধু একটা "চালিয়ে যান / Continue" বোতাম দেখাবে।
   - বোতাম চাপলে (POST, server action) `verifyOtp({ token_hash, type })` চলবে।
   - কারণ: Outlook বা অফিসের mail scanner email-এর link আগেই GET করে ফেলে। এক-বারের link তাতে নষ্ট হয়ে যায়, ইউজার পান "expired"। Supabase docs ঠিক এটাই সুপারিশ করে।
4. Verify হলে কোথায় যাবে তা ঠিক হয় **`type` থেকে**, URL-এর কোনো `next` param থেকে নয়। তাই open redirect-এর কোনো সুযোগ নেই।
   - `invite` → `/set-password`
   - `recovery` → `/reset-password`
5. Fallback: `RedirectTo` allowlist-এ না থাকলে Supabase Site URL-এ পাঠায় (`/?token_hash=…`)। Middleware তখন সেই query `/auth/confirm`-এ forward করবে।

## 2. Pages / routes

| Route | কে দেখবে | কাজ |
|---|---|---|
| `/login` (বদল) | সবাই | "পাসওয়ার্ড ভুলে গেছেন?" link যোগ হবে |
| `/auth/confirm` | public | উপরের §১ |
| `/auth/link-error?reason=expired\|used\|invalid` | public | পরিষ্কার বাংলা বার্তা আর পরের ধাপ। Recovery হলে → `/forgot-password`। Invite হলে → "Super Admin-কে নতুন invite পাঠাতে বলুন"। |
| `/forgot-password` | public | Email দিলে `resetPasswordForEmail`। **Account থাকুক বা না থাকুক, একই বার্তা দেখাবে** (account enumeration বন্ধ)। 429 এলে বলবে "একটু পরে চেষ্টা করুন"। |
| `/set-password` | invite session | নতুন password আর confirm। তারপর `updateUser({ password })`, `mark_password_set('set')` আর home-এ redirect। |
| `/reset-password` | recovery session | একই form। তারপর `signOut({ scope: 'others' })` (অন্য device-গুলো বের হয়ে যাবে), `mark_password_set('reset')` আর home। |
| Settings → Security → "পাসওয়ার্ড বদলান" (SA আর IA দুজনেরই) | logged in | বর্তমান password, নতুন password আর confirm। বর্তমান password যাচাই হবে `signInWithPassword` দিয়ে। তারপর `updateUser`, `mark_password_set('changed')` আর "অন্য device থেকে sign out" (ঐচ্ছিক checkbox)। "শেষ বদল: N দিন আগে" দেখাবে, design অনুযায়ী। |

**জোর করে password set করানো:**
- `profiles.password_set_at` null হলে `requireRole()` সোজা `/set-password`-এ পাঠাবে, app-এর অন্য কিছু খুলবে না।
- এটা invite-এ আসা admin-দের ক্ষেত্রে খাটবে।
- **Seed করা Super Admin-এর ক্ষেত্রেও খাটবে।** তাই temporary password বদলাতেই হবে।

**Password নিয়ম:**
- কমপক্ষে ৮ অক্ষর, Zod দিয়ে যাচাই।
- Supabase Dashboard-এও minimum ৮ সেট করা হবে, যাতে server-ও একই নিয়ম মানে।
- Leaked-password check Supabase-এর Pro plan-এ পাওয়া যায়। তাই এটা ঐচ্ছিক।

## 3. Invite flow (Super Admin)

1. প্রতিষ্ঠানের page থেকে Invite দেওয়া হবে: নাম আর email।
2. Server action:
   - `requireRole('super_admin')` (আগের মতোই)
   - `inviteUserByEmail(email, { redirectTo, data })`
   - `link_institution_admin`। এটা ব্যর্থ হলে আগের মতোই user মুছে ফেলা হবে।
3. প্রতিষ্ঠানের page-এ admin তালিকায় status দেখাবে:
   - "Invite pending" (`password_set_at` null)
   - "Active"
   - "Inactive"
4. **Invite আবার পাঠান**: শুধু pending admin-এর জন্য।
5. **Invite link কপি করুন** (§৭-এর Option A বেছে নিলে):
   - `auth.admin.generateLink({ type: 'invite' | 'magiclink' })` থেকে `hashed_token` নিয়ে আমাদের নিজের `/auth/confirm?token_hash=…&type=invite` link বানানো হবে।
   - এতে কোনো email যায় না, email limit-ও লাগে না। Super Admin link-টা WhatsApp-এ পাঠাবেন।
   - Link-টা একটা চাবির মতো: যার হাতে থাকবে সে ঢুকতে পারবে। তাই শুধু Super Admin দেখতে পাবেন, আর মেয়াদ থাকবে OTP expiry পর্যন্ত।
6. সব ঘটনা audit log-এ যাবে: `invite_admin`, `invite_resent`, `invite_link_copied`।

## 4. DB: migration `012_auth_password_state.sql`

- `profiles.password_set_at timestamptz`।
  - Backfill: যাঁরা আগে login করেছেন (`auth.users.last_sign_in_at` আছে), তাঁদের জন্য `now()`। ফলে আপনার বর্তমান Super Admin আটকাবেন না।
- `mark_password_set(p_kind text)`: SECURITY DEFINER।
  - শুধু `auth.uid()`-এর নিজের row বদলায়।
  - `p_kind` হতে পারে শুধু `set`, `reset` বা `changed`।
  - Audit log লেখে।
  - Client-কে `profiles`-এ সরাসরি UPDATE grant **দেওয়া হবে না**, আগের মতোই।
- `log_invite_event(p_user, p_action)`: SECURITY DEFINER, শুধু Super Admin ডাকতে পারবেন।
- PGlite test:
  - backfill
  - নিজেরটা ছাড়া অন্য কারো row বদলানো যায় না
  - অজানা `p_kind` প্রত্যাখ্যাত হয়
  - anon ডাকতে পারে না
  - audit row তৈরি হয়
- `docs/ALL-MIGRATIONS.sql` আবার তৈরি করা হবে।

## 5. Redirect URLs আর env

| জায়গা | মান |
|---|---|
| Supabase → Auth → URL Configuration → **Site URL** | `https://dmc-rust.vercel.app` |
| **Redirect URLs** (allowlist) | `http://localhost:3000/**`<br>`https://dmc-rust.vercel.app/**` |
| `.env.local` | `NEXT_PUBLIC_SITE_URL=http://localhost:3000` |
| Vercel → Production env | `NEXT_PUBLIC_SITE_URL=https://dmc-rust.vercel.app` |

- Vercel preview deploy-এর URL এই allowlist-এ নেই। Preview-এ invite বা reset পরীক্ষা করতে হলে `https://*-<team>.vercel.app/**` যোগ করতে হবে। এটা ঐচ্ছিক; আপনি ঠিক করবেন।
- Email OTP expiry (Auth → Providers → Email) default 3600 সেকেন্ড, অর্থাৎ ১ ঘণ্টা। Supabase-ও এটাই সুপারিশ করে।
- Invite আর reset দুটোর expiry **একই setting** থেকে আসে। তাই "আবার পাঠান" বোতাম রাখছি।

## 6. Error handling

| ঘটনা | ইউজার কী দেখবেন |
|---|---|
| Link-এর মেয়াদ শেষ (`otp_expired`) | "Link-এর মেয়াদ শেষ।" সাথে নতুন link পাওয়ার পথ। |
| Link আগেই ব্যবহার হয়েছে বা ভুল | "Link আর কাজ করছে না।" সাথে একই পথ। |
| `token_hash` বা `type` নেই, অথবা অজানা `type` | invalid |
| Verify হয়েছে কিন্তু profile inactive, বা প্রতিষ্ঠান inactive | Sign out করে বার্তা দেখাবে (এখনকার `/auth/signout?reason=` ব্যবস্থা) |
| Session ছাড়া `/set-password` বা `/reset-password` খোলা | `/login`-এ পাঠাবে |
| Rate limit (429) | "অনেকবার চেষ্টা হয়েছে, কয়েক মিনিট পর আবার করুন" |
| SMTP ব্যর্থ বা `email_address_not_authorized` | Super Admin-কে স্পষ্ট বার্তা: "Email যায়নি: SMTP সেট করা নেই।" সাথে "Link কপি করুন" বোতাম। চুপচাপ কোনো workaround করা হবে না। |

## 7. Email পাঠানো: সীমা আর বিকল্প (**আপনার সিদ্ধান্ত লাগবে**)

**Supabase built-in SMTP:** (docs যাচাই করা হয়েছে, Dec 2026)
- **শুধু আপনার Supabase organization-এর team member-দের email-এ পাঠায়।** অন্য ঠিকানায় পাঠালে `email_address_not_authorized` আসে।
- তাই **আসল institution admin-রা invite বা reset email পাবেন না।**
- সীমা পুরো project মিলিয়ে ঘণ্টায় মাত্র কয়েকটা email (এখন ২টা; Supabase না জানিয়ে বদলাতে পারে)। চলতি মান Dashboard → Auth → Rate Limits-এ দেখা যায়।
- Supabase নিজেই বলে এটা production-এর জন্য নয়।

**নিজের SMTP দিলে:** default সীমা ঘণ্টায় ৩০টা, Dashboard থেকে বাড়ানো যায়। আমাদের পরিমাণ খুবই কম (কয়েক ডজন admin)।

| Option | খরচ | Setup-এর কষ্ট | ভালো দিক | খারাপ দিক |
|---|---|---|---|---|
| **A. Email ছাড়াই "Link কপি" + WhatsApp** | ৳০ | নেই (কোডেই থাকবে) | আজই কাজ করে; spam folder-এর ঝামেলা নেই | Admin নিজে "forgot password" করতে পারবেন না, Super Admin-কে নতুন link দিতে হবে। Super Admin নিজের password ভুলে গেলে লাগবে local script `scripts/recovery-link.mjs` (service role key, শুধু আপনার PC-তে)। |
| **B. Gmail SMTP + App Password** | ৳০ | কম (~১০ মিনিট; Gmail-এ 2FA চালু থাকতে হবে) | Domain লাগে না | Sender একটা ব্যক্তিগত Gmail; দিনে কয়েকশো email-এর সীমা; কখনো spam-এ যেতে পারে; account-টা আপনার ব্যক্তিগত অ্যাকাউন্টের সাথে বাঁধা |
| **C. Resend (নিজের domain সহ)** | Free tier প্রায় ৩,০০০/মাস (১০০/দিন), domain প্রায় $১০–১৫/বছর | মাঝারি (domain কেনা, DNS-এ SPF/DKIM) | Supabase-এর সাথে সরাসরি integration; email যায় `no-reply@আপনার-domain` থেকে, তাই পেশাদার দেখায় আর inbox-এ পৌঁছানোর সম্ভাবনা ভালো | Domain লাগবেই। Domain verify না করলে শুধু নিজের ঠিকানায় পাঠানো যায়। |
| **D. Brevo** | Free প্রায় ৩০০/দিন | মাঝারি | Domain ছাড়াও একজন verified sender দিয়ে শুরু করা যায় | Domain ছাড়া spam-এ যাওয়ার ঝুঁকি |
| **E. Amazon SES** | প্রায় $০.১০ প্রতি ১,০০০টা | বেশি (AWS account, domain, sandbox থেকে বের হওয়ার আবেদন) | সবচেয়ে সস্তা, বড় হলেও চলবে | আমাদের ছোট পরিমাণের জন্য অনেক বেশি ঝামেলা |

দাম আর free tier আমার জানা তথ্য থেকে লেখা। Signup-এর আগে provider-এর site-এ একবার মিলিয়ে নিন।

**আমার সুপারিশ:**
- **A সবসময় রাখব।** এটা fallback, SMTP নষ্ট হলেও কাজ চলবে।
- পাশাপাশি **C (Resend + সস্তা domain)**, যখন domain নেবেন।
- এখনই self-service "forgot password" লাগলে C-এর আগে অস্থায়ীভাবে **B** চালানো যায়।

Phase 2-এর কোড সব option-এই চলবে; বদলায় শুধু Supabase-এর SMTP setting।

## 8. যা Phase 2-এ **নেই** (আলাদা সিদ্ধান্ত)

- **Two-step verification (TOTP MFA):** design অনুযায়ী Super Admin-এর জন্য "payment approve বা reject করার আগে বাধ্যতামূলক"। প্রস্তাব: Phase 2b হিসেবে আলাদা PR।
- "Active sessions" তালিকা: Supabase client API-তে device তালিকা পাওয়া যায় না। তাই শুধু "Sign out others" বোতাম থাকবে।
- Admin deactivate বা মুছে ফেলা (Admin Management): পরের phase-এ।

## 9. Test আর যাচাই

- `tsc`, `lint`, `test:db` (নতুন `auth-password.test.mjs`), `test:unit` (link-type → destination mapping, error-code mapping, password schema), `next build`।
- Playwright (dev, real DB ছাড়া):
  - প্রতিটি page render হয়
  - validation কাজ করে
  - `/auth/confirm` GET-এ কোনো verify call হয় না
  - 390px আর dark mode-এ screenshot
- **Live পরীক্ষা আমি করব না।** এতে আপনার DB-তে user তৈরি হয়। PR-এ আপনার জন্য ধাপে ধাপে manual checklist থাকবে: invite → set password → logout → forgot → reset → change।

## 10. ধাপ (প্রতিটির পরে commit)

1. Migration 012 আর তার test।
2. `/auth/confirm`, `/auth/link-error`, middleware public paths আর token forward।
3. `/set-password`, `/reset-password`, `requireRole`-এ জোর করে password set করানো।
4. `/forgot-password` আর login-এ link।
5. Settings → Security → change password (SA আর IA)।
6. Invite-এ `redirectTo`, pending status, resend আর (A বেছে নিলে) copy link।
7. Docs: `DEPLOY.md`-এ URL config, email template, SMTP ধাপ আর pg_cron; `.env.example`-এ `NEXT_PUBLIC_SITE_URL`।
8. Screenshot, সব check, তারপর PR into `main`।

## আপনার কাছে যে সিদ্ধান্তগুলো চাই

1. **SMTP:** A, B, C, D বা E, অথবা মিলিয়ে কোনোটা। (সুপারিশ: A আর পরে C)
2. **OTP expiry:** ১ ঘণ্টা (সুপারিশ) নাকি বেশি, যেমন ২৪ ঘণ্টা?
3. **MFA:** Phase 2b আলাদা PR-এ (সুপারিশ), নাকি এই phase-এই?
4. **Preview deploy URL** allowlist-এ যোগ হবে কি?
