# i18n foundation — PLAN (অনুমোদনের অপেক্ষায়)

> Status: **শুধু plan।** অনুমোদনের আগে কোনো কোড বা migration লেখা হবে না।
> Branch: `feature/i18n-foundation` (base: `main` @ `69d727f`)। আলাদা ছোট PR হবে, Phase 2-এর আগে।

## 1. Library: **next-intl 4.x, locale routing ছাড়া** (আপনার অনুমান ঠিক)

| Option | ভালো দিক | খারাপ দিক |
|---|---|---|
| **next-intl, routing ছাড়া** ✅ | Server Component, Server Action আর Route Handler-এ সরাসরি কাজ করে (`getTranslations`)। "without i18n routing" setup-এ locale আসে আমাদের নিজের function থেকে (cookie বা profile), তাই URL prefix লাগে না। ICU format আছে (plural, select)। `AppConfig` দিয়ে typed key পাওয়া যায়: ভুল key দিলে `tsc` fail করে। Next 15 আর React 19 peer হিসেবে support করে। | Client component-এ message পাঠাতে হয় `NextIntlClientProvider` দিয়ে। `next.config`-এ একটা plugin যোগ করতে হয়। |
| নিজের বানানো dictionary আর `t()` | কোনো dependency নেই | Typing, ICU/plural, provider, rich text সব নিজেদের বানাতে হবে। ভুলের ঝুঁকি বেশি। |
| i18next / react-i18next | বড় ecosystem | মূলত client-এর জন্য বানানো। RSC-তে প্রতি request-এ আলাদা glue কোড লাগে। ভারী। |
| Lingui | String নিজে থেকে বের করে (extraction) | SWC plugin লাগে, যা Next-এর version-এর সাথে বাঁধা। Upgrade-এ ভাঙতে পারে। |

**Cookie পড়লে সব page dynamic হয়ে যায়।** আমাদের সব route এমনিতেই dynamic (`ƒ`), তাই কোনো ক্ষতি নেই।

## 2. Locale কোথা থেকে আসে

```
logged in?  ── হ্যাঁ ─→ profiles.preferred_language  (null হলে → cookie → 'bn')
            └─ না  ─→ cookie `kosh-lang`             (না থাকলে → 'bn')
```

- **Login-এর পরে DB-ই source of truth।** অন্য device-এ ভাষা বদলালে পরের request-এই এই device-এ তা দেখা যায়।
- **কোনো অতিরিক্ত query লাগে না।** `loadSession()` প্রতি request-এ profile আগেই পড়ে (React `cache()`)। শুধু `preferred_language` কলামটা select-এ যোগ হবে।
- **Toggle চাপলে:**
  1. Server action `setLanguage(lang)` চলে।
  2. Cookie লেখা হয় (১ বছর, `SameSite=Lax`)।
  3. Login থাকলে `set_my_language()` RPC চলে।
  4. তারপর `router.refresh()`। পুরো page reload হয় না।
- **Login action:**
  - DB-তে ভাষা null থাকলে cookie-র মান DB-তে লেখা হয়। Login page-এ যে ভাষা বেছেছিলেন, সেটাই থেকে যায়।
  - DB-তে মান থাকলে সেটা cookie-তে লেখা হয়।
- `<html lang>` locale অনুযায়ী হবে (`bn` বা `en`)।

## 3. Migration `012_preferred_language.sql`

- `profiles.preferred_language text null check (preferred_language in ('bn','en'))`। null মানে এখনো বেছে নেননি।
- `set_my_language(p_lang text)`:
  - SECURITY DEFINER।
  - শুধু `auth.uid()`-এর নিজের row বদলায়।
  - অন্য কোনো মান দিলে exception দেয়।
  - শুধু `authenticated` ডাকতে পারে।
- `profiles`-এ client-কে সরাসরি UPDATE grant **দেওয়া হবে না**, আগের মতোই।
- Audit log লেখা হবে না, কারণ এটা টাকা বা অনুমতির বিষয় নয়। দরকার মনে হলে বলবেন।
- PGlite test:
  - নিজের row বদলায়, অন্যের row বদলায় না
  - `'fr'` দিলে প্রত্যাখ্যাত হয়
  - anon ডাকতে পারে না
  - সরাসরি UPDATE বন্ধ
