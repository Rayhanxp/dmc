// Migration 015: remittance_summary(), remittance_list(), remittance_review_context() and their indexes.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon; grant usage on schema public to anon, authenticated;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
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


let r;
// Money: A gets 10,000 in, B gets 5,000. Then submissions.
await as(A, "authenticated", `select record_income('Grant', 10000, '2026-12-01', null, '${u()}')`);
await as(B, "authenticated", `select record_income('Grant', 5000, '2026-12-01', null, '${u()}')`);
const sub = async (uid, amt, ref, period = "2026-11-01") => {
  const q = await as(uid, "authenticated", `select submit_remittance(${amt}, null, '${u()}', '${period}', 'bank', '2026-12-05', ${ref ? `'${ref}'` : "null"}) id`);
  if (!q.ok) throw new Error(q.err); return q.rows[0].id;
};
const a1 = await sub(A, 1000, "TRX-111");
const a2 = await sub(A, 2000, "TRX-222");
const a3 = await sub(A, 500, "TRX 333", "2026-10-01");
const b1 = await sub(B, 700, "BK-1");
const b2 = await sub(B, 300, null);
// Spread submission times so ordering is deterministic.
await db.exec(`alter table remittance_submissions disable trigger rem_guard; alter table remittance_submissions disable trigger rem_detail_guard;
  update remittance_submissions set submitted_at = '2026-12-01T04:00:00Z' where id = '${a1}';
  update remittance_submissions set submitted_at = '2026-12-02T04:00:00Z' where id = '${a2}';
  update remittance_submissions set submitted_at = '2026-12-03T04:00:00Z' where id = '${a3}';
  update remittance_submissions set submitted_at = '2026-12-04T04:00:00Z' where id = '${b1}';
  update remittance_submissions set submitted_at = '2026-12-05T04:00:00Z' where id = '${b2}';
  alter table remittance_submissions enable trigger rem_guard; alter table remittance_submissions enable trigger rem_detail_guard;`);
// a1 approved now (this month), a3 rejected now. Then A resubmits a3's reference (allowed after rejection).
r = await as(SA, "authenticated", `select review_remittance('${a1}', true, null)`); check("setup: a1 approved", r.ok, r.err);
r = await as(SA, "authenticated", `select review_remittance('${a3}', false, 'Reference mismatch')`); check("setup: a3 rejected", r.ok, r.err);
const a4 = await sub(A, 400, "trx333");
// An old approval (last year) must not count as "this month" but must count in the all-time total.
r = await as(SA, "authenticated", `select review_remittance('${b2}', true, null)`); check("setup: b2 approved", r.ok, r.err);
await db.exec(`alter table remittance_submissions disable trigger rem_guard;
  update remittance_submissions set reviewed_at = '2025-06-01T00:00:00Z' where id = '${b2}';
  alter table remittance_submissions enable trigger rem_guard;`);

const summary = async (uid, args = "") => {
  const q = await as(uid, "authenticated", `select pending_total::text pt, pending_count pc, approved_month_total::text amt, approved_month_count amc,
    rejected_month_total::text rmt, rejected_month_count rmc, received_total::text rt, tab_pending tp, tab_approved ta, tab_rejected tr, tab_all tall
    from remittance_summary(${args})`);
  return q.ok ? q.rows[0] : q;
};
let s = await summary(SA);
check("SA: pending = a2 2000 + b1 700 + a4 400 = 3100 (3)", s.pt === "3100.00" && s.pc === 3, JSON.stringify(s));
check("SA: approved this month = a1 1000 (b2 last year excluded)", s.amt === "1000.00" && s.amc === 1, JSON.stringify(s));
check("SA: rejected this month = a3 500", s.rmt === "500.00" && s.rmc === 1, JSON.stringify(s));
check("SA: received all time = 1000 + 300 = 1300", s.rt === "1300.00", JSON.stringify(s));
check("SA: tabs 3 / 2 / 1 / 6", s.tp === 3 && s.ta === 2 && s.tr === 1 && s.tall === 6, JSON.stringify(s));
s = await summary(SA, `'${IA}'`);
check("filter institution A: tabs 2/1/1/4, KPIs unfiltered", s.tp === 2 && s.ta === 1 && s.tr === 1 && s.tall === 4 && s.pt === "3100.00", JSON.stringify(s));
s = await summary(SA, `null, '2026-10-01'`);
check("filter period Oct 2026: only a3", s.tall === 1 && s.tr === 1, JSON.stringify(s));
s = await summary(SA, `null, null, ' trx333 '`);
check("search 'trx333' ignores spaces/case: a3 ('TRX 333') and a4", s.tall === 2, JSON.stringify(s));
s = await summary(SA, `null, null, 'ps-0002'`);
check("search by PS number (case-insensitive): A's PS-0002 and B's PS-0002", s.tall === 2, JSON.stringify(s));
s = await summary(SA, `null, null, '%'`);
check("search '%' is literal, not a wildcard", s.tall === 0, JSON.stringify(s));
s = await summary(A);
check("Institution Admin A: only own rows (pending 2400, all 4)", s.pt === "2400.00" && s.tall === 4 && s.rt === "1000.00", JSON.stringify(s));
s = await summary(B);
check("Institution Admin B: only own rows (pending 700, all 2)", s.pt === "700.00" && s.tall === 2, JSON.stringify(s));

