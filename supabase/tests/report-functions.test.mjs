// Migration 017: report_monthly / report_payments_summary / report_dues_summary + indexes. Local PGlite only.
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
 insert into profiles values ('${A}','A','institution_admin',true,now()),('${B}','B','institution_admin',true,now()),('${SA}','S','super_admin',true,now());
 insert into institutions(id,name,code) values ('${IA}','Inst A','DMC-001'),('${IB}','Inst B','WTI-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');
 insert into students(id,institution_id,student_code,full_name) values ('${S1}','${IA}','S1','Rahim'),('${S2}','${IA}','S2','Salma'),('${T1}','${IB}','T1','Karim');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('f0000000-0000-0000-0000-00000000000a','${IA}','Tuition','monthly',1000),('f0000000-0000-0000-0000-00000000000b','${IB}','Tuition','monthly',900);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values
  ('${IA}','${S1}','f0000000-0000-0000-0000-00000000000a',1000,'2026-11-01'),('${IA}','${S2}','f0000000-0000-0000-0000-00000000000a',1000,'2026-12-01'),
  ('${IB}','${T1}','f0000000-0000-0000-0000-00000000000b',900,'2026-12-01');
 select _generate_obligations('2026-12-01');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();

let r = await as(A, "authenticated", `select record_payment('${S1}', 1000, 'cash', null, '${u()}') id`); const p1 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select record_payment('${S1}', 500, 'cash', null, '${u()}') id`); const p2 = r.rows?.[0]?.id;
await as(B, "authenticated", `select record_payment('${T1}', 900, 'cash', null, '${u()}')`);
// move payments in time (privileged setup): p1 at 19:00 UTC on Nov 30 = 01:00 Dec 1 in Dhaka; p2 mid-November
await db.exec(`alter table payments disable trigger payments_guard;
  update payments set paid_at='2026-11-30T19:00:00Z' where id='${p1}';
  update payments set paid_at='2026-11-15T06:00:00Z' where id='${p2}';
  alter table payments enable trigger payments_guard;`);
await as(A, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 300, '2026-12-05', null, '${u()}')`);
r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 200, '2026-11-20', null, '${u()}') id`); const e1 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 50, '2026-12-06', null, '${u()}') id`); const e2 = r.rows?.[0]?.id;
await as(A, "authenticated", `select void_expense('${e2}', 'Duplicate entry')`);


const mon = async (uid, args) => {
  const r = await as(uid, "authenticated", `select month::text m, collections::text c, other_income::text i, expenses::text e, net::text n from report_monthly(${args})`);
  return r.ok ? r.rows : r;
};
let rows = await mon(A, `'2026-10-01', '2026-12-01'`);
check("A Oct–Dec: 3 months + total row", Array.isArray(rows) && rows.length === 4, JSON.stringify(rows));
const byM = Object.fromEntries(rows.map((x) => [x.m ?? "total", x]));
check("empty month present with zeros (Oct)", byM["2026-10-01"]?.c === "0.00" && byM["2026-10-01"]?.n === "0.00", JSON.stringify(byM["2026-10-01"]));
check("Nov: collections 500, expense 200, net 300", byM["2026-11-01"]?.c === "500.00" && byM["2026-11-01"]?.e === "200.00" && byM["2026-11-01"]?.n === "300.00", JSON.stringify(byM["2026-11-01"]));
check("Dhaka boundary: 19:00Z Nov 30 counts in December", byM["2026-12-01"]?.c === "1000.00", JSON.stringify(byM["2026-12-01"]));
check("Dec: other income 300, voided expense excluded", byM["2026-12-01"]?.i === "300.00" && byM["2026-12-01"]?.e === "0.00", JSON.stringify(byM["2026-12-01"]));
check("total row = sum in SQL (1500 / 300 / 200 / 1600)", byM.total?.c === "1500.00" && byM.total?.i === "300.00" && byM.total?.e === "200.00" && byM.total?.n === "1600.00", JSON.stringify(byM.total));
check("total row comes last", rows[rows.length - 1]?.m === null, JSON.stringify(rows.map((x) => x.m)));
rows = await mon(SA, `'2026-12-01', '2026-12-01'`);
check("Super Admin, all institutions, Dec: 1000 + 900 = 1900", rows[0]?.c === "1900.00", JSON.stringify(rows));
rows = await mon(SA, `'2026-12-01', '2026-12-01', '${IB}'`);
check("Super Admin filtered to B: 900", rows[0]?.c === "900.00", JSON.stringify(rows));
rows = await mon(A, `'2026-12-01', '2026-12-01', '${IB}'`);
check("Institution Admin A asking for B gets zeros (RLS)", rows[0]?.c === "0.00" && rows[0]?.i === "0.00", JSON.stringify(rows));
rows = await mon(B, `'2026-12-01', '2026-12-01'`);
check("B sees only its own (900)", rows[0]?.c === "900.00", JSON.stringify(rows));
rows = await mon(A, `'2026-12-17', '2026-12-03'`);
check("days are truncated to months: 17 Dec → 3 Dec is just December (1 month + total)", Array.isArray(rows) && rows.length === 2 && rows[0].m === "2026-12-01", JSON.stringify(rows));
rows = await mon(A, `'2026-12-01', '2026-11-01'`);
check("from after to: invalid_range", !rows.ok && /invalid_range/.test(rows.err), JSON.stringify(rows));
rows = await mon(A, `'2024-01-01', '2026-12-01'`);
check("36 months allowed", Array.isArray(rows) && rows.length === 37, rows.err ?? rows.length);
rows = await mon(A, `'2023-12-01', '2026-12-01'`);
check("37 months: range_too_long", !rows.ok && /range_too_long/.test(rows.err), JSON.stringify(rows));

