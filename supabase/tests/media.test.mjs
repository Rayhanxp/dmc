// Migration 030 (photos and logos): who may read, add and remove which files in the private `media` bucket, and the
// audited functions that point a student / institution / user at a new file. Storage itself is a test-only stand-in
// here (storage-stub.sql): rows in storage.objects are inserted under the same RLS policies the Storage API uses.
// The real Storage service (uploads, size/type limits, signed URLs, public URLs) is tested in storage/media-storage.test.mjs.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon, service_role; grant usage on schema public to anon, authenticated, service_role;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(dir + f, "utf8"));

const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID(), OFF = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s'),('${OFF}','o');
 insert into profiles(id,full_name,role) values ('${A}','A Admin','institution_admin'),('${B}','B Admin','institution_admin'),
   ('${SA}','Owner','super_admin'),('${OFF}','Old Admin','institution_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}'),('${OFF}','${IA}');`);
async function as(uid, sql, role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 600))); };
const val = async (uid, sql) => { const r = await as(uid, sql); if (!r.ok) throw new Error(sql + " → " + r.err); return Object.values(r.rows[0])[0]; };
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows).slice(0, 300) : r.err);
const u = () => crypto.randomUUID();
const put = (uid, name, role) => as(uid, `insert into storage.objects (bucket_id, name, owner) values ('media', '${name}', ${uid ? `'${uid}'` : "null"}) returning name`, role);
const sees = async (uid, name, role) => { const r = await as(uid, `select count(*)::int n from storage.objects where bucket_id = 'media' and name = '${name}'`, role); return r.ok && r.rows[0].n === 1; };
const del = async (uid, name) => { const r = await as(uid, `delete from storage.objects where bucket_id = 'media' and name = '${name}' returning name`); return r.ok ? r.rows.length : -1; };
const exists = async (name) => (await db.query(`select count(*)::int n from storage.objects where name = '${name}'`)).rows[0].n === 1;
const audits = async (action) => (await db.query(`select count(*)::int n from audit_logs where action = '${action}'`)).rows[0].n;

const sA = await val(A, `select create_student('A-1', 'Rahim', null, p_admitted_on => date '2026-01-05')`);
const sA2 = await val(A, `select create_student('A-2', 'Karim', null, p_admitted_on => date '2026-01-05')`);
const sB = await val(B, `select create_student('B-1', 'Other', null, p_admitted_on => date '2026-01-05')`);
await db.exec(`update profiles set is_active = false where id = '${OFF}'`);
const sp = (inst, st, f = u(), ext = "webp") => `students/${inst}/${st}/${f}.${ext}`;

// ═════════ the bucket ═════════
const bk = (await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media'`)).rows[0];
check("bucket media exists and is private", bk && bk.public === false, JSON.stringify(bk));
check("bucket refuses files over 150 KB", Number(bk.file_size_limit) === 153600, bk.file_size_limit);
check("bucket accepts only webp / jpeg / png", JSON.stringify(bk.allowed_mime_types) === JSON.stringify(["image/webp", "image/jpeg", "image/png"]), bk.allowed_mime_types);
const pols = (await db.query(`select polname, polcmd from pg_policy where polrelid = 'storage.objects'::regclass order by polname`)).rows;
check("no UPDATE policy (files are never overwritten)", !pols.some((p) => p.polcmd === "w") && pols.length === 3, JSON.stringify(pols));
const anonPol = (await db.query(`select count(*)::int n from pg_policy p where polrelid = 'storage.objects'::regclass
  and (polroles = '{0}' or 'anon'::regrole::oid = any(polroles))`)).rows[0].n;
check("no policy applies to anon or public", anonPol === 0, anonPol);