const list = async (uid, args) => {
  const q = await as(uid, "authenticated", `select id, ps_no, institution_code c, amount::text a, status::text st, total_count n from remittance_list(${args})`);
  return q.ok ? q.rows : q;
};
let l = await list(SA, `'pending'`);
check("pending list: oldest first (a2, b1, a4)", l.map?.((x) => x.id).join() === [a2, b1, a4].join(), JSON.stringify(l));
check("pending list: total_count 3, institution code joined", l[0]?.n === 3 && l[0]?.c === "DMC-001", JSON.stringify(l));
l = await list(SA, `null`);
check("all list: newest first", l.map?.((x) => x.id).join() === [a4, b2, b1, a3, a2, a1].join(), JSON.stringify(l.map?.((x) => x.ps_no)));
l = await list(SA, `null, null, null, null, 2, 2`);
check("page 2 of size 2: rows 3–4, total_count still 6", l.length === 2 && l[0].id === b1 && l[1].id === a3 && l[0].n === 6, JSON.stringify(l));
l = await list(SA, `null, null, null, null, 5000, 0`);
check("p_limit 5000 accepted (SQL caps it at 1000), returns all 6", l.length === 6, JSON.stringify(l.length));
l = await list(SA, `'approved', '${IB}'`);
check("approved + institution B: b2 only", l.length === 1 && l[0].id === b2, JSON.stringify(l));
l = await list(A, `null`);
check("Institution Admin A sees only own submissions", l.length === 4 && l.every((x) => x.c === "DMC-001"), JSON.stringify(l));
r = await as(null, "anon", `select * from remittance_list(null)`);
check("anon cannot call remittance_list", !r.ok && /permission denied/.test(r.err), r.err);
r = await as(null, "anon", `select * from remittance_summary()`);
check("anon cannot call remittance_summary", !r.ok && /permission denied/.test(r.err), r.err);

const ctx = async (uid, id) => {
  const q = await as(uid, "authenticated", `select available::text av, available_after::text aa, received_total::text rt, received_after::text ra,
    within_balance wb, reference_reuse_count rc, submitted_by_name nm from remittance_review_context('${id}')`);
  return q.ok ? q.rows : q;
};
// A: income 10000 − approved 1000 = available 9000 (pending is not subtracted from "available").
let c = await ctx(SA, a2);
check("context a2: available 9000 → 7000", c[0]?.av === "9000.00" && c[0]?.aa === "7000.00", JSON.stringify(c));
check("context a2: received 1300 → 3300", c[0]?.rt === "1300.00" && c[0]?.ra === "3300.00", JSON.stringify(c));
check("context a2: within balance, reference not reused, submitter name", c[0]?.wb === true && c[0]?.rc === 0 && c[0]?.nm === "A", JSON.stringify(c));
c = await ctx(SA, a4);
check("context a4: reference used once before (rejected a3)", c[0]?.rc === 1, JSON.stringify(c));
c = await ctx(SA, b2);
check("context b2 (no reference): reuse count 0", c[0]?.rc === 0, JSON.stringify(c));
c = await ctx(B, a2);
check("Institution Admin B gets nothing for A's submission", Array.isArray(c) && c.length === 0, JSON.stringify(c));
r = await as(null, "anon", `select * from remittance_review_context('${a2}')`);
check("anon cannot call remittance_review_context", !r.ok && /permission denied/.test(r.err), r.err);

// Safety properties.
for (const f of ["remittance_summary", "remittance_list", "remittance_review_context"]) {
  const p = (await db.query(`select prosecdef, provolatile from pg_proc where proname = '${f}'`)).rows[0];
  check(`${f}: security invoker + stable (read-only)`, p.prosecdef === false && p.provolatile === "s", JSON.stringify(p));
}
const idx = (await db.query(`select indexname from pg_indexes where tablename = 'remittance_submissions'`)).rows.map((x) => x.indexname);
check("audit_logs_created_idx present", (await db.query(`select 1 from pg_indexes where indexname = 'audit_logs_created_idx'`)).rows.length === 1);
check("indexes present (institution+submitted, period, status+reviewed)", ["remittance_inst_submitted_idx", "remittance_period_idx", "remittance_status_reviewed_idx"].every((n) => idx.includes(n)), idx.join());

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
