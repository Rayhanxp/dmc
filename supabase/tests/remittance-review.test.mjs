// Migration 015: remittance_overview(), remittance_review_info(), list indexes. Local PGlite only.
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
 insert into profiles (id, full_name, role) values ('${A}','Admin A','institution_admin'),('${B}','Admin B','institution_admin'),('${SA}','Owner','super_admin');
 insert into institutions(id,name,code,address) values ('${IA}','Inst A','DMC-001','Dhaka'),('${IB}','Inst B','WTI-002','Tongi');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();
const today = `(now() at time zone 'Asia/Dhaka')::date`;
const id = (r) => r.rows?.[0]?.id;

// A: 1000 income. Sends 300 (approved), 200 ref "TRX-9" (rejected), 150 ref "trx -9" (pending, same reference once spaces are removed), 100 (pending). B: 900 income, sends 50 (pending).
await as(A, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, ${today}, null, '${u()}')`);
await as(B, "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 900, ${today}, null, '${u()}')`);
let r = await as(A, "authenticated", `select submit_remittance(300, null, '${u()}', null, 'bank', ${today}, 'TRX-1') id`); const s300 = id(r);
check("setup: 300 submitted", r.ok, r.err);
r = await as(A, "authenticated", `select submit_remittance(200, null, '${u()}', null, 'bank', ${today}, 'TRX-9') id`); const s200 = id(r);
r = await as(SA, "authenticated", `select review_remittance('${s300}', true, null)`);
check("setup: 300 approved", r.ok, r.err);
r = await as(SA, "authenticated", `select review_remittance('${s200}', false, 'Reference mismatch')`);
check("setup: 200 rejected", r.ok, r.err);
r = await as(A, "authenticated", `select submit_remittance(150, null, '${u()}', null, 'bank', ${today}, 'trx -9') id`); const s150 = id(r);
check("setup: 150 re-uses the rejected reference (allowed)", r.ok, r.err);
r = await as(A, "authenticated", `select submit_remittance(100, null, '${u()}') id`); const s100 = id(r);
r = await as(B, "authenticated", `select submit_remittance(50, null, '${u()}') id`);
check("setup: B 50 submitted", r.ok, r.err);

const ov = async (uid, inst) => {
  const q = await as(uid, "authenticated", `select pending_count pc, pending_total::text pt, approved_month_count amc, approved_month_total::text amt,
    rejected_month_count rmc, rejected_month_total::text rmt, received_total::text rt, approved_count ac, rejected_count rc, all_count n
    from remittance_overview(${inst ? `'${inst}'` : "null"})`);
  return q.ok ? q.rows[0] : q;
};
let o = await ov(SA);
check("SA overview: pending 3 = 300.00", o.pc === 3 && o.pt === "300.00", JSON.stringify(o));
check("SA overview: approved this month 1 = 300.00", o.amc === 1 && o.amt === "300.00", JSON.stringify(o));
check("SA overview: rejected this month 1 = 200.00", o.rmc === 1 && o.rmt === "200.00", JSON.stringify(o));
check("SA overview: received all time 300.00 (approved only)", o.rt === "300.00", JSON.stringify(o));
check("SA overview: tab counts approved 1, rejected 1, all 5", o.ac === 1 && o.rc === 1 && o.n === 5, JSON.stringify(o));
o = await ov(SA, IA);
check("SA overview filtered to A: pending 2 = 250.00, all 4", o.pc === 2 && o.pt === "250.00" && o.n === 4, JSON.stringify(o));
o = await ov(A);
check("Institution Admin A sees only its own (all 4)", o.n === 4 && o.pc === 2, JSON.stringify(o));
o = await ov(B);
check("Institution Admin B sees only its own (all 1, pending 50)", o.n === 1 && o.pt === "50.00", JSON.stringify(o));

// Dhaka month boundary: an approval at 23:59 on the last day of the previous Dhaka month is not "this month".
await db.exec(`set session_replication_role = replica;
  update remittance_submissions set reviewed_at = (date_trunc('month', now() at time zone 'Asia/Dhaka') - interval '1 minute') at time zone 'Asia/Dhaka' where id = '${s300}';
  set session_replication_role = origin;`);
o = await ov(SA);
check("approval one minute before the Dhaka month started is not 'this month'", o.amc === 0 && o.amt === "0.00" && o.rt === "300.00", JSON.stringify(o));
await db.exec(`set session_replication_role = replica;
  update remittance_submissions set reviewed_at = (date_trunc('month', now() at time zone 'Asia/Dhaka')) at time zone 'Asia/Dhaka' where id = '${s300}';
  set session_replication_role = origin;`);
o = await ov(SA);
check("approval exactly at the Dhaka month start counts", o.amc === 1, JSON.stringify(o));

const info = async (uid, sid) => {
  const q = await as(uid, "authenticated", `select available::text av, received_total::text rt, reference_uses ru, submitter_name nm from remittance_review_info('${sid}')`);
  return q.ok ? q.rows : q;
};
let i = await info(SA, s150);
check("review info: A available 1000 − 300 approved = 700.00", i[0]?.av === "700.00", JSON.stringify(i));
check("review info: received total 300.00", i[0]?.rt === "300.00", JSON.stringify(i));
check("review info: 'trx -9' was used once before (the rejected 'TRX-9'; case and spaces ignored)", i[0]?.ru === 1, JSON.stringify(i));
check("review info: submitter name", i[0]?.nm === "Admin A", JSON.stringify(i));
i = await info(SA, s100);
check("review info: no reference → 0 uses", i[0]?.ru === 0, JSON.stringify(i));
r = await as(A, "authenticated", `select submit_remittance(10, null, '${u()}', null, 'bank', ${today}, 'trx-1 ') id`);
check("duplicate of an approved reference is still blocked (migration 011)", !r.ok, r.err);
i = await info(SA, s300);
check("review info: the approved 'TRX-1' has no other use", i[0]?.ru === 0, JSON.stringify(i));
i = await info(B, s150);
check("Institution Admin B gets nothing for A's submission", Array.isArray(i) && i.length === 0, JSON.stringify(i));
i = await info(A, s150);
check("Institution Admin A gets its own submission's info", i[0]?.av === "700.00", JSON.stringify(i));

r = await as(null, "anon", `select * from remittance_overview(null)`);
check("anon cannot call remittance_overview", !r.ok && /permission denied/.test(r.err), r.err);
r = await as(null, "anon", `select * from remittance_review_info('${s150}')`);
check("anon cannot call remittance_review_info", !r.ok && /permission denied/.test(r.err), r.err);
for (const fn of ["remittance_overview", "remittance_review_info"]) {
  const p = (await db.query(`select prosecdef, provolatile from pg_proc where proname='${fn}'`)).rows[0];
  check(`${fn} is security invoker and stable (read-only, RLS applies)`, p.prosecdef === false && p.provolatile === "s", JSON.stringify(p));
}
const idx = (await db.query(`select indexname from pg_indexes where tablename='remittance_submissions'`)).rows.map((x) => x.indexname);
check("list indexes exist", ["remittance_submitted_idx", "remittance_inst_submitted_idx", "remittance_status_submitted_idx"].every((n) => idx.includes(n)), idx.join(","));

const aidx = (await db.query(`select indexname from pg_indexes where tablename='audit_logs'`)).rows.map((x) => x.indexname);
check("audit log index for newest-first across institutions", aidx.includes("audit_logs_created_idx"), aidx.join(","));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
