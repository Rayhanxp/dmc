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
const S1 = "10000000-0000-0000-0000-000000000001";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles values ('${A}','A','institution_admin',true,now()),('${B}','B','institution_admin',true,now()),('${SA}','S','super_admin',true,now());
 insert into institutions(id,name,code) values ('${IA}','Inst A','DMC-001'),('${IB}','Inst B','WTI-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');
 insert into students(id,institution_id,student_code,full_name) values ('${S1}','${IA}','S1','Rahim');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('f0000000-0000-0000-0000-00000000000a','${IA}','Tuition','monthly',1000);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${S1}','f0000000-0000-0000-0000-00000000000a',1000,'2026-10-01');
 select _generate_obligations('2026-12-01');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();
const fin = async (uid = A) => (await as(uid, "authenticated", `select collections::text c, other_income::text i, expenses::text e, approved_remittance::text r, pending_remittance::text p, available::text a, available_to_remit::text x from v_institution_financials where institution_id='${IA}'`)).rows?.[0];

let r = await as(A, "authenticated", `select record_payment('${S1}', 3000, 'cash', null, '${u()}') id`);
check("collect 3000", r.ok, r.err); const pay = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 500, '2026-12-01', null, '${u()}') id`);
check("other income 500", r.ok, r.err); const inc = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 700, '2026-12-02', null, '${u()}') id`);
check("expense 700", r.ok, r.err); const exp = r.rows?.[0]?.id;
let f = await fin();
check("available = 3000+500-700 = 2800", f?.a === "2800.00" && f?.x === "2800.00", JSON.stringify(f));

r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 1, '2999-01-01', null, '${u()}')`);
check("future date rejected", !r.ok && /future_date/.test(r.err), r.err);
r = await as(A, "authenticated", `select submit_remittance(3000, null, '${u()}')`);
check("remit above available rejected", !r.ok && /insufficient_balance/.test(r.err), r.err);

const rq = u();
r = await as(A, "authenticated", `select submit_remittance(2500, 'Dec batch', '${rq}') id`);
check("remit 2500 submitted (pending)", r.ok, r.err); const s1 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select submit_remittance(2500, 'Dec batch', '${rq}') id`);
check("same request id = same submission", r.rows?.[0]?.id === s1, JSON.stringify(r));
f = await fin();
check("pending reserves: available 2800, to-remit 300", f?.a === "2800.00" && f?.x === "300.00" && f?.p === "2500.00", JSON.stringify(f));
r = await as(A, "authenticated", `select submit_remittance(900, null, '${u()}')`);
check("second remit above (available − pending) rejected", !r.ok && /insufficient_balance/.test(r.err), r.err);
r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 900, '2026-12-03', null, '${u()}')`);
check("expense above (available − pending) rejected", !r.ok && /insufficient_balance/.test(r.err), r.err);
r = await as(A, "authenticated", `select void_payment('${pay}', 'Entered by mistake')`);
check("cannot void payment when funds committed", !r.ok && /funds_committed/.test(r.err), r.err);
r = await as(A, "authenticated", `select void_income('${inc}', 'Entered by mistake')`);
check("cannot void income when funds committed", !r.ok && /funds_committed/.test(r.err), r.err);
r = await as(A, "authenticated", `select void_expense('${exp}', 'Wrong entry')`);
check("voiding an expense is allowed (increases balance)", r.ok, r.err);
f = await fin();
check("after expense void: to-remit 1000", f?.x === "1000.00", JSON.stringify(f));

r = await as(A, "authenticated", `select review_remittance('${s1}', true, null)`);
check("admin cannot approve", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(B, "authenticated", `select count(*)::int n from remittance_submissions`);
check("B cannot see A's submissions", r.rows?.[0]?.n === 0, JSON.stringify(r));
r = await as(SA, "authenticated", `select review_remittance('${s1}', false, 'x')`);
check("reject needs a real note", !r.ok && /note_required/.test(r.err), r.err);
r = await as(SA, "authenticated", `select review_remittance('${s1}', true, 'OK') `);
check("super admin approves", r.ok, r.err);
r = await as(SA, "authenticated", `select review_remittance('${s1}', true, null)`);
check("cannot review twice", !r.ok && /not_pending/.test(r.err), r.err);
r = await as(SA, "authenticated", `select count(*)::int n from remittance_approvals where submission_id='${s1}'`);
check("exactly one approval row", r.rows?.[0]?.n === 1, JSON.stringify(r));
f = await fin();
check("approved: collections unchanged 3000 (remittance is not income)", f?.c === "3000.00" && f?.r === "2500.00" && Number(f?.p) === 0, JSON.stringify(f));
check("available = 3000+500-0-2500 = 1000", f?.a === "1000.00" && f?.x === "1000.00", JSON.stringify(f));

r = await as(A, "authenticated", `select submit_remittance(300, null, '${u()}') id`);
const s2 = r.rows?.[0]?.id;
r = await as(SA, "authenticated", `select review_remittance('${s2}', false, 'Amount mismatch')`);
check("reject works", r.ok, r.err);
f = await fin();
check("rejected remit frees the reserve (1000)", f?.x === "1000.00" && Number(f?.p) === 0 && f?.r === "2500.00", JSON.stringify(f));
r = await as(A, "authenticated", `select count(*)::int n from remittance_submissions`);
check("rejected row kept for history", r.rows?.[0]?.n === 2, JSON.stringify(r));

r = await as(A, "authenticated", `delete from expenses`);
check("client DELETE on expenses denied", !r.ok);
r = await as(A, "authenticated", `update remittance_submissions set status='approved' where id='${s2}'`);
check("client cannot self-approve", !r.ok);
r = await (async () => { try { await db.exec(`update remittance_submissions set status='approved' where id='${s2}'`); return { ok: true }; } catch (e) { return { ok: false, err: e.message }; } })();
check("even superuser cannot alter a reviewed submission", !r.ok && /final/.test(r.err), r.err);
r = await (async () => { try { await db.exec(`delete from remittance_approvals`); return { ok: true }; } catch (e) { return { ok: false }; } })();
check("approvals cannot be deleted", !r.ok);
r = await as(SA, "authenticated", `select submit_remittance(1, null, '${u()}')`);
check("super admin cannot submit remittance", !r.ok);
r = await as(SA, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 1, '2026-12-01', null, '${u()}')`);
check("super admin cannot record expenses", !r.ok);
r = await as(SA, "authenticated", `select count(*)::int n from v_institution_financials`);
check("super admin sees financials of all institutions (2)", r.rows?.[0]?.n === 2, JSON.stringify(r));
r = await as(B, "authenticated", `select count(*)::int n from v_institution_financials`);
check("admin B sees only own financial row", r.rows?.[0]?.n === 1, JSON.stringify(r));
r = await as(A, "authenticated", `select _financials('${IA}')`);
check("internal _financials not callable by clients", !r.ok);

// the previous phase tests must still hold: void a payment when nothing is committed
await db.exec(`select _generate_obligations('2027-01-01')`);
r = await as(A, "authenticated", `select record_payment('${S1}', 500, 'cash', null, '${u()}') id`);
const p3 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select void_payment('${p3}', 'Wrong student chosen')`);
check("normal void still works when balance is free", r.ok, r.err);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
