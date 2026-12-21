// Migration 028: existing students onboarding — the "existing student" admission mode and the bulk import
// (per-row checks, natural-key skip, idempotent batch, past-month tick, previous balance, audit, isolation).
// 035: no section/roll, new natural key (class + name + father's name, else + phone), IDs instead of IMP codes.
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

const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 600))); };
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const errOf = (r) => (r.ok ? "ok" : r.err);
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const count = async (sql) => Number((await db.query(sql)).rows[0].n);
const owed = async (sid) => (await db.query(`select to_char(o.period,'YYYY-MM') p, o.amount_due::text a from fee_obligations o
  where o.student_id = '${sid}' order by o.period, o.amount_due`)).rows.map((x) => `${x.p}:${x.a}`).join(",");
const q = (s) => s.replace(/'/g, "''");
const J = (rows) => `'${q(JSON.stringify(rows))}'::jsonb`;
const preview = (uid, rows) => as(uid, "authenticated", `select preview_student_import(${J(rows)}) p`);
const doImport = (uid, rows, total, pastOk, req = crypto.randomUUID(), note = "Imported previous balance") =>
  as(uid, "authenticated", `select import_students(${J(rows)}, '${q(note)}', ${total === null ? "null" : total}, ${pastOk}, '${req}') r`);

// ───────── setup (today = 20 May 2026) ─────────
await clock("2026-05-20");
const c10 = await val(A, `select create_class('Class 10', 'দশম শ্রেণি')`);
const c11 = await val(A, `select create_class('Class 11')`);
const c12 = await val(A, `select create_class('Class 12')`);
const tuition = await val(A, `select create_fee_type('Monthly Tuition Fee', 'monthly', 1500, 'মাসিক বেতন')`);
const lab = await val(A, `select create_fee_type('Lab Fee', 'monthly', 200)`);
const adm = await val(A, `select create_fee_type('Admission & Registration', 'one_time', 3000, null, true)`);
const exam = await val(A, `select create_fee_type('Exam Fee', 'one_time', 500)`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1500"},{"fee_type_id":"${adm}","amount":"3000"},{"fee_type_id":"${exam}","amount":"500"}]')`);
await val(A, `select set_class_fees('${c11}', '[{"fee_type_id":"${tuition}","amount":"1800"},{"fee_type_id":"${lab}","amount":"200"}]')`);
const cB = await val(B, `select create_class('Class 10')`);

// ═════════ 1. existing-student mode (one student) ═════════
let r = await as(A, "authenticated", `select preview_admission('${c10}', date '2024-01-15', p_existing => true) p`);
check("preview (existing): fees from the current month, no admission fee", r.ok && r.rows[0].p.fees_from === "2026-05-01"
  && r.rows[0].p.total === "2000.00" && r.rows[0].p.existing === true
  && !JSON.stringify(r.rows[0].p.months).includes("Admission"), errOf(r) + JSON.stringify(r.rows?.[0]?.p));
const e1 = await val(A, `select create_student('E-1', 'Old Student', '${c10}', 'A', 7, p_admitted_on => date '2024-01-15', p_existing => true, p_father_name => 'Haris Mia')`);
check("existing student: admission date kept as given", (await db.query(`select admitted_on::text d from students where id = '${e1}'`)).rows[0].d === "2024-01-15");
check("…only this month's tuition + the class's other one-time fee, no admission fee", (await owed(e1)) === "2026-05:500.00,2026-05:1500.00", await owed(e1));
check("…no admission-only assignment at all", await count(`select count(*) n from fee_assignments where student_id = '${e1}' and fee_type_id = '${adm}'`) === 0);
let a = (await db.query(`select details from audit_logs where action = 'student_create' and entity_id = '${e1}'`)).rows[0]?.details;
check("audit marks the admission as an existing student", a?.existing === true && a?.fees_from === "2026-05-01", JSON.stringify(a));
r = await as(A, "authenticated", `select create_student('E-2', 'Explicit', '${c10}', p_admitted_on => date '2025-01-01', p_existing => true,
  p_fees => '[{"fee_type_id":"${adm}","amount":"3000"}]')`);
check("existing mode refuses an admission-only fee listed by hand", !r.ok && /admission_only/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select create_student('E-3', 'Backfilled', '${c11}', p_admitted_on => date '2026-01-10', p_existing => true, p_fees_from => date '2026-03-01')`);
check("existing mode + a past fee start still needs the confirmed preview total", !r.ok && /backfill_changed/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select create_student('E-3', 'Backfilled', '${c11}', p_admitted_on => date '2026-01-10', p_existing => true, p_fees_from => date '2026-03-01', p_backfill_total => 6000) id`);
check("…and works with it (Mar–May × 2,000)", r.ok && (await owed(r.rows[0].id)).split(",").length === 6, errOf(r));
r = await as(A, "authenticated", `select create_student('E-4', 'New Kid', '${c10}', p_admitted_on => date '2026-05-02') id`);
check("normal admission is unchanged (admission fee charged)", r.ok && (await owed(r.rows[0].id)).includes("3000.00"), errOf(r));
r = await as(A, "authenticated", `select create_student('E-5', 'Old call shape', '${c11}', 'A', 1, null, null, null, date '2026-05-01', false, null, null, null) id`);
check("the 13-argument call shape still works", r.ok, errOf(r));

// ═════════ 2. preview: per-row errors ═════════
// 035: no section/roll; father's name, mother's name, student's phone; "already there" = class + name + father's name,
// or class + name + a phone when there is no father's name.
const good = { name: "Rahim Uddin", class: "Class 10", father_name: "Abdul Karim", phone: "01712-345678", fee_start: "2026-05" };
const rows = [
  good,                                                                                 // 1 ok
  { name: "করিম", class: "দশম শ্রেণি", student_phone: "01812345678", fee_start: "2026-05", previous_balance: "2500" }, // 2 ok (bn class name)
  { name: "", class: "Class 10", fee_start: "2026-05" },                                // 3 name_required
  { name: "X", class: "Class 10", fee_start: "2026-05" },                               // 4 invalid_name
  { name: "Nobody", class: "Class 99", fee_start: "2026-05" },                          // 5 unknown_class
  { name: "Nobody", class: "Class 10", father_name: "F".repeat(101), fee_start: "2026-05" }, // 6 invalid_father_name
  { name: "Nobody", class: "Class 10", student_phone: "123", fee_start: "2026-05" },     // 7 invalid_student_phone
  { name: "Nobody", class: "Class 10", phone: "123", fee_start: "2026-05" },            // 8 invalid_phone
  { name: "Nobody", class: "Class 10", fee_start: "" },                                 // 9 fee_start_required
  { name: "Nobody", class: "Class 10", fee_start: "2026-07" },                          // 10 invalid_month (after next month)
  { name: "Nobody", class: "Class 10", fee_start: "2026-13" },                          // 11 invalid_month
  { name: "Nobody", class: "Class 10", fee_start: "2026-03", admitted_on: "2026-04-10" }, // 12 before_admission
  { name: "Nobody", class: "Class 10", fee_start: "2026-05", admitted_on: "2026-02-30" }, // 13 invalid_admitted_on
  { name: "Nobody", class: "Class 10", fee_start: "2026-05", admitted_on: "2026-06-01" }, // 14 invalid_admitted_on (future)
  { name: "Nobody", class: "Class 10", fee_start: "2026-05", monthly_fee: "-5" },       // 15 invalid_amount
  { name: "Nobody", class: "Class 11", fee_start: "2026-05", monthly_fee: "1000" },     // 16 monthly_fee_ambiguous
  { name: "Nobody", class: "Class 12", fee_start: "2026-05", monthly_fee: "1000" },     // 17 no_monthly_fee
  { name: "Nobody", class: "Class 10", fee_start: "2026-05", previous_balance: "1,000" }, // 18 invalid_balance
  { name: "Twin", class: "Class 10", father_name: "Kamal", fee_start: "2026-05" },      // 19 duplicate_row
  { name: "twin ", class: "class 10", father_name: "kamal ", fee_start: "2026-05" },    // 20 duplicate_row (case/space)
  { name: "Coder", class: "Class 10", fee_start: "2026-05", code: "E-1" },              // 21 duplicate_student_code (old number)
  { name: "Code A", class: "Class 10", fee_start: "2026-05", code: "Z-1" },             // 22 duplicate_code_in_file
  { name: "Code B", class: "Class 10", fee_start: "2026-05", code: "z-1" },             // 23 duplicate_code_in_file
  { name: "old student", class: "Class 10", father_name: "haris  mia", fee_start: "2026-05" }, // 24 already there (E-1)
  { name: "No Key", class: "Class 10", fee_start: "2026-05", section: "A", roll: "3" }, // 25 ok, no key (section/roll ignored)
];
r = await preview(A, rows);
const P = r.rows?.[0]?.p;
const err = (line) => P.rows.find((x) => x.line === line)?.error ?? null;
check("preview runs", r.ok, errOf(r));
const want = { 1: null, 2: null, 3: "name_required", 4: "invalid_name", 5: "unknown_class", 6: "invalid_father_name",
  7: "invalid_student_phone", 8: "invalid_phone", 9: "fee_start_required", 10: "invalid_month", 11: "invalid_month", 12: "before_admission",
  13: "invalid_admitted_on", 14: "invalid_admitted_on", 15: "invalid_amount", 16: "monthly_fee_ambiguous", 17: "no_monthly_fee",
  18: "invalid_balance", 19: "duplicate_row", 20: "duplicate_row", 21: "duplicate_student_code", 22: "duplicate_code_in_file",
  23: "duplicate_code_in_file", 24: null, 25: null };
for (const [line, e] of Object.entries(want)) check(`row ${line}: ${e ?? "ok"}`, err(Number(line)) === e, JSON.stringify(P.rows.find((x) => x.line === Number(line))));
check("row 24 is 'already there' (class + name + father's name, case and spaces ignored)", P.rows[23].existing === true);
check("row 25 has no key (no father's name, no phone): flagged, never matched", P.rows[24].unkeyed === true && P.rows[24].existing === false && P.rows[0].unkeyed === false);
check("row 1: phone normalised, admission date = fee start month's 1st… capped at today", P.rows[0].phone === "01712345678" && P.rows[0].admitted_on === "2026-05-01" && P.rows[0].father_name === "Abdul Karim", JSON.stringify(P.rows[0]));
check("row 2: Bengali class name matched; per month = class monthly only; student phone kept", P.rows[1].class_id === c10 && P.rows[1].per_month === "1500.00" && P.rows[1].student_phone === "01812345678", JSON.stringify(P.rows[1]));
check("summary counts", P.count === 25 && P.new === 3 && P.existing === 1 && P.errors === 21 && P.unkeyed === 1, JSON.stringify({ ...P, rows: undefined }));
check("summary totals (3 × 1,500 + 2,500 previous balance)", P.charges === "4500.00" && P.opening === "2500.00" && P.total === "7000.00", JSON.stringify({ ...P, rows: undefined }));
r = await doImport(A, rows, 7000, false);
check("any error refuses the whole batch", !r.ok && /rows_invalid/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_student_import('[]'::jsonb)`);
check("no rows → refused", !r.ok && /no_rows/.test(r.err), errOf(r));
r = await preview(A, Array.from({ length: 501 }, (_, i) => ({ ...good, father_name: `Father ${i}` })));
check("more than 500 rows → refused", !r.ok && /too_many_rows/.test(r.err), errOf(r));

// ═════════ 3. import: past months, totals, previous balance, IDs ═════════
const batch = [
  { name: "Rahim Uddin", class: "Class 10", father_name: "Abdul Karim", phone: "01712345678", fee_start: "2026-05" },
  { name: "Karim", class: "দশম শ্রেণি", father_name: "Rahman", mother_name: "Rokeya", student_phone: "01812345678", fee_start: "2026-03", admitted_on: "2025-01-10", previous_balance: "2500" },
  { name: "Selina", class: "Class 11", father_name: "Selim", fee_start: "2026-06", code: "S-500" },
  { name: "Lab Only", class: "Class 12", phone: "01912345678", fee_start: "2026-05" },
  { name: "Cheaper", class: "Class 10", father_name: "Nur", fee_start: "2026-04", monthly_fee: "1200.50" },
];
r = await preview(A, batch);
const P2 = r.rows[0].p;
check("preview: 5 new, no errors", P2.new === 5 && P2.errors === 0 && P2.unkeyed === 0, JSON.stringify(P2.rows.map((x) => x.error)));
check("past months listed: Mar–Apr, 2 rows, 1,500×2 + 1,200.50×1", P2.past_rows === 2 && P2.past_from === "2026-03-01" && P2.past_to === "2026-04-01"
  && P2.past_total === "4200.50", JSON.stringify({ ...P2, rows: undefined }));
// charges: Rahim 1,500; Karim 3×1,500 = 4,500; Selina 0 (June); Lab Only 0; Cheaper 2 × 1,200.50 = 2,401
check("charges = 8,401.00, opening 2,500, total 10,901.00", P2.charges === "8401.00" && P2.opening === "2500.00" && P2.total === "10901.00", JSON.stringify({ ...P2, rows: undefined }));
r = await doImport(A, batch, 10901, false);
check("past months without the tick → refused", !r.ok && /past_not_confirmed/.test(r.err), errOf(r));
r = await doImport(A, batch, 10000, true);
check("a total different from the preview → refused", !r.ok && /preview_changed/.test(r.err), errOf(r));
r = await doImport(A, batch, null, true);
check("no total → refused", !r.ok && /preview_changed/.test(r.err), errOf(r));
const REQ = crypto.randomUUID();
check("nothing written by the refused calls", await count(`select count(*) n from students where full_name = 'Karim'`) === 0);
const before26 = (await db.query(`select max(student_no) m from students where institution_id = '${IA}' and student_no like '0126%'`)).rows[0].m;
r = await doImport(A, batch, 10901, true, REQ);
check("import works", r.ok && r.rows[0].r.created === 5 && r.rows[0].r.skipped === 0 && r.rows[0].r.total === "10901.00", errOf(r) + JSON.stringify(r.rows?.[0]?.r));
const sid = async (name) => (await db.query(`select id from students where full_name = '${q(name)}'`)).rows[0]?.id;
const rahim = await sid("Rahim Uddin"), karim = await sid("Karim"), selina = await sid("Selina"), labOnly = await sid("Lab Only"), cheap = await sid("Cheaper");
check("Rahim: this month only, no admission/exam fee", (await owed(rahim)) === "2026-05:1500.00", await owed(rahim));
check("Karim: previous balance in the month before admission, then Mar–May", (await owed(karim)) === "2024-12:2500.00,2026-03:1500.00,2026-04:1500.00,2026-05:1500.00", await owed(karim));
check("Karim: admission date and the new fields stored as given", JSON.stringify((await db.query(`select admitted_on::text d, father_name f, mother_name m, student_phone p from students where id = '${karim}'`)).rows[0])
  === JSON.stringify({ d: "2025-01-10", f: "Rahman", m: "Rokeya", p: "01812345678" }));
check("Selina (fees from June): nothing yet, both class monthly fees assigned from June",
  (await owed(selina)) === "" && await count(`select count(*) n from fee_assignments where student_id = '${selina}' and start_month = '2026-06-01'`) === 2, await owed(selina));
check("Selina keeps her old number", (await db.query(`select student_code c from students where id = '${selina}'`)).rows[0].c === "S-500");
check("Class without monthly fees: student created, nothing charged", labOnly && (await owed(labOnly)) === "");
check("Cheaper: own monthly fee Apr–May", (await owed(cheap)) === "2026-04:1200.50,2026-05:1200.50", await owed(cheap));
const ids = (await db.query(`select full_name n, student_no s, student_code c from students where id in ('${rahim}','${karim}','${selina}','${labOnly}','${cheap}')`)).rows;
const idOf = (n) => ids.find((x) => x.n === n).s;
check("no invented old numbers (no more IMP-0001); only the file's own", ids.filter((x) => x.c !== null).map((x) => x.c).join() === "S-500", JSON.stringify(ids));
check("Karim (admitted 2025) gets 01-25-0001", idOf("Karim") === "01250001", JSON.stringify(ids));
const n26 = ["Rahim Uddin", "Selina", "Lab Only", "Cheaper"].map(idOf);
check("2026 admissions: consecutive serials after the earlier ones, in file order", n26.every((x, i) => Number(x) === Number(before26) + 1 + i), JSON.stringify({ before26, n26 }));
check("result names the first and last ID", r.rows[0].r.first_no === [...n26, idOf("Karim")].sort()[0] && r.rows[0].r.last_no === [...n26].sort().at(-1), JSON.stringify(r.rows[0].r));
check("batch id kept on each admission row", await count(`select count(*) n from student_class_history where batch_id = '${REQ}' and kind = 'admission'`) === 5);
check("one audit row per student (existing, import id, ID, previous balance)", await count(`select count(*) n from audit_logs where action = 'student_create'
  and details->>'import' = '${REQ}' and details->>'existing' = 'true' and details->>'student_no' ~ '^[0-9]{8}$'`) === 5
  && (await db.query(`select details->>'previous_balance' b from audit_logs where action = 'student_create' and entity_id = '${karim}'`)).rows[0].b === "2500.00");
a = (await db.query(`select details from audit_logs where action = 'student_import'`)).rows;
check("one summary audit row for the batch", a.length === 1 && a[0].details.created === 5 && a[0].details.request === REQ, JSON.stringify(a));

// ═════════ 4. idempotency ═════════
r = await doImport(A, batch, 10901, true, REQ);
check("same request id → same result, nothing new", r.ok && r.rows[0].r.created === 5 && await count(`select count(*) n from students where institution_id = '${IA}'`) === 9, errOf(r));
r = await preview(A, batch);
check("same file again: every row 'already there', nothing to create", r.ok && r.rows[0].p.new === 0 && r.rows[0].p.existing === 5 && r.rows[0].p.errors === 0 && r.rows[0].p.total === "0.00", JSON.stringify(r.rows?.[0]?.p && { ...r.rows[0].p, rows: undefined }));
r = await doImport(A, batch, 0, false);
check("…a new import of it creates nothing (no tick needed)", r.ok && r.rows[0].r.created === 0 && r.rows[0].r.skipped === 5 && await count(`select count(*) n from students where institution_id = '${IA}'`) === 9, errOf(r));
r = await doImport(A, [...batch, { name: "Newcomer", class: "Class 10", father_name: "Newman", fee_start: "2026-05" }], 1500, false);
const nc = (await db.query(`select student_code c, student_no s from students where full_name = 'Newcomer'`)).rows[0];
check("file with one new row added: only that row is created (ID, no old number)", r.ok && r.rows[0].r.created === 1 && nc.c === null && /^0126\d{4}$/.test(nc.s), errOf(r) + JSON.stringify(nc));
r = await preview(A, [{ name: "Rahim Uddin", class: "Class 10", father_name: "Someone Else", fee_start: "2026-05" }]);
check("same name, another father's name: a different student", r.ok && r.rows[0].p.new === 1);
r = await preview(A, [{ name: "lab only", class: "Class 12", student_phone: "019-1234-5678", fee_start: "2026-05" }]);
check("no father's name: the phone matches (student's phone against the stored guardian phone)", r.ok && r.rows[0].p.existing === 1, JSON.stringify(r.rows?.[0]?.p?.rows));
r = await preview(A, [{ name: "Rahim Uddin", class: "Class 10", fee_start: "2026-05" }]);
check("no key at all: never matched, counted as unkeyed", r.ok && r.rows[0].p.new === 1 && r.rows[0].p.unkeyed === 1);

// ═════════ 5. access ═════════
r = await preview(B, [{ name: "Rahim Uddin", class: "Class 10", father_name: "Abdul Karim", fee_start: "2026-05" }]);
check("institution B sees only its own students and classes", r.ok && r.rows[0].p.new === 1 && r.rows[0].p.rows[0].class_id === cB, JSON.stringify(r.rows?.[0]?.p?.rows));
r = await preview(SA, batch);
check("Super Admin cannot preview an import (no institution)", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await doImport(SA, batch, 0, false);
check("Super Admin cannot import", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, "anon", `select preview_student_import('[{}]'::jsonb)`);
check("anon cannot call it", !r.ok && /permission denied/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select _import_rows('${IA}', '[{}]'::jsonb)`);
check("the helper is not callable directly", !r.ok && /permission denied/.test(r.err), errOf(r));
r = await as(A, "authenticated", `insert into bulk_requests (id, institution_id, kind, result) values ('${crypto.randomUUID()}', '${IA}', 'student_import', '{}')`);
check("bulk_requests stays write-protected", !r.ok, errOf(r));
r = await doImport(A, [{ name: "Ghost", class: "Class 10", fee_start: "2026-05" }], 1500, false, crypto.randomUUID(), "x");
check("note shorter than 3 characters → refused", !r.ok && /invalid_note/.test(r.err), errOf(r));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
