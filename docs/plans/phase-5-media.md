# Media PR — শিক্ষার্থীর ছবি, প্রতিষ্ঠানের লোগো, প্রোফাইল ছবি (migration 030)

শুধু ছবি। Promotion (5.6) এই PR-এ নেই।

## ১. সিদ্ধান্ত (developer)
| বিষয় | সিদ্ধান্ত |
|---|---|
| শিক্ষার্থীর ছবি | Institution Admin: প্রোফাইল আর "শিক্ষার্থী যোগ" ফর্ম থেকে যোগ / বদল / মুছে ফেলা। Super Admin: শুধু দেখা (upload, বদল, মোছা, download বোতাম নেই) |
| প্রতিষ্ঠানের লোগো | Super Admin এবং ওই প্রতিষ্ঠানের নিজের admin |
| রসিদ | লোগো ছোট করে (রসিদ PDF); শিক্ষার্থীর ছবি রসিদে কখনো নয় |
| প্রোফাইল ছবি | Super Admin ও Institution Admin, account menu-তে; **শুধু নিজে দেখে** |
| Safari-তে WebP না হলে | JPEG fallback |
| PDF-এর লোগো | browser-এ আলাদা ছোট PNG (128 px) বানানো হয় |
| Thumbnail | browser-এ দুটি ফাইল: 512 px + 96 px |

## ২. আমার নেওয়া default (PR-এ জানানো হলো)
- **একটি private bucket `media`**, ভেতরে `students/`, `logos/`, `avatars/` folder — যাতে একটা পেজ তার সব ছবি এক call-এ sign করতে পারে।
- **Signed URL মেয়াদ 15 মিনিট।** কোনো public URL নেই।
- **Upload server action দিয়ে, ব্যবহারকারীর নিজের session-এ** — তাই Storage RLS আবার যাচাই করে। Service role ব্যবহার হয় না (শুধু লোকাল cleanup script-এ)।
- **প্রতি upload-এ নতুন random নাম**; কোনো UPDATE policy নেই (ফাইল overwrite করা যায় না)।
- লোগো crop-এ "পুরো ছবি" (fit) রাখা যায়, পাশে স্বচ্ছ (WebP/PNG); JPEG fallback হলে সাদা।
- Next.js server action-এর ডিফল্ট 1 MB body limit যথেষ্ট (দুটো ফাইল মিলে সর্বোচ্চ 300 KB)।
- **সৎ সীমা:** Super Admin-এর "download নেই" প্রযুক্তিগতভাবে পুরো আটকানো যায় না — browser যে ছবি দেখায়, সেটা save/screenshot করা যায়। আমরা শুধু বোতাম/নিয়ন্ত্রণ দিইনি, আর তার write অধিকার DB ও Storage দুই জায়গাতেই বন্ধ।

## ৩. কীভাবে কাজ করে
1. **Browser** (`src/lib/media/compress.ts`, `src/components/media/*`): jpeg/png/webp ছাড়া নেয় না, 5 MB-এর বেশি হলে প্রক্রিয়ার আগেই বাতিল (magic bytes দেখে টাইপ)। Square crop (টেনে সরানো, slider/কিবোর্ডে zoom), resize (ছবি 512 px, লোগো 256 px), WebP (না হলে JPEG), quality কমিয়ে ~50 KB-এর মধ্যে। Mobile-এ "ছবি তুলুন" (camera capture)।
2. **Server action** (`src/actions/media.ts`): আবার magic bytes, ≤ 150 KB, মাপ (square, সীমার ভেতরে) যাচাই (`src/lib/media/image-check.ts`)। তারপর ব্যবহারকারীর session-এ Storage-এ upload → audited SQL function (`set_student_photo` ইত্যাদি) → পুরোনো ফাইল মুছে ফেলা। SQL ব্যর্থ হলে সদ্য upload করা ফাইল মুছে ফেলা হয়।
3. **Database** (030): path column, private bucket (150 KB, শুধু webp/jpeg/png), `storage.objects`-এ RLS (select/insert/delete; update নেই; anon-এর কিছু নেই), SECURITY DEFINER setter যা অধিকার, path-এর আকার ও ফাইলের অস্তিত্ব যাচাই করে, row lock নিয়ে বদলায়, audit লেখে (ছবি নয়, `details` null) আর পুরোনো path ফেরত দেয়।
4. **দেখানো:** প্রতিটি পেজ তার সব path এক `createSignedUrls` call-এ sign করে (`src/lib/media/sign.ts`)। ছবি না থাকলে initials avatar।

