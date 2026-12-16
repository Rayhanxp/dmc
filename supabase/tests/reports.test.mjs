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

r = await as(A, "authenticated", `select month::text m, collections::text c, other_income::text i, expenses::text e from v_monthly_summary order by month`);
const m = Object.fromEntries((r.rows ?? []).map(x => [x.m, x]));
check("Nov: collections 500, expense 200", m["2026-11-01"]?.c === "500.00" && m["2026-11-01"]?.e === "200.00", JSON.stringify(r.rows));
check("Dhaka boundary: 19:00Z Nov 30 counts in DECEMBER (1000)", m["2026-12-01"]?.c === "1000.00", JSON.stringify(r.rows));
check("Dec: other income 300", m["2026-12-01"]?.i === "300.00", JSON.stringify(r.rows));
check("voided expense excluded from Dec", Number(m["2026-12-01"]?.e) === 0, JSON.stringify(r.rows));
check("A sees only its own months (2 rows)", r.rows?.length === 2, JSON.stringify(r.rows));
r = await as(SA, "authenticated", `select count(*)::int n from v_monthly_summary`);
check("super admin sees both institutions' rows", r.rows?.[0]?.n === 3, JSON.stringify(r));
r = await as(B, "authenticated", `select sum(collections)::text c from v_monthly_summary`);
check("B sees only its own total (900)", r.rows?.[0]?.c === "900.00", JSON.stringify(r));
await as(A, "authenticated", `select void_payment('${p2}', 'Wrong amount entered')`);
r = await as(A, "authenticated", `select sum(collections)::text c from v_monthly_summary`);
check("voided payment leaves the monthly summary", r.rows?.[0]?.c === "1000.00", JSON.stringify(r));

r = await as(A, "authenticated", `select student_id, outstanding::text o, oldest_unpaid_month::text om from v_student_dues order by o desc`);
const dues = Object.fromEntries((r.rows ?? []).map(x => [x.student_id, x]));
check("S1: Nov 1000 + Dec 1000 due, 1000 paid => 1000 outstanding, oldest unpaid Dec", dues[S1]?.o === "1000.00" && dues[S1]?.om === "2026-12-01", JSON.stringify(r.rows));
check("S2: untouched 1000 outstanding", dues[S2]?.o === "1000.00", JSON.stringify(r.rows));
check("A cannot see B's student dues", !dues[T1] && r.rows?.length === 2, JSON.stringify(r.rows));
r = await as(null, "anon", `select * from v_monthly_summary`);
check("anon cannot read reports", !r.ok);

r = await as(A, "authenticated", `select students_total, students_active, outstanding_dues::text od, students_owing from v_institution_stats`);
check("stats: A sees only its own row (2 students, dues 2000, 2 owing)", r.rows?.length === 1 && r.rows[0].students_total === 2 && r.rows[0].od === "2000.00" && r.rows[0].students_owing === 2, JSON.stringify(r.rows));
r = await as(SA, "authenticated", `select count(*)::int n from v_institution_stats`);
check("stats: super admin sees both institutions", r.rows?.[0]?.n === 2, JSON.stringify(r));
r = await as(null, "anon", `select * from v_institution_stats`);
check("stats: anon denied", !r.ok);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
