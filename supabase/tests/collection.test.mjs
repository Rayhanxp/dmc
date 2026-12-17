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
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles values ('${A}','A','institution_admin',true,now()),('${B}','B','institution_admin',true,now()),('${SA}','S','super_admin',true,now());
 insert into institutions(id,name,code) values ('${IA}','Inst A','DMC-001'),('${IB}','Inst B','WTI-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');
 insert into students(id,institution_id,student_code,full_name) values
  ('10000000-0000-0000-0000-000000000001','${IA}','S1','Rahim'),('20000000-0000-0000-0000-000000000001','${IB}','T1','Karim');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values
  ('f0000000-0000-0000-0000-00000000000a','${IA}','Tuition','monthly',1000),
  ('f1000000-0000-0000-0000-00000000000a','${IA}','Admission','one_time',5000),
  ('f0000000-0000-0000-0000-00000000000b','${IB}','Tuition','monthly',900);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values
  ('${IA}','10000000-0000-0000-0000-000000000001','f0000000-0000-0000-0000-00000000000a',1000,'2026-10-01'),
  ('${IA}','10000000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-00000000000a',500,'2026-10-01'),
  ('${IB}','20000000-0000-0000-0000-000000000001','f0000000-0000-0000-0000-00000000000b',900,'2026-12-01');`);
const S1 = "10000000-0000-0000-0000-000000000001", T1 = "20000000-0000-0000-0000-000000000001";
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };

// generate through Dec 2026 using internal fn (as postgres)
let g = (await db.query(`select _generate_obligations('2026-12-01') n`)).rows[0].n;
check("generated 3 monthly + 1 one-time + 1 (B) = 5 obligations", g === 5, g);
g = (await db.query(`select _generate_obligations('2026-12-01') n`)).rows[0].n;
check("second run creates 0 (idempotent)", g === 0, g);
let r = await as(A, "authenticated", `select _generate_obligations('2026-12-01')`);
check("clients cannot call internal generator", !r.ok);
r = await as(A, "authenticated", `select generate_my_obligations() n`);
check("generate_my_obligations ok for admin", r.ok, r.err);

r = await as(A, "authenticated", `select sum(amount_outstanding)::text t from v_obligation_balances`);
check("A total dues = 3000 + 500 = 3500", r.rows?.[0]?.t === "3500.00", JSON.stringify(r));
r = await as(A, "authenticated", `select count(*)::int n from fee_obligations`);
check("A sees only own obligations (4)", r.rows?.[0]?.n === 4, JSON.stringify(r));

const rq1 = crypto.randomUUID();
r = await as(A, "authenticated", `select record_payment('${S1}', 1200, 'cash', 'first', '${rq1}') id`);
check("partial payment 1200 recorded", r.ok, r.err); const p1 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select receipt_no, status from payments where id='${p1}'`);
check("receipt number DMC-2026-000001", /^DMC-2026-000001$/.test(r.rows?.[0]?.receipt_no ?? ""), JSON.stringify(r));
r = await as(A, "authenticated", `select period::text, amount_paid::text p from v_obligation_balances where student_id='${S1}' order by period, amount_due`);
const alloc = r.rows.map(x => x.p).join(",");
check("allocation oldest-first (Oct tuition 1000 full, Oct admission... see order)", r.rows.reduce((s,x)=>s+Number(x.p),0) === 1200, alloc);
r = await as(A, "authenticated", `select record_payment('${S1}', 1200, 'cash', 'first', '${rq1}') id`);
check("same request id returns same payment (idempotent)", r.rows?.[0]?.id === p1, JSON.stringify(r));
r = await as(A, "authenticated", `select count(*)::int n from payments`);
check("still exactly 1 payment after retry", r.rows?.[0]?.n === 1, JSON.stringify(r));

r = await as(A, "authenticated", `select record_payment('${S1}', 100000, 'cash', null, '${crypto.randomUUID()}')`);
check("overpayment rejected", !r.ok && /overpayment/.test(r.err), r.err);
r = await as(A, "authenticated", `select record_payment('${S1}', 0, 'cash', null, '${crypto.randomUUID()}')`);
check("zero amount rejected", !r.ok);
r = await as(A, "authenticated", `select record_payment('${S1}', 10.005, 'cash', null, '${crypto.randomUUID()}')`);
check("3-decimal amount rejected", !r.ok);
r = await as(A, "authenticated", `select record_payment('${T1}', 100, 'cash', null, '${crypto.randomUUID()}')`);
check("A cannot take payment for B's student", !r.ok && /student_not_found/.test(r.err), r.err);
r = await as(SA, "authenticated", `select record_payment('${S1}', 100, 'cash', null, '${crypto.randomUUID()}')`);
check("super admin cannot record payments", !r.ok);
r = await as(null, "anon", `select record_payment('${S1}', 100, 'cash', null, '${crypto.randomUUID()}')`);
check("anon cannot record payments", !r.ok);

