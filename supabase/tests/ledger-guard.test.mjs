// Migration 010: no role (not even service_role or the owner) can DELETE or TRUNCATE ledger tables.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; -- as on Supabase
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon, service_role; grant usage on schema public to anon, authenticated, service_role;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(dir + f, "utf8"));

const A = crypto.randomUUID(), IA = "00000000-0000-0000-0000-00000000000a", S1 = "10000000-0000-0000-0000-000000000001";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a');
 insert into profiles values ('${A}','A','institution_admin',true,now());
 insert into institutions(id,name,code) values ('${IA}','Inst A','DMC-001');
 insert into institution_admins values ('${A}','${IA}');
 insert into students(id,institution_id,student_code,full_name) values ('${S1}','${IA}','S1','Rahim');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('f0000000-0000-0000-0000-00000000000a','${IA}','Tuition','monthly',1000);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${S1}','f0000000-0000-0000-0000-00000000000a',1000,'2026-11-01');
 select _generate_obligations('2026-12-01');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
const owner = async (sql) => { try { await db.exec(sql); return { ok: true }; } catch (e) { return { ok: false, err: e.message }; } };
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();

// put a row in every ledger table
let r = await as(A, "authenticated", `select record_payment('${S1}', 500, 'cash', null, '${u()}')`);
check("setup: payment recorded", r.ok, r.err);
r = await as(A, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 100, '2026-12-01', null, '${u()}')`);
check("setup: income recorded", r.ok, r.err);
r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 50, '2026-12-01', null, '${u()}')`);
check("setup: expense recorded", r.ok, r.err);
r = await as(A, "authenticated", `select submit_remittance(100, null, '${u()}')`);
check("setup: remittance submitted", r.ok, r.err);

const LEDGER = ["payments", "payment_allocations", "fee_obligations", "other_incomes", "expenses",
  "remittance_submissions", "remittance_approvals", "audit_logs", "receipt_counters"];

for (const t of LEDGER) {
  r = await as(null, "service_role", `delete from ${t}`);
  check(`service_role cannot DELETE ${t}`, !r.ok && /permission denied/.test(r.err), r.err);
  r = await as(null, "service_role", `truncate ${t} cascade`);
  check(`service_role cannot TRUNCATE ${t}`, !r.ok, r.err);
  r = await as(A, "authenticated", `truncate ${t} cascade`);
  check(`authenticated cannot TRUNCATE ${t}`, !r.ok, r.err);
  r = await owner(`truncate ${t} cascade`);
  check(`even the table owner cannot TRUNCATE ${t} (trigger)`, !r.ok && /cannot be truncated/.test(r.err), r.err);
}

r = await owner(`delete from audit_logs`);
check("audit_logs: owner cannot delete (append-only)", !r.ok && /immutable/.test(r.err), r.err);
r = await owner(`update audit_logs set action = 'x'`);
check("audit_logs: owner cannot update (append-only)", !r.ok && /immutable/.test(r.err), r.err);

// service_role still does what it legitimately needs (seed / invite): read, and write non-ledger tables
r = await as(null, "service_role", `select count(*)::int n from payments`);
check("service_role can still SELECT ledger tables", r.ok && r.rows[0].n === 1, r.err);
r = await as(null, "service_role", `insert into classes(institution_id, name) values ('${IA}', 'Class 1')`);
check("service_role can still INSERT non-ledger rows", r.ok, r.err);

// normal money flows still work after 010
r = await as(A, "authenticated", `select record_payment('${S1}', 100, 'cash', null, '${u()}') id`);
check("record_payment still works (receipt counter update allowed)", r.ok, r.err);
const p = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select void_payment('${p}', 'Wrong amount entered')`);
check("void_payment still works", r.ok, r.err);
r = await as(A, "authenticated", `select count(*)::int n from audit_logs`);
check("audit entries still appended by functions", r.ok && r.rows[0].n >= 6, JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
