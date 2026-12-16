import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";

const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant usage on schema public to anon, authenticated;
`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) { await db.exec(readFileSync(dir + f, "utf8")); console.log("migrated", f); }

// seed as superuser
const U = { sa: crypto.randomUUID(), a: crypto.randomUUID(), b: crypto.randomUUID() };
await db.exec(`
  insert into auth.users(id,email) values ('${U.sa}','sa@x'),('${U.a}','a@x'),('${U.b}','b@x');
  insert into profiles(id,full_name,role) values ('${U.sa}','SA','super_admin'),('${U.a}','A','institution_admin'),('${U.b}','B','institution_admin');
  insert into institutions(id,name,code) values ('00000000-0000-0000-0000-00000000000a','Inst A','AAA-001'),('00000000-0000-0000-0000-00000000000b','Inst B','BBB-002');
  insert into institution_admins values ('${U.a}','00000000-0000-0000-0000-00000000000a'),('${U.b}','00000000-0000-0000-0000-00000000000b');
`);
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";

async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; }
  catch (e) { return { ok: false, err: e.message }; }
  finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : "  " + extra)); };

// setup rows per tenant (as each admin)
// 019: classes are written only through create_class (audited); a direct INSERT is refused.
let r = await as(U.a, "authenticated", `insert into classes(institution_id,name) values ('${IA}','Direct') returning id`);
check("direct INSERT into classes denied (019)", !r.ok, JSON.stringify(r));
r = await as(U.a, "authenticated", `select create_class('Class A1') id`);
check("A can create class in own institution", r.ok, r.err); const clsA = r.rows?.[0]?.id;
r = await as(U.b, "authenticated", `select create_class('Class B1') id`);
const clsB = r.rows?.[0]?.id;
// 020: students are written only through create_student (audited); a direct INSERT is refused.
r = await as(U.a, "authenticated", `insert into students(institution_id,student_code,full_name) values ('${IA}','D-1','Direct')`);
check("direct INSERT into students denied (020)", !r.ok, JSON.stringify(r));
r = await as(U.a, "authenticated", `select create_student('DMC-0001','Rahim','${clsA}') id`);
check("A can create student", r.ok, r.err); const stA = r.rows?.[0]?.id;
r = await as(U.b, "authenticated", `select create_student('X-1','Karim',null) id`);
check("B can create student", r.ok, r.err);

r = await as(U.a, "authenticated", `select count(*)::int n from students`);
check("A sees only own students (1)", r.rows?.[0]?.n === 1, JSON.stringify(r));
r = await as(U.a, "authenticated", `select count(*)::int n from institutions`);
check("A sees only own institution", r.rows?.[0]?.n === 1, JSON.stringify(r));
r = await as(U.sa, "authenticated", `select count(*)::int n from students`);
check("Super admin reads all students (2)", r.rows?.[0]?.n === 2, JSON.stringify(r));

r = await as(U.a, "authenticated", `insert into students(institution_id,student_code,full_name) values ('${IB}','HACK-1','Evil')`);
check("A cannot insert student into B", !r.ok);
r = await as(U.a, "authenticated", `select create_student('DMC-0002','Yasin','${clsB}')`);
check("A cannot use B's class", !r.ok && /invalid_class/.test(r.err), r.err);
r = await as(U.a, "authenticated", `update students set full_name='pwn' where institution_id='${IB}' returning id`);
check("direct UPDATE of students denied (020)", !r.ok, JSON.stringify(r));
r = await as(U.a, "authenticated", `update students set institution_id='${IB}' where id='${stA}'`);
check("A cannot move own student to B (with check)", !r.ok);
r = await as(U.a, "authenticated", `delete from students where id='${stA}'`);
check("DELETE on students denied", !r.ok);
r = await as(U.sa, "authenticated", `insert into students(institution_id,student_code,full_name) values ('${IA}','SA-1','x')`);
check("Super admin cannot write student data", !r.ok);
r = await as(U.sa, "authenticated", `select create_student('SA-1','Super',null)`);
check("Super admin cannot call create_student", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select * from students`);
check("anon cannot read students", !r.ok);

r = await as(U.a, "authenticated", `update profiles set role='super_admin' where id='${U.a}'`);
check("Admin cannot change own role", !r.ok);
r = await as(U.a, "authenticated", `select create_institution('Evil','EVL-009','x')`);
check("Admin cannot call create_institution", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(U.sa, "authenticated", `select create_institution('Inst C','CCC-003','Dhaka')`);
check("Super admin create_institution works", r.ok, r.err);
r = await as(U.sa, "authenticated", `select count(*)::int n from audit_logs where action='create'`);
check("create_institution wrote audit log", r.rows?.[0]?.n === 1, JSON.stringify(r));
r = await as(U.sa, "authenticated", `insert into institutions(name,code) values ('Direct','DIR-001')`);
check("Direct INSERT into institutions denied", !r.ok);
r = await as(U.a, "authenticated", `select link_institution_admin('${U.b}','x','${IA}','${U.a}')`);
check("link_institution_admin not callable by clients", !r.ok);

// fees
r = await as(U.a, "authenticated", `insert into fee_types(institution_id,name,frequency,default_amount) values ('${IA}','Direct','monthly',1500)`);
check("direct INSERT into fee_types denied (019)", !r.ok, JSON.stringify(r));
r = await as(U.a, "authenticated", `select create_fee_type('Tuition','monthly',1500) id`);
check("fee type created", r.ok, r.err); const ft = r.rows?.[0]?.id;
r = await as(U.a, "authenticated", `select create_fee_type('Bad','monthly',0)`);
check("fee amount 0 rejected", !r.ok && /invalid_amount/.test(r.err), r.err);
// 020: fee assignments are written only through the student functions.
r = await as(U.a, "authenticated", `insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${stA}','${ft}',1500,'2026-12-01')`);
check("direct INSERT into fee_assignments denied (020)", !r.ok, JSON.stringify(r));
r = await as(U.a, "authenticated", `select set_student_fee('${stA}','${ft}',1500)`);
check("fee assignment created through set_student_fee", r.ok, r.err);
r = await db.query(`insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${stA}','${ft}',1500,'2026-12-15')`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("start_month must be 1st of month (table check)", !r.ok);
r = await as(U.b, "authenticated", `select set_student_fee('${stA}','${ft}',100)`);
check("B cannot set A's student's fee", !r.ok && /not_found/.test(r.err), r.err);

// inactive institution
await db.exec(`update institutions set status='inactive' where id='${IA}'`);
r = await as(U.a, "authenticated", `select count(*)::int n from students`);
check("Inactive institution: admin sees nothing", r.rows?.[0]?.n === 0, JSON.stringify(r));
r = await as(U.a, "authenticated", `select create_student('Z','Zed',null)`);
check("Inactive institution: admin cannot write", !r.ok && /forbidden/.test(r.err), r.err);

// 020c: helper calls in policies are wrapped in (select …) so they run once per query (InitPlan), not once per row.
const unwrapped = (await db.query(`select tablename, policyname, qual from pg_policies where schemaname = 'public'
  and (regexp_replace(coalesce(qual, '') || coalesce(with_check, ''), '\\(\\s*SELECT (is_super_admin|my_institution_id|auth\\.uid)\\(\\)[^)]*\\)', '', 'g')
       ~ '(is_super_admin|my_institution_id|auth\\.uid)\\(\\)')`)).rows;
check("every policy evaluates is_super_admin / my_institution_id / auth.uid once per query", unwrapped.length === 0, JSON.stringify(unwrapped));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
