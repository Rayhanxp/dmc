// Migration 035: Student ID (IIYYSSSS) — institution number, backfill of existing students, assignment on every insert
// path, serial per institution-year, limits, immutability, counter table locked away, new fields, search, Super Admin list.
// Simultaneous admissions on a real Postgres: concurrency.test.mjs.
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
const files = readdirSync(dir).sort();
const M035 = files.find((f) => f.startsWith("035_"));
for (const f of files.filter((f) => f < M035)) await db.exec(readFileSync(dir + f, "utf8"));

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 600))); };
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const errOf = (r) => (r.ok ? "ok" : r.err);
const owner = (sql) => db.query(sql).then((x) => ({ ok: true, rows: x.rows }), (e) => ({ ok: false, err: e.message }));
const no = async (id) => (await db.query(`select student_no s from students where id = '${id}'`)).rows[0]?.s;
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);

// ───────── before 035: two institutions with students (the backfill) ─────────
const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','A','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','DMC-001'),('${IB}','Inst B','WTI-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');
 insert into students (institution_id, student_code, full_name, admitted_on, created_at) values
   ('${IA}', 'OLD-3', 'Third 2025',  '2025-03-01', now()),
   ('${IA}', 'OLD-1', 'First 2025',  '2025-01-05', now()),
   ('${IA}', 'OLD-2', 'Second 2025', '2025-01-05', now() + interval '1 second'),
   ('${IA}', 'OLD-4', 'Only 2024',   '2024-06-01', now()),
   ('${IB}', 'OLD-1', 'B 2025',      '2025-02-02', now());`);
await db.exec(readFileSync(dir + M035, "utf8"));
for (const f of files.filter((f) => f > M035)) await db.exec(readFileSync(dir + f, "utf8"));

let r = await owner(`select student_code c, student_no s from students order by student_no`);
const byCode = (inst, c) => r.rows.find((x) => x.c === c && x.s.startsWith(inst))?.s;
check("backfill: every existing student has an ID", r.rows.length === 5 && r.rows.every((x) => /^\d{8}$/.test(x.s)), JSON.stringify(r.rows));
check("backfill: admission order inside each institution-year (date, then created_at)",
  byCode("01", "OLD-1") === "01250001" && byCode("01", "OLD-2") === "01250002" && byCode("01", "OLD-3") === "01250003" && byCode("01", "OLD-4") === "01240001", JSON.stringify(r.rows));
check("backfill: the other institution starts at its own 0001 (II = 02)", byCode("02", "OLD-1") === "02250001", JSON.stringify(r.rows));
check("backfill: old codes kept as the old number", r.rows.filter((x) => x.c === "OLD-1").length === 2);
r = await owner(`select institution_id::text i, yy, last_serial n from student_no_counters order by 1, 2`);
check("backfill: counters set to the highest serial", JSON.stringify(r.rows) === JSON.stringify([
  { i: IA, yy: 24, n: 1 }, { i: IA, yy: 25, n: 3 }, { i: IB, yy: 25, n: 1 }]), JSON.stringify(r.rows));
r = await owner(`select code, id_no from institutions order by code`);
check("institution number = the 3 digits of the code", JSON.stringify(r.rows) === JSON.stringify([{ code: "DMC-001", id_no: 1 }, { code: "WTI-002", id_no: 2 }]), JSON.stringify(r.rows));

// ───────── institution number rules ─────────
r = await as(SA, "authenticated", `select create_institution('Clash', 'ABC-001', 'Dhaka')`);
check("a code whose number is already used is refused", !r.ok && /institution_number_unavailable/.test(r.err), errOf(r));
r = await as(SA, "authenticated", `select create_institution('Too big', 'ABC-100', 'Dhaka')`);
check("number 100 or more is refused (max 99 institutions)", !r.ok && /institution_number_unavailable/.test(r.err), errOf(r));
r = await as(SA, "authenticated", `select create_institution('Zero', 'ABC-000', 'Dhaka')`);
check("number 000 is refused", !r.ok && /institution_number_unavailable/.test(r.err), errOf(r));
r = await as(SA, "authenticated", `select create_institution('Same code', 'DMC-001', 'Dhaka')`);
check("the same code again is still reported as a duplicate code", !r.ok && /institutions_code_key/.test(r.err), errOf(r));
r = await as(SA, "authenticated", `select create_institution('Ninety Nine', 'NNC-099', 'Dhaka') id`);
check("number 099 works", r.ok && (await owner(`select id_no from institutions where code = 'NNC-099'`)).rows[0].id_no === 99, errOf(r));
const I99 = r.rows?.[0]?.id;
r = await owner(`update institutions set id_no = 7 where id = '${IA}'`);
check("institution number cannot be changed (even by the owner)", !r.ok && /immutable/.test(r.err), errOf(r));
r = await owner(`insert into institutions (name, code, id_no) values ('Sneaky', 'SNK-005', 42) returning id_no`);
check("a given number is ignored: it always comes from the code", r.ok && r.rows[0].id_no === 5, errOf(r));

// ───────── assignment ─────────
await clock("2026-05-20");
const c10 = await val(A, `select create_class('Class 10')`);
const cB = await val(B, `select create_class('Class 10')`);
const s1 = await val(A, `select create_student(null, 'New One', '${c10}', p_father_name => 'Father One', p_mother_name => 'Mother One', p_student_phone => '+880 1812-345678')`);
const s2 = await val(A, `select create_student(null, 'New Two', '${c10}')`);
check("new admission: 01-26-0001, then 0002 (II from code, YY from admission date)", (await no(s1)) === "01260001" && (await no(s2)) === "01260002", `${await no(s1)} ${await no(s2)}`);
const old = await val(A, `select create_student(null, 'Old Comer', '${c10}', p_admitted_on => date '2024-09-01', p_existing => true)`);
check("'old student' admitted in 2024: 01-24-0002 (after the backfilled 2024 one)", (await no(old)) === "01240002", await no(old));
const b1 = await val(B, `select create_student(null, 'B New', '${cB}')`);
check("other institution: its own number and serial (02-26-0001)", (await no(b1)) === "02260001", await no(b1));
r = await owner(`select father_name f, mother_name m, student_phone p, student_code c from students where id = '${s1}'`);
check("new fields stored; phone normalised; no old number", JSON.stringify(r.rows[0]) === JSON.stringify({ f: "Father One", m: "Mother One", p: "01812345678", c: null }), JSON.stringify(r.rows));
r = await as(A, "authenticated", `select create_student(null, 'Bad Phone', '${c10}', p_student_phone => '1234')`);
check("student phone must be 01XXXXXXXXX", !r.ok && /invalid_student_phone/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select create_student(null, 'Long Father', '${c10}', p_father_name => '${"F".repeat(101)}')`);
check("father's name ≤ 100 characters", !r.ok && /invalid_father_name/.test(r.err), errOf(r));
check("a refused admission uses no serial (counter rolled back)", (await owner(`select last_serial n from student_no_counters where institution_id = '${IA}' and yy = 26`)).rows[0].n === 2);
const s3 = await val(A, `select create_student('MAN-1', 'With Old No', '${c10}')`);
check("an old number can still be given; the ID is still automatic", (await no(s3)) === "01260003");
r = await as(A, "authenticated", `select create_student('man-1', 'Dup Old No', '${c10}')`);
check("old numbers stay unique per institution (case ignored)", !r.ok && /duplicate_student_code/.test(r.err), errOf(r));
r = await owner(`select details from audit_logs where action = 'student_create' and entity_id = '${s1}'`);
check("admission audit carries the ID and father's name", r.rows[0]?.details.student_no === "01260001" && r.rows[0]?.details.father_name === "Father One", JSON.stringify(r.rows));
r = await owner(`insert into students (institution_id, full_name) values ('${I99}', 'Direct Insert') returning student_no`);
check("any insert path gets an ID (owner direct insert, institution 99)", r.ok && r.rows[0].student_no === "99260001", errOf(r));