// ═════════ student photos: add ═════════
const f1 = sp(IA, sA), f1t = f1.replace(".webp", "-t.webp");
check("A adds a photo of its own student", (await put(A, f1)).ok && (await put(A, f1t)).ok);
check("A cannot add into B's folder", !(await put(A, sp(IB, sB))).ok);
check("A cannot add B's student under its own institution folder", !(await put(A, sp(IA, sB))).ok);
check("A cannot add a file with an unexpected name", !(await put(A, `students/${IA}/${sA}/photo.gif`)).ok && !(await put(A, `students/${IA}/${sA}/../x.webp`)).ok);
check("A cannot add outside the known folders", !(await put(A, `other/${IA}/${u()}.webp`)).ok);
check("Super Admin cannot add a student photo (view only)", !(await put(SA, sp(IA, sA))).ok);
check("B cannot add to A's student", !(await put(B, sp(IA, sA))).ok);
check("a deactivated admin cannot add", !(await put(OFF, sp(IA, sA))).ok);
check("anon cannot add", !(await put(null, sp(IA, sA), "anon")).ok);
check("jpeg names are accepted", (await put(A, sp(IA, sA2, u(), "jpg"))).ok);

// ═════════ student photos: read ═════════
check("A reads its own student's photo", await sees(A, f1));
check("Super Admin reads it (view only)", await sees(SA, f1));
check("B cannot read A's student photo", !(await sees(B, f1)));
check("B listing A's folder finds nothing", (await as(B, `select count(*)::int n from storage.objects where name like 'students/${IA}/%'`)).rows[0].n === 0);
check("a deactivated admin cannot read", !(await sees(OFF, f1)));
check("anon cannot read", !(await sees(null, f1, "anon")));

// ═════════ student photos: remove ═════════
check("Super Admin cannot remove a student photo", (await del(SA, f1)) === 0 && (await exists(f1)));
check("B cannot remove A's student photo", (await del(B, f1)) === 0 && (await exists(f1)));
check("no client can overwrite (update) a file", (await as(A, `update storage.objects set name = name where name = '${f1}' returning 1`)).rows?.length !== 1);

// ═════════ set_student_photo / clear_student_photo ═════════
check("students cannot be updated directly (photo_path)", (await as(A, `update students set photo_path = '${f1}' where id = '${sA}' returning 1`)).rows?.length !== 1);
let r = await as(A, `select set_student_photo('${sA}', '${f1}', '${f1t}') x`);
check("A sets the photo", r.ok && JSON.stringify(r.rows[0].x.old) === "[]", errOf(r));
check("audit: student_photo_set, no image in the log", (await audits("student_photo_set")) === 1
  && (await db.query(`select details from audit_logs where action = 'student_photo_set'`)).rows[0].details === null);
const prof = await val(A, `select student_profile('${sA}') p`);
check("student_profile has the photo path", prof.student.photo_path === f1, prof.student.photo_path);
const row = (await as(A, `select photo_thumb_path from student_list(p_inst => '${IA}') where id = '${sA}'`)).rows[0];
check("student_list has the thumbnail path", row?.photo_thumb_path === f1t, JSON.stringify(row));
check("student_list as Super Admin has it too", (await as(SA, `select photo_thumb_path from student_list(p_inst => '${IA}') where id = '${sA}'`)).rows[0]?.photo_thumb_path === f1t);

const f2 = sp(IA, sA), f2t = f2.replace(".webp", "-t.webp");
await put(A, f2); await put(A, f2t);
r = await as(A, `select set_student_photo('${sA}', '${f2}', '${f2t}') x`);
check("replace returns both old files to delete", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([f1, f1t]), errOf(r));
check("audit: student_photo_replace", (await audits("student_photo_replace")) === 1);
check("A deletes the old files after replace", (await del(A, f1)) === 1 && (await del(A, f1t)) === 1 && !(await exists(f1)));

check("set: a file that is not in the bucket → file_missing",
  /file_missing/.test(errOf(await as(A, `select set_student_photo('${sA}', '${sp(IA, sA)}', '${sp(IA, sA).replace(".webp", "-t.webp")}')`))));
