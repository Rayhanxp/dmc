// PR 5.3c: the Super Admin's read-only institution view.
//  1. The Super Admin can READ one chosen institution through the same functions the Institution Admin uses
//     (student_list, student_profile, student_payments, class_summary, student_overview, dues_list/export, statement,
//     receipt_data, student_sections) and the page header in one call (institution_view, 026).
//  2. The Super Admin cannot WRITE anything of an institution: every writing function that `authenticated` may run is
//     either on a short allowlist of the Super Admin's own jobs (institutions, remittance review, own profile) or must
//     refuse the Super Admin. A new writing function fails this test until it is classified here. Each refusal is
//     called with real arguments (the institution's own students, payments, months) and nothing may change.
//  3. Direct table writes are refused too (RLS / grants).
//  4. An Institution Admin still cannot see or change another institution.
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

const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B','institution_admin'),('${SA}','Owner','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 500))); };
const val = async (uid, sql) => { const r = await as(uid, sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const one = async (uid, sql) => { const r = await as(uid, sql); return r.ok ? Object.values(r.rows[0] ?? {})[0] ?? null : { err: r.err }; };
const errOf = (r) => (r.ok ? "ok (" + JSON.stringify(r.rows).slice(0, 200) + ")" : r.err);
await db.exec(`create or replace function _today() returns date language sql stable as $$ select date '2026-05-20' $$`);

// ───────── setup: institution A with classes, fees, students, a payment, a waiver, income, expense; B with one student ─────────
const c10 = await val(A, `select create_class('Class 10')`);
const c11 = await val(A, `select create_class('Class 11')`);
const tuition = await val(A, `select create_fee_type('Monthly Tuition Fee', 'monthly', 1500, 'মাসিক বেতন')`);
const exam = await val(A, `select create_fee_type('Exam Fee', 'one_time', 800)`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1500"}]')`);
const s1 = await val(A, `select create_student('S-1', 'নুসরাত জাহান', '${c10}', 'A', 1, p_admitted_on => date '2026-01-10', p_backfill_total => 7500)`);
const s2 = await val(A, `select create_student('S-2', 'Rafi', '${c10}', 'B', 2, p_admitted_on => date '2026-03-03', p_backfill_total => 4500)`);
const pay1 = await val(A, `select record_payment('${s1}', 3000, 'cash', null, '${crypto.randomUUID()}')`);
const obMay = (await db.query(`select id from fee_obligations where student_id = '${s2}' and period = '2026-05-01'`)).rows[0].id;
await val(A, `select waive_obligation('${obMay}', 'Sibling discount for May')`);
const inc = await val(A, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 500, date '2026-05-10', 'Book fair', '${crypto.randomUUID()}')`);
const exp = await val(A, `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 200, date '2026-05-11', 'Electricity bill', '${crypto.randomUUID()}')`);
const cB = await val(B, `select create_class('B class')`);
const sB = await val(B, `select create_student('B-1', 'Other', '${cB}')`);
check("setup ok", !!(c10 && s1 && s2 && pay1 && inc && exp && sB));

// ═════════ 1. the Super Admin reads institution A (same functions, p_inst = A) ═════════
let r = await as(SA, `select * from student_list(null, null, null, null, 50, 0, '${IA}')`);
check("SA: student list of the chosen institution", r.ok && r.rows.map((x) => x.student_code).sort().join() === "S-1,S-2", errOf(r));
r = await as(SA, `select * from student_list(null, null, null, null, 50, 0, '${IA}', true)`);
check("SA: …with dues only", r.ok && r.rows.length === 2 && r.rows.every((x) => Number(x.outstanding) > 0), errOf(r));
r = await as(SA, `select * from student_list(null, null, null, 'নুসরাত', 50, 0, '${IA}')`);
check("SA: …search", r.ok && r.rows.length === 1 && r.rows[0].student_code === "S-1", errOf(r));
r = await as(SA, `select * from student_list(null, null, null, null, 50, 0, '${IB}')`);
check("SA: another institution's list is scoped to it", r.ok && r.rows.length === 1 && r.rows[0].student_code === "B-1", errOf(r));
let p = await one(SA, `select student_profile('${s1}')`);
check("SA: the same profile (student, dues, totals)", p?.student?.student_code === "S-1" && Array.isArray(p.dues) && p.totals?.paid === 3000, JSON.stringify(p).slice(0, 300));
p = await one(SA, `select student_payments('${s1}', 10, 0)`);
check("SA: payment history", p?.total === 1 && p.rows?.[0]?.id === pay1, JSON.stringify(p));
r = await as(SA, `select * from class_summary('${IA}')`);
check("SA: classes with students and dues", r.ok && r.rows.length >= 2 && r.rows.some((x) => x.class_id === c10 && x.active_students === 2 && x.outstanding === "7500.00"), errOf(r));
p = await one(SA, `select student_overview('${IA}')`);
check("SA: overview of the institution", p && !p.err, JSON.stringify(p));
r = await as(SA, `select * from dues_list(p_inst => '${IA}')`);
check("SA: dues list", r.ok && r.rows.length === 2, errOf(r));
p = await one(SA, `select dues_export(p_inst => '${IA}')`);
check("SA: dues export (scoped)", p?.rows?.length === 2, JSON.stringify(p));
p = await one(SA, `select student_statement('${s1}')`);
check("SA: statement", p && !p.err && JSON.stringify(p).includes("S-1"), JSON.stringify(p).slice(0, 300));
p = await one(SA, `select receipt_data('${pay1}')`);
check("SA: an existing receipt (read)", p?.receipt_no && p.student?.code === "S-1", JSON.stringify(p).slice(0, 300));
r = await as(SA, `select array_agg(s) s from student_sections('${IA}') s`);
check("SA: sections in use", r.ok && JSON.stringify(r.rows[0].s) === '["A","B"]', errOf(r));
r = await as(SA, `select id, amount from payments where institution_id = '${IA}' order by paid_at desc limit 10`);
check("SA: the institution's payments (table read)", r.ok && r.rows.length === 1, errOf(r));

// 026 institution_view: the page header and Summary in one call, from the same views the old page read.
p = await one(SA, `select institution_view('${IA}')`);
const src = await as(SA, `select s.students_active, s.students_total, s.outstanding_dues, s.students_owing, f.available
  from v_institution_stats s join v_institution_financials f using (institution_id) where institution_id = '${IA}'`);
const sv = src.rows[0];
check("SA: institution_view profile + classes + admin names", p?.profile?.code === "AAA-001" && p.classes === 2 && JSON.stringify(p.admins) === '["Kamal Hossain"]', JSON.stringify(p).slice(0, 300));
check("SA: institution_view = v_institution_stats", p?.stats?.students_active === sv.students_active && p.stats.students_total === sv.students_total
  && Number(p.stats.outstanding) === Number(sv.outstanding_dues) && p.stats.owing === sv.students_owing && Number(p.stats.outstanding) > 0, JSON.stringify([p?.stats, sv]));
check("SA: institution_view year figures", Number(p?.year?.collections) === 3000 && Number(p.year.expenses) === 200 && Number(p.year.other_income) === 500
  && p.year.payments_count === 1, JSON.stringify(p?.year));
check("SA: institution_view available = v_institution_financials", Number(p?.finance?.available) === Number(sv.available) && Number(sv.available) === 3300, JSON.stringify(p?.finance));
check("SA: institution_view 12 months, summing to the year", p?.months?.length === 12 && p.months[0].month.endsWith("-01")
  && p.months.reduce((t, m) => t + Number(m.collections), 0) === 3000 && p.months.reduce((t, m) => t + Number(m.expenses), 0) === 200, JSON.stringify(p?.months));
p = await one(SA, `select institution_view('${IB}')`);
check("SA: institution_view of another institution is scoped to it", p?.profile?.code === "BBB-002" && p.stats.students_total === 1 && Number(p.year.collections) === 0, JSON.stringify(p).slice(0, 200));
p = await one(SA, `select institution_view('${crypto.randomUUID()}')`);
check("SA: institution_view of an unknown id is null", p === null, JSON.stringify(p));
p = await one(A, `select institution_view('${IA}')`);
check("IA-A: institution_view of its own institution", p?.profile?.code === "AAA-001", JSON.stringify(p).slice(0, 200));
p = await one(B, `select institution_view('${IA}')`);
check("IA-B: institution_view of A is null", p === null, JSON.stringify(p));
await db.exec(`set role anon`); try { await db.query(`select institution_view('${IA}')`); check("anon: institution_view refused", false); }
catch (e) { check("anon: institution_view refused", /permission denied/.test(e.message), e.message); } finally { await db.exec("reset role"); }

// ═════════ 2. the Super Admin writes nothing of an institution ═════════
const TABLES = ["institutions", "profiles", "institution_admins", "classes", "students", "fee_types", "fee_assignments", "fee_obligations",
  "receipt_counters", "payments", "payment_allocations", "other_incomes", "expenses", "remittance_submissions", "remittance_approvals",
  "remittance_reversals", "class_fees", "student_class_history", "fee_waivers", "bulk_requests", "finance_categories", "audit_logs",
  "platform_settings", // 033 (6d)
  "student_no_counters"]; // 035 (6e): the ID serials — the Super Admin's refused admissions must not move them
const snapshot = async () => {
  const out = {};
  for (const t of TABLES) out[t] = (await db.query(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from ${t} x`)).rows[0].h;
  return out;
};
// The Super Admin's own jobs (not an institution's students or money): allowed, tested in their own suites.
// 5.4 (deliberate): expenses paid by head office are the Super Admin's own money, so record_expense (paid_by
// 'headquarters' only) and void_expense (any expense) are allowed, and so are the institution's expense/income
// categories (add / deactivate, brief §4). Each is tested in section 2b below and in expenses-both-sides.test.mjs;
// record_expense with paid_by 'institution' is still refused (CALLS).
const SA_OWN = new Set(["create_institution", "set_institution_status", "review_remittance", "reverse_remittance", "set_my_language",
  "mark_password_set", "log_auth_link", "void_expense", "add_finance_category", "set_finance_category_active",
  // 030 (media PR, developer's decision): the Super Admin may set any institution's logo and their own profile picture
  // (tested in media.test.mjs). Student photos stay view-only for the Super Admin (refused below).
  "set_institution_logo", "clear_institution_logo", "set_my_avatar", "clear_my_avatar",
  // 031 (6b, approved plan docs/plans/phase-6-superadmin.md): admin management is the Super Admin's own job —
  // deactivate / reactivate an admin (audited, never oneself, never the last active Super Admin). Tested in
  // superadmin-pages.test.mjs. It changes no institution data (students, money). link_super_admin is service-role
  // only and is checked below to be NOT callable by `authenticated`.
  "set_admin_active",
  // 033 (6d, approved plan docs/plans/phase-6d-profile-settings.md, reduced scope): the Super Admin's own name (any
  // admin may rename only themselves), the CMS logo (platform_settings, Super Admin only) and an institution's info
  // (name, address, phone, EIIN, board code, year — never code, status or logo; option (a): Super Admin only).
  // None touches students, fees or money; proven in the 033 block at the end of this file and in profile-settings.test.mjs.
  "set_my_name", "set_platform_logo", "clear_platform_logo", "update_institution_info"]);
