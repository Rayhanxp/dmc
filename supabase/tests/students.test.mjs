// Migration 020a/020b: students and fee assignments only through audited functions; the reactivation back-dues fix;
// class change and a student's own fees never alter past obligations; list / filters / profile reads; RLS.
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
// The clock: only the test replaces _today() (production reads now() in Asia/Dhaka).
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const cron = (month) => db.query(`select _generate_obligations(date '${month}')`);
const months = async (sid) => (await db.query(`select to_char(o.period,'YYYY-MM') m, o.amount_due::text a, ft.name f from fee_obligations o
  join fee_assignments fa on fa.id=o.assignment_id join fee_types ft on ft.id=fa.fee_type_id where o.student_id='${sid}' order by o.period, ft.name`)).rows;
const ledgerHash = async () => (await db.query(`select md5(string_agg(row(o.id,o.assignment_id,o.period,o.amount_due)::text, ',' order by o.id)) h from fee_obligations o`)).rows[0].h;

await clock("2026-03-15");
// Setup through the 019 functions.
const tuition = await val(A, `select create_fee_type('Tuition', 'monthly', 1000)`);
const lab = await val(A, `select create_fee_type('Computer lab', 'monthly', 300)`);
const admission = await val(A, `select create_fee_type('Admission', 'one_time', 5000)`);
const exam = await val(A, `select create_fee_type('Exam', 'one_time', 800)`);
const c11 = await val(A, `select create_class('Class 11')`);
const c12 = await val(A, `select create_class('Class 12')`);
const cOld = await val(A, `select create_class('Old')`);
await as(A, "authenticated", `select set_class_archived('${cOld}', true)`);
await as(A, "authenticated", `select set_class_fees('${c11}', '[{"fee_type_id":"${tuition}","amount":"1000"},{"fee_type_id":"${admission}","amount":"5000"}]')`);
await as(A, "authenticated", `select set_class_fees('${c12}', '[{"fee_type_id":"${tuition}","amount":"1200"},{"fee_type_id":"${lab}","amount":"300"}]')`);
const bClass = await val(B, `select create_class('B class')`);

// ── admission ──
let r = await as(A, "authenticated", `select create_student(' R-001 ', '  Rahim   Uddin ', '${c11}', 'A', 7, 'Karim', '+880 1712-345678', 'Mirpur, Dhaka', date '2025-01-10', p_fees_from => date '2026-03-01') id`);
check("create_student works", r.ok, r.err);
const s1 = r.rows?.[0]?.id;
let row = await one(A, `select student_code, full_name, section, roll, guardian_phone, admitted_on::text, status from students where id='${s1}'`);
check("stored trimmed; phone normalised to 01XXXXXXXXX; admitted_on kept; fees from this month when asked",
  row?.student_code === "R-001" && row?.full_name === "Rahim Uddin" && row?.section === "A" && row?.roll === 7 && row?.guardian_phone === "01712345678"
  && row?.admitted_on === "2025-01-10" && row?.status === "active", JSON.stringify(row));
let m = await months(s1);
check("class default fees start THIS month (no back-dues for the old admission date)",
  JSON.stringify(m) === JSON.stringify([{ m: "2026-03", a: "5000.00", f: "Admission" }, { m: "2026-03", a: "1000.00", f: "Tuition" }]), JSON.stringify(m));
let a = await audits("student_create");
check("student_create audited (class, fees, start month)", a.length === 1 && a[0].actor_id === A && a[0].institution_id === IA
  && a[0].details.class === "Class 11" && a[0].details.fees_from === "2026-03-01" && a[0].details.fees.Tuition === 1000, JSON.stringify(a[0]?.details));
row = await one(A, `select kind, to_class_id, effective_month::text from student_class_history where student_id='${s1}'`);
check("admission row in class history", row?.kind === "admission" && row?.to_class_id === c11 && row?.effective_month === "2026-03-01", JSON.stringify(row));

