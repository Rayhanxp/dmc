// 6b (migration 031): the Super Admin's four pages. Every figure is checked against the function the rest of the app
// already uses for it (student_list / student_overview, institution_period_totals, v_institution_financials,
// finance_entries / finance_summary), so these pages can never show a different number. Plus admin management:
// deactivate / reactivate (audited, never oneself, never the last active Super Admin) and link_super_admin.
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

const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID(), SA2 = crypto.randomUUID(), NEW = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email,last_sign_in_at) values ('${A}','a@x.test', now()),('${B}','b@x.test', null),('${SA}','owner@x.test', now()),
   ('${SA2}','second@x.test', null),('${NEW}','new@x.test', null);
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B Admin','institution_admin'),('${SA}','Owner','super_admin');
 update profiles set password_set_at = now() where id in ('${A}','${SA}');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, sql, role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 600))); };
const val = async (uid, sql) => { const r = await as(uid, sql); if (!r.ok) throw new Error(sql + " → " + r.err); return Object.values(r.rows[0])[0]; };
const rows = async (uid, sql) => { const r = await as(uid, sql); if (!r.ok) throw new Error(sql + " → " + r.err); return r.rows; };
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows).slice(0, 300) : r.err);
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const u = () => crypto.randomUUID();
const ob = async (sid, month) => (await db.query(`select id from fee_obligations where student_id = '${sid}' and period = '${month}-01'`)).rows[0].id;
const N = (x) => Number(x);

// ───────── setup (Dhaka, March 2026) ─────────
await clock("2026-03-31");
const c9 = await val(A, `select create_class('Class 9', 'নবম শ্রেণি')`);
const tuition = await val(A, `select create_fee_type('Tuition', 'monthly', 1000)`);
await val(A, `select set_class_fees('${c9}', '[{"fee_type_id":"${tuition}","amount":"1000"}]')`);
const s1 = await val(A, `select create_student('A-1', 'Rahim', '${c9}', 'A', 1, null, '01711-223344', p_admitted_on => date '2026-01-05', p_backfill_total => 3000)`);
const s2 = await val(A, `select create_student('A-2', 'Karim', '${c9}', 'A', 2, p_admitted_on => date '2026-03-02')`);
const s3 = await val(A, `select create_student('A-3', 'Tania', '${c9}', 'A', 3, p_admitted_on => date '2026-03-02')`);
await val(A, `select set_student_status('${s3}', 'inactive', 'Left the institution')`);
await val(A, `select waive_obligation('${await ob(s2, "2026-03")}', 'Scholarship for March')`);
const cB = await val(B, `select create_class('Class 6')`);
const ftB = await val(B, `select create_fee_type('Tuition', 'monthly', 500)`);
await val(B, `select set_class_fees('${cB}', '[{"fee_type_id":"${ftB}","amount":"500"}]')`);
const b1 = await val(B, `select create_student('B-1', 'Rahima', '${cB}', p_admitted_on => date '2026-03-02')`);
await val(A, `select record_payment('${s1}', 1500, 'cash', null, '${u()}') id`);
await val(B, `select record_payment('${b1}', 500, 'bkash', null, '${u()}') id`);
const catA = async (code, kind = "expense") => (await db.query(`select id from finance_categories where institution_id='${IA}' and kind='${kind}' and code='${code}'`)).rows[0].id;
const catB = async (code, kind = "expense") => (await db.query(`select id from finance_categories where institution_id='${IB}' and kind='${kind}' and code='${code}'`)).rows[0].id;
const today = "2026-03-31";
await val(A, `select record_expense('${await catA("utilities")}', 300, '2026-03-14', 'Electricity', '${u()}') id`);
await val(SA, `select record_expense('${await catA("rent")}', 2500, '2026-03-15', 'Rent paid by head office', '${u()}', 'bank', 'headquarters', '${IA}') id`);
const eVoid = await val(A, `select record_expense('${await catA("salary")}', 200, '2026-03-16', 'Wrong entry', '${u()}') id`);
await val(A, `select void_expense('${eVoid}', 'Entered by mistake today')`);
await val(B, `select record_expense('${await catB("utilities")}', 100, '2026-03-10', 'Water', '${u()}') id`);
await val(A, `select record_income('${await catA("other", "income")}', 400, '2026-03-12', 'Alumni donation', '${u()}') id`);
const r1 = await val(A, `select submit_remittance(500, 'March', '${u()}', null, 'bank', '${today}', 'TRX-A1') id`);
await val(SA, `select review_remittance('${r1}', true, 'Received')`);
// record_payment / review_remittance stamp the real now(); move them into the test's March (Dhaka)
// (test only: the immutability triggers are switched off for this one back-dating step)
await db.exec(`alter table payments disable trigger user; alter table remittance_approvals disable trigger user;
  update payments set paid_at = '2026-03-20 10:00+06'; update remittance_approvals set approved_at = '2026-03-31 12:00+06';
  alter table payments enable trigger user; alter table remittance_approvals enable trigger user;`);

