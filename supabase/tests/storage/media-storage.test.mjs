// Real Storage test for migration 030 (media PR): the private `media` bucket, its RLS policies and the audited setters,
// against a LOCAL Supabase stack (`npx supabase start`), with real users, real JWTs and real HTTP. Nothing is mocked.
//
//   STORAGE_TEST_URL=http://127.0.0.1:54321 STORAGE_TEST_ANON_KEY=… STORAGE_TEST_SERVICE_KEY=… \
//   STORAGE_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:storage
//
// The keys are the local stack's own demo keys (`npx supabase status`). Guards: every URL must be localhost /
// 127.0.0.1 — never staging, never production (rule 9). The test adds its own throwaway institutions (random codes),
// users and students to that local database and leaves them there.
// Also checks that a real Chromium canvas makes WebP / JPEG / PNG files that pass the server's checkImage().
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";
import { checkImage } from "../../../src/lib/media/image-check.ts";

const env = (k) => { const v = process.env[k]; if (!v) { console.error(`Set ${k} (local Supabase stack only).`); process.exit(2); } return v; };
const URL_ = env("STORAGE_TEST_URL"), ANON = env("STORAGE_TEST_ANON_KEY"), SERVICE = env("STORAGE_TEST_SERVICE_KEY"), DB = env("STORAGE_TEST_DB_URL");
for (const u of [URL_, DB]) {
  const h = new URL(u).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(h)) { console.error(`Refusing: ${h} is not a local stack.`); process.exit(2); }
}

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 500))); };
const db = new pg.Client({ connectionString: DB }); await db.connect();
const q = async (sql, args) => (await db.query(sql, args)).rows;
const exists = async (name) => (await q(`select count(*)::int n from storage.objects where bucket_id = 'media' and name = $1`, [name]))[0].n === 1;

// Playwright is not a project dependency (keeps installs small): it is resolved from wherever it is installed
// (globally, NODE_PATH, or `npm i -D playwright && npx playwright install chromium` if you want to run this test).
let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch { console.error("This test needs Playwright + Chromium (real canvas WebP). See the header of this file."); process.exit(2); }

// ── real images from Chromium's canvas (what the browser side of the app sends) ──
const browser = await chromium.launch();
const page = await browser.newPage();
const make = (type, size, q = 0.8, noise = false) => page.evaluate(async ([type, size, q, noise]) => {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  const gr = g.createLinearGradient(0, 0, size, size); gr.addColorStop(0, "#9ec5e8"); gr.addColorStop(1, "#f2d3a8"); g.fillStyle = gr; g.fillRect(0, 0, size, size);
  g.fillStyle = "#3b4a6b"; g.beginPath(); g.arc(size / 2, size * .4, size * .18, 0, 7); g.fill();
  if (noise) { const d = g.getImageData(0, 0, size, size); for (let i = 0; i < d.data.length; i++) d.data[i] = (Math.random() * 256) | 0; g.putImageData(d, 0, 0); }
  const b = await new Promise((r) => c.toBlob(r, type, q));
  return { type: b.type, bytes: Array.from(new Uint8Array(await b.arrayBuffer())) };
}, [type, size, q, noise]);
const bin = (x) => new Uint8Array(x.bytes);
const webp512 = await make("image/webp", 512), webp96 = await make("image/webp", 96), jpeg512 = await make("image/jpeg", 512);
const png128 = await make("image/png", 128), webp256 = await make("image/webp", 256);
const big = await make("image/jpeg", 512, 1, true); // noise at quality 1: far over 150 KB
await browser.close();

check("Chromium canvas makes real WebP (not a PNG fallback)", webp512.type === "image/webp", webp512.type);
check("checkImage accepts Chromium WebP 512 as main", checkImage(bin(webp512), "main").ok, JSON.stringify(checkImage(bin(webp512), "main")));
check("checkImage accepts Chromium WebP 96 as thumb", checkImage(bin(webp96), "thumb").ok);
check("checkImage accepts Chromium JPEG 512 (Safari fallback path)", checkImage(bin(jpeg512), "main").ok);
check("checkImage accepts Chromium PNG 128 as the PDF logo", checkImage(bin(png128), "logoPdf").ok);
check("checkImage accepts Chromium WebP 256 as logo", checkImage(bin(webp256), "logo").ok);
check("checkImage refuses a > 150 KB file", big.bytes.length > 153600 && checkImage(bin(big), "main").error === "too_large", big.bytes.length);
console.log(`  sizes: webp512 ${(webp512.bytes.length / 1024).toFixed(1)} KB, webp96 ${(webp96.bytes.length / 1024).toFixed(1)} KB, jpeg512 ${(jpeg512.bytes.length / 1024).toFixed(1)} KB, png128 ${(png128.bytes.length / 1024).toFixed(1)} KB`);