| কোথায় | কী |
|---|---|
| শিক্ষার্থীর প্রোফাইল (IA) | 512 px ছবি; ক্লিক করে বদল/মুছে ফেলা |
| শিক্ষার্থীর প্রোফাইল (SA, শুধু দেখা) | একই ছবি, কোনো নিয়ন্ত্রণ নেই |
| শিক্ষার্থী তালিকা, ফি আদায় | 96 px thumbnail, lazy, width/height দেওয়া |
| শিক্ষার্থী যোগ | ঐচ্ছিক ছবি; শিক্ষার্থী সেভ হওয়ার পর upload। ছবি ব্যর্থ হলে শিক্ষার্থী থাকে, toast জানায় |
| Sidebar, মোবাইল header (IA) | লোগো |
| SA প্রতিষ্ঠান পাতা | লোগো (SA বদলাতে পারে) |
| সেটিংস (IA) | লোগো + প্রোফাইল ছবি; সেটিংস (SA): প্রোফাইল ছবি |
| Account menu | নিজের প্রোফাইল ছবি |
| রসিদ PDF | লোগো (128 px PNG), শুধু ইংরেজি label; শিক্ষার্থীর ছবি কখনো নয় |

## ৪. Supabase-এ কী করতে হবে (প্রথমে staging, তারপর production)
1. SQL Editor-এ `supabase/migrations/030_media.sql` পুরোটা paste করে Run (একা চালানোর দরকার নেই)। এটাই bucket ও policy বানায় — Dashboard-এ হাতে bucket বানাবেন **না**।
2. যাচাই (কিছু click করে বদলাতে হবে না, শুধু দেখা):
   - Storage → Buckets → `media` আছে, পাশে **Private** লেখা (Public নয়)।
   - Bucket settings: file size limit 150 KB; allowed MIME: `image/webp, image/jpeg, image/png`।
   - Storage → Policies → `media`-এর জন্য তিনটি policy: `media_select`, `media_insert`, `media_delete` (UPDATE নেই)।
   - SQL: `select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media';` → `public = false`।
   - `docs/STAGING.md`-এর has_030 query।
3. তারপর নতুন কোড deploy। (030 না চালিয়ে কোড চালালে session lookup-এ `avatar_path` column না পাওয়ায় পেজ error দেবে — তাই SQL আগে।)
4. Staging-এ manual check (PR-এর checklist), তারপর production-এ একই ফাইল।

**Rollback** (ছবি সব মুছে যাবে): আগে Storage → `media` bucket খালি করুন (Dashboard), তারপর SQL-এ: policy তিনটি `drop policy`, setter ও `_media_*` function drop, `delete from storage.buckets where id = 'media'`, ছয়টি column drop; `student_list` 022b-এর আর `institution_view` 027-এর সংজ্ঞায় ফেরত। (প্রয়োজন হলে আমি আলাদা rollback SQL লিখে দেব।)

## ৫. Storage ব্যবহার: আসল সংখ্যা বনাম Supabase Free
মাপা (Chromium, এই PR-এর encoder):
| ফাইল | আকার |
|---|---|
| শিক্ষার্থীর ছবি 512 px, খুব detail-ওয়ালা 1.7 MB ফোনের ছবি থেকে | 48 KB |
| সাধারণ ছবি | 3–20 KB |
| Thumbnail 96 px | 1–5 KB |
| লোগো 256 px + PDF PNG 128 px | ≤ ~40 KB মোট |