// ═════════ access ═════════
const READS = [
  "select sa_student_list()", "select sa_student_overview()", `select financial_summary('2026-01-01', '${today}')`,
  "select sa_finance_entries()", "select sa_finance_totals()", "select admin_list()",
];
for (const q of READS) {
  check(`Institution Admin refused: ${q}`, /forbidden/.test(errOf(await as(A, q))), errOf(await as(A, q)));
  check(`signed-out refused: ${q}`, !(await as(null, q)).ok);
  check(`anon cannot run: ${q}`, !(await as(null, q, "anon")).ok);
}
for (const f of ["sa_student_list", "sa_student_overview", "financial_summary", "sa_finance_entries", "sa_finance_totals", "admin_list"]) {
  const v = (await db.query(`select provolatile from pg_proc where proname = '${f}'`)).rows[0]?.provolatile;
  check(`${f} is read-only (stable)`, v === "s", v);
}

// ═════════ 1. students ═════════
let list = await rows(SA, `select * from sa_student_list(p_status => 'active')`);
check("all institutions: active students of both", list.length === 3 && N(list[0].total) === 3, JSON.stringify(list.map((r) => r.full_name)));
check("ordered by institution name", list[0].institution_code === "AAA-001" && list.at(-1).institution_code === "BBB-002", list.map((r) => r.institution_code).join());
check("row carries institution and class names", list[0].institution_name === "Inst A" && list[0].class_name === "Class 9" && list[0].class_name_bn === "নবম শ্রেণি");
check("no guardian phone column", !Object.keys(list[0]).some((k) => /phone|guardian/.test(k)), Object.keys(list[0]).join());
const sl = await rows(A, `select id, outstanding::text o, last_paid_at from student_list(p_inst => '${IA}', p_status => 'active')`);
for (const r of sl) {
  const m = list.find((x) => x.id === r.id);
  check(`outstanding matches student_list (${r.id.slice(0, 6)})`, m && N(m.outstanding) === N(r.o) && String(m.last_paid_at) === String(r.last_paid_at), JSON.stringify([m, r]));
}
let q = await rows(SA, `select full_name from sa_student_list(p_q => '2233')`);
check("search by phone digits finds the student", q.length === 1 && q[0].full_name === "Rahim", JSON.stringify(q));
q = await rows(SA, `select full_name from sa_student_list(p_q => '22')`);
check("fewer than 4 digits do not match phones", q.length === 0, JSON.stringify(q));
q = await rows(SA, `select full_name from sa_student_list(p_q => 'rahim')`);
check("search by name (case-insensitive, both institutions)", q.length === 2, JSON.stringify(q));
q = await rows(SA, `select full_name from sa_student_list(p_q => '100%')`);
check("% in search is literal", q.length === 0, JSON.stringify(q));
q = await rows(SA, `select full_name from sa_student_list(p_inst => '${IB}')`);
check("institution filter", q.length === 1 && q[0].full_name === "Rahima", JSON.stringify(q));
q = await rows(SA, `select full_name from sa_student_list(p_dues_only => true)`);
check("dues only: Rahim owes, Karim waived, Tania (inactive) owes, Rahima paid up", q.map((r) => r.full_name).sort().join() === "Rahim,Tania", JSON.stringify(q));
q = await rows(SA, `select full_name, total from sa_student_list(p_limit => 2, p_offset => 2)`);
check("pagination: page 2 of 4", q.length === 2 && N(q[0].total) === 4, JSON.stringify(q));
q = await rows(SA, `select count(*) n from sa_student_list(p_limit => 1000)`);
check("page size capped at 100", N(q[0].n) <= 100);
const so = await val(SA, `select sa_student_overview() o`);
const ovA = await val(A, `select student_overview('${IA}') o`), ovB = await val(B, `select student_overview('${IB}') o`);
check("overview: counts per status", so.counts.active === 3 && so.counts.inactive === 1 && so.counts.graduated === 0, JSON.stringify(so));
check("overview: total due = sum of each institution's student_overview", N(so.total_due) === N(ovA.total_due) + N(ovB.total_due), `${so.total_due} vs ${ovA.total_due}+${ovB.total_due}`);
check("overview: students owing = sum", so.students_with_due === ovA.students_with_due + ovB.students_with_due, JSON.stringify(so));
check("overview: institutions with active students", so.institutions === 2, so.institutions);
const soB = await val(SA, `select sa_student_overview('${IB}') o`);
check("overview: one institution", soB.counts.active === 1 && N(soB.total_due) === N(ovB.total_due), JSON.stringify(soB));