const SA_EXCEPTION = new Set(["record_expense"]); // allowed only with paid_by = 'headquarters' (section 2b)
// Every other writing function, called as the Super Admin with real arguments of institution A.
const R = () => crypto.randomUUID();
const CALLS = {
  record_payment: `select record_payment('${s1}', 100, 'cash', null, '${R()}')`,
  void_payment: `select void_payment('${pay1}', 'Super Admin tries to void')`,
  waive_obligation: `select waive_obligation((select id from fee_obligations where student_id = '${s1}' and period = '2026-05-01'), 'Super Admin tries to waive')`,
  add_opening_balance: `select add_opening_balance('${s1}', 1000, 'Super Admin tries')`,
  add_opening_balances: `select add_opening_balances('[{"code":"S-2","amount":"100"}]'::jsonb, 'Super Admin tries', 100, '${R()}')`,
  import_students: `select import_students('[{"name":"SA Kid","class":"Class 10","father_name":"SA Father","fee_start":"2026-05"}]'::jsonb, 'Super Admin tries', 0, true, '${R()}')`,
  backfill_fee: `select backfill_fee('${s2}', '${tuition}', date '2026-01-01', 3000)`,
  change_student_class: `select change_student_class('${s1}', '${c11}', 'Super Admin tries')`,
  charge_class_fee: `select charge_class_fee('${c10}', null, '${exam}', date '2026-05-01', null, true)`,
  create_class: `select create_class('SA class')`,
  update_class: `select update_class('${c10}', 'Renamed by SA', null, null, 1)`,
  set_class_archived: `select set_class_archived('${c11}', true)`,
  set_class_fees: `select set_class_fees('${c10}', '[]'::jsonb)`,
  create_fee_type: `select create_fee_type('SA fee', 'monthly', 10)`,
  update_fee_type: `select update_fee_type('${exam}', 'Renamed by SA', 'one_time', 900)`,
  set_fee_type_active: `select set_fee_type_active('${exam}', false)`,
  add_classes_from_template: `select add_classes_from_template(array['class_6'])`,
  add_fee_types_from_template: `select add_fee_types_from_template('[{"key":"tuition","amount":"100"}]'::jsonb)`,
  create_student: `select create_student('SA-1', 'By SA', '${c10}')`,
  update_student: `select update_student('${s1}', 'S-1', 'Renamed by SA', null, null, null, null, null, date '2026-01-10')`,
  set_student_fee: `select set_student_fee('${s1}', '${tuition}', 10, date '2026-06-01')`,
  set_student_status: `select set_student_status('${s1}', 'inactive', 'Super Admin tries')`,
  generate_my_obligations: `select generate_my_obligations()`,
  record_income: `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id='${IA}'), 1, date '2026-05-10', 'by SA', '${R()}')`,
  // Only paid_by 'headquarters' is the Super Admin's; spending the institution's own cash is refused, with or without p_inst.
  record_expense: `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id='${IA}'), 1, date '2026-05-11', 'by SA', '${R()}', null, 'institution', '${IA}')`,
  void_income: `select void_income('${inc}', 'Super Admin tries to void')`,
  submit_remittance: `select submit_remittance(1, 'by SA', '${R()}')`,
  set_student_photo: `select set_student_photo('${s1}', 'students/${IA}/${s1}/${R()}.webp', 'students/${IA}/${s1}/${R()}-t.webp')`,
  clear_student_photo: `select clear_student_photo('${s1}')`,
};
const fns = (await db.query(`select distinct p.proname from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.provolatile = 'v' and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`)).rows.map((x) => x.proname);
const unclassified = fns.filter((f) => !SA_OWN.has(f) && !CALLS[f]);
check("the only partly-allowed function is record_expense", [...SA_EXCEPTION].every((f) => CALLS[f]), [...SA_EXCEPTION].join());
check("every writing function is classified (Super Admin's own job, or refused below)", unclassified.length === 0, unclassified.join(", "));
check("link_super_admin / link_institution_admin are not callable by signed-in users (service role only)",
  (await db.query(`select has_function_privilege('authenticated', 'link_super_admin(uuid, text, uuid)', 'execute') a,
                          has_function_privilege('authenticated', 'link_institution_admin(uuid, text, uuid, uuid)', 'execute') b`)).rows
    .every((r) => r.a === false && r.b === false));
