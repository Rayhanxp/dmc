// 5.5 (migration 029): the Institution Admin dashboard in one call (dashboard_data), the Super Admin's institution
// rows (institution_rows) and Overview (overview_data). Every figure is checked against the function the rest of the
// app already uses for it, so the dashboard can never show a different number from the Students, Dues or money pages.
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
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B Admin','institution_admin'),('${SA}','Owner','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, sql, role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 600))); };
const val = async (uid, sql) => { const r = await as(uid, sql); if (!r.ok) throw new Error(sql + " → " + r.err); return Object.values(r.rows[0])[0]; };
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows).slice(0, 300) : r.err);
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const u = () => crypto.randomUUID();
const dash = async (uid = A, arg = "") => val(uid, `select dashboard_data(${arg}) d`);
const ob = async (sid, month) => (await db.query(`select id from fee_obligations where student_id = '${sid}' and period = '${month}-01'`)).rows[0].id;
// A payment at a chosen Dhaka time, written directly (record_payment always uses now()); no allocations, so dues stay.
let rn = 0;
const payAt = (inst, sid, amount, dhaka, status = "confirmed") => db.exec(`insert into payments
  (institution_id, student_id, receipt_no, amount, method, paid_at, client_request_id, created_by, status${status === "voided" ? ", voided_at, void_reason" : ""})
  values ('${inst}', '${sid}', 'T-${++rn}', ${amount}, 'cash', timestamp '${dhaka}' at time zone 'Asia/Dhaka', gen_random_uuid(), '${inst === IA ? A : B}', '${status}'
  ${status === "voided" ? ", now(), 'test voided payment'" : ""})`);