// ═════════ 2. financial summary ═════════
const fs = await val(SA, `select financial_summary('2026-01-01', '${today}') f`);
const tt = await rows(SA, `select institution_id, collections::text c, expenses::text e, hq_expenses::text h, approved_remittance::text r
  from institution_period_totals('2026-01-01', '${today}')`);
const vf = await rows(SA, `select institution_id, available::text a from v_institution_financials`);
for (const r of fs.rows) {
  const t = tt.find((x) => x.institution_id === r.id), f = vf.find((x) => x.institution_id === r.id);
  check(`${r.code}: period sums = institution_period_totals`, N(r.collections) === N(t.c) && N(r.expenses) === N(t.e) && N(r.hq_expenses) === N(t.h) && N(r.received) === N(t.r), JSON.stringify([r, t]));
  check(`${r.code}: cash with institution = Available`, N(r.cash) === N(f.a), JSON.stringify([r, f]));
}
const rA = fs.rows.find((r) => r.code === "AAA-001");
check("A: collected 1,500, own expenses 300 (voided 200 left out), head office 2,500, received 500",
  N(rA.collections) === 1500 && N(rA.expenses) === 300 && N(rA.hq_expenses) === 2500 && N(rA.received) === 500, JSON.stringify(rA));
check("A: cash = 1,500 + 400 − 300 − 500 = 1,100 (head office not deducted)", N(rA.cash) === 1100, rA.cash);
check("A: dues = student_overview total_due", N(rA.dues) === N(ovA.total_due), `${rA.dues} vs ${ovA.total_due}`);
for (const k of ["collections", "expenses", "hq_expenses", "received", "cash", "dues"]) {
  check(`total ${k} = sum of rows (SQL)`, N(fs.total[k]) === fs.rows.reduce((a, r) => a + N(r[k]), 0), `${fs.total[k]}`);
}
check("no owner's net anywhere in the result", !JSON.stringify(fs).includes("owner"), Object.keys(fs.rows[0]).join());
check("months: Jan–Mar", fs.months.map((m) => m.month).join() === "2026-01,2026-02,2026-03", JSON.stringify(fs.months));
check("months: March collections 2,000, expenses both kinds 2,900", N(fs.months[2].collections) === 2000 && N(fs.months[2].expenses) === 2900, JSON.stringify(fs.months[2]));
const fsDay = await val(SA, `select financial_summary('2026-03-15', '2026-03-15') f`);
check("one day: head-office rent only; no months (shorter than a month)", N(fsDay.total.hq_expenses) === 2500 && N(fsDay.total.expenses) === 0 && fsDay.months.length === 0, JSON.stringify(fsDay.total));
check("one day: cash and dues are still 'as of today'", N(fsDay.total.cash) === N(fs.total.cash) && N(fsDay.total.dues) === N(fs.total.dues));
check("reversed range refused", /invalid_range/.test(errOf(await as(SA, `select financial_summary('2026-03-02', '2026-03-01')`))));

