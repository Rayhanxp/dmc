// Migration 014: institution_period_totals(), v_monthly_remittance, v_institution_stats.billed_total.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon; grant usage on schema public to anon, authenticated;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(dir + f, "utf8"));
const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
const S1 = "10000000-0000-0000-0000-000000000001", S2 = "10000000-0000-0000-0000-000000000002", T1 = "20000000-0000-0000-0000-000000000001";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles (id, full_name, role) values ('${A}','A','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code,address) values ('${IA}','Inst A','DMC-001','Dhaka'),('${IB}','Inst B','WTI-002','Tongi');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');
 insert into students(id,institution_id,student_code,full_name,admitted_on) values
  ('${S1}','${IA}','S1','Rahim','2025-06-01'),('${S2}','${IA}','S2','Salma','2026-02-10'),('${T1}','${IB}','T1','Karim','2026-03-01');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('f0000000-0000-0000-0000-00000000000a','${IA}','Tuition','monthly',1000),('f0000000-0000-0000-0000-00000000000b','${IB}','Tuition','monthly',900);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values
  ('${IA}','${S1}','f0000000-0000-0000-0000-00000000000a',1000,'2026-11-01'),('${IA}','${S2}','f0000000-0000-0000-0000-00000000000a',1000,'2026-12-01'),
  ('${IB}','${T1}','f0000000-0000-0000-0000-00000000000b',900,'2026-12-01');
 select _generate_obligations('2026-11-01'); select _generate_obligations('2026-12-01');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();
const priv = (sql) => db.exec(`alter table payments disable trigger payments_guard; alter table remittance_approvals disable trigger apr_guard;
  ${sql}; alter table payments enable trigger payments_guard; alter table remittance_approvals enable trigger apr_guard;`);

// Payments for A: 1000 at 18:30Z Dec 31 2025 (= 00:30 Jan 1 2026 Dhaka), 500 at 17:59Z Dec 31 2025 (= 23:59 Dec 31 Dhaka),
// 700 on 10 Dec 2026 (voided later). B: 900 on 10 Dec 2026.
let r = await as(A, "authenticated", `select record_payment('${S1}', 1000, 'cash', null, '${u()}') id`); const p1 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select record_payment('${S1}', 500, 'cash', null, '${u()}') id`); const p2 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select record_payment('${S2}', 700, 'cash', null, '${u()}') id`); const p3 = r.rows?.[0]?.id;
r = await as(B, "authenticated", `select record_payment('${T1}', 900, 'cash', null, '${u()}') id`); const p4 = r.rows?.[0]?.id;
await priv(`update payments set paid_at='2025-12-31T18:30:00Z' where id='${p1}';
  update payments set paid_at='2025-12-31T17:59:00Z' where id='${p2}';
  update payments set paid_at='2026-12-10T06:00:00Z' where id in ('${p3}','${p4}')`);
await as(A, "authenticated", `select void_payment('${p3}', 'Wrong student')`);
r = await as(A, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 300, '2026-01-01', null, '${u()}')`);
check("setup: income recorded", r.ok, r.err);
r = await as(A, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 80, '2025-12-31', null, '${u()}')`);
check("setup: old income recorded", r.ok, r.err);
await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 200, '2026-01-01', null, '${u()}')`);
r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 50, '2026-06-01', null, '${u()}') id`);
await as(A, "authenticated", `select void_expense('${r.rows?.[0]?.id}', 'Duplicate entry')`);
// Remittance: A sends 400, approved at 18:10Z Jan 31 2026 (= 00:10 Feb 1 Dhaka). A sends 100, still pending.
r = await as(A, "authenticated", `select submit_remittance(400, null, '${u()}') id`); const rem = r.rows?.[0]?.id;
r = await as(SA, "authenticated", `select review_remittance('${rem}', true, null)`);
check("setup: remittance approved", r.ok, r.err);
await priv(`update remittance_approvals set approved_at='2026-01-31T18:10:00Z' where submission_id='${rem}'`);
await as(A, "authenticated", `select submit_remittance(100, null, '${u()}')`);

const totals = async (uid, from, to) => {
  const q = await as(uid, "authenticated", `select institution_id id, collections::text c, payments_count n, other_income::text i, expenses::text e,
    approved_remittance::text a, new_students s from institution_period_totals('${from}', '${to}') order by institution_id`);
  return q.ok ? Object.fromEntries(q.rows.map((x) => [x.id, x])) : q;
};