হিসাব (সবচেয়ে খারাপ ধরে, ~55 KB/শিক্ষার্থী):
| শিক্ষার্থী | Storage | Free plan 1 GB-এর |
|---|---|---|
| 1,000 | ~55 MB | 5% |
| 6,000 (5টি প্রতিষ্ঠান মিলিয়ে বড় ধরে) | ~330 MB | 32% |
| 15,000 | ~825 MB | 80% — Pro ভাবার সময় |

এখন production-এ 6 জন শিক্ষার্থী, 0টি ফাইল (read-only query)। পুরোনো ফাইল replace/remove-এ সাথে সাথে মুছে যায়, তাই সংখ্যা জমে না।

**Egress** (Free: মাসে 5 GB + 5 GB cached): signed URL প্রতি 15 মিনিটে বদলায়, তাই browser cache কম কাজে আসে। একটা প্রোফাইল দেখা ≈ 50 KB, একটা তালিকা পেজ (50 জন, সবার ছবি) ≈ 250 KB। মাসে 5 GB ≈ 20,000 তালিকা পেজ বা 100,000 প্রোফাইল — 5টি প্রতিষ্ঠানের জন্য যথেষ্ট। আসল ব্যবহার Dashboard → Usage-এ দেখুন।

**আসল সংখ্যা নিজে দেখতে:** `npm run media:cleanup` (dry run) bucket-এর মোট ফাইল/আকার folder অনুযায়ী দেখায়।

## ৬. Orphan ফাইল পরিষ্কার (`scripts/media-cleanup.mjs`)
Orphan = bucket-এ আছে কিন্তু কোনো row সেটাকে দেখায় না (upload হয়েছিল, সেভ হয়নি; বা replace-এর পর পুরোনো মুছতে ব্যর্থ)।
```bash
npm run media:cleanup
```
```bash
npm run media:cleanup -- --confirm
```
- প্রথমটা dry run: কিছু মোছে না, তালিকা আর usage দেখায়। দ্বিতীয়টা শুধু সেই তালিকার ফাইল মোছে।
- 1 ঘণ্টার কম বয়সী ফাইল কখনো ছোঁয় না। Database-এ যে path আছে, সেটা কখনো মোছে না (আগে পুরো তালিকা পড়ে)।
- `.env.local`-এর `SUPABASE_SERVICE_ROLE_KEY` লাগে (শুধু আপনার কম্পিউটারে চলে)। Row আছে কিন্তু ফাইল নেই — এমন হলে শুধু WARNING দেখায়, নিজে কিছু "ঠিক" করে না।

## ৭. Test
- `npm run test:db` → `media.test.mjs` (PGlite + test-only storage schema): policy, setter, audit, SA view-only, A ↔ B।
- `npm run test:unit` → `image-check.test.mjs`: magic bytes, মাপ, 150 KB, path।
- `npm run test:storage` → **আসল লোকাল Supabase** (`npx supabase start`), আসল user/JWT/HTTP: A B-এর ফাইল পড়তে/লিখতে/মুছতে পারে না; SA sign করতে পারে কিন্তু upload/মোছা/setter পারে না; > 150 KB, gif, text/html, ভুল নাম, overwrite — Storage নিজেই বাতিল করে; anon ও public URL বন্ধ; replace পুরোনো ফাইল মোছে; signed URL মেয়াদ শেষে কাজ করে না; Chromium canvas-এর WebP/JPEG/PNG server check পাস করে। শুধু localhost-এ চলে (guard)। Playwright লাগে।

## ৮. পরে (backlog)
- Statement PDF-এ লোগো (এখন শুধু রসিদে)।
- Institutions তালিকায় ছোট লোগো (এখন initials)।
- "আমার প্রোফাইল" (নাম/ফোন বদল) — Phase 6; প্রোফাইল ছবি এখন সেটিংসে আলাদা অংশে।
- Orphan cleanup চাইলে মাসে একবার চালানোর নিয়ম (এখন হাতে)।