// ═════════ 3. income & expenses ═════════
let fe = await rows(SA, `select * from sa_finance_entries(p_month => '2026-03-01')`);
check("all institutions, March: 5 expense/income rows (voided listed)", fe.length === 5 && N(fe[0].total_count) === 5, fe.length);
check("rows carry institution code and recorder", fe.every((r) => r.institution_code && r.recorder_name), JSON.stringify(fe[0]));
check("newest first", fe[0].entry_date >= fe.at(-1).entry_date);
const feA = await rows(A, `select id from finance_entries('${IA}', 'all', '2026-03-01', null, null, 100, 0)`);
const mineA = fe.filter((r) => r.institution_id === IA).map((r) => r.id).sort().join();
check("institution A rows = finance_entries of A", mineA === feA.map((r) => r.id).sort().join());
fe = await rows(SA, `select * from sa_finance_entries(p_paid_by => 'headquarters')`);
check("paid by head office filter", fe.length === 1 && fe[0].paid_by === "headquarters" && N(fe[0].amount) === 2500, JSON.stringify(fe));
fe = await rows(SA, `select * from sa_finance_entries(p_category_code => 'utilities')`);
check("built-in category code across institutions", fe.length === 2 && new Set(fe.map((r) => r.institution_code)).size === 2, JSON.stringify(fe));
fe = await rows(SA, `select * from sa_finance_entries(p_type => 'income')`);
check("income tab", fe.length === 1 && fe[0].kind === "income", JSON.stringify(fe));
check("invalid type refused", /invalid_type/.test(errOf(await as(SA, `select * from sa_finance_entries(p_type => 'x')`))));
const ft = await val(SA, `select sa_finance_totals(p_month => '2026-03-01') t`);
const fsA = await val(A, `select finance_summary('${IA}', '2026-03-01') s`), fsB = await val(B, `select finance_summary('${IB}', '2026-03-01') s`);
check("institution expenses = A + B month_institution", N(ft.institution) === N(fsA.month_institution) + N(fsB.month_institution), `${ft.institution}`);
check("head office = A + B month_hq", N(ft.hq) === N(fsA.month_hq) + N(fsB.month_hq), `${ft.hq}`);
check("other income = A + B month_income", N(ft.income) === N(fsA.month_income) + N(fsB.month_income), `${ft.income}`);
check("total expenses both sides = 300 + 100 + 2,500", N(ft.total_expenses) === 2900, ft.total_expenses);
check("tab counts include the voided row; money does not", ft.counts.all === 5 && ft.counts.expense === 4 && ft.counts.income === 1, JSON.stringify(ft.counts));

// ═════════ 4. admin management ═════════
let al = await val(SA, `select admin_list() a`);
const byId = (id) => al.rows.find((r) => r.id === id);
check("lists both admins and the Super Admin", al.rows.length === 3 && al.counts.all === 3 && al.counts.institution === 2 && al.counts.super === 1, JSON.stringify(al.counts));
check("email and last sign-in come from auth.users", byId(A).email === "a@x.test" && byId(A).last_sign_in_at && byId(B).last_sign_in_at === null);
check("status: password set → active, none → invited", byId(A).status === "active" && byId(B).status === "invited", JSON.stringify([byId(A).status, byId(B).status]));
check("institution code shown; Super Admin has none", byId(A).institution_code === "AAA-001" && byId(SA).institution_code === null);
check("no password field anywhere", !JSON.stringify(al).match(/password(?!_set)/));
al = await val(SA, `select admin_list(p_q => 'kamal') a`);
check("search by name", al.rows.length === 1 && al.rows[0].id === A);
al = await val(SA, `select admin_list(p_q => 'b@x') a`);
check("search by email", al.rows.length === 1 && al.rows[0].id === B);

const audits = async (id) => (await db.query(`select action, details from audit_logs where entity_id = '${id}' and action like 'admin_%' order by id`)).rows;
check("Institution Admin cannot deactivate anyone", /forbidden/.test(errOf(await as(A, `select set_admin_active('${B}', false)`))));
check("Super Admin cannot deactivate themself", /not_self/.test(errOf(await as(SA, `select set_admin_active('${SA}', false)`))));
check("reason over 200 characters refused", /reason_too_long/.test(errOf(await as(SA, `select set_admin_active('${A}', false, repeat('x', 201))`))));
let r = await as(SA, `select set_admin_active('${A}', false, 'Left the job')`);
check("deactivate an Institution Admin", r.ok, errOf(r));
check("… profile inactive with reason", (await db.query(`select is_active, status_reason from profiles where id='${A}'`)).rows[0].status_reason === "Left the job");
check("… audited with actor, institution and reason", (await db.query(`select count(*) n from audit_logs where action='admin_deactivate' and entity_id='${A}'
  and actor_id='${SA}' and institution_id='${IA}' and details->>'reason' = 'Left the job'`)).rows[0].n === 1);
