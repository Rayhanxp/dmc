// Migration 023: fee collection — pay all / chosen months and fees / partial (oldest first), idempotency, the 2-minute
// repeat guard, waived amounts never paid, the receipt snapshot, void with a reason ≥ 10, and the read functions.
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
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 400))); };
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const errOf = (r) => (r.ok ? "ok" : r.err);
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const count = async (sql) => Number((await db.query(sql)).rows[0].n);
const owed = async (sid) => (await db.query(`select to_char(period,'YYYY-MM') p, amount_outstanding::text o from v_obligation_balances
  where student_id = '${sid}' order by period`)).rows.map((x) => `${x.p}:${x.o}`).join(",");
const pay = (uid, sid, amount, extra = "", req = crypto.randomUUID()) =>
  as(uid, "authenticated", `select record_payment('${sid}', ${amount}, 'cash', null, '${req}'${extra}) id`);
const allocs = async (pid) => (await db.query(`select to_char(o.period,'YYYY-MM') p, a.amount::text a from payment_allocations a
  join fee_obligations o on o.id = a.obligation_id where a.payment_id = '${pid}' order by o.period`)).rows.map((x) => `${x.p}:${x.a}`).join(",");

// ───────── setup: admitted in January, today in May → Jan…May tuition (5 × 1,500.00) ─────────
await clock("2026-05-20");
const c10 = await val(A, `select create_class('Class 10')`);
const c11 = await val(A, `select create_class('Class 11')`);
const tuition = await val(A, `select create_fee_type('Monthly Tuition Fee', 'monthly', 1500, 'মাসিক বেতন')`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1500"}]')`);
const s1 = await val(A, `select create_student('S-1', 'নুসরাত জাহান', '${c10}', 'A', 12, p_admitted_on => date '2026-01-12', p_backfill_total => 7500)`);
const s2 = await val(A, `select create_student('S-2', 'Rafi', '${c10}', p_admitted_on => date '2026-05-02')`);
const sB = await val(B, `select create_student('B-1', 'Other', '${await val(B, `select create_class('B')`)}')`);
const ob = async (sid, month) => (await db.query(`select id from fee_obligations where student_id = '${sid}' and period = '${month}-01'`)).rows[0].id;
check("setup: S-1 owes Jan…May", (await owed(s1)) === "2026-01:1500.00,2026-02:1500.00,2026-03:1500.00,2026-04:1500.00,2026-05:1500.00", await owed(s1));

// ───────── collect_options ─────────
let r = await as(A, "authenticated", `select collect_options('${s1}') o`);
let o = r.rows?.[0]?.o;
check("collect_options: totals in SQL", r.ok && o.totals.outstanding === "7500.00" && o.totals.due === "7500.00" && o.totals.paid === "0.00", errOf(r) + JSON.stringify(o?.totals));
check("collect_options: every owed item, oldest first, with names", o?.items.length === 5 && o.items[0].period === "2026-01-01"
  && o.items[4].period === "2026-05-01" && o.items[0].name_bn === "মাসিক বেতন" && o.items[0].outstanding === "1500.00", JSON.stringify(o?.items?.[0]));
check("collect_options: this month is due; student header", o?.this_month.state === "due" && o.student.code === "S-1" && o.student.class_name === "Class 10" && o.student.roll === 12, JSON.stringify(o?.student));
r = await as(B, "authenticated", `select collect_options('${s1}') o`);
check("collect_options: another institution sees nothing", r.ok && r.rows[0].o === null, JSON.stringify(r));
r = await as(null, "anon", `select collect_options('${s1}')`);
check("collect_options: anon refused", !r.ok && /permission denied/.test(r.err), errOf(r));

// ───────── validation ─────────
for (const [name, amount, extra, want] of [
  ["zero amount", 0, "", /invalid_amount/], ["negative amount", -5, "", /invalid_amount/], ["three decimals", 1.005, "", /invalid_amount/],
  ["more than everything owed", 7500.01, "", /overpayment/],
  ["note longer than 300", 100, ``, null],
]) {
  if (!want) continue;
  r = await pay(A, s1, amount, extra);
  check(`refused: ${name}`, !r.ok && want.test(r.err), errOf(r));
}
r = await as(A, "authenticated", `select record_payment('${s1}', 100, 'cash', repeat('n', 301), '${crypto.randomUUID()}')`);
check("refused: note longer than 300", !r.ok && /note_too_long/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select record_payment('${s1}', 100, 'bkash', null, '${crypto.randomUUID()}', repeat('x', 61))`);
check("refused: reference longer than 60", !r.ok && /reference_too_long/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select record_payment('${s1}', 100, 'cash', null, null)`);
check("refused: no request id", !r.ok && /invalid_request/.test(r.err), errOf(r));
r = await pay(B, s1, 100);
check("another institution cannot collect for this student", !r.ok && /student_not_found/.test(r.err), errOf(r));
r = await as(null, "anon", `select record_payment('${s1}', 100, 'cash', null, '${crypto.randomUUID()}')`);
check("anon cannot record a payment", !r.ok && /permission denied/.test(r.err), errOf(r));
check("nothing written by refused calls", (await count(`select count(*) n from payments`)) === 0);

// ───────── partial amount, oldest first ─────────
const req1 = crypto.randomUUID();
r = await as(A, "authenticated", `select record_payment('${s1}', 2000, 'bkash', 'জানুয়ারি ও ফেব্রুয়ারি', '${req1}', ' TRX-1 ') id`);
const p1 = r.rows?.[0]?.id;
check("partial 2,000.00 is saved", r.ok, errOf(r));
check("…Jan paid in full, Feb part (oldest first)", (await allocs(p1)) === "2026-01:1500.00,2026-02:500.00", await allocs(p1));
let row = (await db.query(`select * from payments where id = '${p1}'`)).rows[0];
check("snapshot: dues before, class, section, roll; reference trimmed", row.dues_before === "7500.00" && row.student_class === "Class 10"
  && row.student_section === "A" && row.student_roll === 12 && row.reference === "TRX-1", JSON.stringify(row));
check("paid_at is now (payment date = today)", Math.abs(new Date(row.paid_at).getTime() - Date.now()) < 60_000, row.paid_at);

r = await as(A, "authenticated", `select record_payment('${s1}', 2000, 'bkash', null, '${req1}') id`);
check("idempotent: the same request id returns the same payment", r.ok && r.rows[0].id === p1, errOf(r));
check("…and writes nothing new", (await count(`select count(*) n from payments`)) === 1 && (await count(`select count(*) n from payment_allocations`)) === 2);

// ───────── repeat within 2 minutes ─────────
r = await pay(A, s1, 2000);
check("same amount, same student, new request within 2 minutes → possible_duplicate", !r.ok && /possible_duplicate/.test(r.err), errOf(r));
r = await pay(A, s1, 1000);
const p2 = r.rows?.[0]?.id;
check("a different amount is fine", r.ok && (await allocs(p2)) === "2026-02:1000.00", errOf(r) + (await allocs(p2)));
r = await pay(A, s1, 2000, ", p_allow_repeat => true");
const p3 = r.rows?.[0]?.id;
check("the admin can confirm the repeat (p_allow_repeat)", r.ok && (await allocs(p3)) === "2026-03:1500.00,2026-04:500.00", errOf(r) + (await allocs(p3)));
check("…audited as a confirmed repeat", (await db.query(`select details from audit_logs where entity_id = '${p3}'`)).rows[0].details.repeat === true);

// ───────── chosen months / fees ─────────
const may = await ob(s1, "2026-05"), apr = await ob(s1, "2026-04"), jan = await ob(s1, "2026-01");
r = await pay(A, s1, 1600, `, p_obligations => array['${may}'::uuid]`);
check("more than the ticked items owe is refused", !r.ok && /overpayment/.test(r.err), errOf(r));
r = await pay(A, s1, 100, `, p_obligations => array['${jan}'::uuid]`);
check("a month already paid cannot be ticked", !r.ok && /invalid_selection/.test(r.err), errOf(r));
r = await pay(A, s1, 100, `, p_obligations => array['${may}'::uuid, '${may}'::uuid]`);
check("the same item twice is refused", !r.ok && /invalid_selection/.test(r.err), errOf(r));
r = await pay(A, s1, 100, `, p_obligations => array['${await ob(s2, "2026-05")}'::uuid]`);
check("another student's month is refused", !r.ok && /invalid_selection/.test(r.err), errOf(r));
r = await pay(A, s1, 100, `, p_obligations => array[]::uuid[]`);
check("an empty selection is refused", !r.ok && /invalid_selection/.test(r.err), errOf(r));
// ───────── waived amounts are never paid ─────────
await val(A, `select waive_obligation('${apr}', 'Scholarship for April granted')`);
r = await pay(A, s1, 100, `, p_obligations => array['${apr}'::uuid]`);
check("a waived month cannot be ticked", !r.ok && /invalid_selection/.test(r.err), errOf(r));
r = await pay(A, s1, 1600);
check("pay-all never counts the waived amount (only May's 1,500.00 is owed)", !r.ok && /overpayment/.test(r.err), errOf(r));
r = await pay(A, s1, 1500, `, p_obligations => array['${may}'::uuid]`);
const p4 = r.rows?.[0]?.id;
check("only May ticked: May is paid (April waived)", r.ok && (await allocs(p4)) === "2026-05:1500.00"
  && (await owed(s1)) === "2026-01:0.00,2026-02:0.00,2026-03:0.00,2026-04:0.00,2026-05:0.00", errOf(r) + (await owed(s1)));

// ───────── receipt_data ─────────
await val(A, `select change_student_class('${s1}', '${c11}')`);
r = await as(A, "authenticated", `select receipt_data('${p1}') d`);
let d = r.rows?.[0]?.d;
check("receipt: dues before / this payment / after", r.ok && d.dues_before === "7500.00" && d.amount === "2000.00" && d.dues_after === "5500.00", errOf(r) + JSON.stringify(d));
check("receipt: class printed as it was when paid", d?.student.class_name === "Class 10" && d.student.section === "A" && d.student.roll === 12, JSON.stringify(d?.student));
check("receipt: lines oldest first, Feb marked part", d?.lines.length === 2 && d.lines[0].settled === true && d.lines[1].settled === false
  && d.lines[1].amount === "500.00" && d.lines[0].name === "Monthly Tuition Fee", JSON.stringify(d?.lines));
check("receipt: received by (collector's name), Bengali name and reference as entered", d?.received_by === "Kamal Hossain"
  && d.student.name === "নুসরাত জাহান" && d.reference === "TRX-1" && d.note === "জানুয়ারি ও ফেব্রুয়ারি" && d.institution.code === "AAA-001", JSON.stringify(d));
r = await as(A, "authenticated", `select receipt_data('${p2}') d`);
check("receipt: a later payment that finishes Feb marks it settled", r.ok && r.rows[0].d.lines[0].settled === true, JSON.stringify(r.rows?.[0]));
r = await as(B, "authenticated", `select receipt_data('${p1}') d`);
check("receipt: another institution gets nothing", r.ok && r.rows[0].d === null, JSON.stringify(r));
r = await as(SA, "authenticated", `select receipt_data('${p1}') d`);
check("receipt: the Super Admin can read it", r.ok && r.rows[0].d?.receipt_no === d.receipt_no, errOf(r));
r = await as(null, "anon", `select receipt_data('${p1}')`);
check("receipt: anon refused", !r.ok && /permission denied/.test(r.err), errOf(r));

// ───────── snapshot is immutable; no direct writes ─────────
r = await as(A, "authenticated", `update payments set dues_before = 9000 where id = '${p1}'`);
check("app cannot update payments directly", !r.ok || (await db.query(`select dues_before from payments where id='${p1}'`)).rows[0].dues_before === "7500.00", errOf(r));
r = await db.query(`update payments set dues_before = 9000 where id = '${p1}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("even the owner role cannot change the snapshot", !r.ok && /immutable/.test(r.err), errOf(r));
r = await db.query(`update payments set student_class = 'X' where id = '${p1}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("…nor the class printed on it", !r.ok && /immutable/.test(r.err), errOf(r));

// ───────── void ─────────
r = await as(A, "authenticated", `select void_payment('${p4}', 'too short')`);
check("void: a reason under 10 characters is refused", !r.ok && /reason_too_short/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select void_payment('${p4}', repeat('r', 301))`);
check("void: a reason over 300 characters is refused", !r.ok && /reason_too_long/.test(r.err), errOf(r));
r = await as(B, "authenticated", `select void_payment('${p4}', 'Not my institution at all')`);
check("void: another institution cannot", !r.ok && /payment_not_found/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select void_payment('${p4}', 'ভুল মাস বাছাই হয়েছিল (wrong month)')`);
check("void with a reason works", r.ok, errOf(r));
check("void restores the month as owed (nothing deleted)", (await owed(s1)).endsWith("2026-05:1500.00")
  && (await count(`select count(*) n from payment_allocations where payment_id = '${p4}'`)) === 1, await owed(s1));
const va = (await db.query(`select details from audit_logs where action = 'void_payment' and entity_id = '${p4}'`)).rows[0]?.details;
check("void is audited with reason, receipt and amount", va?.reason === "ভুল মাস বাছাই হয়েছিল (wrong month)" && va.amount === 1500 && va.receipt_no, JSON.stringify(va));
r = await as(A, "authenticated", `select void_payment('${p4}', 'Second attempt to void')`);
check("void twice is refused", !r.ok && /already_voided/.test(r.err), errOf(r));
r = await as(A, "authenticated", `select receipt_data('${p4}') d`);
check("receipt of a voided payment: status, reason, who voided", r.ok && r.rows[0].d.status === "voided" && r.rows[0].d.voided_by === "Kamal Hossain"
  && r.rows[0].d.void_reason.startsWith("ভুল"), JSON.stringify(r.rows?.[0]));
r = await pay(A, s1, 1500, `, p_obligations => array['${may}'::uuid], p_allow_repeat => true`);
check("after the void, May can be collected again", r.ok, errOf(r));

// ───────── inactive students (024: collected, never reactivated) ─────────
await val(A, `select set_student_status('${s2}', 'inactive', 'Moved away')`);
r = await pay(A, s2, 100);
check("inactive student: collected since 024, stays inactive", r.ok
  && (await db.query(`select status from students where id = '${s2}'`)).rows[0].status === "inactive", errOf(r));

// ───────── statement ─────────
r = await as(A, "authenticated", `select student_statement('${s1}') s`);
let st = r.rows?.[0]?.s;
check("statement: totals = due − paid − waived", r.ok && st.totals.due === "7500.00" && st.totals.waived === "1000.00"
  && st.totals.outstanding === "0.00" && st.totals.paid === "6500.00", errOf(r) + JSON.stringify(st?.totals));
check("statement: every charge and every payment (voided included)", st?.charges.length === 5 && st.payments.length === 5
  && st.payments.some((x) => x.status === "voided") && st.charges_more === false && st.institution.code === "AAA-001", JSON.stringify(st?.payments?.length));
r = await as(B, "authenticated", `select student_statement('${s1}') s`);
check("statement: another institution sees nothing", r.ok && r.rows[0].s === null, JSON.stringify(r));

// ───────── audit ─────────
const pa = (await db.query(`select details from audit_logs where action = 'record_payment' and entity_id = '${p4}'`)).rows[0]?.details;
check("record_payment audit: amount, method, items, chosen", pa?.amount === 1500 && pa.items === 1 && pa.chosen === true && pa.student_id === s1, JSON.stringify(pa));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