// ───────── limits ─────────
await owner(`update student_no_counters set last_serial = 9999 where institution_id = '${IB}' and yy = 26`);
r = await as(B, "authenticated", `select create_student(null, 'One Too Many', '${cB}')`);
check("serial past 9999 → refused (student_no_exhausted), nothing created", !r.ok && /student_no_exhausted/.test(r.err)
  && (await owner(`select count(*)::int n from students where full_name = 'One Too Many'`)).rows[0].n === 0, errOf(r));
await owner(`update student_no_counters set last_serial = 1 where institution_id = '${IB}' and yy = 26`);
r = await owner(`select _next_student_no('${IA}', date '1999-12-31')`);
check("admission before 2000 → refused (YY would be ambiguous)", !r.ok && /invalid_admitted_on/.test(r.err), errOf(r));

// ───────── immutability & uniqueness ─────────
r = await owner(`update students set student_no = '01269999' where id = '${s1}'`);
check("the ID cannot be changed (owner)", !r.ok && /immutable/.test(r.err), errOf(r));
r = await as(null, "service_role", `update students set student_no = '01269999' where id = '${s1}'`);
check("…nor by service_role", !r.ok, errOf(r));
r = await as(A, "authenticated", `update students set student_no = '01269999' where id = '${s1}'`);
check("…nor by the Institution Admin", !r.ok, errOf(r));
await as(A, "authenticated", `select update_student('${s1}', null, 'New One Renamed', 'Father One', 'Mother One', '01812345678', null, null, date '2026-05-20')`);
check("editing the student keeps the ID", (await no(s1)) === "01260001" && (await owner(`select full_name n from students where id = '${s1}'`)).rows[0].n === "New One Renamed");
r = await owner(`insert into students (institution_id, full_name, student_no) values ('${IB}', 'Copy', '01260001')`);
check("IDs are unique across institutions (unique index)", !r.ok && /students_student_no_key/.test(r.err), errOf(r));
r = await owner(`insert into students (institution_id, full_name, student_no) values ('${IB}', 'Bad', '1234')`);
check("ID format is 8 digits", !r.ok && /students_student_no_format/.test(r.err), errOf(r));