// ── throwaway institutions, users, students ──
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const tag = Math.random().toString(36).slice(2, 8);
const code = () => `T${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}-${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}`;
const [IA, IB] = [crypto.randomUUID(), crypto.randomUUID()];
for (const [id, n] of [[IA, "A"], [IB, "B"]]) {
  for (let i = 0; ; i++) { try { await q(`insert into institutions(id, name, code) values ($1, $2, $3)`, [id, `Storage test ${n} ${tag}`, code()]); break; } catch (e) { if (i > 5) throw e; } }
}
const password = `pw-${crypto.randomUUID()}`;
async function user(name, role, inst) {
  const { data, error } = await admin.auth.admin.createUser({ email: `${name}-${tag}@storage-test.local`, password, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  await q(`insert into profiles(id, full_name, role) values ($1, $2, $3)`, [id, name, role]);
  if (inst) await q(`insert into institution_admins(user_id, institution_id) values ($1, $2)`, [id, inst]);
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const s = await c.auth.signInWithPassword({ email: `${name}-${tag}@storage-test.local`, password });
  if (s.error) throw s.error;
  return { id, c };
}
const A = await user("a-admin", "institution_admin", IA), B = await user("b-admin", "institution_admin", IB), SA = await user("owner", "super_admin", null);
const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
const [SA_STU, SB_STU] = [crypto.randomUUID(), crypto.randomUUID()];
await q(`insert into students(id, institution_id, student_code, full_name) values ($1, $2, 'ST-1', 'Student A'), ($3, $4, 'ST-1', 'Student B')`, [SA_STU, IA, SB_STU, IB]);

const media = (c) => c.storage.from("media");
const up = (c, path, x, contentType = x.type, upsert = false) => media(c).upload(path, bin(x), { contentType, upsert, cacheControl: "3600" });
const studentPair = (inst, stu) => { const id = crypto.randomUUID(); return [`students/${inst}/${stu}/${id}.webp`, `students/${inst}/${stu}/${id}-t.webp`]; };

// ── bucket ──
const bk = (await q(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media'`))[0];
check("bucket media is private, 150 KB, webp/jpeg/png only", bk && bk.public === false && Number(bk.file_size_limit) === 153600
  && JSON.stringify([...bk.allowed_mime_types].sort()) === JSON.stringify(["image/jpeg", "image/png", "image/webp"]), JSON.stringify(bk));

// ── student photo: upload + set (the server action's sequence) ──
const [p1, t1] = studentPair(IA, SA_STU);
let r = await up(A.c, p1, webp512); check("A uploads its own student's photo", !r.error, r.error?.message);
r = await up(A.c, t1, webp96); check("A uploads the thumbnail", !r.error, r.error?.message);
let rpc = await A.c.rpc("set_student_photo", { p_student: SA_STU, p_path: p1, p_thumb: t1 });
check("set_student_photo (first): ok, no old files", !rpc.error && JSON.stringify(rpc.data?.old) === "[]", rpc.error?.message ?? JSON.stringify(rpc.data));
check("audit student_photo_set written, details null",
  (await q(`select count(*)::int n from audit_logs where action = 'student_photo_set' and entity_id = $1 and details is null`, [SA_STU]))[0].n === 1);

// ── read rules ──
r = await media(A.c).download(p1); check("A downloads its own student's photo", !r.error && r.data?.size === webp512.bytes.length, r.error?.message);
r = await media(B.c).download(p1); check("B (another institution) cannot download A's photo", !!r.error);
r = await media(B.c).createSignedUrl(p1, 60); check("B cannot sign A's photo", !!r.error || !r.data?.signedUrl);
r = await media(B.c).list(`students/${IA}/${SA_STU}`); check("B lists nothing in A's folder", !r.error && r.data.length === 0, JSON.stringify(r.data));
r = await media(SA.c).createSignedUrls([p1, t1], 900);
check("Super Admin signs A's photo + thumb (view only) in one call", !r.error && r.data.every((x) => !x.error && x.signedUrl), JSON.stringify(r.error ?? r.data));
if (!r.error) {
  const res = await fetch(r.data[0].signedUrl);
  const body = new Uint8Array(await res.arrayBuffer());
  check("the signed URL serves the exact file", res.ok && body.length === webp512.bytes.length && res.headers.get("content-type") === "image/webp", `${res.status} ${res.headers.get("content-type")}`);
}
r = await media(anon).download(p1); check("anon cannot download", !!r.error);
let res = await fetch(`${URL_}/storage/v1/object/public/media/${p1}`);
check("no public URL: /object/public/media/… is refused", !res.ok, res.status);
res = await fetch(`${URL_}/storage/v1/object/media/${p1}`, { headers: { apikey: ANON } });
check("no anon read through the authenticated endpoint either", !res.ok, res.status);

// ── Super Admin: view only for student photos ──
const [sp, st] = studentPair(IA, SA_STU);
r = await up(SA.c, sp, webp512); check("Super Admin cannot upload a student photo", !!r.error);
r = await media(SA.c).remove([p1]);
check("Super Admin cannot delete a student photo (file still there)", await exists(p1), JSON.stringify(r));
rpc = await SA.c.rpc("set_student_photo", { p_student: SA_STU, p_path: p1, p_thumb: t1 });
check("Super Admin cannot call set_student_photo", !!rpc.error);
rpc = await SA.c.rpc("clear_student_photo", { p_student: SA_STU });
check("Super Admin cannot call clear_student_photo", !!rpc.error);
void st;

// ── cross-institution writes ──
const [bp] = studentPair(IA, SA_STU);
r = await up(B.c, bp, webp512); check("B cannot upload into A's student folder", !!r.error);
const [wp] = studentPair(IA, SB_STU);
r = await up(A.c, wp, webp512); check("A cannot upload under its own folder for B's student", !!r.error);
r = await media(B.c).remove([p1]); check("B cannot delete A's photo", await exists(p1), JSON.stringify(r));

// ── type / size enforced by Storage itself (even if a client skips the browser and server checks) ──
const [op] = studentPair(IA, SA_STU);
r = await up(A.c, op, big, "image/jpeg"); check("> 150 KB is refused by the bucket", !!r.error && !(await exists(op)), r.error?.message);
const [gp] = studentPair(IA, SA_STU);
r = await up(A.c, gp, webp512, "image/gif"); check("a non-allowed content type (gif) is refused", !!r.error, r.error?.message);
r = await up(A.c, gp, webp512, "text/html"); check("text/html is refused", !!r.error, r.error?.message);
r = await up(A.c, `students/${IA}/${SA_STU}/${crypto.randomUUID()}.png`, png128);
check("a bad file name (student .png) is refused by the policy", !!r.error);
r = await up(A.c, p1, webp512, "image/webp", true); check("overwriting an existing file (upsert) is refused: no UPDATE policy", !!r.error, r.error?.message);

// ── replace: new pair, old pair returned and deleted ──
const [p2, t2] = studentPair(IA, SA_STU);
await up(A.c, p2, jpeg512, "image/jpeg").then((x) => x.error && console.log("upload p2:", x.error.message));
await up(A.c, t2, webp96);
rpc = await A.c.rpc("set_student_photo", { p_student: SA_STU, p_path: p2, p_thumb: t2 });
const old = rpc.data?.old ?? [];
check("replace returns the old pair", !rpc.error && old.length === 2 && old.includes(p1) && old.includes(t1), rpc.error?.message ?? JSON.stringify(rpc.data));
r = await media(A.c).remove(old);
check("replace: the old files are deleted", !r.error && !(await exists(p1)) && !(await exists(t1)), r.error?.message);
check("replace: the new files stay", (await exists(p2)) && (await exists(t2)));
check("audit student_photo_replace written",
  (await q(`select count(*)::int n from audit_logs where action = 'student_photo_replace' and entity_id = $1`, [SA_STU]))[0].n === 1);

// ── remove ──
rpc = await A.c.rpc("clear_student_photo", { p_student: SA_STU });
const gone = rpc.data?.old ?? [];
r = await media(A.c).remove(gone);
check("remove: both files deleted, columns cleared",
  !rpc.error && gone.length === 2 && !(await exists(p2)) && !(await exists(t2))
  && (await q(`select photo_path, photo_thumb_path from students where id = $1`, [SA_STU]))[0].photo_path === null, rpc.error?.message);
check("audit student_photo_remove written",
  (await q(`select count(*)::int n from audit_logs where action = 'student_photo_remove' and entity_id = $1`, [SA_STU]))[0].n === 1);

// ── signed URL expiry ──
const [ep, et] = studentPair(IA, SA_STU);
await up(A.c, ep, webp512); await up(A.c, et, webp96);
r = await media(A.c).createSignedUrl(ep, 1);
await new Promise((ok) => setTimeout(ok, 2500));
res = await fetch(r.data.signedUrl);
check("a signed URL stops working after it expires", !res.ok, res.status);
await media(A.c).remove([ep, et]);

// ── logos: Super Admin and the institution's own admin ──
const lid = crypto.randomUUID();
const [lp, lpdf] = [`logos/${IA}/${lid}.webp`, `logos/${IA}/${lid}-pdf.png`];
r = await up(SA.c, lp, webp256); check("Super Admin uploads a logo for institution A", !r.error, r.error?.message);
r = await up(SA.c, lpdf, png128); check("…and its PDF PNG", !r.error, r.error?.message);
rpc = await SA.c.rpc("set_institution_logo", { p_inst: IA, p_path: lp, p_pdf: lpdf });
check("Super Admin sets institution A's logo", !rpc.error, rpc.error?.message);
r = await media(A.c).download(lpdf); check("A reads its own logo (receipt PDF download path)", !r.error);
r = await media(B.c).download(lp); check("B cannot read A's logo", !!r.error);
r = await up(B.c, `logos/${IA}/${crypto.randomUUID()}.webp`, webp256); check("B cannot upload a logo for A", !!r.error);
const lid2 = crypto.randomUUID();
await up(A.c, `logos/${IA}/${lid2}.webp`, webp256); await up(A.c, `logos/${IA}/${lid2}-pdf.png`, png128);
rpc = await A.c.rpc("set_institution_logo", { p_inst: IA, p_path: `logos/${IA}/${lid2}.webp`, p_pdf: `logos/${IA}/${lid2}-pdf.png` });
check("A replaces its own logo; the old pair comes back", !rpc.error && (rpc.data?.old ?? []).length === 2, rpc.error?.message);
r = await media(A.c).remove(rpc.data?.old ?? []);
check("old logo files deleted", !(await exists(lp)) && !(await exists(lpdf)));
rpc = await A.c.rpc("clear_institution_logo", { p_inst: IA });
await media(A.c).remove(rpc.data?.old ?? []);
check("logo removed: files gone", !rpc.error && !(await exists(`logos/${IA}/${lid2}.webp`)));

// ── avatars: only the user ──
const aid = crypto.randomUUID();
const [ap, at] = [`avatars/${A.id}/${aid}.webp`, `avatars/${A.id}/${aid}-t.webp`];
await up(A.c, ap, webp512); await up(A.c, at, webp96);
rpc = await A.c.rpc("set_my_avatar", { p_path: ap, p_thumb: at }); check("A sets its own avatar", !rpc.error, rpc.error?.message);
r = await media(A.c).download(at); check("A reads its own avatar", !r.error);
r = await media(SA.c).download(at); check("the Super Admin cannot read A's avatar (self only)", !!r.error);
r = await media(B.c).download(at); check("B cannot read A's avatar", !!r.error);
r = await up(B.c, `avatars/${A.id}/${crypto.randomUUID()}.webp`, webp512); check("B cannot upload into A's avatar folder", !!r.error);
rpc = await A.c.rpc("clear_my_avatar"); await media(A.c).remove(rpc.data?.old ?? []);
check("avatar removed: files gone", !rpc.error && !(await exists(ap)) && !(await exists(at)));

await db.end();
console.log(`\nmedia-storage (real local Supabase): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