check("… the inactive admin no longer reaches their institution", (await val(A, `select my_institution_id() x`)) === null);
check("… listed under inactive", (await val(SA, `select admin_list('inactive') a`)).rows.map((x) => x.id).join() === A);
check("no change when already inactive", /no_change/.test(errOf(await as(SA, `select set_admin_active('${A}', false)`))));
r = await as(SA, `select set_admin_active('${A}', true)`);
check("reactivate", r.ok && (await db.query(`select is_active, status_reason from profiles where id='${A}'`)).rows[0].is_active === true, errOf(r));
check("… reason cleared, audited as admin_reactivate", (await db.query(`select status_reason from profiles where id='${A}'`)).rows[0].status_reason === null
  && (await audits(A)).map((x) => x.action).join() === "admin_deactivate,admin_reactivate");
check("not an admin refused", /not_an_admin/.test(errOf(await as(SA, `select set_admin_active('${u()}', false)`))));

// link_super_admin: service role only; actor must be an active Super Admin
check("signed-in users cannot run link_super_admin", !(await as(SA, `select link_super_admin('${SA2}', 'Second Owner', '${SA}')`)).ok);
check("service role, actor not a Super Admin → refused", /forbidden/.test(errOf(await as(null, `select link_super_admin('${SA2}', 'Second Owner', '${A}')`, "service_role"))));
r = await as(null, `select link_super_admin('${SA2}', 'Second Owner', '${SA}')`, "service_role");
check("service role + active Super Admin actor → profile created", r.ok && (await db.query(`select role from profiles where id='${SA2}'`)).rows[0]?.role === "super_admin", errOf(r));
check("… audited as invite_admin with role super_admin", (await db.query(`select count(*) n from audit_logs where action='invite_admin' and entity_id='${SA2}'
  and actor_id='${SA}' and details->>'role'='super_admin'`)).rows[0].n === 1);
check("… the new Super Admin starts as invited", (await val(SA, `select admin_list('super') a`)).rows.find((x) => x.id === SA2)?.status === "invited");

// last active Super Admin
r = await as(SA, `select set_admin_active('${SA2}', false, 'test')`);
check("with two Super Admins, one may deactivate the other", r.ok, errOf(r));
check("the second (now inactive) cannot act", /forbidden/.test(errOf(await as(SA2, `select set_admin_active('${SA}', false)`))));
r = await as(SA, `select set_admin_active('${SA2}', true)`);
check("reactivated", r.ok, errOf(r));
// SA2 tries to deactivate SA: allowed (SA2 stays). Then SA2 is the last one: SA (inactive) cannot act, and nobody can
// deactivate SA2 — check directly through the rule by having a third Super Admin try.
const SA3 = u();
await db.exec(`insert into auth.users(id,email) values ('${SA3}','third@x.test'); insert into profiles(id,full_name,role) values ('${SA3}','Third','super_admin')`);
check("deactivate SA (two others still active)", (await as(SA2, `select set_admin_active('${SA}', false)`)).ok);
check("deactivate SA3 (SA2 still active)", (await as(SA2, `select set_admin_active('${SA3}', false)`)).ok);
await db.exec(`update profiles set is_active = true where id = '${SA3}'`); // SA3 back, to attempt the last one
check("deactivate SA2 while SA3 active → allowed", (await as(SA3, `select set_admin_active('${SA2}', false)`)).ok);
// Now SA3 is the only active Super Admin. A deactivated one cannot act; SA3 cannot deactivate themself.
check("the last active Super Admin cannot be deactivated (by an inactive one)", /forbidden/.test(errOf(await as(SA2, `select set_admin_active('${SA3}', false)`))));
check("… nor by themself", /not_self/.test(errOf(await as(SA3, `select set_admin_active('${SA3}', false)`))));
// The rule itself: simulate a second active Super Admin calling while SA3 is the last.
const SA4 = u();
await db.exec(`insert into auth.users(id,email) values ('${SA4}','fourth@x.test'); insert into profiles(id,full_name,role) values ('${SA4}','Fourth','super_admin')`);
check("SA4 deactivates SA3 (SA4 remains)", (await as(SA4, `select set_admin_active('${SA3}', false)`)).ok);
// SA4 is now last; a stale session of SA3 (inactive) is refused, and the count rule refuses if it were reached:
await db.exec(`create or replace function is_super_admin() returns boolean language sql stable security definer set search_path = public as $$ select true $$`);
check("count rule: deactivating the last active Super Admin is refused even if the caller passes the role check",
  /last_super_admin/.test(errOf(await as(SA3, `select set_admin_active('${SA4}', false)`))));
check("… and SA4 is still active", (await db.query(`select is_active from profiles where id='${SA4}'`)).rows[0].is_active === true);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