// ───────── the counter table is locked away ─────────
for (const [who, uid, role] of [["Institution Admin", A, "authenticated"], ["Super Admin", SA, "authenticated"], ["anon", null, "anon"], ["service_role", null, "service_role"]]) {
  r = await as(uid, role, `select * from student_no_counters`);
  check(`${who} cannot read the counters`, !r.ok && /permission denied/.test(r.err), errOf(r));
  r = await as(uid, role, `update student_no_counters set last_serial = 0`);
  check(`${who} cannot change the counters`, !r.ok && /permission denied/.test(r.err), errOf(r));
}
check("the counter table has RLS on (no policy, no grant)", (await owner(`select relrowsecurity r from pg_class where oid = 'public.student_no_counters'::regclass`)).rows[0].r === true
  && (await owner(`select count(*)::int n from pg_policies where tablename = 'student_no_counters'`)).rows[0].n === 0);
r = await as(A, "authenticated", `select _next_student_no('${IA}', date '2026-01-01')`);
check("the ID helper is not callable directly", !r.ok && /permission denied/.test(r.err), errOf(r));

// ───────── search & lists ─────────
await as(A, "authenticated", `select update_student('${s2}', null, 'New Two', null, null, null, '01712345678', null, date '2026-05-20')`);
r = await as(A, "authenticated", `select full_name from student_list(p_q => '01-26-0002')`);
check("search by the grouped ID (01-26-0002)", r.ok && r.rows.length === 1 && r.rows[0].full_name === "New Two", errOf(r) + JSON.stringify(r.rows));
r = await as(A, "authenticated", `select full_name from student_list(p_q => '01260001')`);
check("search by the plain ID", r.rows?.length === 1 && r.rows[0].full_name === "New One Renamed", JSON.stringify(r.rows));
r = await as(A, "authenticated", `select full_name from student_list(p_q => '01812-345678')`);
check("search by the student's phone", r.rows?.length === 1 && r.rows[0].full_name === "New One Renamed", JSON.stringify(r.rows));
r = await as(A, "authenticated", `select full_name from student_list(p_q => 'old-2')`);
check("search by the old number", r.rows?.length === 1 && r.rows[0].full_name === "Second 2025", JSON.stringify(r.rows));
r = await as(A, "authenticated", `select student_no, father_name, student_phone from student_list(p_q => 'New One')`);
check("the list returns ID, father's name, student phone", r.rows?.[0]?.student_no === "01260001" && r.rows[0].father_name === "Father One" && r.rows[0].student_phone === "01812345678", JSON.stringify(r.rows));
r = await as(SA, "authenticated", `select * from sa_student_list(p_q => '01812345678')`);
check("Super Admin: phone search works", r.ok && r.rows.length === 1 && r.rows[0].student_no === "01260001", errOf(r) + JSON.stringify(r.rows));
check("Super Admin list never returns a phone", r.ok && !Object.keys(r.rows[0]).some((k) => /phone/.test(k)), JSON.stringify(r.rows[0]));
r = await as(SA, "authenticated", `select full_name from sa_student_list(p_q => '02-26-0001')`);
check("Super Admin: search by ID across institutions", r.rows?.length === 1 && r.rows[0].full_name === "B New", JSON.stringify(r.rows));
r = await as(B, "authenticated", `select count(*)::int n from student_list(p_q => '01260001')`);
check("another institution's ID is not found by B", r.rows?.[0]?.n === 0);
r = await as(A, "authenticated", `select collect_options('${s1}') o`);
check("collect, statement and profile carry the ID", r.rows?.[0]?.o.student.student_no === "01260001"
  && (await val(A, `select student_statement('${s1}') s`)).student.student_no === "01260001"
  && (await val(A, `select student_profile('${s1}') s`)).student.student_no === "01260001");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