- `docs/ALL-MIGRATIONS.sql` আবার তৈরি করা হবে।
- Phase 2-এর `password_set_at` migration তখন হবে **013**।

## 4. File layout

```
src/i18n/
  config.ts          locales = ['bn','en'], default 'bn', cookie name
  request.ts         next-intl getRequestConfig: §2-এর নিয়মে locale + messages
  format.ts          formatDate / formatDateTime / formatMonth, institutionName()
  messages/bn.json   namespace অনুযায়ী: common, nav, shell, auth, validation,
  messages/en.json   errors, audit, ui, language, theme, balance …
  types.d.ts         AppConfig: Locale + Messages (typed keys)
src/actions/locale.ts             setLanguage()
src/components/ui/language-toggle.tsx   segmented "বাংলা | EN" (design-এর .seg)
scripts/check-i18n.mjs            key parity + hardcoded-string guard (§6)
scripts/i18n-legacy-allowlist.json
```

## 5. কোন জিনিস কীভাবে অনুবাদ হবে

| জায়গা | পদ্ধতি |
|---|---|
| **Server Component** | `const t = await getTranslations('nav')` |
| **Client Component** | `useTranslations('ui')`। Root layout-এর `NextIntlClientProvider` শুধু চলতি locale-এর messages পাঠায় (আনুমানিক ১০–২০ KB, দুই ভাষা একসাথে নয়)। |
| **Server Action-এর ফল** | Action-এর ভেতরেই `getTranslations()` ডাকা হবে, locale আসে একই §2 নিয়মে। ফলের type হবে `Msg`, এটা একটা branded `string` যা শুধু আমাদের `t()` wrapper তৈরি করে। তাই `return { error: "কাঁচা লেখা" }` লিখলে **`tsc` error দেবে**। এটা ESLint-এর চেয়েও শক্ত পাহারা। |
| **Zod** | Schema-য় লেখার বদলে **message key** থাকবে: `z.string().min(8, { error: 'validation.passwordMin' })`। Boundary-তে (action বা form) `t(issue.message)` দিয়ে অনুবাদ হবে। Schema-গুলো static থাকে আর client ও server দুই দিকেই ব্যবহার করা যায়। Zod-এর নিজের generic error-গুলো (invalid type ইত্যাদি) `z.config({ customError })` দিয়ে key-তে বদলানো হবে। |
| **Toast** | Client-এ `useTranslations`। অথবা action-এর আগে থেকে অনুবাদ করা `Msg`। |
| **Audit log label** | `audit.actions.<action>`। অজানা action হলে কাঁচা code দেখাবে (এখনকার মতো)। |
| **তারিখ** | `format.ts` দিয়ে। `bn` হলে `bn-BD-u-nu-latn` (যেমন "14 ডিসেম্বর 2026, 10:12"), `en` হলে `en-GB` ("14 Dec 2026, 10:12")। দুই ক্ষেত্রেই `timeZone: 'Asia/Dhaka'` আর **Latin সংখ্যা**। |
| **টাকা** | `formatBDT` আগের মতোই, locale-এর ওপর নির্ভর করে না: ৳, lakh grouping, Latin সংখ্যা। |
| **প্রতিষ্ঠানের নাম** | `institutionName(i, locale)`: `en` হলে `name`, `bn` হলে `name_bn ?? name`। Shell-এর query-তে `name_bn` যোগ হবে। |
| **PDF / receipt** | ~~সবসময় দুই ভাষায়~~ **বদলেছে (Phase 5 plan): label শুধু ইংরেজিতে; ব্যবহারকারীর লেখা (নাম, নোট, কারণ) যেমন লেখা হয়েছে তেমনই, বাংলাসহ।** পুরনো নিয়ম: `getTranslations({ locale: 'bn', namespace: 'pdf' })` আর `({ locale: 'en' … })` দুটো একসাথে ব্যবহার হবে। Receipt-এর কোড বদলাবে PDF PR-এ। এই PR-এ `receipt.ts` legacy allowlist-এ থাকবে। |
| **Supabase email template** | এগুলো Dashboard-এ থাকা static HTML, সেখানে `t()` চলে না। তাই **Phase 2-এ** `email.*` messages থেকে একটা script (`npm run email:templates`) দুই ভাষার HTML তৈরি করবে, আর আপনি সেটা Dashboard-এ paste করবেন। Messages-ই একমাত্র উৎস থাকবে। |
| **CSV/XLSX export-এর কলাম** | Default: admin-এর UI ভাষা অনুযায়ী। Phase 4-এ report rebuild করার সময় হবে। দুই ভাষায় চাইলে বলবেন। |