r = await as(A, "authenticated", `select create_student('r-001', 'Someone', null)`);
check("duplicate student ID (any case) rejected", !r.ok && /duplicate_student_code/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'X', null)`);
check("one-letter name rejected", !r.ok && /invalid_name/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', null, null, null, null, '12345')`);
check("bad phone rejected", !r.ok && /invalid_phone/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', null, null, null, null, null, null, null, date '2026-02-01')`);
check("no way to send a start month (no back-dues possible)", !r.ok, r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', null, null, null, null, null, null, date '2026-03-16')`);
check("admission date in the future rejected", !r.ok && /invalid_admitted_on/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', '${cOld}')`);
check("archived class rejected", !r.ok && /invalid_class/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', '${bClass}')`);
check("another institution's class rejected", !r.ok && /invalid_class/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', null, null, 0)`);
check("roll 0 rejected", !r.ok && /invalid_roll/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_student('R-002', 'Salma', '${c11}', 'B', 3, null, null, null, null, true,
  '[{"fee_type_id":"${tuition}","amount":"800"}]') id`);
check("explicit fees from next month", r.ok, r.err);
const s2 = r.rows?.[0]?.id;
check("…nothing is due before next month", (await months(s2)).length === 0, JSON.stringify(await months(s2)));
r = await as(A, "authenticated", `select create_student('R-003', 'Bad fee', null, null, null, null, null, null, null, null, '[{"fee_type_id":"${tuition}","amount":"0"}]')`);
check("fee amount 0 rejected", !r.ok && /invalid_amount/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_student('SA-1', 'Super', null)`);
check("Super Admin cannot admit (view only)", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select create_student('X-1', 'Anon', null)`);
check("anon cannot call create_student", !r.ok, r.err);

// ── direct writes are gone ──
r = await as(A, "authenticated", `insert into students(institution_id,student_code,full_name) values ('${IA}','D-1','Direct')`);
check("direct INSERT into students denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `update students set status='inactive' where id='${s1}'`);
check("direct UPDATE of students (status) denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${s1}','${tuition}',1,'2025-01-01')`);
check("direct INSERT into fee_assignments (back-dated) denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `update fee_assignments set start_month='2025-01-01' where student_id='${s1}'`);
check("direct UPDATE of fee_assignments denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `insert into student_class_history(institution_id,student_id,kind,effective_month) values ('${IA}','${s1}','change','2026-03-01')`);
check("direct INSERT into class history denied", !r.ok, JSON.stringify(r));
r = await db.query(`update student_class_history set reason='x' where student_id='${s1}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("class history is append-only even for the owner", !r.ok && /immutable/.test(r.err), r.err);

// ── edit ──
r = await as(A, "authenticated", `select update_student('${s1}', 'R-001', 'Rahim Uddin', 'Abdul Karim', null, '01812345678', '01712345678', 'Mirpur, Dhaka', date '2025-01-10')`);
check("update_student works", r.ok, r.err);
a = await audits("student_update");
check("update audited with changed fields only", a.length === 1 && a[0].details.changes?.father_name?.[1] === "Abdul Karim" && a[0].details.changes?.student_phone?.[1] === "01812345678" && Object.keys(a[0].details.changes).length === 2 && /^\d{8}$/.test(a[0].details.student_no), JSON.stringify(a[0]?.details));
r = await db.query(`select section, roll, guardian_name from students where id = '${s1}'`);
check("edit leaves section, roll and guardian name as they were", r.rows[0].section === "A" && r.rows[0].roll === 7 && r.rows[0].guardian_name === "Karim", JSON.stringify(r.rows));
await as(A, "authenticated", `select update_student('${s1}', 'R-001', 'Rahim Uddin', 'Abdul Karim', null, '+880 1812-345678', '+8801712345678', 'Mirpur, Dhaka', date '2025-01-10')`);
check("saving the same values (phone in another form) writes no audit row", (await audits("student_update")).length === 1);
r = await as(A, "authenticated", `select update_student('${s1}', 'R-001', 'Rahim Uddin', null, null, '0181', null, null, date '2025-01-10')`);
check("student phone must be 01XXXXXXXXX", !r.ok && /invalid_student_phone/.test(r.err), r.err);
r = await as(A, "authenticated", `select update_student('${s1}', 'R-002', 'Rahim Uddin', 'Abdul Karim', null, '01812345678', '01712345678', 'Mirpur, Dhaka', date '2025-01-10')`);
check("edit to another student's old number rejected", !r.ok && /duplicate_student_code/.test(r.err), r.err);
r = await as(B, "authenticated", `select update_student('${s1}', 'R-001', 'Hacked', null, null, null, null, null, date '2025-01-10')`);
check("B cannot edit A's student", !r.ok && /not_found/.test(r.err), r.err);

// ── THE BUG: deactivate in March, cron runs April–May, reactivate in June ──
let h0 = await ledgerHash();
r = await as(A, "authenticated", `select set_student_status('${s1}', 'inactive', null)`);
check("deactivation needs a reason", !r.ok && /reason_required/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_student_status('${s1}', 'inactive', 'Left for another town')`);
check("deactivate in March", r.ok, r.err);
row = await one(A, `select status, status_reason from students where id='${s1}'`);
check("status + reason stored", row?.status === "inactive" && row?.status_reason === "Left for another town", JSON.stringify(row));
for (const mo of ["2026-04-01", "2026-05-01"]) { await clock(mo.replace("-01", "-02")); await cron(mo); }
await clock("2026-06-10"); await cron("2026-06-01");
check("cron creates nothing for April–June while inactive", (await months(s1)).length === 2, JSON.stringify(await months(s1)));
r = await as(A, "authenticated", `select set_student_status('${s1}', 'active', null)`);
check("reactivate in June (reason optional)", r.ok, r.err);
m = await months(s1);
check("no back-dues: March then June only (April, May never charged)",
  JSON.stringify(m.map((x) => x.m + " " + x.f)) === JSON.stringify(["2026-03 Admission", "2026-03 Tuition", "2026-06 Tuition"]), JSON.stringify(m));
check("March obligations untouched", (await db.query(`select count(*)::int n from fee_obligations where student_id='${s1}' and period < '2026-06-01'`)).rows[0].n === 2
  && (await ledgerHash()) !== h0 /* June added */);
await clock("2026-07-02"); await cron("2026-07-01");
m = await months(s1);
check("fees continue monthly after reactivation (July)", m.at(-1)?.m === "2026-07" && m.at(-1)?.a === "1000.00", JSON.stringify(m));
check("audited: deactivate + reactivate", (await audits("student_deactivate")).length === 1 && (await audits("student_reactivate")).length === 1);
a = await audits("student_deactivate");
check("deactivate audit has from/to/reason/month", a[0].details.from === "active" && a[0].details.to === "inactive" && a[0].details.reason === "Left for another town" && a[0].details.month === "2026-03-01", JSON.stringify(a[0].details));
check("one-time admission fee not charged again on reactivation", m.filter((x) => x.f === "Admission").length === 1);

// Same month off and on: no double charge.
await as(A, "authenticated", `select set_student_status('${s1}', 'inactive', 'Mistake test')`);
await as(A, "authenticated", `select set_student_status('${s1}', 'active', null)`);
m = await months(s1);
check("deactivate + reactivate in the same month: July charged once", m.filter((x) => x.m === "2026-07").length === 1, JSON.stringify(m));
await clock("2026-08-03"); await cron("2026-08-01");
check("…and August continues", (await months(s1)).filter((x) => x.m === "2026-08").length === 1);

// Legacy row (pre-020): an inactive student whose assignment is still open, set directly by the owner.
await clock("2026-03-15");
const s3 = await val(A, `select create_student('L-1', 'Legacy Student', '${c11}', null, null, null, null, null, null, null, '[{"fee_type_id":"${tuition}","amount":"500"}]')`);
await clock("2026-04-02"); await cron("2026-04-01");
await db.exec(`update students set status='inactive' where id='${s3}'`);   // what the old app did
await clock("2026-08-05"); await cron("2026-08-01");
await as(A, "authenticated", `select set_student_status('${s3}', 'active', null)`);
m = await months(s3);
check("legacy inactive student: reactivation in August gives March, April, August — never May–July",
  JSON.stringify(m.map((x) => x.m)) === JSON.stringify(["2026-03", "2026-04", "2026-08"]), JSON.stringify(m));
await clock("2026-09-01"); await cron("2026-09-01");
check("…and September follows once", (await months(s3)).map((x) => x.m).filter((x) => x === "2026-09").length === 1);
row = await one(A, `select count(*)::int n from fee_assignments where student_id='${s3}' and is_active and end_month is null`);
check("legacy: exactly one open assignment afterwards", row?.n === 1, JSON.stringify(row));

// ── graduated ──
r = await as(A, "authenticated", `select set_student_status('${s3}', 'graduated', 'Passed HSC 2026')`);
check("graduate a student", r.ok, r.err);
await clock("2026-10-01"); await cron("2026-10-01");
m = await months(s3);
check("graduated: September charged (month of graduation), nothing after", m.at(-1)?.m === "2026-09", JSON.stringify(m));
check("graduated audit action", (await audits("student_graduate")).length === 1);
r = await as(A, "authenticated", `select set_student_status('${s3}', 'inactive', null)`);
check("graduated → inactive needs a reason", !r.ok && /reason_required/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_student_status('${s3}', 'inactive', 'Recorded wrongly')`);
check("graduated → inactive (label only)", r.ok, r.err);
check("…no new obligation", (await months(s3)).length === m.length);

// ── class change: from next month, never touching this month ──
await clock("2026-10-12"); await cron("2026-10-01");
h0 = await ledgerHash();
const before = await months(s1);
r = await as(A, "authenticated", `select change_student_class('${s1}', '${c11}')`);
check("same class rejected", !r.ok && /same_class/.test(r.err), r.err);
r = await as(A, "authenticated", `select change_student_class('${s3}', '${c12}')`);
check("inactive student: class change refused", !r.ok && /student_not_active/.test(r.err), r.err);
r = await as(A, "authenticated", `select change_student_class('${s1}', '${cOld}')`);
check("archived class refused", !r.ok && /invalid_class/.test(r.err), r.err);
r = await as(A, "authenticated", `select change_student_class('${s1}', '${c12}', 'Promoted early')::text eff`);
check("class change returns the effective month (November)", r.ok && r.rows[0].eff === "2026-11-01", JSON.stringify(r));
check("existing obligations unchanged by class change", (await ledgerHash()) === h0 && JSON.stringify(await months(s1)) === JSON.stringify(before));
await clock("2026-11-03"); await cron("2026-11-01");
m = (await months(s1)).filter((x) => x.m === "2026-11");
check("November: new class fees (Tuition 1200 + lab 300), old 1000 gone",
  JSON.stringify(m.map((x) => x.f + " " + x.a)) === JSON.stringify(["Computer lab 300.00", "Tuition 1200.00"]), JSON.stringify(m));
row = await one(A, `select kind, from_class_id, to_class_id, effective_month::text, reason from student_class_history where student_id='${s1}' and kind='change'`);
check("history: change row with from/to/month/reason", row?.from_class_id === c11 && row?.to_class_id === c12 && row?.effective_month === "2026-11-01" && row?.reason === "Promoted early", JSON.stringify(row));
a = await audits("student_class_change");
check("class change audited", a.length === 1 && a[0].details.from === "Class 11" && a[0].details.to === "Class 12" && a[0].details.month === "2026-11-01", JSON.stringify(a[0]?.details));

// ── a student's own fee ──
h0 = await ledgerHash();
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${tuition}', 900)::text eff`);
check("discount on tuition: from next month", r.ok && r.rows[0].eff === "2026-12-01", JSON.stringify(r));
check("November obligations unchanged", (await ledgerHash()) === h0);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${lab}', null)`);
check("stop the lab fee from next month", r.ok, r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${tuition}', 900)`);
check("same amount again: no-op", r.ok && (await audits("student_fee_set")).length === 2, r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${tuition}', 950)`);
check("change again before it starts (same next month, updated in place)", r.ok, r.err);
await clock("2026-12-01"); await cron("2026-12-01");
m = (await months(s1)).filter((x) => x.m === "2026-12");
check("December: tuition 950 only (lab stopped)", JSON.stringify(m.map((x) => x.f + " " + x.a)) === JSON.stringify(["Tuition 950.00"]), JSON.stringify(m));
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${exam}', 800, date '2027-02-01')`);
check("one-time exam fee for February", r.ok, r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${exam}', null, date '2027-02-01')`);
check("cancel it before February", r.ok, r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${exam}', 800, date '2026-11-01')`);
check("one-time fee for a past month rejected", !r.ok && /invalid_month/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${exam}', 800, date '2026-12-01')`);
check("one-time fee this month is charged now", r.ok && (await months(s1)).some((x) => x.m === "2026-12" && x.f === "Exam"), r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${exam}', null, date '2026-12-01')`);
check("a charged one-time fee cannot be cancelled", !r.ok && /already_charged/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${exam}', 900, date '2026-12-01')`);
check("…nor its amount changed", !r.ok && /already_charged/.test(r.err), r.err);
a = await audits("student_fee_set");
check("fee changes audited with before/after", a[0].details.fee === "Tuition" && Number(a[0].details.before) === 1200 && Number(a[0].details.after) === 900 && a[0].details.month === "2026-12-01", JSON.stringify(a[0]?.details));
r = await as(B, "authenticated", `select set_student_fee('${s1}', '${tuition}', 1)`);
check("B cannot change A's student's fees", !r.ok && /not_found/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_student_status('${s1}', 'inactive', 'Fees test')`);
r = await as(A, "authenticated", `select set_student_fee('${s1}', '${tuition}', 100)`);
check("inactive student: fee change refused", !r.ok && /student_not_active/.test(r.err), r.err);
await as(A, "authenticated", `select set_student_status('${s1}', 'active', null)`);

// A payment then a status round trip: paid obligations and allocations stay exactly as they were.
const pay = await val(A, `select record_payment('${s1}', 1000, 'cash', null, gen_random_uuid())`);
const allocBefore = (await db.query(`select md5(string_agg(row(id,payment_id,obligation_id,amount)::text, ',' order by id)) h from payment_allocations`)).rows[0].h;
await as(A, "authenticated", `select set_student_status('${s1}', 'inactive', 'Round trip')`);
await clock("2027-02-10");
await as(A, "authenticated", `select set_student_status('${s1}', 'active', null)`);
check("allocations unchanged by status round trip", (await db.query(`select md5(string_agg(row(id,payment_id,obligation_id,amount)::text, ',' order by id)) h from payment_allocations`)).rows[0].h === allocBefore && !!pay);
m = await months(s1);
check("January 2027 skipped (inactive), February charged at the student's own 950",
  !m.some((x) => x.m === "2027-01") && m.some((x) => x.m === "2027-02" && x.a === "950.00"), JSON.stringify(m.slice(-3)));

// ── reads ──
await clock("2027-02-10");
for (let i = 0; i < 6; i++) await as(A, "authenticated", `select create_student('P-${i}', 'Page Student ${i}', '${c12}', 'A', ${10 + i}, null, '0181111000${i}')`);
r = await as(A, "authenticated", `select * from student_list(p_limit => 3)`);
const total = Number(r.rows?.[0]?.total);
check("student_list: page of 3 with the full total", r.ok && r.rows.length === 3 && total === 9, JSON.stringify(r.rows?.map((x) => x.full_name)) + r.err);
r = await as(A, "authenticated", `select * from student_list(p_limit => 3, p_offset => 6)`);
check("…last page", r.rows?.length === 3, JSON.stringify(r));
r = await as(A, "authenticated", `select full_name from student_list(p_q => 'rahim')`);
check("search by name (case-insensitive)", r.rows?.length === 1 && r.rows[0].full_name === "Rahim Uddin", JSON.stringify(r));
r = await as(A, "authenticated", `select full_name from student_list(p_q => 'p-3')`);
check("search by student ID", r.rows?.length === 1 && r.rows[0].full_name === "Page Student 3", JSON.stringify(r));
r = await as(A, "authenticated", `select full_name from student_list(p_q => '01811-110004')`);
check("search by guardian phone digits", r.rows?.length === 1 && r.rows[0].full_name === "Page Student 4", JSON.stringify(r));
r = await as(A, "authenticated", `select count(*)::int n from student_list(p_q => '%', p_status => null)`);
check("student_list: LIKE wildcards in the search box are matched literally", r.ok && r.rows[0].n === 0, JSON.stringify(r.rows) + r.err);
r = await as(A, "authenticated", `select full_name from student_list(p_class => '${c12}')`);
check("filter class", r.rows?.length === 7, JSON.stringify(r.rows));
r = await as(A, "authenticated", `select full_name, status from student_list(p_status => 'inactive')`);
check("filter status", r.rows?.length === 1 && r.rows[0].status === "inactive", JSON.stringify(r.rows));
r = await as(A, "authenticated", `select full_name from student_list(p_class => '${c12}')`);
check("sorted by name inside the class (section and roll no longer order the list)", JSON.stringify(r.rows.map((x) => x.full_name)) === JSON.stringify([...r.rows.map((x) => x.full_name)].sort()), JSON.stringify(r.rows));
const dues = await val(A, `select sum(amount_outstanding)::text from v_obligation_balances where student_id='${s1}'`);
r = await as(A, "authenticated", `select outstanding::text o from student_list(p_q => 'Rahim')`);
check("list outstanding = v_obligation_balances (SQL, exact)", r.rows?.[0]?.o === Number(dues).toFixed(2), `${r.rows?.[0]?.o} vs ${dues}`);
r = await as(A, "authenticated", `select * from student_list(p_limit => 1000)`);
check("page size capped at 100", r.ok && r.rows.length === 9, r.err);
r = await as(B, "authenticated", `select count(*)::int n from student_list()`);
check("B sees none of A's students", r.rows?.[0]?.n === 0, JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int n from student_list(p_inst => '${IA}')`);
check("Super Admin reads one institution's list", r.rows?.[0]?.n === 9, JSON.stringify(r));
r = await as(A, "authenticated", `select student_filters() f`);
const f = r.rows?.[0]?.f;
check("filters: counts by status and sections in use", f?.counts?.active === 8 && f?.counts?.inactive === 1 && JSON.stringify(f?.sections) === JSON.stringify(["A", "B"]), JSON.stringify(f));
r = await as(A, "authenticated", `select student_profile('${s1}') p`);
const p = r.rows?.[0]?.p;
check("profile: student, class, assignments, history, dues",
  p?.student?.full_name === "Rahim Uddin" && p?.student?.class_name === "Class 12" && p?.assignments?.length >= 4 && p?.history?.length === 2 && p?.dues?.length > 5,
  JSON.stringify({ a: p?.assignments?.length, h: p?.history?.length, d: p?.dues?.length }));
r = await as(B, "authenticated", `select student_profile('${s1}') p`);
check("profile totals (SQL) match v_obligation_balances", Number(p?.totals?.due) - Number(p?.totals?.paid) === Number(dues), JSON.stringify(p?.totals) + " " + dues);
check("B gets no profile of A's student", r.ok && r.rows[0].p === null, JSON.stringify(r));

// Inactive institution: no writes.
await db.exec(`update institutions set status='inactive' where id='${IA}'`);
r = await as(A, "authenticated", `select set_student_status('${s1}', 'inactive', 'Closed school')`);
check("inactive institution: admin cannot write", !r.ok && /forbidden/.test(r.err), r.err);
await db.exec(`update institutions set status='active' where id='${IA}'`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
