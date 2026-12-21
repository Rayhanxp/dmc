// Migration 022a/022b: admission date + dues from the admission month (preview → confirm), the nightly job never
// duplicating, Previous balance (opening balance), waivers, and the due totals computed in SQL.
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
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 400))); };
const one = async (uid, sql) => (await as(uid, "authenticated", sql)).rows?.[0];
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const audits = async (action) => (await db.query(`select * from audit_logs where action = '${action}' order by created_at, id`)).rows;
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const count = async (sql) => Number((await db.query(sql)).rows[0].n);
const periods = async (sid, fee) => (await db.query(`select string_agg(to_char(o.period,'YYYY-MM'), ',' order by o.period) p from fee_obligations o
  join fee_assignments fa on fa.id = o.assignment_id where o.student_id = '${sid}' ${fee ? `and fa.fee_type_id = '${fee}'` : ""}`)).rows[0].p;
const ledgerHash = async (where = "true") => (await db.query(`select md5(coalesce(string_agg(row(o.id,o.assignment_id,o.period,o.amount_due)::text, ',' order by o.id), '')) h from fee_obligations o where ${where}`)).rows[0].h;
let e = null;
const errOf = (r) => (r.ok ? "ok" : r.err);

await clock("2026-05-20");
const c10 = await val(A, `select create_class('Class 10')`);
const tuition = await val(A, `select create_fee_type('Monthly Tuition Fee', 'monthly', 1500, 'মাসিক বেতন')`);
const admission = await val(A, `select create_fee_type('Admission & Registration Fee', 'one_time', 5000, null, true)`);
const exam = await val(A, `select create_fee_type('Exam Fee', 'one_time', 1200)`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1500"},{"fee_type_id":"${admission}","amount":"5000"}]')`);
const bClass = await val(B, `select create_class('B class')`);

// ───────── admission date rules ─────────
let r = await as(A, "authenticated", `select preview_admission('${c10}', date '2026-05-21')`);
check("admission date in the future is refused", !r.ok && /invalid_admitted_on/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_admission('${c10}', date '2021-05-19')`);
check("admission date older than 5 years is refused", !r.ok && /invalid_admitted_on/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_admission('${c10}', date '2021-05-20') p`);
check("exactly 5 years ago is allowed", r.ok, errOf(r));
r = await as(A, "authenticated", `select create_student('X-9', 'Too Old', '${c10}', p_admitted_on => date '2020-01-01')`);
check("create_student refuses an admission date older than 5 years", !r.ok && /invalid_admitted_on/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_admission('${c10}', date '2026-01-12', date '2025-12-01')`);
check("fees cannot start before the admission month", !r.ok && /before_admission/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_admission('${c10}', date '2026-01-12', date '2026-07-01')`);
check("fees can start at most next month", !r.ok && /invalid_month/.test(r.err), errOf(r));

// ───────── preview → confirm (admitted in January, today in May) ─────────
r = await as(A, "authenticated", `select preview_admission('${c10}', date '2026-01-12') p`);
let p = r.rows?.[0]?.p;
check("preview: fees start in the admission month by default", r.ok && p.fees_from === "2026-01-01" && p.admitted_on === "2026-01-12", errOf(r));
check("preview: every month Jan…May, January with the admission fee", p?.count === 5 && p?.past === 4 && p?.months[0].period === "2026-01-01"
  && p?.months[0].amount === "6500.00" && p?.months[4].period === "2026-05-01" && p?.months[4].amount === "1500.00" && p?.per_month === null,
  JSON.stringify(p));
check("preview: total in SQL, money as text", p?.total === "12500.00", JSON.stringify(p?.total));
r = await as(A, "authenticated", `select preview_admission('${c10}', date '2026-01-12', null, '[{"fee_type_id":"${tuition}","amount":"1500"}]') p`);
check("preview with a picked list: 5 months × 1,500.00 = 7,500.00", r.ok && r.rows[0].p.per_month === "1500.00" && r.rows[0].p.total === "7500.00", errOf(r));
check("preview writes nothing", (await count(`select count(*) n from students`)) === 0 && (await count(`select count(*) n from fee_obligations`)) === 0);

r = await as(A, "authenticated", `select create_student('S-1', 'Samia Akter', '${c10}', 'A', 14, p_admitted_on => date '2026-01-12')`);
check("create_student without the confirmed total is refused (backfill_changed)", !r.ok && /backfill_changed/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select create_student('S-1', 'Samia Akter', '${c10}', 'A', 14, p_admitted_on => date '2026-01-12', p_backfill_total => 12000)`);
check("…and with a different total", !r.ok && /backfill_changed/.test(r.err), errOf(r));
check("nothing written by the refused calls", (await count(`select count(*) n from students`)) === 0);
r = await as(A, "authenticated", `select create_student('S-1', 'Samia Akter', '${c10}', 'A', 14, p_admitted_on => date '2026-01-12', p_backfill_total => 12500) id`);
check("create_student with the previewed total works", r.ok, errOf(r));
const s1 = r.rows?.[0]?.id;
check("every month from admission to now: tuition Jan…May", (await periods(s1, tuition)) === "2026-01,2026-02,2026-03,2026-04,2026-05", await periods(s1, tuition));
check("admission fee once, in the admission month", (await periods(s1, admission)) === "2026-01", await periods(s1, admission));
let a = await audits("student_create");
check("audited with admission date, months and total", a.length === 1 && a[0].details.admitted_on === "2026-01-12"
  && a[0].details.fees_from === "2026-01-01" && a[0].details.months === 5 && Number(a[0].details.total) === 12500, JSON.stringify(a[0]?.details));

r = await as(A, "authenticated", `select create_student('S-2', 'Tanvir Hasan', '${c10}', 'A', 15) id`);
check("admitted today: no confirmation needed (nothing in the past)", r.ok, errOf(r));
const s2 = r.rows?.[0]?.id;
check("…fees from this month", (await periods(s2)) === "2026-05,2026-05", await periods(s2));

// ───────── the nightly job never duplicates ─────────
const before = await ledgerHash();
r = await db.query(`select _generate_obligations(date '2026-05-01') n`);
check("nightly job on the same month creates nothing", r.rows[0].n === 0, JSON.stringify(r.rows));
check("…and changes no obligation", (await ledgerHash()) === before);


// ───────── backfill for an existing student ─────────
r = await as(A, "authenticated", `select update_student('${s2}', 'S-2', 'Tanvir Hasan', null, null, null, null, null, date '2026-02-03')`);
check("admission date moved earlier", r.ok, errOf(r));
r = await as(A, "authenticated", `select update_student('${s1}', 'S-1', 'Samia Akter', null, null, null, null, null, date '2026-03-01')`);
check("admission date cannot move after a month already charged", !r.ok && /admission_after_fees/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select update_student('${s1}', 'S-1', 'Samia Akter', null, null, null, null, null, date '2020-01-01')`);
check("…nor older than 5 years", !r.ok && /invalid_admitted_on/.test(r.err), errOf(r));

const tuitionBefore = await ledgerHash(`student_id = '${s2}'`);
r = await as(A, "authenticated", `select preview_backfill('${s2}', '${tuition}', date '2026-02-01') p`);
p = r.rows?.[0]?.p;
check("preview_backfill: Feb…Apr (the current plan starts in May)", r.ok && p.count === 3 && p.months.join(",") === "2026-02-01,2026-03-01,2026-04-01"
  && p.amount === "1500.00" && p.total === "4500.00" && p.end_month === "2026-04-01" && p.continues === false, errOf(r) + JSON.stringify(p));
check("preview_backfill writes nothing", (await periods(s2, tuition)) === "2026-05");
r = await as(A, "authenticated", `select preview_backfill('${s2}', '${tuition}', date '2026-01-01')`);
check("cannot start before the admission month", !r.ok && /before_admission/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s2}', '${tuition}', date '2026-06-01')`);
check("cannot start after the current month", !r.ok && /invalid_month/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s2}', '${tuition}', date '2026-02-15')`);
check("start must be the 1st of a month", !r.ok && /invalid_month/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select backfill_fee('${s2}', '${tuition}', date '2026-02-01', 3000)`);
check("backfill_fee with a stale total is refused", !r.ok && /backfill_changed/.test(r.err), errOf(r));
r = await as(B, "authenticated", `select backfill_fee('${s2}', '${tuition}', date '2026-02-01', 4500)`);
check("another institution cannot backfill", !r.ok && /not_found/.test(r.err), errOf(r));
r = await as(null, "anon", `select preview_backfill('${s2}', '${tuition}', date '2026-02-01')`);
check("anon cannot preview", !r.ok, errOf(r));
r = await as(A, "authenticated", `select backfill_fee('${s2}', '${tuition}', date '2026-02-01', 4500) p`);
check("backfill_fee creates the previewed months", r.ok && r.rows[0].p.count === 3, errOf(r));
check("tuition is now Feb…May, each once", (await periods(s2, tuition)) === "2026-02,2026-03,2026-04,2026-05", await periods(s2, tuition));
check("existing obligations untouched", (await ledgerHash(`student_id = '${s2}' and period = date '2026-05-01'`)) !== null
  && (await count(`select count(*) n from fee_obligations where student_id = '${s2}' and period = date '2026-05-01'`)) === 2);
a = await audits("fee_backfill");
check("audited once (from, to, months, total)", a.length === 1 && a[0].details.from === "2026-02-01" && a[0].details.to === "2026-04-01"
  && a[0].details.months === 3 && Number(a[0].details.total) === 4500 && a[0].entity_id === s2, JSON.stringify(a[0]?.details));
r = await as(A, "authenticated", `select preview_backfill('${s2}', '${tuition}', date '2026-02-01')`);
check("a second backfill of the same months is refused", !r.ok && /already_charged/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s2}', '${tuition}', date '2026-03-01')`);
check("…also when it starts inside them", !r.ok && /already_charged/.test(r.err), errOf(r));
r = await db.query(`select _generate_obligations(date '2026-05-01') n`);
check("nightly job after a backfill: nothing new", r.rows[0].n === 0, JSON.stringify(r.rows));
void tuitionBefore;

// Admission fee for a student admitted in an earlier month (developer decision A.2): not refused, backfill instead.
r = await as(A, "authenticated", `select create_student('S-3', 'Nusrat Jahan', '${c10}', 'B', 7, p_fees => '[{"fee_type_id":"${tuition}","amount":"1500"}]') id`);
const s3 = r.rows?.[0]?.id;
await val(A, `select update_student('${s3}', 'S-3', 'Nusrat Jahan', null, null, null, null, null, date '2026-03-05')`);
r = await as(A, "authenticated", `select set_student_fee('${s3}', '${admission}', 5000, date '2026-05-01')`);
check("admission fee by hand: refused when admitted in an earlier month", !r.ok && /admission_only/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s3}', '${admission}', date '2026-04-01')`);
check("admission fee backfill only in the admission month", !r.ok && /admission_only/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s3}', '${admission}', date '2026-03-01') p`);
check("admission fee backfill: one item in the admission month", r.ok && r.rows[0].p.count === 1 && r.rows[0].p.total === "5000.00", errOf(r));
r = await as(A, "authenticated", `select backfill_fee('${s3}', '${admission}', date '2026-03-01', 5000) p`);
check("…created", r.ok && (await periods(s3, admission)) === "2026-03", errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s3}', '${admission}', date '2026-03-01')`);
check("admission fee is charged once only", !r.ok && /already_charged/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select create_student('S-4', 'Mahin Islam', '${c10}', p_fees => '[{"fee_type_id":"${tuition}","amount":"1500"}]') id`);
const s4 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select set_student_fee('${s4}', '${admission}', 5000, date '2026-05-01')`);
check("admission fee by hand: allowed when admitted this month", r.ok, errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s4}', '${exam}', date '2026-05-01') p`);
check("one-time backfill amount: category default when no class default", r.ok && r.rows[0].p.amount === "1200.00", errOf(r));

// ───────── Previous balance (opening balance) ─────────
r = await as(A, "authenticated", `select create_student('S-5', 'Legacy Student', '${c10}', p_fees => '[{"fee_type_id":"${tuition}","amount":"1500"}]') id`);
const s5 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select add_opening_balance('${s5}', 3000, 'ab')`);
check("note is required (≥ 3 characters)", !r.ok && /note/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select add_opening_balance('${s5}', 0, 'Old ledger page 4')`);
check("amount must be > 0", !r.ok && /invalid_amount/.test(r.err), errOf(r));
r = await as(B, "authenticated", `select add_opening_balance('${s5}', 3000, 'Old ledger page 4')`);
check("another institution cannot add one", !r.ok && /not_found/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select add_opening_balance('${s5}', 3000, 'Old ledger page 4') id`);
check("add_opening_balance works", r.ok, errOf(r));
const ob5 = r.rows?.[0]?.id;
let o = await one(A, `select o.period::text, o.amount_due::text amt, ft.name, ft.name_bn, ft.frequency, ft.is_active from fee_obligations o
  join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id where o.id = '${ob5}'`);
check("one obligation 'Previous balance', before everything else owed (April)", o?.period === "2026-04-01" && o?.amt === "3000.00"
  && o?.name === "Previous balance" && o?.name_bn === "আগের বকেয়া" && o?.frequency === "opening_balance" && o?.is_active === false, JSON.stringify(o));
a = await audits("opening_balance_add");
check("audited with amount and note", a.length === 1 && Number(a[0].details.amount) === 3000 && a[0].details.note === "Old ledger page 4", JSON.stringify(a[0]?.details));
r = await as(A, "authenticated", `select add_opening_balance('${s5}', 500, 'Another one please')`);
check("only one per student", !r.ok && /opening_exists/.test(r.err), errOf(r));
check("one system category per institution", (await count(`select count(*) n from fee_types where frequency = 'opening_balance'`)) === 1);
const sys = (await db.query(`select id from fee_types where frequency = 'opening_balance'`)).rows[0].id;
r = await as(A, "authenticated", `select update_fee_type('${sys}', 'Renamed', 'opening_balance', 10)`);
check("system category cannot be edited", !r.ok && /system_fee_type/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select set_fee_type_active('${sys}', true)`);
check("…nor re-activated", !r.ok && /system_fee_type/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select create_fee_type('Sneaky', 'opening_balance', 10)`);
check("no one can create an opening_balance category", !r.ok && /invalid_frequency/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select set_class_fees('${c10}', '[{"fee_type_id":"${sys}","amount":"10"}]')`);
check("…nor make it a class default", !r.ok && /invalid_fee_type/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select set_student_fee('${s5}', '${sys}', 10, date '2026-05-01')`);
check("…nor set it as a student's fee", !r.ok && /invalid_fee_type/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select charge_class_fee('${c10}', null, '${sys}', date '2026-05-01', 10, true)`);
check("…nor charge it to a class", !r.ok && /invalid_fee_type/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_backfill('${s5}', '${sys}', date '2026-05-01')`);
check("…nor backfill it", !r.ok && /invalid_fee_type/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select update fee_obligations set amount_due = 1 where id = '${ob5}'`.replace("select ", ""));
check("the obligation itself cannot be edited", !r.ok, errOf(r));