// 037 (6g, approved plan docs/plans/phase-6g-admin-id.md): the sign-in lookup and throttle are service-role only, so no
// new function joins the Super Admin's allowlist. login_id is set only by triggers inside the link functions.
check("037: login_prepare / login_record / _next_admin_serial are not callable by signed-in users or anon (service role only)",
  (await db.query(`select bool_or(has_function_privilege(r, f, 'execute')) x
     from unnest(array['authenticated', 'anon']) r,
          unnest(array['login_prepare(text, text)', 'login_record(text, text, boolean)', '_next_admin_serial(text)', '_login_key(text)']) f`)).rows[0].x === false);
const missing = Object.keys(CALLS).filter((f) => !fns.includes(f));
check("…and every refused call names a function that exists", missing.length === 0, missing.join(", "));

const before = await snapshot();
for (const [f, sql] of Object.entries(CALLS)) {
  r = await as(SA, sql);
  check(`SA refused: ${f}`, !r.ok && !/syntax error|does not exist|function .* is not unique/.test(r.err), errOf(r));
}
const after = await snapshot();
const changed = TABLES.filter((t) => before[t] !== after[t]);
check("…and nothing changed in any table (audit log included)", changed.length === 0, changed.join(", "));

// Direct table writes (RLS / grants) as the Super Admin.
const direct = {
  "insert a payment": `insert into payments (institution_id, student_id, amount, method, receipt_no, request_id) values ('${IA}', '${s1}', 1, 'cash', 'X-1', '${R()}')`,
  "update a student": `update students set full_name = 'x' where id = '${s1}'`,
  "delete a student": `delete from students where id = '${s2}'`,
  "insert a waiver": `insert into fee_waivers (institution_id, obligation_id, amount, reason) values ('${IA}', '${obMay}', 1, 'xxxxxxxxxx')`,
  "update an obligation": `update fee_obligations set amount_due = 0 where student_id = '${s1}'`,
  "update a payment": `update payments set amount = 1 where id = '${pay1}'`,
  "insert a class": `insert into classes (institution_id, name) values ('${IA}', 'x')`,
};
for (const [what, sql] of Object.entries(direct)) {
  r = await as(SA, sql);
  check(`SA direct write refused: ${what}`, !r.ok || (r.rows?.length ?? 0) === 0, errOf(r));
}
const after2 = await snapshot();
check("…still nothing changed", TABLES.every((t) => after[t] === after2[t]), TABLES.filter((t) => after[t] !== after2[t]).join(", "));