const other = sp(IA, sA2), otherT = other.replace(".webp", "-t.webp"); await put(A, other); await put(A, otherT);
check("set: another student's file → invalid_path", /invalid_path/.test(errOf(await as(A, `select set_student_photo('${sA}', '${other}', '${otherT}')`))));
check("set: main and thumbnail swapped → invalid_path", /invalid_path/.test(errOf(await as(A, `select set_student_photo('${sA2}', '${otherT}', '${other}')`))));
check("set: null path → invalid_path", /invalid_path/.test(errOf(await as(A, `select set_student_photo('${sA2}', null, '${otherT}')`))));
check("Super Admin cannot set a student photo", /forbidden/.test(errOf(await as(SA, `select set_student_photo('${sA2}', '${other}', '${otherT}')`))));
check("B cannot set A's student photo", /not_found/.test(errOf(await as(B, `select set_student_photo('${sA2}', '${other}', '${otherT}')`))));
check("a deactivated admin cannot set", /forbidden/.test(errOf(await as(OFF, `select set_student_photo('${sA2}', '${other}', '${otherT}')`))));
check("anon cannot call set_student_photo", !(await as(null, `select set_student_photo('${sA2}', '${other}', '${otherT}')`, "anon")).ok);

check("Super Admin cannot remove a student photo (function)", /forbidden/.test(errOf(await as(SA, `select clear_student_photo('${sA}')`))));
r = await as(A, `select clear_student_photo('${sA}') x`);
check("A removes the photo: both files returned for deletion", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([f2, f2t]), errOf(r));
check("audit: student_photo_remove", (await audits("student_photo_remove")) === 1);
check("remove again → no_photo", /no_photo/.test(errOf(await as(A, `select clear_student_photo('${sA}')`))));
check("photo columns are empty after remove", (await db.query(`select photo_path, photo_thumb_path from students where id = '${sA}'`)).rows[0].photo_path === null);

// ═════════ logos ═════════
const lg = (inst, f = u()) => [`logos/${inst}/${f}.webp`, `logos/${inst}/${f}-pdf.png`];
const [l1, l1p] = lg(IA);
check("Super Admin adds a logo for A", (await put(SA, l1)).ok && (await put(SA, l1p)).ok);
check("A adds its own logo", (await put(A, lg(IA)[0])).ok);
check("B cannot add A's logo", !(await put(B, lg(IA)[0])).ok);
check("logo names other than .webp/.jpg/-pdf.png are refused", !(await put(A, `logos/${IA}/${u()}.png`)).ok);
check("A and Super Admin read A's logo; B does not", (await sees(A, l1)) && (await sees(SA, l1)) && !(await sees(B, l1)));
r = await as(SA, `select set_institution_logo('${IA}', '${l1}', '${l1p}') x`);
check("Super Admin sets A's logo", r.ok, errOf(r));
check("audit: institution_logo_set", (await audits("institution_logo_set")) === 1);
const iv = await val(SA, `select institution_view('${IA}') v`);
check("institution_view has the logo path", iv.profile.logo_path === l1, JSON.stringify(iv.profile));
const [l2, l2p] = lg(IA); await put(A, l2); await put(A, l2p);
r = await as(A, `select set_institution_logo('${IA}', '${l2}', '${l2p}') x`);
check("A replaces its logo; old logo + PNG returned", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([l1, l1p]), errOf(r));
check("A may delete the old logo files", (await del(A, l1)) === 1 && (await del(A, l1p)) === 1);
check("B cannot set A's logo", /forbidden/.test(errOf(await as(B, `select set_institution_logo('${IA}', '${l2}', '${l2p}')`))));
check("logo: PNG and display file swapped → invalid_path", /invalid_path/.test(errOf(await as(A, `select set_institution_logo('${IA}', '${l2p}', '${l2}')`))));
check("logo files of another institution → invalid_path", /invalid_path/.test(errOf(await as(SA, `select set_institution_logo('${IB}', '${l2}', '${l2p}')`))));
r = await as(SA, `select clear_institution_logo('${IA}') x`);
check("Super Admin removes A's logo", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([l2, l2p]), errOf(r));
check("audit: institution_logo_replace + institution_logo_remove", (await audits("institution_logo_replace")) === 1 && (await audits("institution_logo_remove")) === 1);
check("institutions cannot be updated directly (logo_path)", (await as(A, `update institutions set logo_path = 'x' where id = '${IA}' returning 1`)).rows?.length !== 1);