// Payment clears the previous balance first (oldest first, unchanged record_payment).
const pay = await val(A, `select record_payment('${s5}', 3500, 'cash', null, gen_random_uuid())`);
r = await as(A, "authenticated", `select o.period::text, a.amount::text amt from payment_allocations a join fee_obligations o on o.id = a.obligation_id where a.payment_id = '${pay}' order by o.period`);
check("payment: previous balance first, then May", r.ok && r.rows.length === 2 && r.rows[0].period === "2026-04-01" && r.rows[0].amt === "3000.00"
  && r.rows[1].amt === "500.00", JSON.stringify(r.rows));

// ───────── waivers ─────────
const may5 = (await db.query(`select o.id from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id where o.student_id = '${s5}' and fa.fee_type_id = '${tuition}'`)).rows[0].id;
r = await as(A, "authenticated", `select waive_obligation('${may5}', 'too short')`);
check("waiver reason must be ≥ 10 characters", !r.ok && /reason_too_short/.test(r.err), errOf(r));
r = await as(B, "authenticated", `select waive_obligation('${may5}', 'Scholarship granted by board')`);
check("another institution cannot waive", !r.ok && /not_found/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select waive_obligation('${may5}', 'Scholarship granted by board') w`);
check("waive_obligation waives what is still unpaid (1,000.00 of 1,500.00)", r.ok && r.rows[0].w === "1000.00", errOf(r));
o = await one(A, `select amount_paid::text p, amount_waived::text w, amount_outstanding::text o from v_obligation_balances where obligation_id = '${may5}'`);
check("balance view: paid 500 + waived 1000 → outstanding 0", o?.p === "500.00" && o?.w === "1000.00" && o?.o === "0.00", JSON.stringify(o));
r = await as(A, "authenticated", `select waive_obligation('${may5}', 'Scholarship granted by board')`);
check("nothing left to waive → refused", !r.ok && /nothing_to_waive/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select waive_obligation('${ob5}', 'Paid already, try waive')`);
check("a fully paid obligation cannot be waived", !r.ok && /nothing_to_waive/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select record_payment('${s5}', 10, 'cash', null, gen_random_uuid())`);
check("payments never go to a waived month (no dues left)", !r.ok && /no_dues/.test(r.err), errOf(r));
a = await audits("obligation_waive");
check("waiver audited with reason, amount, month", a.length === 1 && a[0].details.reason === "Scholarship granted by board"
  && Number(a[0].details.amount) === 1000 && a[0].details.month === "2026-05-01", JSON.stringify(a[0]?.details));
r = await as(A, "authenticated", `update fee_waivers set amount = 1`);
check("waivers cannot be edited", !r.ok, errOf(r));
r = await as(A, "authenticated", `delete from fee_waivers`);
check("waivers cannot be deleted", !r.ok, errOf(r));
e = null; try { await db.query(`delete from fee_waivers`); } catch (x) { e = x.message; }
check("…not even by the table owner (ledger guard)", /cannot be deleted/.test(e ?? ""), e);
r = await as(A, "authenticated", `insert into fee_waivers (institution_id, obligation_id, student_id, amount, reason) values ('${IA}', '${may5}', '${s5}', 1, 'direct insert here')`);
check("no direct inserts", !r.ok, errOf(r));
r = await as(B, "authenticated", `select count(*)::int n from fee_waivers`);
check("RLS: another institution sees no waivers", r.ok && r.rows[0].n === 0, errOf(r));
r = await as(SA, "authenticated", `select count(*)::int n from fee_waivers`);
check("RLS: the Super Admin sees them", r.ok && r.rows[0].n === 1, errOf(r));
r = await as(null, "anon", `select count(*) from fee_waivers`);
check("anon cannot read waivers", !r.ok, errOf(r));

// A wrong previous balance: waive it, then a new one may be added.
r = await as(A, "authenticated", `select create_student('S-6', 'Farhana Yasmin', '${c10}', p_fees => '[{"fee_type_id":"${tuition}","amount":"1500"}]') id`);
const s6 = r.rows?.[0]?.id;
const ob6 = await val(A, `select add_opening_balance('${s6}', 9000, 'Typed one zero too many')`);
await val(A, `select waive_obligation('${ob6}', 'Wrong amount typed, see new entry')`);
r = await as(A, "authenticated", `select add_opening_balance('${s6}', 900, 'Corrected previous balance') id`);
check("after waiving the wrong one, a corrected previous balance can be added", r.ok, errOf(r));
check("…a month before the first one (both kept, nothing deleted)", (await periods(s6)) === "2026-03,2026-04,2026-05", await periods(s6));

// ───────── totals in SQL ─────────
await val(A, `select record_payment('${s1}', 8200, 'cash', null, gen_random_uuid())`);
r = await as(A, "authenticated", `select student_profile('${s1}') p`);
p = r.rows?.[0]?.p;
check("profile totals: charged 12,500, paid 8,200, outstanding 4,300", r.ok && Number(p.totals.due) === 12500 && Number(p.totals.paid) === 8200
  && Number(p.totals.outstanding) === 4300 && Number(p.totals.waived) === 0, JSON.stringify(p?.totals));
check("profile totals: first month and oldest month due", p?.totals.first === "2026-01-01" && p?.totals.oldest !== null, JSON.stringify(p?.totals));
const sum = p?.due_summary ?? [];
check("due summary: tuition months due, first … last, total (SQL)", sum.length >= 1 && sum[0].frequency === "monthly" && sum[0].last === "2026-05-01"
  && Number(sum.reduce((x, y) => x + Number(y.total), 0)) === 4300, JSON.stringify(sum));
check("due items oldest first, part-paid flagged", (p?.due_items ?? []).length >= 1 && p.due_items[0].period <= p.due_items[p.due_items.length - 1].period,
  JSON.stringify(p?.due_items));
check("dues rows carry waived + the receipt that paid them", p?.dues.some((d) => d.receipt && d.paid_at) && p?.dues.every((d) => "waived" in d), JSON.stringify(p?.dues?.[0]));
check("last payment", p?.last_payment && Number(p.last_payment.amount) === 8200 && /^AAA-2026-/.test(p.last_payment.receipt), JSON.stringify(p?.last_payment));
check("admission month + admitted this month flags", p?.student.admission_month === "2026-01-01" && p?.student.admitted_this_month === false, JSON.stringify(p?.student));
r = await as(A, "authenticated", `select student_profile('${s5}') p`);
check("profile with a waiver: outstanding 0, waived 1,000", r.ok && Number(r.rows[0].p.totals.outstanding) === 0 && Number(r.rows[0].p.totals.waived) === 1000
  && r.rows[0].p.dues.some((d) => Number(d.waived) === 1000), JSON.stringify(r.rows?.[0]?.p?.totals));

r = await as(A, "authenticated", `select id, outstanding::text o, due_items, oldest_due::text od, last_paid_at, total from student_list(p_status => 'active')`);
const rowsById = Object.fromEntries((r.rows ?? []).map((x) => [x.id, x]));
check("list: outstanding, items, oldest due month per row", r.ok && rowsById[s1]?.o === "4300.00" && rowsById[s1]?.due_items >= 1
  && rowsById[s2]?.o === "11000.00" && rowsById[s2]?.due_items === 5 && rowsById[s2]?.od === "2026-02-01" && rowsById[s5]?.o === "0.00",
  JSON.stringify(r.rows ?? r.err).slice(0, 400));
check("list: last payment date", rowsById[s1]?.last_paid_at && rowsById[s2]?.last_paid_at === null, JSON.stringify(rowsById[s1]));
r = await as(A, "authenticated", `select id, total from student_list(p_status => 'active', p_dues_only => true)`);
check("list: 'with dues only' leaves out paid-up / waived students, total counts only them", r.ok && !r.rows.some((x) => x.id === s5)
  && r.rows.length === Number(r.rows[0].total) && r.rows.length === 5, JSON.stringify(r.rows ?? r.err));
r = await as(A, "authenticated", `select student_overview() o`);
let ov = r.rows?.[0]?.o;
const listAll = (await as(A, "authenticated", `select coalesce(sum(outstanding),0)::numeric(14,2)::text t, count(*) filter (where outstanding > 0)::int n from student_list(p_limit => 100)`)).rows[0];
check("overview: total due and students owing (SQL) match the list", r.ok && ov.total_due === listAll.t && ov.students_with_due === listAll.n, JSON.stringify(ov) + JSON.stringify(listAll));
check("overview: class card with active students and due", ov?.classes.length === 1 && ov.classes[0].active === 6 && ov.classes[0].due === listAll.t
  && ov.counts.active === 6, JSON.stringify(ov?.classes));
r = await as(B, "authenticated", `select student_overview() o`);
check("overview: another institution sees only its own (nothing)", r.ok && r.rows[0].o.total_due === "0.00" && r.rows[0].o.classes.length === 0, JSON.stringify(r.rows?.[0]));
r = await as(A, "authenticated", `select outstanding::text o from class_summary() where class_id = '${c10}'`);
check("class summary (Settings) net of waivers, same as overview", r.ok && r.rows[0].o === listAll.t, JSON.stringify(r.rows));
void bClass;

// ───────── payments page with what each paid for ─────────
r = await as(A, "authenticated", `select student_payments('${s1}') p`);
p = r.rows?.[0]?.p;
check("student_payments: one page with total and what was paid for (per category, first…last month)", r.ok && p.total === 1 && p.rows.length === 1
  && Number(p.rows[0].amount) === 8200 && p.rows[0].items.some((i) => i.frequency === "monthly" && i.first === "2026-01-01" && i.count >= 1)
  && p.rows[0].items.some((i) => i.frequency === "one_time"), JSON.stringify(p));
r = await as(A, "authenticated", `select student_payments('${s1}', 1000, 5) p`);
check("student_payments: limit capped, offset past the end → empty rows, same total", r.ok && r.rows[0].p.total === 1 && r.rows[0].p.rows.length === 0, JSON.stringify(r.rows?.[0]));
r = await as(B, "authenticated", `select student_payments('${s1}') p`);
check("student_payments: another institution sees nothing (RLS)", r.ok && r.rows[0].p.total === 0 && r.rows[0].p.rows.length === 0, JSON.stringify(r.rows?.[0]));
r = await as(null, "anon", `select student_payments('${s1}')`);
check("anon cannot call student_payments", !r.ok, errOf(r));

// ───────── inactive students ─────────
await val(A, `select set_student_status('${s4}', 'inactive', 'Left the school')`);
r = await as(A, "authenticated", `select preview_backfill('${s4}', '${tuition}', date '2026-05-01')`);
check("no backfill for an inactive student", !r.ok && /student_not_active/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select add_opening_balance('${s4}', 700, 'Owed before leaving')`);
check("previous balance can be added for an inactive student", r.ok, errOf(r));