// ═════════ 2b. the one write exception: expenses paid by head office ═════════
const catA = await val(SA, `select id from finance_categories where institution_id = '${IA}' and kind = 'expense' and code = 'rent'`);
r = await as(SA, `select record_expense('${catA}', 300, date '2026-05-12', 'Rent paid by head office', '${R()}')`);
check("SA: record_expense with the default paid_by (institution) refused", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select record_expense('${catA}', 300, date '2026-05-12', 'Rent paid by head office', '${R()}', null, 'headquarters')`);
check("SA: head-office expense without an institution refused", !r.ok && /institution_not_found/.test(r.err), errOf(r));
const before2b = await snapshot();
r = await as(SA, `select record_expense('${catA}', 300, date '2026-05-12', 'Rent paid by head office', '${R()}', null, 'headquarters', '${IA}') id`);
check("SA: records an expense paid by head office", r.ok, errOf(r));
const hqExp = r.rows?.[0]?.id;
const after2b = await snapshot();
const changed2b = TABLES.filter((t) => before2b[t] !== after2b[t]);
check("…which changes only expenses and the audit log", changed2b.join() === "expenses,audit_logs", changed2b.join(", "));
r = await as(SA, `select paid_by, created_by::text c from expenses where id = '${hqExp}'`);
check("…paid_by headquarters, recorded by the Super Admin", r.rows?.[0]?.paid_by === "headquarters" && r.rows?.[0]?.c === SA, JSON.stringify(r.rows));
r = await as(SA, `select void_expense('${hqExp}', 'short')`);
check("SA: void reason under 10 characters refused", !r.ok && /reason_required/.test(r.err), errOf(r));
r = await as(SA, `select void_expense('${hqExp}', 'Paid twice by mistake')`);
check("SA: voids the head-office expense", r.ok, errOf(r));

// ═════════ 3. an Institution Admin cannot see or change another institution ═════════
r = await as(B, `select * from student_list(null, null, null, null, 50, 0, '${IA}')`);
check("IA-B: A's students not listed, even passing A's id", r.ok && r.rows.length === 0, errOf(r));
p = await one(B, `select student_profile('${s1}')`);
check("IA-B: A's student profile is empty", !p || !p.student, JSON.stringify(p));
p = await one(B, `select student_payments('${s1}', 10, 0)`);
check("IA-B: A's student payments: none", !p || !p.total, JSON.stringify(p));
r = await as(B, `select * from class_summary('${IA}')`);
check("IA-B: A's classes: none", r.ok && r.rows.length === 0, errOf(r));
r = await as(B, `select * from dues_list(p_inst => '${IA}')`);
check("IA-B: A's dues: none", r.ok && r.rows.length === 0, errOf(r));
p = await one(B, `select dues_export(p_inst => '${IA}')`);
check("IA-B: A's dues export: none", p?.rows?.length === 0, JSON.stringify(p));
p = await one(B, `select receipt_data('${pay1}')`);
check("IA-B: A's receipt: nothing", !p, JSON.stringify(p));
p = await one(B, `select student_statement('${s1}')`);
check("IA-B: A's statement: nothing of A", !p || p.err || !JSON.stringify(p).includes("S-1"), JSON.stringify(p).slice(0, 200));
for (const t of ["students", "payments", "fee_obligations", "fee_waivers", "classes", "other_incomes", "expenses", "audit_logs"]) {
  r = await as(B, `select count(*)::int n from ${t} where institution_id = '${IA}'`);
  check(`IA-B: no rows of A in ${t}`, r.ok && r.rows[0].n === 0, errOf(r));
}
const beforeB = await snapshot();
for (const [what, sql] of Object.entries({
  "record a payment for A's student": CALLS.record_payment, "void A's payment": CALLS.void_payment, "waive A's month": CALLS.waive_obligation,
  "edit A's student": CALLS.update_student, "A's previous balance": CALLS.add_opening_balance, "change A's student class": CALLS.change_student_class,
})) {
  r = await as(B, sql);
  check(`IA-B refused: ${what}`, !r.ok, errOf(r));
}
check("…and nothing of A changed", JSON.stringify(beforeB) === JSON.stringify(await snapshot()));

// ═════════ 032 (6c, approved plan docs/plans/phase-6-fee-management.md): fee management adds READ functions only ═════════
// Deliberate: fee_overview and class_charge_history are stable (never write) and belong to the Institution Admin's own
// institution; the Super Admin gets 'forbidden' (the Super Admin sees fees through the institution view). No new write
// function exists for /fees: every change there uses the functions already refused above (set_class_fees, charge_class_fee …).
const fees6c = (await db.query(`select p.proname, p.provolatile from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('fee_overview', 'class_charge_history') order by 1`)).rows;
check("032: fee_overview + class_charge_history exist and are read-only (stable)",
  fees6c.length === 2 && fees6c.every((x) => x.provolatile === "s"), JSON.stringify(fees6c));
const before6c = await snapshot();
r = await as(SA, `select fee_overview()`);
check("032: SA refused fee_overview (not an institution's admin)", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select * from class_charge_history(25, 0)`);
check("032: SA refused class_charge_history", !r.ok && /forbidden/.test(r.err), errOf(r));
check("032: …and nothing changed", JSON.stringify(before6c) === JSON.stringify(await snapshot()));