r = await as(A, "authenticated", `select confirmed_count c, confirmed_total::text t, voided_count v from report_payments_summary('2026-11-01', '2026-12-01')`);
check("A payments summary Nov–Dec: 2 confirmed, 1500.00, 0 voided", r.rows?.[0]?.c === 2 && r.rows?.[0]?.t === "1500.00" && r.rows?.[0]?.v === 0, JSON.stringify(r));
await as(A, "authenticated", `select void_payment('${p2}', 'Wrong amount entered')`);
r = await as(A, "authenticated", `select confirmed_count c, confirmed_total::text t, voided_count v from report_payments_summary('2026-11-01', '2026-12-01')`);
check("after a void: 1 confirmed, 1000.00, 1 voided", r.rows?.[0]?.c === 1 && r.rows?.[0]?.t === "1000.00" && r.rows?.[0]?.v === 1, JSON.stringify(r));
r = await as(SA, "authenticated", `select confirmed_total::text t from report_payments_summary('2026-12-01', '2026-12-01')`);
check("Super Admin Dec payments total 1900.00", r.rows?.[0]?.t === "1900.00", JSON.stringify(r));
r = await as(B, "authenticated", `select confirmed_count c from report_payments_summary('2026-11-01', '2026-12-01', '${IA}')`);
check("B asking for A's payments: 0 (RLS)", r.rows?.[0]?.c === 0, JSON.stringify(r));

r = await as(SA, "authenticated", `select students_owing n, outstanding::text o from report_dues_summary()`);
const dues = r.rows?.[0];
r = await as(SA, "authenticated", `select count(*)::int n, coalesce(sum(outstanding),0)::text o from v_student_dues where outstanding > 0`);
check("dues summary equals the view (all institutions)", dues?.n === r.rows?.[0]?.n && Number(dues?.o) === Number(r.rows?.[0]?.o) && dues?.n > 0, JSON.stringify({ dues, view: r.rows }));
r = await as(B, "authenticated", `select students_owing n from report_dues_summary('${IA}')`);
check("B asking for A's dues: 0 (RLS)", r.rows?.[0]?.n === 0, JSON.stringify(r));

r = await as(null, "anon", `select * from report_monthly('2026-12-01', '2026-12-01')`);
check("anon cannot call report_monthly", !r.ok && /permission denied/.test(r.err), r.err);
const fns = (await db.query(`select proname, prosecdef, provolatile from pg_proc where proname in ('report_monthly','report_payments_summary','report_dues_summary')`)).rows;
check("3 functions, all security invoker and stable", fns.length === 3 && fns.every((f) => f.prosecdef === false && f.provolatile === "s"), JSON.stringify(fns));
const idx = (await db.query(`select indexname from pg_indexes where schemaname='public'`)).rows.map((x) => x.indexname);
const want = ["payments_paid_at_idx", "other_incomes_inst_date_idx", "other_incomes_date_idx", "expenses_inst_date_idx", "expenses_date_idx", "audit_logs_action_created_idx", "audit_logs_actor_created_idx"];
check("all 017 indexes exist", want.every((w) => idx.includes(w)), want.filter((w) => !idx.includes(w)).join(","));

// Audit log page (4c): RLS scope and the filters' indexes.
r = await as(A, "authenticated", `select count(*)::int n, count(*) filter (where institution_id <> '${IA}')::int other from audit_logs`);
check("IA reads only own institution's audit rows", r.ok && r.rows[0].n >= 2 && r.rows[0].other === 0, JSON.stringify(r));
r = await as(A, "authenticated", `select count(*)::int n from audit_logs where institution_id = '${IB}'`);
check("IA filtering by another institution gets nothing", r.ok && r.rows[0].n === 0, JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int n from audit_logs where action = 'record_payment'`);
check("SA reads every institution's audit rows", r.ok && r.rows[0].n === 3, JSON.stringify(r));
const plan = async (where) => (await db.query(`explain select id from audit_logs where ${where} order by created_at desc limit 50`)).rows.map((x) => x["QUERY PLAN"]).join(" ");
await db.exec("set enable_seqscan = off");
let pl = await plan("action = 'record_payment'");
check("action filter uses audit_logs_action_created_idx", pl.includes("audit_logs_action_created_idx"), pl);
pl = await plan(`actor_id = '${A}'`);
check("actor filter uses audit_logs_actor_created_idx", pl.includes("audit_logs_actor_created_idx"), pl);
await db.exec("reset enable_seqscan");

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