// ═════════ profile pictures ═════════
const av = (uid, f = u()) => [`avatars/${uid}/${f}.webp`, `avatars/${uid}/${f}-t.webp`];
const [a1, a1t] = av(A);
check("A adds its own profile picture", (await put(A, a1)).ok && (await put(A, a1t)).ok);
check("A cannot add a picture for B", !(await put(A, av(B)[0])).ok);
check("only the owner reads a profile picture (not B, not Super Admin)", (await sees(A, a1)) && !(await sees(B, a1)) && !(await sees(SA, a1)));
r = await as(A, `select set_my_avatar('${a1}', '${a1t}') x`);
check("A sets its picture", r.ok, errOf(r));
check("audit: avatar_set (institution of the admin)", (await db.query(`select institution_id from audit_logs where action = 'avatar_set'`)).rows[0]?.institution_id === IA);
check("B cannot point its profile at A's files", /invalid_path/.test(errOf(await as(B, `select set_my_avatar('${a1}', '${a1t}')`))));
const [s1, s1t] = av(SA); await put(SA, s1); await put(SA, s1t);
check("Super Admin sets its own picture", (await as(SA, `select set_my_avatar('${s1}', '${s1t}')`)).ok);
check("profiles cannot be updated directly (avatar_path)", (await as(A, `update profiles set avatar_path = 'x' where id = '${A}' returning 1`)).rows?.length !== 1);
r = await as(A, `select clear_my_avatar() x`);
check("A removes its picture", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([a1, a1t]), errOf(r));
check("a deactivated user cannot set a picture", /forbidden/.test(errOf(await as(OFF, `select set_my_avatar('${a1}', '${a1t}')`))));

// ═════════ 033 (6d): CMS logo in platform/ ═════════
{
  const pl = `platform/${u()}.webp`;
  let r = await put(A, pl);
  check("033: an Institution Admin cannot add a platform/ file", !r.ok, errOf(r));
  r = await put(OFF, `platform/${u()}.webp`);
  check("033: an inactive admin cannot add a platform/ file", !r.ok, errOf(r));
  r = await put(SA, `platform/${u()}/x.webp`);
  check("033: a platform/ name with a sub-folder is refused", !r.ok, errOf(r));
  r = await put(SA, `platform/${u()}-pdf.png`);
  check("033: a platform/ PNG is refused (webp / jpg only)", !r.ok, errOf(r));
  r = await put(SA, pl);
  check("033: the Super Admin adds a platform/ file", r.ok, errOf(r));
  check("033: the Super Admin reads it", await sees(SA, pl));
  check("033: every active Institution Admin reads it (A and B)", (await sees(A, pl)) && (await sees(B, pl)));
  check("033: an inactive admin cannot read it", !(await sees(OFF, pl)));
  check("033: anon cannot read it", !(await sees(null, pl, "anon")));
  check("033: an Institution Admin cannot delete it", (await del(A, pl)) === 0);
  check("033: …and it is still there", await exists(pl));
  const pl2 = `platform/${u()}.jpg`;
  check("033: a second platform/ file (jpg)", (await put(SA, pl2)).ok);
  check("033: the Super Admin deletes it", (await del(SA, pl2)) === 1);
}

// ═════════ helpers are not callable by clients ═════════
check("_media_exists is not callable by clients", !(await as(A, `select _media_exists('${f1}')`)).ok);
check("_media_audit is not callable by clients", !(await as(A, `select _media_audit('${IA}', 'x', 'y', 'z')`)).ok);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
