# Phase 6a — ভিজ্যুয়াল polish ও branding (নতুন business logic নেই)

শাখা: `claude/phase-6a-polish` (main `01949af`, PR #28-এর merge থেকে)। Migration: **নেই**।

## মূল Phase 6 পরিকল্পনার সঙ্গে তুলনা

মূল Phase 6 (`docs/MASTER-PROMPT.md`): *"Settings & profile. Only settings that actually do something (profile, password, theme, institution info). Hide the rest."*
অন্যান্য plan-এ Phase 6-এর জন্য রাখা কাজ:
- `profiles-classes.md`: Super Admin-এর প্রতিষ্ঠান-পাতায় প্রোফাইল সম্পাদনা; সব শিক্ষার্থী (একই list component, শুধু দেখা, প্রতিষ্ঠান filter); Admin management; "আমার প্রোফাইল"।
- `phase-5-institution.md`: আমার প্রোফাইল, প্রতিষ্ঠানের তথ্য সম্পাদনা → Phase 6; Phase 6-এর পরে Phase 2b MFA (Settings/Security পাতা Phase 6-এ পূর্ণ হবে)।
- `phase-2-auth.md`, `phase-5-media.md`: Settings-এর বাকি অংশ ও "আমার প্রোফাইল (নাম/ফোন বদল)" Phase 6-এ।

নতুন brief যা **বাদ দিয়েছে বা বদলেছে**:

| মূল পরিকল্পনা | নতুন brief | সিদ্ধান্ত |
|---|---|---|
| আমার প্রোফাইল (নাম/ফোন) | নেই | **6d** (6c-এর পরে আলাদা PR) |
| প্রতিষ্ঠানের তথ্য সম্পাদনা (SA) | নেই | **6d** |
| IA Settings-এর "শীঘ্রই" (খরচের ক্যাটাগরি, রসিদ সেটিংস) | নেই | **6d**; ততদিন "শীঘ্রই" |
| সব শিক্ষার্থী, Admin management | আছে (6b) | 6b |
| — | নতুন: নাম বদল (CMS), হালকা SA sidebar, period control, tabs, Overview থেকে মালিকের নিট সরানো | 6a |
| — | নতুন: Fee management পাতা | 6c |

MFA (Phase 2b) এখনও Phase 6-এর পরে।

## 6a-তে যা হলো
1. **SA sidebar হালকা** — IA sidebar-এর মতো (সাদা surface, হালকা border, হালকা-indigo active)। Dark theme-এ dark surface থাকে।
   Contrast মাপা হয়েছে (Playwright, computed colours): লেখা ≥ 5.3:1 সব জায়গায়; "শীঘ্রই" item 6.3:1 (light) / 7.2:1 (dark), opacity fade-এর বদলে muted রং + dashed tag। লম্বা English label আর কাটে না (দুই লাইনে যায়)।
2. **নাম: CMS — College Management System / কলেজ ম্যানেজমেন্ট সিস্টেম।** sidebar header (SA: CMS + পুরো নাম; IA: নিচে ছোট লাইন), login/auth card, page title (`CMS · …`), রসিদ/statement footer ও PDF metadata, invite/recovery email, export ফাইলের নাম (`cms-…`)। "Kosh-এর আগের বকেয়া" → "আগের বকেয়া / Previous balance"।
   **অপরিবর্তিত (আপনার সিদ্ধান্ত):** repo, folder, DB, env var, ফাইলের নাম, cookie (`kosh-theme`, `kosh-lang`, `kosh-recovery`), event `kosh:open-menu`, cron `kosh-generate-obligations`, `kosh.system_fee`, package name, code comment, test string।
3. **Period control** (`src/components/ui/period-control.tsx`): segmented, নির্বাচিত অংশ ভরাট রং + ✓ + `aria-current`, ফোনে ≥ 44 px, ←/→/Home/End, নিচে সক্রিয় সময়সীমা লেখা। Overview (আজ/এই সপ্তাহ/এই মাস/এই বছর/নিজে বাছুন) ও Reports (এই মাস/শেষ 6 মাস/এই বছর/শেষ 12 মাস/নিজে বাছুন → মাসের ঘর)।
   প্রতিষ্ঠান-পাতার tab-গুলোতে কোনো period filter নেই (KPI চলতি বছরের; ব্যয় tab-এ মাসের filter) — নতুন period যোগ করলে data function বদলাতে হতো, তাই 6a-তে করা হয়নি।
4. **Payments status tab:** label + count + রঙের dot/badge (অপেক্ষমাণ amber, অনুমোদিত সবুজ, প্রত্যাখ্যাত লাল, উল্টানো ধূসর); শুধু রং নয়। প্রতিটি tab-এর আলাদা খালি-অবস্থা (icon + ব্যাখ্যা)।
5. **একটাই tabs component** (`components/ui/tabs.tsx`): বড় লেখা (15 px), নির্বাচিত tab bold + 3 px underline, count badge, ফোনে পাশে scroll + ডান দিকে fade। প্রতিষ্ঠান-পাতায় শ্রেণি ও সক্রিয় শিক্ষার্থীর সংখ্যা (আগেই load হয়, বাড়তি query নেই)।
6. **মালিকের নিট Overview থেকে সরানো** (card + table, `loadOverview`)। শুধু প্রতিষ্ঠানের নিজের পাতায় (সারসংক্ষেপ ও ব্যয় tab)। SQL (`owner_net_overview`, `overview_data`-র `owner_net` key) ও তার test অপরিবর্তিত — migration লাগেনি।
7. "শীঘ্রই" item-গুলো disabled আছে।

## খোলা প্রশ্ন
- মালিকের নিট আরও দুই জায়গায় আছে: **পেমেন্ট জমা → review panel** ("এই প্রতিষ্ঠান থেকে আপনার নিট") ও **রিপোর্ট → প্রতিষ্ঠান তুলনা** (column + export)। brief শুধু Overview বলেছে, তাই রাখা হয়েছে; সরাতে হলে জানাবেন।

## Performance
কোনো নতুন query নেই। Overview এখনো layout + 1 (`overview_data`)। First Load JS: PR-এর টেবিল দেখুন (Reports 121 → 127 kB, period control-এর client JS; বাকিগুলো ±0)।