// ───────── setup (Asia/Dhaka 31 March 2026: last month has only 28 days) ─────────
await clock("2026-03-31");
const c9 = await val(A, `select create_class('Class 9', 'নবম শ্রেণি')`);
const c10 = await val(A, `select create_class('Class 10')`);
const cEmpty = await val(A, `select create_class('Class 8')`); // no students, no dues → not listed
const tuition = await val(A, `select create_fee_type('Tuition', 'monthly', 1000)`);
await val(A, `select set_class_fees('${c9}', '[{"fee_type_id":"${tuition}","amount":"1000"}]')`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1500"}]')`);
// s1: Class 9, Jan–Mar = 3,000. s2: Class 10 B, Jan–Mar = 4,500. s3: Class 10, March only = 1,500 (paid up below).
// s4: Class 9, March = 1,000, then made inactive (still owes, not active). s5: no class, previous balance 700.
const s1 = await val(A, `select create_student('A-1', 'Rahim', '${c9}', 'A', 1, p_admitted_on => date '2026-01-05', p_backfill_total => 3000)`);
const s2 = await val(A, `select create_student('A-2', 'Karim', '${c10}', 'B', 2, p_admitted_on => date '2026-01-05', p_backfill_total => 4500)`);
const s3 = await val(A, `select create_student('A-3', 'Nusrat', '${c10}', 'A', 3, p_admitted_on => date '2026-03-02')`);
const s4 = await val(A, `select create_student('A-4', 'Tania', '${c9}', 'A', 4, p_admitted_on => date '2026-03-02')`);
await val(A, `select set_student_status('${s4}', 'inactive', 'Left the institution') `);
const s5 = await val(A, `select create_student('A-5', 'Mitu', null, p_admitted_on => date '2026-03-02')`);
await val(A, `select add_opening_balance('${s5}', 700, 'Before Kosh')`);
// waive s2's January; pay s3 in full and 500 of s1 (oldest first → January) through record_payment.
await val(A, `select waive_obligation('${await ob(s2, "2026-01")}', 'Scholarship for January')`);
const sB = await val(B, `select create_student('B-1', 'Other', '${await val(B, `select create_class('B')`)}', p_admitted_on => date '2026-03-02')`);
const p3 = await val(A, `select record_payment('${s3}', 1500, 'bkash', null, '${u()}') id`);
const p1 = await val(A, `select record_payment('${s1}', 500, 'cash', null, '${u()}') id`);

let d = await dash();
const ov = await val(A, `select student_overview('${IA}') o`);
const dl = (await as(A, `select total, total_due::text t from dues_list(p_limit => 5) limit 1`));
check("returns today as the Dhaka clock date", d.today === "2026-03-31", d.today);

// ═════════ dues: the same numbers as the Students and Dues pages ═════════
check("total dues = student_overview total_due", d.dues.total === Number(ov.total_due) || String(d.dues.total) === ov.total_due, `${d.dues.total} vs ${ov.total_due}`);
check("students who owe = student_overview students_with_due", d.dues.students === ov.students_with_due, `${d.dues.students} vs ${ov.students_with_due}`);
check("total dues = /dues total", dl.ok && Number(dl.rows[0]?.t) === Number(d.dues.total), errOf(dl));
// s1 2,500 (paid 500), s2 4,500 − waiver, s4 1,000 (inactive), s5 700; s3 paid up.
const s2due = Number((await db.query(`select coalesce(sum(amount_outstanding),0) x from v_obligation_balances where student_id='${s2}'`)).rows[0].x);
check("total dues add up per student", Number(d.dues.total) === 2500 + s2due + 1000 + 700, `${d.dues.total} vs ${2500 + s2due + 1700}`);
check("4 students owe (inactive and no-class included, paid-up excluded)", d.dues.students === 4, d.dues.students);
check("dues of students without a class are reported", Number(d.dues.no_class) === 700, d.dues.no_class);

// ═════════ dues by class ═════════
const cl = Object.fromEntries(d.classes.map((c) => [c.name, c]));
check("classes in sort order, empty class left out", d.classes.map((c) => c.name).join(",") === "Class 9,Class 10", d.classes.map((c) => c.name).join(","));
check("Class 9: 1 active (Tania inactive), 2 owe, 3,500 due", cl["Class 9"]?.active === 1 && cl["Class 9"]?.owing === 2 && Number(cl["Class 9"]?.due) === 3500, JSON.stringify(cl["Class 9"]));
check("Class 10: 2 active, 1 owes (Nusrat paid up)", cl["Class 10"]?.active === 2 && cl["Class 10"]?.owing === 1 && Number(cl["Class 10"]?.due) === s2due, JSON.stringify(cl["Class 10"]));
check("Bengali class name included", cl["Class 9"]?.name_bn === "নবম শ্রেণি", cl["Class 9"]?.name_bn);
check("class dues + no-class dues = total", Number(cl["Class 9"].due) + Number(cl["Class 10"].due) + Number(d.dues.no_class) === Number(d.dues.total));
const ovClass = Object.fromEntries(ov.classes.map((c) => [c.name, c]));
check("class dues = Students page class cards", ["Class 9", "Class 10"].every((n) => Number(ovClass[n].due) === Number(cl[n].due) && ovClass[n].active === cl[n].active), JSON.stringify(ov.classes));

// ═════════ top students by dues ═════════
check("top: largest first, only owing students", d.top.map((t) => t.code).join(",") === "A-2,A-1,A-4,A-5", d.top.map((t) => `${t.code}:${t.due}`).join(","));
check("top: oldest unpaid month (s1 paid January's 500 of 1,000 → still January)", d.top.find((t) => t.code === "A-1")?.oldest === "2026-01", JSON.stringify(d.top.find((t) => t.code === "A-1")));
check("top: class and section, inactive status shown", d.top.find((t) => t.code === "A-2")?.class === "Class 10" && d.top.find((t) => t.code === "A-2")?.section === "B"
  && d.top.find((t) => t.code === "A-4")?.status === "inactive", JSON.stringify(d.top));
check("top: a student without a class has no class name", d.top.find((t) => t.code === "A-5")?.class === null, JSON.stringify(d.top.find((t) => t.code === "A-5")));
for (let i = 6; i <= 9; i++) await val(A, `select create_student('A-${i}', 'Extra ${i}', '${c9}', p_admitted_on => date '2026-03-02')`);
d = await dash();
check("top: at most 5", d.top.length === 5, d.top.length);
check("top: ties broken by name (same 1,000 → alphabetical)", d.top.slice(2).map((t) => t.name).join(",") === "Extra 6,Extra 7,Extra 8", d.top.map((t) => t.name).join(","));

// ═════════ recent payments ═════════
check("recent payments: newest first, own institution only", d.payments.map((p) => p.id).join(",") === [p1, p3].join(","), JSON.stringify(d.payments.map((p) => p.receipt)));
check("recent payment carries name, receipt, method, class at payment time", d.payments[1]?.name === "Nusrat" && d.payments[1]?.method === "bkash"
  && d.payments[1]?.class === "Class 10" && d.payments[1]?.section === "A" && /^AAA-\d{4}-000001$/.test(d.payments[1]?.receipt), JSON.stringify(d.payments[1]));
await val(A, `select void_payment('${p1}', 'Entered twice by mistake')`);
d = await dash();
check("a voided payment leaves the recent list", d.payments.map((p) => p.id).join(",") === p3, JSON.stringify(d.payments));
for (let i = 0; i < 6; i++) await payAt(IA, s3, 10 + i, `2026-03-0${i + 1} 10:00`);
d = await dash();
check("recent payments: at most 5", d.payments.length === 5, d.payments.length);

// ═════════ collections: today, this month, same days of last month (Asia/Dhaka) ═════════
const base = await dash();
await payAt(IA, s3, 100, "2026-03-31 00:10");   // today, just after Dhaka midnight (= 30 March 18:10 UTC)
await payAt(IA, s3, 200, "2026-03-30 23:50");   // yesterday, still this month
await payAt(IA, s3, 50, "2026-03-31 09:00", "voided"); // voided: never counted
await payAt(IA, s3, 400, "2026-02-01 08:00");   // last month, in the window
await payAt(IA, s3, 800, "2026-02-28 23:59");   // last day of February: in the window (31 March ↔ 1–28 February)
await payAt(IA, s3, 1600, "2026-01-31 23:00");  // January: outside
await payAt(IA, s3, 3200, "2026-04-01 00:00");  // tomorrow (future-dated): never counted
await payAt(IB, sB, 9999, "2026-03-31 10:00");  // other institution
d = await dash();
const dc = (k) => Number(d.collections[k]) - Number(base.collections[k]);
check("today: only payments after Dhaka midnight", dc("today") === 100 && d.collections.today_count - base.collections.today_count === 1, JSON.stringify(d.collections));
check("this month: 1 March … today", dc("month") === 300 && d.collections.month_count - base.collections.month_count === 2, JSON.stringify(d.collections));
check("same days of last month: 1–28 February when today is 31 March", dc("prev_same_days") === 1200, JSON.stringify(d.collections));
await clock("2026-03-15");
d = await dash();
check("on 15 March: last month window is 1–15 February", Number(d.collections.prev_same_days) === 400, JSON.stringify(d.collections));
check("change % = (this − last) / last, rounded", Number(d.collections.change_pct) === Math.round((Number(d.collections.month) - 400) * 100 / 400), JSON.stringify(d.collections));
await clock("2026-07-10"); // June: no payments
d = await dash();
check("nothing last month → no % (null, not 0 or infinity)", d.collections.change_pct === null && Number(d.collections.prev_same_days) === 0, JSON.stringify(d.collections));
await clock("2026-03-31");

// ═════════ expenses (both sides) and remittances ═════════
const cat = async (code) => (await db.query(`select id from finance_categories where institution_id='${IA}' and kind='expense' and code='${code}'`)).rows[0].id;
const today = "2026-03-31";
const e1 = await val(A, `select record_expense('${await cat("utilities")}', 300, '2026-03-14', 'Electricity', '${u()}') id`);
const e2 = await val(SA, `select record_expense('${await cat("rent")}', 2500, '2026-03-15', 'Rent paid by head office', '${u()}', 'bank', 'headquarters', '${IA}') id`);
const e3 = await val(A, `select record_expense('${await cat("salary")}', 200, '2026-03-16', 'Wrong entry', '${u()}') id`);
await val(A, `select void_expense('${e3}', 'Entered by mistake today')`);
d = await dash();
check("recent expenses: newest date first, voided left out", d.expenses.map((e) => e.id).join(",") === [e2, e1].join(","), JSON.stringify(d.expenses));
check("head office expense: paid_by headquarters, recorder's name", d.expenses[0]?.paid_by === "headquarters" && d.expenses[0]?.recorder === "Owner"
  && d.expenses[0]?.category_code === "rent" && Number(d.expenses[0]?.amount) === 2500, JSON.stringify(d.expenses[0]));
check("own expense: paid_by institution, recorder's name", d.expenses[1]?.paid_by === "institution" && d.expenses[1]?.recorder === "Kamal Hossain", JSON.stringify(d.expenses[1]));
const fs1 = await val(A, `select finance_summary('${IA}', '${today}') s`);
check("cash in hand = finance_summary available (head office expense not deducted)", Number(d.finance.available) === Number(fs1.available), `${d.finance.available} vs ${fs1.available}`);
const r1 = await val(A, `select submit_remittance(500, 'March', '${u()}', null, 'bank', '${today}', 'TRX-A1') id`);
await val(SA, `select review_remittance('${r1}', true, 'Received')`);
const r2 = await val(A, `select submit_remittance(200, 'March', '${u()}', null, 'bkash', '${today}', 'TRX-A2') id`);
await val(SA, `select review_remittance('${r2}', false, 'Wrong reference number')`);
const r3 = await val(A, `select submit_remittance(300, 'March', '${u()}', null, 'cash', '${today}', null) id`);
const r4 = await val(A, `select submit_remittance(100, 'March', '${u()}', null, 'cash', '${today}', null) id`);
d = await dash();
const fs2 = await val(A, `select finance_summary('${IA}', '${today}') s`);
check("waiting for owner = finance_summary pending (2 pending: 400)", Number(d.finance.pending) === 400 && Number(fs2.pending) === 400 && d.finance.pending_count === 2, JSON.stringify(d.finance));
check("cash in hand after an approved remittance = finance_summary", Number(d.finance.available) === Number(fs2.available) && Number(d.finance.cap) === Number(fs2.cap), JSON.stringify(d.finance));
check("pending since = the oldest pending submission", d.finance.pending_since && new Date(d.finance.pending_since).getTime()
  === new Date((await db.query(`select submitted_at from remittance_submissions where id='${r3}'`)).rows[0].submitted_at).getTime(), d.finance.pending_since);
check("remittance status: newest 3 with status", d.remittances.map((r) => `${r.id === r4 ? "r4" : r.id === r3 ? "r3" : r.id === r2 ? "r2" : "?"}:${r.status}`).join(",") === "r4:pending,r3:pending,r2:rejected",
  JSON.stringify(d.remittances.map((r) => r.status)));
check("remittance has its PS number and method", /^PS-/.test(d.remittances[0]?.ps_no ?? "") && d.remittances[0]?.method === "cash", JSON.stringify(d.remittances[0]));

// ═════════ access ═════════
let r = await as(B, `select dashboard_data('${IA}')`);
check("another institution's admin cannot read A's dashboard", !r.ok && /forbidden/.test(r.err), errOf(r));
const dB = await dash(B);
check("B's own dashboard holds only B's data", dB.payments.every((p) => p.name === "Other") && Number(dB.collections.today) === 9999 && dB.dues.students >= 0, JSON.stringify(dB.payments));
r = await as(SA, `select dashboard_data()`);
check("Super Admin without an institution → forbidden", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select (dashboard_data('${IA}') -> 'dues' ->> 'total') t`);
check("Super Admin can read one institution's dashboard (read-only)", r.ok && Number(r.rows[0].t) === Number(d.dues.total), errOf(r));
r = await as(null, `select dashboard_data('${IA}')`, "anon");
check("anon cannot call it", !r.ok && /permission denied/.test(r.err), errOf(r));
await db.exec(`update profiles set is_active = false where id = '${A}'`);
r = await as(A, `select dashboard_data()`);
check("a deactivated admin → forbidden", !r.ok && /forbidden/.test(r.err), errOf(r));
await db.exec(`update profiles set is_active = true where id = '${A}'`);

// ═════════ institution_rows = the old loaders (v_institution_stats + institution_period_totals + pending) ═════════
const from = "2026-01-01", to = "2026-03-31";
const rows = await val(SA, `select institution_rows('${from}', '${to}') r`);
const old = (await as(SA, `select i.id, i.code, s.students_total, s.students_active, s.outstanding_dues::text o, s.students_owing, s.billed_total::text b,
    t.collections::text c, t.payments_count, t.other_income::text oi, t.expenses::text e, t.approved_remittance::text a, t.new_students,
    (select coalesce(sum(amount),0)::text from remittance_submissions x where x.institution_id = i.id and x.status = 'pending') pend,
    (select count(*)::int from remittance_submissions x where x.institution_id = i.id and x.status = 'pending') pend_n
  from institutions i join v_institution_stats s on s.institution_id = i.id
  join institution_period_totals('${from}', '${to}') t on t.institution_id = i.id order by i.name`)).rows;
check("institution_rows: one row per institution, by name", rows.map((x) => x.code).join(",") === old.map((x) => x.code).join(","), JSON.stringify(rows.map((x) => x.code)));
for (const o of old) {
  const n = rows.find((x) => x.id === o.id) ?? {};
  const same = n.students_total === o.students_total && n.students_active === o.students_active && Number(n.outstanding) === Number(o.o)
    && n.owing === o.students_owing && Number(n.billed_total) === Number(o.b) && Number(n.collections) === Number(o.c)
    && n.payments_count === o.payments_count && Number(n.other_income) === Number(o.oi) && Number(n.expenses) === Number(o.e)
    && Number(n.approved) === Number(o.a) && n.new_students === o.new_students && Number(n.pending) === Number(o.pend) && n.pending_count === o.pend_n;
  check(`institution_rows ${o.code} = v_institution_stats + period totals + pending`, same, JSON.stringify({ n, o }));
}
r = await as(A, `select jsonb_array_length(institution_rows('${from}', '${to}')) n`);
check("an Institution Admin sees only their own row (RLS)", r.ok && r.rows[0].n === 1, errOf(r));

// ═════════ overview_data = the five Overview reads ═════════
const odata = await val(SA, `select overview_data('${from}', '${to}', '2025-01-01', '2025-03-31', 2026) o`);
check("overview: rows = institution_rows", JSON.stringify(odata.rows) === JSON.stringify(rows));
const prev = await val(SA, `select coalesce(sum(collections),0)::text from institution_period_totals('2025-01-01','2025-03-31')`);
check("overview: previous period collections", Number(odata.prev_collections) === Number(prev), `${odata.prev_collections} vs ${prev}`);
const pend = (await as(SA, `select count(*)::int n, coalesce(sum(amount),0)::text t, min(submitted_at) o from remittance_submissions where status='pending'`)).rows[0];
check("overview: pending count, total, oldest, institutions", odata.pending.count === pend.n && Number(odata.pending.total) === Number(pend.t)
  && new Date(odata.pending.oldest).getTime() === new Date(pend.o).getTime() && JSON.stringify(odata.pending.institution_ids) === JSON.stringify([IA]), JSON.stringify(odata.pending));
const vm = (await as(SA, `select to_char(m.month,'YYYY-MM') m, sum(m.collections)::text c, sum(m.expenses)::text e from v_monthly_summary m
  where m.month between '2026-01-01' and '2026-12-01' group by m.month`)).rows;
const vr = (await as(SA, `select to_char(month,'YYYY-MM') m, sum(approved)::text a from v_monthly_remittance where month between '2026-01-01' and '2026-12-01' group by month`)).rows;
check("overview: 12 months, January … December", odata.months.length === 12 && odata.months[0].month === "2026-01" && odata.months[11].month === "2026-12", JSON.stringify(odata.months.map((m) => m.month)));
const monthsSame = odata.months.every((m) => {
  const s = vm.find((x) => x.m === m.month), a = vr.find((x) => x.m === m.month);
  return Number(m.collections) === Number(s?.c ?? 0) && Number(m.expenses) === Number(s?.e ?? 0) && Number(m.approved) === Number(a?.a ?? 0);
});
check("overview: months = v_monthly_summary + v_monthly_remittance", monthsSame, JSON.stringify({ odata: odata.months.slice(0, 4), vm, vr }));
const apMonth = (await db.query(`select to_char(approved_at at time zone 'Asia/Dhaka','YYYY-MM') m from remittance_approvals limit 1`)).rows[0].m;
check("overview: March has collections; the approved 500 in its approval month", Number(odata.months[2].collections) > 0
  && Number(odata.months.find((m) => m.month === apMonth)?.approved ?? 500) === 500, JSON.stringify(odata.months));
const on = (await as(SA, `select institution_id, received::text, hq_expenses::text, net::text from owner_net_overview()`)).rows;
check("overview: owner's net = owner_net_overview", odata.owner_net.length === on.length && on.every((o) => odata.owner_net.some((n) => n.institution_id === o.institution_id
  && Number(n.received) === Number(o.received) && Number(n.hq_expenses) === Number(o.hq_expenses) && Number(n.net) === Number(o.net))), JSON.stringify({ a: odata.owner_net, on }));
r = await as(A, `select overview_data('${from}', '${to}', '2025-01-01', '2025-03-31', 2026)`);
check("overview: an Institution Admin → forbidden", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select overview_data('${from}', '${to}', '2025-01-01', '2025-03-31', 1)`);
check("overview: a silly year → invalid_range", !r.ok && /invalid_range/.test(r.err), errOf(r));
r = await as(null, `select overview_data('${from}', '${to}', '2025-01-01', '2025-03-31', 2026)`, "anon");
check("overview: anon cannot call it", !r.ok && /permission denied/.test(r.err), errOf(r));

// ═════════ read-only ═════════
const before = (await db.query(`select (select count(*) from audit_logs) a, (select count(*) from payments) p, (select count(*) from fee_obligations) o`)).rows[0];
await dash(); await val(SA, `select overview_data('${from}', '${to}', '2025-01-01', '2025-03-31', 2026) o`);
const after = (await db.query(`select (select count(*) from audit_logs) a, (select count(*) from payments) p, (select count(*) from fee_obligations) o`)).rows[0];
check("reading the dashboard and overview writes nothing", JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after }));
void cEmpty;

console.log(`\n${pass} passed, ${fail} failed`);
await db.close();
process.exit(fail ? 1 : 0);