let t = await totals(SA, "2026-01-01", "2026-12-31");
check("year 2026: A collections 1000 (00:30 Jan 1 Dhaka counts; 23:59 Dec 31 does not; voided excluded)", t[IA]?.c === "1000.00" && t[IA]?.n === 1, JSON.stringify(t));
check("year 2026: B collections 900", t[IB]?.c === "900.00", JSON.stringify(t));
check("year 2026: other income 300 (Jan 1 inclusive; Dec 31 2025 excluded)", t[IA]?.i === "300.00", JSON.stringify(t));
check("year 2026: expenses 200 (voided Tea excluded)", t[IA]?.e === "200.00", JSON.stringify(t));
check("year 2026: approved remittance 400 (pending 100 not counted)", t[IA]?.a === "400.00", JSON.stringify(t));
check("year 2026: new students A=1 (S2), B=1", t[IA]?.s === 1 && t[IB]?.s === 1, JSON.stringify(t));
t = await totals(SA, "2025-12-31", "2025-12-31");
check("single day Dec 31 2025: the 23:59 Dhaka payment (500)", t[IA]?.c === "500.00", JSON.stringify(t));
t = await totals(SA, "2026-01-01", "2026-01-31");
check("January: approval at 00:10 Feb 1 Dhaka is NOT in January", t[IA]?.a === "0.00", JSON.stringify(t));
t = await totals(SA, "2026-02-01", "2026-02-01");
check("Feb 1: approved remittance 400", t[IA]?.a === "400.00", JSON.stringify(t));
t = await totals(SA, "2027-01-01", "2027-01-31");
check("empty period → zero rows for every institution, not missing", t[IA]?.c === "0.00" && t[IB]?.c === "0.00" && t[IA]?.n === 0, JSON.stringify(t));

t = await totals(A, "2026-01-01", "2026-12-31");
check("Institution Admin A sees only its own row", Object.keys(t).length === 1 && t[IA], JSON.stringify(t));
t = await totals(B, "2026-01-01", "2026-12-31");
check("Institution Admin B sees only its own row (900)", Object.keys(t).length === 1 && t[IB]?.c === "900.00", JSON.stringify(t));
r = await as(SA, "authenticated", `select * from institution_period_totals('2026-12-31', '2026-01-01')`);
check("from > to is rejected", !r.ok && /invalid_range/.test(r.err), r.err);
r = await as(SA, "authenticated", `select * from institution_period_totals(null, '2026-01-01')`);
check("null bound is rejected", !r.ok && /invalid_range/.test(r.err), r.err);
r = await as(null, "anon", `select * from institution_period_totals('2026-01-01', '2026-12-31')`);
check("anon cannot call institution_period_totals", !r.ok && /permission denied/.test(r.err), r.err);
check("function is security invoker (RLS applies)", (await db.query(`select prosecdef from pg_proc where proname='institution_period_totals'`)).rows[0].prosecdef === false);
check("function is read-only (stable)", (await db.query(`select provolatile from pg_proc where proname='institution_period_totals'`)).rows[0].provolatile === "s");

// v_monthly_remittance
r = await as(SA, "authenticated", `select institution_id, month::text m, approved::text a from v_monthly_remittance`);
check("monthly remittance: 400 in Feb 2026 (Dhaka month of approval)", r.ok && r.rows.length === 1 && r.rows[0].m === "2026-02-01" && r.rows[0].a === "400.00", JSON.stringify(r));
r = await as(B, "authenticated", `select count(*)::int n from v_monthly_remittance`);
check("monthly remittance: B sees none of A's", r.rows?.[0]?.n === 0, JSON.stringify(r));
r = await as(null, "anon", `select * from v_monthly_remittance`);
check("anon cannot read v_monthly_remittance", !r.ok, r.err);

// v_institution_stats.billed_total
r = await as(SA, "authenticated", `select institution_id, billed_total::text b, outstanding_dues::text o, students_total n from v_institution_stats order by institution_id`);
const st = Object.fromEntries((r.rows ?? []).map((x) => [x.institution_id, x]));
check("billed_total A = Nov 1000 + Dec 2000 = 3000", st[IA]?.b === "3000.00", JSON.stringify(r));
check("billed_total B = 900", st[IB]?.b === "900.00", JSON.stringify(r));
check("existing columns kept (students_total)", st[IA]?.n === 2 && st[IB]?.n === 1, JSON.stringify(r));
r = await as(A, "authenticated", `select count(*)::int n from v_institution_stats`);
check("A sees one stats row", r.rows?.[0]?.n === 1, JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