## 6. পাহারা (test / lint / CI)

1. **Key parity test** (`npm run test:unit`-এর অংশ):
   - `bn.json` আর `en.json`-এর key-এর তালিকা হুবহু এক হতে হবে।
   - প্রতিটি message-এ ICU placeholder-ও এক হতে হবে (`{name}`, `{count}`)।
   - কোনো value খালি থাকতে পারবে না।
2. **`scripts/check-i18n.mjs`** (`npm run i18n:check`, lint-এর সাথে চলবে):
   - কাজ: `src/`-এ comment বাদ দিয়ে কোনো **বাংলা অক্ষর** পেলে fail। `৳` চিহ্ন এর ব্যতিক্রম। বাংলা অক্ষর দেখে ধরা ১০০% নির্ভরযোগ্য।
   - Legacy allowlist-এ থাকা file-গুলো বাদ যাবে।
   - Allowlist **শুধু ছোট হতে পারে।** Allowlist-এর কোনো file-এ আর বাংলা না থাকলে script fail করে বলবে "allowlist থেকে সরান"। এতে তালিকা সবসময় সৎ থাকে।
3. **ESLint `eslint-plugin-i18next` (`no-literal-string`)**:
   - JSX text আর user-facing attribute (`placeholder`, `title`, `aria-label`, `alt`, `label`) পাহারা দেবে, তাই হাতে লেখা **English** লেখাও ধরা পড়বে।
   - Legacy allowlist আর `src/app/dev/**` (dev-only) বাদ থাকবে।
4. **Server action-এর ফল:** উপরের branded `Msg` type, যা `tsc` দিয়ে পাহারা দেয়।
5. **CI (নতুন):** `.github/workflows/ci.yml`। প্রতিটি PR-এ চলবে:
   - `tsc`
   - `lint`
   - `i18n:check`
   - `test:unit`
   - `test:db` (PGlite, কোনো secret লাগে না)
   - `next build`

   কোনো secret লাগবে না। Private repo-তে মাসে ২,০০০ মিনিট ফ্রি।

## 7. এই PR-এ যা দুই ভাষায় হবে

- **Shell:** `app-shell`, topbar, `nav`, `nav-config`, `user-menu`, mobile tab bar আর More sheet। Sidebar-এর দুটো তথ্য-box-ও।
- **Toggle:** topbar-এ (desktop আর tablet), More sheet-এ (মোবাইল), আর login page-এর উপরে ডানদিকে।
- **Login:** `login/page`, `login-form`, `actions/auth.ts`, `validators/auth.ts`, `/auth/signout`-এর বার্তা।
- **Shared component:**
  - `ui/*`: `field`, `kpi` (empty state), `modal`, `pagination`, `table`, `theme-toggle`, `toast`
  - `shared/*`: `action-form`, `audit-table` (action label আর তারিখ), `balance-cards`, `void-button`, `reports-view`-এর নিজের লেখা
  - Charts: tooltip আর legend। Tooltip-এর `Number(v)` সরিয়ে `formatBDT` ব্যবহার হবে।
- **তারিখ:** পুরনো page-সহ মোট ৭টা জায়গায় `Intl.DateTimeFormat`-এর বদলে `format.ts` বসবে। শুধু তারিখ formatting বদলাবে, page-এর লেখা না। এতে `collect/[id]`-এর বাংলা সংখ্যা (`bn-BD`) ঠিক হয়ে Latin সংখ্যা আসবে।
- **Dev gallery:** toggle-এর preview, light/dark আর 390px-এ screenshot।

## 8. এই PR-এর পরেও **শুধু বাংলা** থাকবে (legacy allowlist)