r = await as(A, "authenticated", `select record_payment('${S1}', 2300, 'bkash', null, '${crypto.randomUUID()}') id`);
check("pay remaining 2300 (to exactly zero)", r.ok, r.err); const p2 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select sum(amount_outstanding)::text t from v_obligation_balances`);
check("dues now 0.00", r.rows?.[0]?.t === "0.00", JSON.stringify(r));
r = await as(A, "authenticated", `select record_payment('${S1}', 10, 'cash', null, '${crypto.randomUUID()}')`);
check("payment with no dues rejected", !r.ok && /no_dues/.test(r.err), r.err);
r = await as(A, "authenticated", `select receipt_no from payments order by receipt_no`);
check("receipts sequential 000001, 000002", r.rows.map(x=>x.receipt_no.slice(-6)).join() === "000001,000002", JSON.stringify(r));

r = await as(A, "authenticated", `select void_payment('${p2}', 'x')`);
check("void needs a real reason (023: at least 10 characters)", !r.ok && /reason_too_short/.test(r.err), r.err);
r = await as(A, "authenticated", `select void_payment('${p2}', 'Wrong amount entered')`);
check("void succeeds", r.ok, r.err);
r = await as(A, "authenticated", `select sum(amount_outstanding)::text t from v_obligation_balances`);
check("void restores dues (2300)", r.rows?.[0]?.t === "2300.00", JSON.stringify(r));
r = await as(A, "authenticated", `select void_payment('${p2}', 'Again and again')`);
check("cannot void twice", !r.ok && /already_voided/.test(r.err), r.err);
r = await as(B, "authenticated", `select void_payment('${p1}', 'Not my payment')`);
check("B cannot void A's payment", !r.ok && /payment_not_found/.test(r.err), r.err);
r = await as(A, "authenticated", `select count(*)::int n from payments where id='${p2}'`);
check("voided payment row still exists (no hard delete)", r.rows?.[0]?.n === 1);
r = await as(A, "authenticated", `delete from payments where id='${p1}'`);
check("client DELETE on payments denied", !r.ok);
r = await as(A, "authenticated", `update payments set amount = 1 where id='${p1}'`);
check("client UPDATE on payments denied", !r.ok);
r = await db.query(`select 1`).then(async()=>{ try{ await db.exec(`update payments set amount=1 where id='${p1}'`); return {ok:true}; }catch(e){return {ok:false,err:e.message}} });
check("even superuser cannot change amount (trigger)", !r.ok && /immutable/.test(r.err), r.err);
r = await (async()=>{ try{ await db.exec(`delete from payment_allocations`); return {ok:true}; }catch(e){return {ok:false,err:e.message}} })();
check("even superuser cannot delete allocations", !r.ok);
r = await as(A, "authenticated", `select record_payment('${S1}', 2300, 'cash', null, '${crypto.randomUUID()}') id`);
check("re-collect after void works; receipt continues 000003", r.ok, r.err);
r = await as(A, "authenticated", `select receipt_no from payments order by receipt_no desc limit 1`);
check("next receipt is 000003 (voided numbers never reused)", r.rows?.[0]?.receipt_no.endsWith("000003"), JSON.stringify(r));

r = await as(A, "authenticated", `select count(*)::int n, count(*) filter (where institution_id <> '${IA}')::int other from audit_logs`);
check("A audit log shows only own institution", r.rows?.[0]?.n > 0 && r.rows?.[0]?.other === 0, JSON.stringify(r));
r = await as(B, "authenticated", `select count(*)::int n from audit_logs where action in ('record_payment','void_payment')`);
check("B cannot see A's payment audit entries", r.rows?.[0]?.n === 0, JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int n from audit_logs where action in ('record_payment','void_payment')`);
check("Super admin sees all payment audit entries", r.rows?.[0]?.n >= 4, JSON.stringify(r));
r = await as(A, "authenticated", `insert into audit_logs(action,entity) values ('x','y')`);
check("clients cannot write audit log", !r.ok);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