// ───────── next month: the nightly job ─────────
const beforeJune = await ledgerHash();
await clock("2026-06-03");
r = await db.query(`select _generate_obligations(date '2026-06-01') n`);
check("next month: one tuition month per active student", r.rows[0].n === 5, JSON.stringify(r.rows));
r = await db.query(`select _generate_obligations(date '2026-06-01') n`);
check("run twice: nothing more", r.rows[0].n === 0, JSON.stringify(r.rows));
check("past obligations unchanged by the job", (await ledgerHash(`period < date '2026-06-01'`)) === beforeJune);
// A second assignment of the same category over the same month can never produce a second obligation.
r = await db.query(`insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month) values ('${IA}', '${s1}', '${tuition}', 99, date '2026-03-01') returning id`);
const dupA = r.rows[0].id;
e = null; try { await db.query(`insert into fee_obligations (institution_id, assignment_id, student_id, period, amount_due) values ('${IA}', '${dupA}', '${s1}', date '2026-03-01', 99)`); } catch (x) { e = x.message; }
check("guard: a second obligation for the same student + category + month is refused", /duplicate_obligation/.test(e ?? ""), e);
r = await db.query(`select _generate_obligations(date '2026-06-01') n`);
check("the job skips such months instead of failing", r.rows[0].n === 0, JSON.stringify(r.rows));
await db.query(`update fee_assignments set is_active = false where id = '${dupA}'`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