Shell, nav আর toggle দুই ভাষায় হবে। কিন্তু নিচের page-গুলোর **ভেতরের লেখা** বাংলাতেই থাকবে (কিছু English শব্দ মিশিয়ে, যেমন এখন আছে)। Page rebuild করার সময় এগুলো migrate হবে।

| Phase | File |
|---|---|
| **Phase 4 (Super Admin)** | `(super-admin)/overview/page.tsx`<br>`institutions/page.tsx`<br>`institutions/new/page.tsx`<br>`institutions/[id]/page.tsx`<br>`payments/page.tsx`<br>`payments/review-actions.tsx`<br>`reports`, `audit-logs` page wrapper<br>`actions/institutions.ts`<br>`validators/institution.ts`<br>`lib/reports.ts` (report title আর কলাম) |
| **Phase 5 (Institution)** | `(institution)/dashboard`<br>`students`, `students/[id]`<br>`fees`<br>`collect`, `collect/[id]` (`collect-form`, `void-form`)<br>`income-expense`<br>`submissions`<br>`statements`<br>`audit`<br>`actions/finance.ts`, `payments.ts`, `school.ts`<br>`validators/finance.ts`, `payment.ts`, `school.ts` |
| **PDF PR** | `lib/pdf/receipt.ts` |

English mode-এ এই page-গুলো খুললে menu আর shell English-এ থাকবে, কিন্তু page-এর ভেতরে বাংলা দেখাবে। এটা জেনে-বুঝে নেওয়া, সাময়িক অবস্থা।

## 9. Docs-এর নিয়ম

- `CLAUDE.md`-এ নতুন hard rule ১১:
  - সব user-facing লেখা `t()` দিয়ে যাবে।
  - `bn` আর `en` key একই থাকবে।
  - Latin সংখ্যা ব্যবহার হবে।
  - ~~PDF সবসময় দুই ভাষায়।~~ বদলেছে: receipt-এর label শুধু ইংরেজিতে (Phase 5 plan দেখুন)।
  - নতুন কোডে hardcoded লেখা দিলে CI fail করবে।
- `docs/MASTER-PROMPT.md`-এ একই নিয়ম। সাথে Phase 4 আর 5-এ legacy page migrate করার কাজ।

## 10. আলাদা সমস্যা (এই PR-এর scope-এর বাইরে, শুধু জানিয়ে রাখছি)

- `src/lib/reports.ts`-এ টাকা নিয়ে **float math** হচ্ছে।
  - লাইন 54: `e.collections += Number(r.collections)`
  - লাইন 70, 98, 113: `Number(...)`
  - এটা hard rule ৩ ভাঙে। Report-এর মোট যোগফলে float rounding-এর ভুল আসতে পারে।
- প্রস্তাব: আলাদা ছোট fix PR (decimal string আর BigInt paisa দিয়ে যোগ), অথবা Phase 4-এ। আপনি ঠিক করবেন।

## 11. যাচাই

- `tsc`, `lint`, `i18n:check`, `test:db` (নতুন `preferred-language.test.mjs`), `test:unit` (parity, `format.ts`, `institutionName`), `next build`।
- Playwright (dev):
  - login-এ toggle → cookie লেখা হয় → page refresh হয়
  - shell-এ toggle
  - দুই ভাষা × light/dark × 1440/390 screenshot
  - classic scrollbar test আবার চালানো হবে, কারণ লম্বা English label-এ nav overflow হতে পারে
- Live DB-তে আমি কিছু লিখব না। PR-এ আপনার জন্য checklist থাকবে: 012 চালানো, তারপর toggle করে দুই device-এ মিলিয়ে দেখা।

## আপনার কাছে যা জানতে চাই (default বসিয়ে দিয়েছি; আপত্তি না থাকলে এভাবেই হবে)

1. CSV/XLSX export-এর কলাম: UI ভাষা অনুযায়ী (default), নাকি সবসময় দুই ভাষায়?
2. ভাষা বদলালে audit log লেখা হবে না (default)। ঠিক আছে?
3. CI workflow যোগ করা হবে (default)। ঠিক আছে?
4. §10-এর float bug: আলাদা ছোট PR এখনই, নাকি Phase 4-এ?
