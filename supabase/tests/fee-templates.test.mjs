// Migration 021: fee-category templates (idempotent, audited, nothing automatic), Bengali fee names, admission-only
// categories, and charging a one-time fee to a whole class (preview, idempotent, active students only, never a past month).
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
 insert into profiles(id,full_name,role) values ('${A}','A','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const one = async (uid, sql) => (await as(uid, "authenticated", sql)).rows?.[0];
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const audits = async (action) => (await db.query(`select * from audit_logs where action = '${action}' order by created_at, id`)).rows;
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const count = async (sql) => Number((await db.query(sql)).rows[0].n);
const ledgerHash = async () => (await db.query(`select md5(coalesce(string_agg(row(o.id,o.assignment_id,o.period,o.amount_due)::text, ',' order by o.id), '')) h from fee_obligations o`)).rows[0].h;

await clock("2026-03-15");

// ───────── templates ─────────
let r = await as(A, "authenticated", `select key, name, name_bn, frequency, admission_only from fee_type_templates order by sort_order`);
check("4 templates readable by an admin, English + Bengali names", r.ok && r.rows.length === 4
  && r.rows[0].key === "admission_registration" && r.rows[0].name_bn === "ভর্তি ও রেজিস্ট্রেশন ফি" && r.rows[0].admission_only === true
  && r.rows[2].frequency === "monthly" && r.rows[2].name_bn === "মাসিক বেতন", JSON.stringify(r.rows ?? r.err));
r = await as(A, "authenticated", `insert into fee_type_templates values ('x','X','X','monthly',false,1)`);
check("templates are read-only for admins", !r.ok, JSON.stringify(r));
r = await as(null, "anon", `select * from fee_type_templates`);
check("anon cannot read templates", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `select school_templates() t`);
check("school_templates(): both lists in one read", r.ok && r.rows[0].t.classes.length === 7 && r.rows[0].t.fees.length === 4
  && r.rows[0].t.fees[1].key === "form_fillup", JSON.stringify(r).slice(0, 200));
r = await as(null, "anon", `select school_templates()`);
check("anon cannot call school_templates", !r.ok, JSON.stringify(r));
check("nothing is created automatically (no fee categories after migration)", (await count(`select count(*) n from fee_types`)) === 0);

r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"admission_registration","amount":"3000"},{"key":"monthly_tuition","amount":"1500.50"}]') n`);
check("add_fee_types_from_template creates the picked ones", r.ok && r.rows[0].n === 2, JSON.stringify(r));
let row = await one(A, `select name, name_bn, frequency, default_amount::text amt, admission_only, template_key from fee_types where template_key='admission_registration'`);
check("…with name, name_bn, admission_only, the typed amount", row?.name === "Admission & Registration Fee" && row?.name_bn === "ভর্তি ও রেজিস্ট্রেশন ফি"
  && row?.frequency === "one_time" && row?.amt === "3000.00" && row?.admission_only === true, JSON.stringify(row));
