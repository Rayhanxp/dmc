// Migration 024: collecting from inactive / graduated students (no reactivation, status on the receipt), the /dues
// list (filters, sorts, totals in SQL, isolation), the class-wide waiver (preview → confirm, idempotent, audited,
// nothing deleted) and the bulk "previous balance" (per-row checks, all-or-nothing, one per student, audited).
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
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(dir + f, "utf8"));

const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 500))); };
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const errOf = (r) => (r.ok ? "ok" : r.err);
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const count = async (sql) => Number((await db.query(sql)).rows[0].n);
const owed = async (sid) => (await db.query(`select to_char(period,'YYYY-MM') p, amount_outstanding::text o from v_obligation_balances
  where student_id = '${sid}' order by period`)).rows.map((x) => `${x.p}:${x.o}`).join(",");
const pay = (uid, sid, amount, extra = "") =>
  as(uid, "authenticated", `select record_payment('${sid}', ${amount}, 'cash', null, '${crypto.randomUUID()}'${extra}) id`);
const ob = async (sid, month) => (await db.query(`select id from fee_obligations where student_id = '${sid}' and period = '${month}-01'`)).rows[0].id;
const q = (s) => s.replace(/'/g, "''");
const dues = (uid, args = "") => as(uid, "authenticated", `select * from dues_list(${args})`);

// ───────── setup (today = 20 May 2026) ─────────
//  S-1  Class 10 A roll 1  since Jan → Jan…May   S-2  Class 10 A roll 2  since Mar → Mar…May
//  S-3  Class 10 B roll 1  since Jan → Jan…May   S-4  Class 11          since May → May
await clock("2026-05-20");
const c10 = await val(A, `select create_class('Class 10')`);
const c11 = await val(A, `select create_class('Class 11')`);
const tuition = await val(A, `select create_fee_type('Monthly Tuition Fee', 'monthly', 1500, 'মাসিক বেতন')`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1500"}]')`);
await val(A, `select set_class_fees('${c11}', '[{"fee_type_id":"${tuition}","amount":"1500"}]')`);
const s1 = await val(A, `select create_student('S-1', 'নুসরাত জাহান', '${c10}', 'A', 1, p_admitted_on => date '2026-01-10', p_backfill_total => 7500)`);
const s2 = await val(A, `select create_student('S-2', 'Rafi', '${c10}', 'A', 2, p_admitted_on => date '2026-03-03', p_backfill_total => 4500)`);
const s3 = await val(A, `select create_student('S-3', 'Mitu', '${c10}', 'B', 1, p_admitted_on => date '2026-01-05', p_backfill_total => 7500)`);
const s4 = await val(A, `select create_student('S-4', 'Joy', '${c11}', p_admitted_on => date '2026-05-02')`);
const cB = await val(B, `select create_class('B class')`);
const feeB = await val(B, `select create_fee_type('Fee B', 'monthly', 100)`);
const sB = await val(B, `select create_student('B-1', 'Other', '${cB}')`);
check("setup: S-2 owes Mar…May", (await owed(s2)) === "2026-03:1500.00,2026-04:1500.00,2026-05:1500.00", await owed(s2));

// ═════════ 1. any status ═════════
await val(A, `select set_student_status('${s3}', 'graduated', 'Passed SSC 2025')`);
let r = await pay(A, s3, 1500);
const pg = r.rows?.[0]?.id;
check("a graduated student who still owes can pay", r.ok, errOf(r));
check("…and stays graduated (never reactivated)", (await db.query(`select status from students where id = '${s3}'`)).rows[0].status === "graduated");
check("…oldest month first, no new month created", (await owed(s3)) === "2026-01:0.00,2026-02:1500.00,2026-03:1500.00,2026-04:1500.00,2026-05:1500.00", await owed(s3));
check("payment keeps the status it was made under", (await db.query(`select student_status from payments where id = '${pg}'`)).rows[0].student_status === "graduated");
let a = (await db.query(`select details from audit_logs where action = 'record_payment' and entity_id = '${pg}'`)).rows[0]?.details;
check("audit says the student was graduated", a?.student_status === "graduated", JSON.stringify(a));
r = await as(A, "authenticated", `select receipt_data('${pg}') d`);
check("receipt shows the status (when paid and now)", r.ok && r.rows[0].d.student.status === "graduated" && r.rows[0].d.student.status_now === "graduated", errOf(r) + JSON.stringify(r.rows?.[0]?.d?.student));
await val(A, `select set_student_status('${s4}', 'inactive', 'Left for another town')`);
r = await pay(A, s4, 1500);
check("an inactive student can pay too", r.ok && (await db.query(`select status from students where id = '${s4}'`)).rows[0].status === "inactive", errOf(r));
const pi = r.rows?.[0]?.id;
await val(A, `select set_student_status('${s4}', 'active', 'Came back to class')`);
r = await as(A, "authenticated", `select receipt_data('${pi}') d`);
check("receipt keeps 'inactive' after the student is back (status_now = active)", r.ok && r.rows[0].d.student.status === "inactive" && r.rows[0].d.student.status_now === "active", JSON.stringify(r.rows?.[0]?.d?.student));
r = await pay(A, s4, 100);
check("nothing owed → refused, whatever the status", !r.ok && /no_dues/.test(r.err), errOf(r));
r = await pay(A, s1, 100);
const pact = r.rows?.[0]?.id;
check("active students: snapshot 'active', audit has no status note", r.ok
  && (await db.query(`select student_status from payments where id = '${pact}'`)).rows[0].student_status === "active"
  && (await db.query(`select details from audit_logs where action = 'record_payment' and entity_id = '${pact}'`)).rows[0].details.student_status === undefined, errOf(r));
r = await db.query(`update payments set student_status = 'active' where id = '${pg}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("the status snapshot is immutable", !r.ok && /immutable/.test(r.err), errOf(r));
r = await pay(B, s3, 100);
check("another institution still cannot collect", !r.ok && /student_not_found/.test(r.err), errOf(r));
// S-1 now owes 7,400 (Jan 1,400); S-3 6,000; S-2 4,500; S-4 0

// ═════════ 2. /dues ═════════
r = await dues(A);
let ids = r.rows?.map((x) => x.student_code).join(",");
check("dues: students who owe, largest first", r.ok && ids === "S-1,S-3,S-2", errOf(r) + ids);
check("dues: totals in SQL (count, total, oldest month)", r.rows?.[0].total === 3 && r.rows[0].total_due === "17900.00"
  && r.rows[0].outstanding === "7400.00" && r.rows[0].due_items === 5 && String(r.rows[0].oldest_all).length > 0, JSON.stringify(r.rows?.[0]));
check("dues: status and last payment shown", r.rows?.[1].status === "graduated" && r.rows[1].last_paid_at !== null && r.rows[2].last_paid_at === null, JSON.stringify(r.rows?.[1]));
r = await dues(A, `p_sort => 'oldest'`);
check("dues: oldest due month first", r.ok && r.rows.map((x) => x.student_code).join(",") === "S-1,S-3,S-2", r.rows?.map((x) => x.student_code + ":" + x.oldest_due).join());
r = await dues(A, `p_section => 'B'`);
check("dues: section filter", r.ok && r.rows.length === 1 && r.rows[0].student_code === "S-3", JSON.stringify(r.rows));
r = await dues(A, `p_status => 'graduated'`);
check("dues: status filter", r.ok && r.rows.length === 1 && r.rows[0].student_code === "S-3" && r.rows[0].total_due === "6000.00", JSON.stringify(r.rows));
r = await dues(A, `p_class => '${c11}'`);
check("dues: class filter (nothing owed in Class 11)", r.ok && r.rows.length === 0, JSON.stringify(r.rows));
r = await dues(A, `p_month => date '2026-01-15'`);
check("dues: month = owed for that month only (S-1 Jan 1,400)", r.ok && r.rows.length === 1 && r.rows[0].student_code === "S-1"
  && r.rows[0].outstanding === "1400.00" && r.rows[0].total_due === "1400.00", JSON.stringify(r.rows));
r = await dues(A, `p_month => date '2026-03-01'`);
check("dues: March → three students, 4,500 in all", r.ok && r.rows.length === 3 && r.rows[0].total_due === "4500.00", JSON.stringify(r.rows?.[0]));
r = await dues(A, `p_limit => 2, p_offset => 2`);
check("dues: page 2 of size 2 keeps the full totals", r.ok && r.rows.length === 1 && r.rows[0].student_code === "S-2" && r.rows[0].total === 3 && r.rows[0].total_due === "17900.00", JSON.stringify(r.rows));
r = await dues(A, `p_limit => 1000`);
check("dues: limit is clamped (≤ 100)", r.ok && r.rows.length === 3);
r = await dues(B);
check("dues: another institution sees none of these", r.ok && r.rows.length === 0, JSON.stringify(r.rows));
r = await dues(B, `p_inst => '${IA}'`);
check("dues: …even when it passes their institution id", r.ok && r.rows.length === 0, JSON.stringify(r.rows));
r = await dues(SA, `p_inst => '${IA}'`);
check("dues: the Super Admin reads a chosen institution (read only)", r.ok && r.rows.length === 3 && r.rows[0].total_due === "17900.00", errOf(r));
r = await dues(SA);
check("dues: the Super Admin without an institution gets nothing", r.ok && r.rows.length === 0);
r = await as(null, "anon", `select * from dues_list()`);
check("dues: anon refused", !r.ok && /permission denied/.test(r.err), errOf(r));
// CSV export: the same rows and order in one call (jsonb), capped, scoped like dues_list.
const exp = async (uid, role, args = "") => { const x = await as(uid, role, `select dues_export(${args}) e`); return x.ok ? { ...x, e: x.rows[0].e } : x; };
r = await exp(A, "authenticated");
check("export: same rows and order as the list", r.ok && r.e.rows.map((x) => x.student_code).join(",") === "S-1,S-3,S-2" && r.e.more === false, errOf(r) + JSON.stringify(r.e));
check("export: per-row columns, no page totals", r.ok && r.e.rows[0].outstanding !== undefined && r.e.rows[0].total === undefined && r.e.rows[0].n === undefined, JSON.stringify(r.e?.rows?.[0]));
r = await exp(A, "authenticated", `p_sort => 'oldest', p_max => 2`);
check("export: capped, says there are more", r.ok && r.e.rows.length === 2 && r.e.more === true, JSON.stringify(r.e));
r = await exp(A, "authenticated", `p_month => date '2026-03-01'`);
check("export: month filter", r.ok && r.e.rows.length === 3 && r.e.rows.every((x) => Number(x.outstanding) === 1500), JSON.stringify(r.e));
r = await exp(B, "authenticated", `p_inst => '${IA}'`);
check("export: another institution gets nothing", r.ok && r.e.rows.length === 0, JSON.stringify(r.e));
r = await exp(SA, "authenticated", `p_inst => '${IA}'`);
check("export: the Super Admin reads a chosen institution", r.ok && r.e.rows.length === 3, errOf(r));
r = await exp(null, "anon");
check("export: anon refused", !r.ok && /permission denied/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select array_agg(s) s from student_sections() s`);
check("sections in use", r.ok && JSON.stringify(r.rows[0].s) === '["A","B"]', JSON.stringify(r.rows));

// ═════════ 3. class-wide waiver ═════════
// S-2 pays 500 of April (part paid); S-1's May is waived on its own already (skipped as settled).
await pay(A, s2, 500, `, p_obligations => array['${await ob(s2, "2026-04")}'::uuid]`);
await val(A, `select waive_obligation('${await ob(s1, "2026-05")}', 'Sibling discount for May')`);
const prev = (uid, sec, from, to, fee = tuition, cls = c10) =>
  as(uid, "authenticated", `select preview_class_waiver('${cls}', ${sec === null ? "null" : `'${sec}'`}, '${fee}', date '${from}', date '${to}') p`);
r = await prev(A, null, "2026-04-01", "2026-05-31");
let p = r.rows?.[0]?.p;
check("preview: students, months, items, total", r.ok && p.students === 3 && p.months === 2 && p.items === 5 && p.total === "7000.00", errOf(r) + JSON.stringify(p));
check("preview: part-paid and already-settled months counted", p?.part_paid === 1 && p.skipped_paid === 1, JSON.stringify(p));
check("preview: per-student rows with status", p?.rows.length === 3 && p.rows.find((x) => x.code === "S-3")?.status === "graduated"
  && p.rows.find((x) => x.code === "S-2")?.amount === "2500.00" && p.rows.find((x) => x.code === "S-1")?.months === 1 && p.rows_more === false, JSON.stringify(p?.rows));
check("preview: class, fee and months echoed", p?.class === "Class 10" && p.fee === "Monthly Tuition Fee" && p.from === "2026-04-01" && p.to === "2026-05-01", JSON.stringify(p));
r = await prev(A, "B", "2026-02-01", "2026-03-01");
check("preview: one section only", r.ok && r.rows[0].p.students === 1 && r.rows[0].p.total === "3000.00", JSON.stringify(r.rows?.[0]?.p));
r = await prev(A, null, "2026-05-01", "2026-04-01");
check("preview: 'to' before 'from' refused", !r.ok && /invalid_range/.test(r.err), errOf(r));
r = await prev(A, null, "2020-01-01", "2026-04-01");
check("preview: more than 60 months refused", !r.ok && /invalid_range/.test(r.err), errOf(r));
r = await prev(A, null, "2026-04-01", "2026-05-01", feeB);
check("preview: another institution's fee refused", !r.ok && /fee_not_found/.test(r.err), errOf(r));
r = await prev(B, null, "2026-04-01", "2026-05-01", feeB);
check("preview: another institution's class refused", !r.ok && /class_not_found/.test(r.err), errOf(r));
r = await prev(SA, null, "2026-04-01", "2026-05-01");
check("preview: the Super Admin cannot (only the institution waives)", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, "anon", `select preview_class_waiver('${c10}', null, '${tuition}', date '2026-04-01', date '2026-05-01')`);
check("preview: anon refused", !r.ok && /permission denied/.test(r.err), errOf(r));
check("preview writes nothing", (await count(`select count(*) n from fee_waivers`)) === 1);

const wv = (uid, total, reason = "Flood relief for April and May", req = crypto.randomUUID(), from = "2026-04-01", to = "2026-05-01") =>
  as(uid, "authenticated", `select waive_class('${c10}', null, '${tuition}', date '${from}', date '${to}', '${q(reason)}', ${total}, '${req}') w`);
r = await wv(A, 7000, "too short");
check("waive: a reason under 10 characters refused", !r.ok && /reason_too_short/.test(r.err), errOf(r));
r = await wv(A, 7000, "   ");
check("waive: an empty reason refused", !r.ok && /reason_too_short/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select waive_class('${c10}', null, '${tuition}', date '2026-04-01', date '2026-05-01', 'Flood relief for April', 7000, null)`);
check("waive: no request id refused", !r.ok && /invalid_request/.test(r.err), errOf(r));
r = await wv(A, 6999.99);
check("waive: a total different from the preview refused (preview_changed)", !r.ok && /preview_changed/.test(r.err), errOf(r));
r = await wv(SA, 7000);
check("waive: the Super Admin refused", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await wv(B, 7000);
check("waive: another institution refused", !r.ok && /class_not_found/.test(r.err), errOf(r));
check("refused waives wrote nothing", (await count(`select count(*) n from fee_waivers`)) === 1 && (await count(`select count(*) n from bulk_requests`)) === 0);
const obBefore = await count(`select count(*) n from fee_obligations`), allocBefore = await count(`select count(*) n from payment_allocations`);
const req = crypto.randomUUID();
r = await wv(A, 7000, "বন্যার কারণে এপ্রিল-মে মাফ (flood)", req);
let w = r.rows?.[0]?.w;
check("waive: confirmed in one go", r.ok && w.students === 3 && w.items === 5 && w.total === "7000.00" && w.months === 2, errOf(r) + JSON.stringify(w));
check("…April and May now settled for everyone in Class 10", (await owed(s2)) === "2026-03:1500.00,2026-04:0.00,2026-05:0.00"
  && (await owed(s3)).endsWith("2026-04:0.00,2026-05:0.00") && (await owed(s1)).endsWith("2026-04:0.00,2026-05:0.00"), (await owed(s2)) + " | " + (await owed(s3)));
check("…part-paid April keeps its payment; only the rest is waived", (await db.query(`select amount::text a from fee_waivers where obligation_id = '${await ob(s2, "2026-04")}'`)).rows.map((x) => x.a).join() === "1000.00");
check("…nothing deleted (obligations and payments untouched)", (await count(`select count(*) n from fee_obligations`)) === obBefore
  && (await count(`select count(*) n from payment_allocations`)) === allocBefore);
check("…5 waivers with the reason as entered", (await count(`select count(*) n from fee_waivers where reason = 'বন্যার কারণে এপ্রিল-মে মাফ (flood)'`)) === 5);
a = (await db.query(`select * from audit_logs where action = 'class_fee_waive'`)).rows;
check("…one audit row with class, fee, months, students, total and reason", a.length === 1 && a[0].entity === "class" && a[0].entity_id === c10
  && a[0].details.students === 3 && a[0].details.total === 7000 && a[0].details.reason.startsWith("বন্যার") && a[0].details.from === "2026-04-01"
  && a[0].details.request === req && a[0].actor_id === A, JSON.stringify(a));
r = await wv(A, 7000, "বন্যার কারণে এপ্রিল-মে মাফ (flood)", req);
check("waive: the same request again returns the same result", r.ok && JSON.stringify(r.rows[0].w) === JSON.stringify(w), errOf(r));
check("…and writes nothing", (await count(`select count(*) n from fee_waivers`)) === 6 && (await count(`select count(*) n from audit_logs where action = 'class_fee_waive'`)) === 1);
r = await wv(A, 0);
check("waive: a new request with nothing left → nothing_to_waive", !r.ok && /nothing_to_waive/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select count(*) n from bulk_requests`);
check("bulk record visible to its institution", r.ok && Number(r.rows[0].n) === 1);
r = await as(B, "authenticated", `select count(*) n from bulk_requests`);
check("…not to another institution", r.ok && Number(r.rows[0].n) === 0);
r = await as(A, "authenticated", `insert into bulk_requests (id, institution_id, kind, result) values (gen_random_uuid(), '${IA}', 'class_waive', '{}')`);
check("…and cannot be written directly", !r.ok && /permission denied/.test(r.err), errOf(r));
r = await db.query(`delete from bulk_requests`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("…nor deleted, even by the owner role", !r.ok, errOf(r));
r = await as(A, "authenticated", `select * from _class_waiver_rows('${IA}', '${c10}', null, '${tuition}', date '2026-01-01', date '2026-05-01')`);
check("internal helpers are not callable", !r.ok && /permission denied/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select _lock_student_dues('${IA}', '${s1}')`);
check("…lock helper neither", !r.ok && /permission denied/.test(r.err), errOf(r));

// ═════════ 4. bulk previous balance ═════════
r = await as(A, "authenticated", `select opening_candidates('${c10}') c`);
let c = r.rows?.[0]?.c;
check("candidates: every student of the class, any status", r.ok && c.map((x) => x.code).join() === "S-1,S-2,S-3" && c[2].status === "graduated" && c.every((x) => !x.has_opening), errOf(r) + JSON.stringify(c));
r = await as(A, "authenticated", `select opening_candidates('${c10}', 'B') c`);
check("candidates: one section", r.ok && r.rows[0].c.length === 1);
r = await as(B, "authenticated", `select opening_candidates('${c10}') c`);
check("candidates: another institution gets none", r.ok && r.rows[0].c.length === 0, JSON.stringify(r.rows));
r = await as(SA, "authenticated", `select opening_candidates('${c10}') c`);
check("candidates: the Super Admin cannot (feeds a write)", !r.ok && /forbidden/.test(r.err), errOf(r));
await val(A, `select add_opening_balance('${s1}', 300, 'Old register 2025')`);
check("single previous balance still works (and is audited)", (await count(`select count(*) n from audit_logs where action = 'opening_balance_add' and entity_id = '${s1}'`)) === 1);
r = await as(A, "authenticated", `select opening_candidates('${c10}') c`);
check("candidates: S-1 now marked as having one", r.rows[0].c[0].has_opening === true && r.rows[0].c[1].has_opening === false);

const rows = (arr) => `'${q(JSON.stringify(arr))}'::jsonb`;
const mixed = [
  { code: "s-2", amount: "1200.50" }, { code: "S-3", amount: "800", note: "পুরনো খাতা থেকে" }, { code: "S-1", amount: "100" },
  { code: "X-9", amount: "5" }, { code: "", amount: "5" }, { code: "S-4", amount: "1.234" }, { code: "B-1", amount: "10" },
];
r = await as(A, "authenticated", `select preview_opening_balances(${rows(mixed)}) p`);
p = r.rows?.[0]?.p;
const errs = p?.rows.map((x) => x.error ?? "ok").join();
check("preview: per-row errors", r.ok && errs === "ok,ok,opening_exists,unknown_student,code_required,invalid_amount,unknown_student", errOf(r) + errs);
check("preview: counts and total of the good rows", p?.count === 7 && p.ok === 2 && p.errors === 5 && p.total === "2000.50", JSON.stringify(p));
check("preview: code matched case-insensitively, name and status shown", p?.rows[0].name === "Rafi" && p.rows[1].status === "graduated" && p.rows[1].note === "পুরনো খাতা থেকে", JSON.stringify(p?.rows?.slice(0, 2)));
r = await as(A, "authenticated", `select preview_opening_balances(${rows([{ code: "S-4", amount: "5" }, { code: "s-4", amount: "6" }])}) p`);
check("preview: the same student twice → both rows flagged", r.ok && r.rows[0].p.rows.every((x) => x.error === "duplicate_row"), JSON.stringify(r.rows?.[0]?.p));
r = await as(A, "authenticated", `select preview_opening_balances(${rows([{ code: "S-4", amount: "5", note: "ab" }, { code: "S-2", amount: "0" }, { code: "S-3", amount: "abc" }])}) p`);
check("preview: short note, zero, text amount", r.ok && r.rows[0].p.rows.map((x) => x.error).join() === "invalid_note,invalid_amount,invalid_amount", JSON.stringify(r.rows?.[0]?.p?.rows));
r = await as(A, "authenticated", `select preview_opening_balances('[]'::jsonb) p`);
check("preview: no rows refused", !r.ok && /no_rows/.test(r.err), errOf(r));
const many = Array.from({ length: 501 }, (_, i) => ({ code: "S-" + i, amount: "1" }));
r = await as(A, "authenticated", `select preview_opening_balances(${rows(many)}) p`);
check("preview: more than 500 rows refused", !r.ok && /too_many_rows/.test(r.err), errOf(r));
r = await as(SA, "authenticated", `select preview_opening_balances(${rows(mixed)}) p`);
check("preview: the Super Admin cannot", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(B, "authenticated", `select preview_opening_balances(${rows([{ code: "S-2", amount: "5" }])}) p`);
check("preview: another institution cannot find these students", r.ok && r.rows[0].p.rows[0].error === "unknown_student", JSON.stringify(r.rows?.[0]?.p));

const addMany = (uid, arr, note, total, rq = crypto.randomUUID()) =>
  as(uid, "authenticated", `select add_opening_balances(${rows(arr)}, ${note === null ? "null" : `'${q(note)}'`}, ${total}, '${rq}') r`);
const obCount = await count(`select count(*) n from fee_obligations`);
r = await addMany(A, mixed, "From the 2025 register", 2000.5);
check("confirm: any row with an error refuses the whole batch", !r.ok && /rows_invalid/.test(r.err), errOf(r));
const good = [{ code: "s-2", amount: "1200.50" }, { code: "S-3", amount: "800", note: "পুরনো খাতা থেকে" }];
r = await addMany(A, good, "From the 2025 register", 2000);
check("confirm: total different from the preview refused", !r.ok && /preview_changed/.test(r.err), errOf(r));
r = await addMany(A, good, null, 2000.5);
check("confirm: the common note is required", !r.ok && /note_required/.test(r.err), errOf(r));
r = await addMany(A, good, "ab", 2000.5);
check("confirm: the common note needs 3+ characters", !r.ok && /invalid_note/.test(r.err), errOf(r));
r = await addMany(SA, good, "From the 2025 register", 2000.5);
check("confirm: the Super Admin refused", !r.ok && /forbidden/.test(r.err), errOf(r));
check("refused confirms wrote nothing", (await count(`select count(*) n from fee_obligations`)) === obCount);
const oreq = crypto.randomUUID();
r = await addMany(A, good, "From the 2025 register", 2000.5, oreq);
check("confirm: both saved", r.ok && r.rows[0].r.count === 2 && r.rows[0].r.total === "2000.50", errOf(r) + JSON.stringify(r.rows?.[0]));
check("…S-2's previous balance is the month before everything (Feb)", (await owed(s2)).startsWith("2026-02:1200.50,"), await owed(s2));
check("…S-3's is December 2025", (await owed(s3)).startsWith("2025-12:800.00,"), await owed(s3));
a = (await db.query(`select entity_id, details from audit_logs where action = 'opening_balance_add' and details->>'bulk' = '${oreq}' order by entity_id`)).rows;
check("…one audit row per student, per-row note overrides the common note", a.length === 2
  && a.find((x) => x.entity_id === s3)?.details.note === "পুরনো খাতা থেকে" && a.find((x) => x.entity_id === s2)?.details.note === "From the 2025 register", JSON.stringify(a));
a = (await db.query(`select details from audit_logs where action = 'opening_balance_bulk'`)).rows;
check("…plus one summary row", a.length === 1 && a[0].details.count === 2 && a[0].details.total === 2000.5 && a[0].details.request === oreq, JSON.stringify(a));
r = await addMany(A, good, "From the 2025 register", 2000.5, oreq);
check("confirm: same request again → same result, nothing new", r.ok && r.rows[0].r.count === 2 && (await count(`select count(*) n from fee_obligations`)) === obCount + 2, errOf(r));
r = await addMany(A, good, "From the 2025 register", 2000.5);
check("confirm: a new request for the same students → opening_exists (one per student)", !r.ok && /rows_invalid/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select preview_opening_balances(${rows(good)}) p`);
check("…the preview says why", r.ok && r.rows[0].p.rows.every((x) => x.error === "opening_exists"), JSON.stringify(r.rows?.[0]?.p?.rows));
r = await dues(A);
check("dues list includes the new previous balances", r.ok && r.rows.find((x) => x.student_code === "S-2")?.outstanding === "2700.50", JSON.stringify(r.rows));
r = await as(A, "authenticated", `select _opening_balance('${IA}', '${s4}', 5, 'x')`);
check("opening helper not callable", !r.ok && /permission denied/.test(r.err), errOf(r));
r = await as(null, "anon", `select add_opening_balances('[]'::jsonb, 'note', 0, gen_random_uuid())`);
check("anon refused", !r.ok && /permission denied/.test(r.err), errOf(r));

// ═════════ ledger: nothing deletable ═════════
r = await db.query(`delete from fee_waivers`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("waivers cannot be deleted", !r.ok, errOf(r));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