// ═════════ 033 (6d): the Super Admin's new writes change ONLY profiles, audit_logs, platform_settings, institutions ═════════
// Deliberate (approved plan docs/plans/phase-6d-profile-settings.md). Each new function is run as the Super Admin with real
// arguments; then every other table must be byte-for-byte the same, and in institutions only the info columns may differ.
{
  const instRows = async () => (await db.query(`select id, code, status, logo_path, logo_pdf_path from institutions order by id`)).rows;
  const before33 = await snapshot();
  const instBefore = await instRows();
  const plogo = `platform/${R()}.webp`;
  await db.exec(`insert into storage.objects (bucket_id, name) values ('media', '${plogo}')`);
  const objBefore = (await db.query(`select count(*)::int n from storage.objects`)).rows[0].n;
  r = await as(SA, `select set_my_name('Owner Renamed')`);
  check("033: SA set_my_name (own name)", r.ok, errOf(r));
  r = await as(SA, `select set_platform_logo('${plogo}')`);
  check("033: SA set_platform_logo", r.ok, errOf(r));
  r = await as(SA, `select clear_platform_logo()`);
  check("033: SA clear_platform_logo", r.ok, errOf(r));
  r = await as(SA, `select set_platform_logo('${plogo}')`);
  check("033: SA set_platform_logo again", r.ok, errOf(r));
  r = await as(SA, `select update_institution_info('${IA}', 'Inst A Renamed', 'প্রতিষ্ঠান ক', 'Dhaka', '01712 345678', '123456', null, 2001)`);
  check("033: SA update_institution_info (institution A)", r.ok, errOf(r));
  const after33 = await snapshot();
  const changed33 = TABLES.filter((t) => before33[t] !== after33[t]).sort();
  check("033: ONLY audit_logs, institutions, platform_settings, profiles changed", JSON.stringify(changed33)
    === JSON.stringify(["audit_logs", "institutions", "platform_settings", "profiles"]), changed33.join(", "));
  check("033: institutions: code, status and logo unchanged on every row", JSON.stringify(await instRows()) === JSON.stringify(instBefore));
  check("033: no file was added or removed by the functions", (await db.query(`select count(*)::int n from storage.objects`)).rows[0].n === objBefore);
  const prof = (await db.query(`select id, full_name from profiles where full_name = 'Owner Renamed'`)).rows;
  check("033: only the Super Admin's own profile was renamed", prof.length === 1 && prof[0].id === SA, JSON.stringify(prof));
  // The money / institution-data writes are still refused after the new functions exist (same calls as section 2).
  const before33b = await snapshot();
  for (const f of ["record_payment", "void_payment", "waive_obligation", "update_student", "set_class_fees", "charge_class_fee", "record_income", "record_expense"]) {
    r = await as(SA, CALLS[f]);
    check(`033: SA still refused: ${f}`, !r.ok && !/syntax error|does not exist/.test(r.err), errOf(r));
  }
  check("033: …and nothing changed", JSON.stringify(before33b) === JSON.stringify(await snapshot()));
  // An Institution Admin cannot use the Super Admin's new functions.
  r = await as(A, `select update_institution_info('${IA}', 'Renamed by IA', null, 'Dhaka', null, null, null, null)`);
  check("033: IA refused update_institution_info (own institution too)", !r.ok && /forbidden/.test(r.err), errOf(r));
  r = await as(A, `select clear_platform_logo()`);
  check("033: IA refused clear_platform_logo", !r.ok && /forbidden/.test(r.err), errOf(r));
  r = await as(A, `select set_platform_logo('${plogo}')`);
  check("033: IA refused set_platform_logo", !r.ok && /forbidden/.test(r.err), errOf(r));
  check("033: …and nothing changed", JSON.stringify(before33b) === JSON.stringify(await snapshot()));
}