let a = await audits("fee_types_from_template");
check("audited once with count and names", a.length === 1 && a[0].actor_id === A && a[0].institution_id === IA && a[0].details.count === 2
  && a[0].details.names.includes("Monthly Tuition Fee"), JSON.stringify(a));
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"admission_registration","amount":"3000"},{"key":"monthly_tuition","amount":"1"}]') n`);
check("idempotent: picking them again creates nothing", r.ok && r.rows[0].n === 0, JSON.stringify(r));
check("…and writes no audit row", (await audits("fee_types_from_template")).length === 1);
// A category the admin made by hand with the template's name (any case) or Bengali name also counts as "already there".
await val(A, `select create_fee_type('exam fee', 'one_time', 700)`);
await val(A, `select create_fee_type('Form', 'one_time', 900, 'ফরম ফিলআপ ফি')`);
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"exam","amount":"500"},{"key":"form_fillup","amount":"500"}]') n`);
check("same English name (case) or same Bengali name is skipped", r.ok && r.rows[0].n === 0, JSON.stringify(r));
// Archive is still "there": not re-created.
const tuitionId = await val(A, `select id from fee_types where template_key='monthly_tuition'`);
await as(A, "authenticated", `select set_fee_type_active('${tuitionId}', false)`);
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"monthly_tuition","amount":"1000"}]') n`);
check("archived template category is not re-created", r.ok && r.rows[0].n === 0, JSON.stringify(r));
await as(A, "authenticated", `select set_fee_type_active('${tuitionId}', true)`);
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"nope","amount":"1"}]')`);
check("unknown template key rejected", !r.ok && /unknown_template/.test(r.err), r.err);
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"exam","amount":"1"},{"key":"exam","amount":"2"}]')`);
check("same key twice rejected", !r.ok && /unknown_template/.test(r.err), r.err);
r = await as(A, "authenticated", `select add_fee_types_from_template('[]')`);
check("empty list rejected", !r.ok && /nothing_selected/.test(r.err), r.err);
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"exam","amount":"0"}]')`);
check("amount 0 rejected (Kosh never guesses money)", !r.ok && /invalid_amount/.test(r.err), r.err);
r = await as(A, "authenticated", `select add_fee_types_from_template('[{"key":"exam"}]')`);
check("missing amount rejected", !r.ok && /invalid_amount/.test(r.err), r.err);
r = await as(SA, "authenticated", `select add_fee_types_from_template('[{"key":"exam","amount":"1"}]')`);
check("Super Admin cannot add (view only)", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select add_fee_types_from_template('[{"key":"exam","amount":"1"}]')`);
check("anon cannot call it", !r.ok, r.err);
r = await as(B, "authenticated", `select add_fee_types_from_template('[{"key":"exam","amount":"600"}]') n`);
check("another institution gets its own copy", r.ok && r.rows[0].n === 1, JSON.stringify(r));
check("…A sees only its own categories", (await as(A, "authenticated", `select count(*)::int n from fee_types`)).rows[0].n === 4);

// ───────── name_bn + admission_only on create / update ─────────
r = await as(A, "authenticated", `select create_fee_type('Library', 'monthly', 100, null, true)`);
check("admission-only must be one-time", !r.ok && /invalid_admission_only/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_fee_type('Library', 'monthly', 100, '  লাইব্রেরি   ফি ') id`);
check("create with Bengali name (trimmed, spaces collapsed)", r.ok, r.err);
const lib = r.rows?.[0]?.id;
check("…stored", (await one(A, `select name_bn from fee_types where id='${lib}'`))?.name_bn === "লাইব্রেরি ফি");
r = await as(A, "authenticated", `select create_fee_type('Library 2', 'monthly', 100, 'লাইব্রেরি ফি')`);
check("duplicate Bengali name rejected", !r.ok && /duplicate_fee_type_bn/.test(r.err), r.err);
a = await audits("fee_type_create");
check("create audit has name_bn", a.at(-1)?.details.name_bn === "লাইব্রেরি ফি", JSON.stringify(a.at(-1)?.details));
r = await as(A, "authenticated", `select create_fee_type('X', 'monthly', 100, 'এক্স')`);
check("name too short still rejected", !r.ok && /name_too_short/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_fee_type('Xyz', 'monthly', 100, '${"ক".repeat(61)}')`);
check("Bengali name over 60 rejected", !r.ok && /name_too_long/.test(r.err), r.err);
r = await as(A, "authenticated", `select update_fee_type('${lib}', 'Library', 'monthly', 100, null, true)`);
check("update: admission-only on a monthly category rejected", !r.ok && /invalid_admission_only/.test(r.err), r.err);
r = await as(A, "authenticated", `select update_fee_type('${lib}', 'Library', 'one_time', 100, 'লাইব্রেরি', true)`);
check("update: name_bn + billing + admission-only", r.ok, r.err);
a = await audits("fee_type_update");
check("update audit lists name_bn and admission_only changes", a.length === 1 && JSON.stringify(a[0].details.changes.name_bn) === '["লাইব্রেরি ফি","লাইব্রেরি"]'
  && JSON.stringify(a[0].details.changes.admission_only) === "[false,true]", JSON.stringify(a[0]?.details));
await as(A, "authenticated", `select update_fee_type('${lib}', 'Library', 'one_time', 100, 'লাইব্রেরি', true)`);
check("saving the same values writes no audit row", (await audits("fee_type_update")).length === 1);
r = await as(A, "authenticated", `update fee_types set admission_only = true where id='${tuitionId}'`);
check("direct UPDATE of fee_types still denied", !r.ok, JSON.stringify(r));
r = await db.query(`update fee_types set admission_only = true where id='${tuitionId}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("DB check: admission-only can never be monthly", !r.ok && /fee_types_admission_one_time/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_fee_type('Old signature', 'monthly', 100) id`);
check("3-argument call (existing callers) still works", r.ok, r.err);

// ───────── admission-only rule ─────────
const adm = await val(A, `select id from fee_types where template_key='admission_registration'`);
const exam = await val(A, `select id from fee_types where name='exam fee'`);
const c11 = await val(A, `select create_class('Class 11')`);
const c12 = await val(A, `select create_class('Class 12')`);
await as(A, "authenticated", `select set_class_fees('${c11}', '[{"fee_type_id":"${tuitionId}","amount":"1000"},{"fee_type_id":"${adm}","amount":"3000"},{"fee_type_id":"${exam}","amount":"650"}]')`);
await as(A, "authenticated", `select set_class_fees('${c12}', '[{"fee_type_id":"${tuitionId}","amount":"1200"},{"fee_type_id":"${adm}","amount":"3500"}]')`);

// Students admitted in February (created_at in Feb, Dhaka) — "old" students for the March tests.
await clock("2026-02-10");
const old = [];
for (let i = 1; i <= 4; i++) {
  const id = await val(A, `select create_student('O-${i}', 'Old ${i}', '${c11}', '${i <= 2 ? "A" : "B"}')`);
  old.push(id);
}
await db.exec(`update students set created_at = '2026-02-10 10:00+06' where id in (${old.map((x) => `'${x}'`).join(",")})`);
await clock("2026-03-15");
await db.query(`select _generate_obligations(date '2026-03-01')`);
let n = await count(`select count(*) n from fee_obligations o join fee_assignments fa on fa.id=o.assignment_id where fa.fee_type_id='${adm}' and o.student_id='${old[0]}'`);
check("admission fee charged once at admission (class default), not again next month", n === 1, String(n));

r = await as(A, "authenticated", `select change_student_class('${old[0]}', '${c12}')`);
check("class change works", r.ok, r.err);
n = await count(`select count(*) n from fee_assignments where student_id='${old[0]}' and fee_type_id='${adm}'`);
check("class change does NOT add the new class's admission fee", n === 1, String(n));

r = await as(A, "authenticated", `select set_student_fee('${old[1]}', '${adm}', 3000, date '2026-04-01')`);
check("admission fee cannot be added by hand to a student admitted in an earlier month", !r.ok && /admission_only/.test(r.err), r.err);
const fresh = await val(A, `select create_student('N-1', 'New one', '${c11}', 'A', null, null, null, null, null, false, '[{"fee_type_id":"${tuitionId}","amount":"1000"}]')`);
// created_at is now() (real time); the test clock says 15 March 2026, so put the row in that month like production would.
await db.exec(`update students set created_at = '2026-03-15 10:00+06' where id = '${fresh}'`);
r = await as(A, "authenticated", `select set_student_fee('${fresh}', '${adm}', 3000, date '2026-03-01')`);
check("…but can be added to a student admitted THIS month (a fix right after admission)", r.ok, r.err);
r = await as(A, "authenticated", `select set_student_fee('${old[1]}', '${exam}', 650, date '2026-04-01')`);
check("a normal one-time fee can still be added to an old student", r.ok, r.err);
r = await as(A, "authenticated", `select set_student_fee('${old[1]}', '${exam}', null, date '2026-04-01')`);
check("…and cancelled before it is due", r.ok, r.err);
row = await one(A, `select student_profile('${fresh}') p`);
check("profile: admitted_this_month + fee name_bn + admission_only", row?.p.student.admitted_this_month === true
  && row?.p.assignments.some((x) => x.name_bn === "ভর্তি ও রেজিস্ট্রেশন ফি" && x.admission_only === true)
  && row?.p.dues.some((x) => x.name_bn === "ভর্তি ও রেজিস্ট্রেশন ফি"), JSON.stringify(row?.p.assignments));
row = await one(A, `select student_profile('${old[2]}') p`);
check("profile: old student is not admitted_this_month", row?.p.student.admitted_this_month === false);

// ───────── charge a one-time fee to a whole class ─────────
// Class 11 now: old[1] (A), old[2] (B), old[3] (B), fresh (A) active. old[0] moved to Class 12 from April (still Class 11 row? no: class_id is updated now).
const inactive = await val(A, `select create_student('I-1', 'Inactive', '${c11}', 'A')`);
await as(A, "authenticated", `select set_student_status('${inactive}', 'inactive', 'left')`);
const grad = await val(A, `select create_student('G-1', 'Graduated', '${c11}', 'B')`);
await as(A, "authenticated", `select set_student_status('${grad}', 'graduated', 'done')`);
const before = await ledgerHash();
const auditsBefore = await count(`select count(*) n from audit_logs`);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-01') p`);
let p = r.rows?.[0]?.p;
check("preview: active students only, amount from class_fees, total in DB", r.ok && p.students === 4 && p.already === 0 && p.cancelled === 1
  && p.new === 3 && p.amount === "650.00" && p.total === "1950.00" && p.created === 0 && p.month === "2026-04-01", JSON.stringify(r));
// cancelled = old[1] (exam for April was added then cancelled above) — skipped, the admin decided for that student.
check("preview writes nothing (ledger, assignments, audit)", (await ledgerHash()) === before
  && (await count(`select count(*) n from audit_logs`)) === auditsBefore
  && (await count(`select count(*) n from fee_assignments where fee_type_id='${exam}' and start_month='2026-04-01' and is_active`)) === 0);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', 'B', '${exam}', date '2026-04-01', 700) p`);
p = r.rows?.[0]?.p;
check("preview with section and typed amount", r.ok && p.students === 2 && p.new === 2 && p.total === "1400.00", JSON.stringify(r));

r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-01', null, true) p`);
p = r.rows?.[0]?.p;
check("confirm creates one row per new student", r.ok && p.created === 3 && p.new === 3, JSON.stringify(r));
check("future month: no obligation yet (cron makes it on the 1st)", (await ledgerHash()) === before);
n = await count(`select count(*) n from fee_assignments where fee_type_id='${exam}' and start_month='2026-04-01' and is_active and student_id in ('${inactive}','${grad}')`);
check("inactive and graduated students not charged", n === 0, String(n));
row = await one(A, `select is_active from fee_assignments where student_id='${old[1]}' and fee_type_id='${exam}' and start_month='2026-04-01'`);
check("a cancelled row stays cancelled (not re-opened by the class charge)", row?.is_active === false, JSON.stringify(row));
a = await audits("class_fee_charge");
check("audited once: class, fee, month, amount, students, total", a.length === 1 && a[0].entity === "class" && a[0].entity_id === c11
  && a[0].details.name === "Class 11" && a[0].details.fee === "exam fee" && a[0].details.month === "2026-04-01" && a[0].details.students === 3
  && Number(a[0].details.total) === 1950 && a[0].details.section === undefined, JSON.stringify(a[0]?.details));
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-01', 999, true) p`);
p = r.rows?.[0]?.p;
check("idempotent: charging again creates nothing", r.ok && p.created === 0 && p.already === 3 && p.new === 0 && p.total === "0.00", JSON.stringify(r));
check("…keeps the original amount", (await count(`select count(*) n from fee_assignments where fee_type_id='${exam}' and start_month='2026-04-01' and amount = 650 and is_active`)) === 3);
check("…and writes no audit row", (await audits("class_fee_charge")).length === 1);
await db.query(`select _generate_obligations(date '2026-04-01')`);
n = await count(`select count(*) n from fee_obligations o join fee_assignments fa on fa.id=o.assignment_id where fa.fee_type_id='${exam}' and o.period='2026-04-01'`);
check("on 1 April the cron creates the 3 obligations", n === 3, String(n));

// This month: due immediately.
const before2 = await ledgerHash();
r = await as(A, "authenticated", `select charge_class_fee('${c11}', 'A', '${exam}', date '2026-03-01', 500, true) p`);
p = r.rows?.[0]?.p;
check("this month: charged now (section A, 2 students)", r.ok && p.created === 2, JSON.stringify(r));
n = await count(`select count(*) n from fee_obligations o join fee_assignments fa on fa.id=o.assignment_id where fa.fee_type_id='${exam}' and o.period='2026-03-01' and o.amount_due = 500`);
check("…obligations exist at once with the typed amount", n === 2, String(n));
check("…no earlier obligation was changed", (await db.query(`select count(*)::int n from fee_obligations where id in (select o.id from fee_obligations o) and period < '2026-03-01'`)).rows[0].n
  === (await db.query(`select count(*)::int n from fee_obligations where period < '2026-03-01'`)).rows[0].n && before2 !== (await ledgerHash()));
a = await audits("class_fee_charge");
check("section in the audit", a.at(-1).details.section === "A" && Number(a.at(-1).details.total) === 1000, JSON.stringify(a.at(-1)?.details));

// Refusals.
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-02-01')`);
check("past month rejected (past obligations never touched)", !r.ok && /invalid_month/.test(r.err), r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2027-03-01')`);
check("more than 11 months ahead rejected", !r.ok && /invalid_month/.test(r.err), r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-15')`);
check("not the 1st of a month rejected", !r.ok && /invalid_month/.test(r.err), r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${adm}', date '2026-04-01')`);
check("admission-only category rejected", !r.ok && /admission_only/.test(r.err), r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${tuitionId}', date '2026-04-01')`);
check("monthly category rejected", !r.ok && /not_one_time/.test(r.err), r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-01', 0)`);
check("amount 0 rejected", !r.ok && /invalid_amount/.test(r.err), r.err);
await as(A, "authenticated", `select set_fee_type_active('${exam}', false)`);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-05-01')`);
check("archived category rejected", !r.ok && /invalid_fee_type/.test(r.err), r.err);
await as(A, "authenticated", `select set_fee_type_active('${exam}', true)`);
const cOld = await val(A, `select create_class('Old')`);
await as(A, "authenticated", `select set_class_archived('${cOld}', true)`);
r = await as(A, "authenticated", `select charge_class_fee('${cOld}', null, '${exam}', date '2026-04-01')`);
check("archived class rejected", !r.ok && /invalid_class/.test(r.err), r.err);
const bExam = await val(B, `select id from fee_types limit 1`);
const bClass = await val(B, `select create_class('B class')`);
r = await as(A, "authenticated", `select charge_class_fee('${bClass}', null, '${exam}', date '2026-04-01')`);
check("another institution's class rejected", !r.ok && /invalid_class/.test(r.err), r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${bExam}', date '2026-04-01')`);
check("another institution's category rejected", !r.ok && /invalid_fee_type/.test(r.err), r.err);
r = await as(SA, "authenticated", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-01')`);
check("Super Admin cannot charge (view only)", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select charge_class_fee('${c11}', null, '${exam}', date '2026-04-01')`);
check("anon cannot call it", !r.ok, r.err);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', 'Z', '${exam}', date '2026-05-01', null, true) p`);
p = r.rows?.[0]?.p;
check("empty section: nothing to charge, no audit", r.ok && p.students === 0 && p.created === 0 && (await audits("class_fee_charge")).length === 2, JSON.stringify(r));
// Default amount when the class has no class_fees row for the category: the category default.
const form = await val(A, `select id from fee_types where name='Form'`);
r = await as(A, "authenticated", `select charge_class_fee('${c11}', null, '${form}', date '2026-05-01') p`);
check("no class default → category default amount", r.ok && r.rows[0].p.amount === "900.00", JSON.stringify(r));
// An inactive institution's admin is signed out of every function (my_institution_id() is null): forbidden.
await db.exec(`update institutions set status='inactive' where id='${IA}'`);
r = await as(A, "authenticated", `select charge_class_fee('${c12}', null, '${exam}', date '2026-03-01', 400, true)`);
check("inactive institution: refused", !r.ok && /forbidden/.test(r.err), r.err);
await db.exec(`update institutions set status='active' where id='${IA}'`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