// ═════════ 035 (6e, approved plan docs/plans/phase-6e-student-id.md): Student ID ═════════
// No new Super Admin write. The ID is given by a trigger through a helper nobody can call; the counter table has no grant.
{
  const before35 = await snapshot();
  r = await as(SA, `select create_student(null, 'SA Kid', '${c10}', p_father_name => 'SA Father', p_student_phone => '01812345678')`);
  check("035: SA refused: create_student with the new fields", !r.ok && /forbidden/.test(r.err), errOf(r));
  r = await as(SA, `select update_student('${s1}', null, 'Renamed by SA', 'F', 'M', null, null, null, date '2026-01-10')`);
  check("035: SA refused: update_student (new shape)", !r.ok && /forbidden|not_found/.test(r.err), errOf(r));
  r = await as(SA, `select * from student_no_counters`);
  check("035: SA cannot read the ID counters", !r.ok && /permission denied/.test(r.err), errOf(r));
  check("035: the ID helper and the trigger functions are not callable by signed-in users",
    (await db.query(`select has_function_privilege('authenticated', '_next_student_no(uuid, date)', 'execute') a,
                            has_function_privilege('authenticated', '_student_no_guard()', 'execute') b,
                            has_function_privilege('authenticated', '_institution_id_no()', 'execute') c`)).rows
      .every((x) => !x.a && !x.b && !x.c));
  check("035: …and nothing changed (counters included)", JSON.stringify(before35) === JSON.stringify(await snapshot()));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
