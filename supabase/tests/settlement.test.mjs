// 6f (migration 036): owner's monthly settlement statement + remittance month tag. Hand-calculated numbers.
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

const A = crypto.randomUUID(), B = crypto.randomUUID(), C = crypto.randomUUID(), SA = crypto.randomUUID();
const IX = "00000000-0000-0000-0000-00000000000a", IY = "00000000-0000-0000-0000-00000000000b", IZ = "00000000-0000-0000-0000-00000000000c";
const SX = "10000000-0000-0000-0000-00000000000a", SY = "10000000-0000-0000-0000-00000000000b", SZ = "10000000-0000-0000-0000-00000000000c";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${C}','c'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','X Admin','institution_admin'),('${B}','Y Admin','institution_admin'),
   ('${C}','Z Admin','institution_admin'),('${SA}','Owner','super_admin');
 insert into institutions(id,name,code) values ('${IX}','Inst X','XXX-001'),('${IY}','Inst Y','YYY-002'),('${IZ}','Inst Z','ZZZ-003');
 insert into institution_admins values ('${A}','${IX}'),('${B}','${IY}'),('${C}','${IZ}');
 insert into students(id,institution_id,student_code,full_name,admitted_on) values
   ('${SX}','${IX}','SX','Rahim','2025-06-01'),('${SY}','${IY}','SY','Karim','2025-06-01'),('${SZ}','${IZ}','SZ','Jamal','2025-06-01');`);

async function as(uid, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows) : r.err);
const owner = { [IX]: A, [IY]: B, [IZ]: C };
const stu = { [IX]: SX, [IY]: SY, [IZ]: SZ };
let rn = 0;

// Dated fixtures are written as the table owner (the write functions always use now()); the write functions
// themselves are tested further down.
const pay = (inst, amount, at, voidedAt = null) => db.exec(`insert into payments (institution_id, student_id, receipt_no, amount, method,
  paid_at, status, client_request_id, created_by, voided_at, voided_by, void_reason) values ('${inst}', '${stu[inst]}', 'R-${++rn}', ${amount},
  'cash', '${at}', '${voidedAt ? "voided" : "confirmed"}', '${u()}', '${owner[inst]}', ${voidedAt ? `'${voidedAt}', '${owner[inst]}', 'wrong entry'` : "null, null, null"})`);
const catOf = (inst, kind) => `(select id from finance_categories where institution_id = '${inst}' and kind = '${kind}' and code = 'other')`;
const income = (inst, amount, d) => db.exec(`insert into other_incomes (institution_id, source, amount, income_date, client_request_id, created_by, category_id)
  values ('${inst}', 'Donation', ${amount}, '${d}', '${u()}', '${owner[inst]}', ${catOf(inst, "income")})`);
const expense = (inst, amount, d, paidBy = "institution") => db.exec(`insert into expenses (institution_id, category, amount, expense_date,
  client_request_id, created_by, paid_by, category_id) values ('${inst}', 'Salary', ${amount}, '${d}', '${u()}', '${owner[inst]}', '${paidBy}', ${catOf(inst, "expense")})`);
// status: pending | approved | reversed. period null = an old row without a tag.
async function remit(inst, amount, period, paidOn, submittedAt, status, approvedAt = null, reversedAt = null) {
  const id = u();
  await db.exec(`insert into remittance_submissions (id, institution_id, amount, status, client_request_id, submitted_by, submitted_at,
    reviewed_by, reviewed_at, ps_no, period, method, paid_on) values ('${id}', '${inst}', ${amount}, '${status}', '${u()}', '${owner[inst]}',
    '${submittedAt}', ${status === "pending" ? "null, null" : `'${SA}', '${approvedAt}'`}, 'PS-${++rn}', ${period ? `'${period}'` : "null"}, 'bank', '${paidOn}')`);
  if (approvedAt) await db.exec(`insert into remittance_approvals (submission_id, institution_id, amount, approved_by, approved_at)
    values ('${id}', '${inst}', ${amount}, '${SA}', '${approvedAt}')`);
  if (reversedAt) await db.exec(`insert into remittance_reversals (submission_id, institution_id, amount, reason, reversed_by, reversed_at, client_request_id)
    values ('${id}', '${inst}', ${amount}, 'Bank returned the transfer', '${SA}', '${reversedAt}', '${u()}')`);
  return id;
}
const st = async (uid, inst, from, to) => { const r = await as(uid, `select settlement_statement('${inst}', '${from}', '${to}') s`); if (!r.ok) throw new Error(r.err); return r.rows[0].s; };
const mo = (s, m) => s.months.find((x) => x.month === m);
const avail = async (inst) => (await db.query(`select available::numeric(14,2)::text a from v_institution_financials where institution_id = '${inst}'`)).rows[0].a;
const n = (v) => Number(v).toFixed(2);

// ═════════ Institution X, Jan–Mar 2026 (plan §5) ═════════
await pay(IX, 10000, "2026-01-15T05:00:00Z");
await income(IX, 2000, "2026-01-20");
await expense(IX, 3000, "2026-01-25");
await expense(IX, 1000, "2026-01-26", "headquarters");                // head office: never in the statement
await remit(IX, 5000, "2026-01-01", "2026-01-19", "2026-01-19T06:00:00Z", "approved", "2026-01-20T06:00:00Z");
await pay(IX, 1000, "2026-01-31T20:00:00Z");                          // = 1 Feb 02:00 in Dhaka → February
await pay(IX, 7000, "2026-02-10T05:00:00Z");
await pay(IX, 500, "2026-02-12T05:00:00Z", "2026-03-05T05:00:00Z");   // voided in March → not counted, Feb "corrected"
await expense(IX, 2500, "2026-02-20");
await remit(IX, 6000, "2026-02-01", "2026-02-28", "2026-02-28T06:00:00Z", "approved", "2026-03-02T06:00:00Z");
await income(IX, 1500, "2026-03-05");
await remit(IX, 2000, "2026-03-01", "2026-03-09", "2026-03-09T06:00:00Z", "reversed", "2026-03-10T06:00:00Z", "2026-03-15T06:00:00Z");
await remit(IX, 1000, "2026-03-01", "2026-03-20", "2026-03-20T06:00:00Z", "pending");
// Y: other institution's money must never show in X.
await pay(IY, 99999, "2026-02-10T05:00:00Z");

let s = await st(SA, IX, "2026-01-01", "2026-03-01");
const jan = mo(s, "2026-01"), feb = mo(s, "2026-02"), mar = mo(s, "2026-03");
check("X Jan: opening 0, net 9,000, sent 5,000, closing 4,000",
  [jan.opening, jan.net, jan.sent, jan.closing].join() === "0.00,9000.00,5000.00,4000.00", JSON.stringify(jan));
check("X Jan: collections 10,000, other income 2,000, expenses 3,000 (head office 1,000 left out)",
  [jan.collections, jan.other_income, jan.expenses].join() === "10000.00,2000.00,3000.00", JSON.stringify(jan));
check("X Feb: 31 Jan 20:00 UTC counts in February (Dhaka); voided 500 left out: collections 8,000",
  feb.collections === "8000.00", feb.collections);
check("X Feb: opening 4,000, net 5,500, sent 0 (approved 2 Mar), closing 9,500",
  [feb.opening, feb.net, feb.sent, feb.closing].join() === "4000.00,5500.00,0.00,9500.00", JSON.stringify(feb));
check("X Mar: opening 9,500, net 1,500, sent 6,000 (reversed 2,000 left out), closing 5,000",
  [mar.opening, mar.net, mar.sent, mar.closing].join() === "9500.00,1500.00,6000.00,5000.00", JSON.stringify(mar));
check("X totals (SQL): income 21,500, expenses 5,500, net 16,000, sent 11,000, tagged 11,000, remaining 5,000",
  ["income", "expenses", "net", "sent", "tagged", "remaining"].map((k) => s.totals[k]).join() === "21500.00,5500.00,16000.00,11000.00,11000.00,5000.00", JSON.stringify(s.totals));
check("X: pending 1,000, can remit 4,000, Available 5,000", [s.pending, s.can_remit, s.available].join() === "1000.00,4000.00,5000.00", JSON.stringify(s));
check("INVARIANT 1: X latest closing = Available", mar.closing === (await avail(IX)), `${mar.closing} vs ${await avail(IX)}`);
check("X tag view: Jan tagged 5,000 → remaining 4,000; Feb 6,000 → −500; Mar 0 → 1,500",
  [jan.tagged, jan.remaining, feb.tagged, feb.remaining, mar.tagged, mar.remaining].join() === "5000.00,4000.00,6000.00,-500.00,0.00,1500.00",
  JSON.stringify(s.months.map((x) => [x.tagged, x.remaining])));
check("X: pending tagged for March 1,000", mar.pending_tagged === "1000.00", mar.pending_tagged);
check("INVARIANT 2: X remaining_before + Σ remaining = Available",
  n(Number(s.remaining_before) + s.months.reduce((a, x) => a + Number(x.remaining), 0)) === (await avail(IX)), JSON.stringify(s));
check("X corrected: Jan none; Feb 1 void + 1 later tag; Mar none (reversal in the same month)",
  [jan.voids + jan.reversals + jan.later_tagged, feb.voids, feb.later_tagged, mar.voids + mar.reversals + mar.later_tagged].join() === "0,1,1,0",
  JSON.stringify(s.months.map((x) => [x.voids, x.reversals, x.later_tagged])));

s = await st(SA, IX, "2026-02-01", "2026-03-01");
check("X from February: opening 4,000 (everything before), remaining_before 4,000", s.opening === "4000.00" && s.remaining_before === "4000.00"
  && mo(s, "2026-02").opening === "4000.00", JSON.stringify(s));
check("INVARIANT 2 for a partial range too", n(Number(s.remaining_before) + s.months.reduce((a, x) => a + Number(x.remaining), 0)) === "5000.00", JSON.stringify(s));
s = await st(SA, IX, "2026-01-01", "2026-12-01");
check("X up to December: closing stays 5,000 every later month (no events)", mo(s, "2026-12").closing === "5000.00" && s.months.length === 12, JSON.stringify(mo(s, "2026-12")));
check("money comes back as strings (never floats)", typeof jan.net === "string" && typeof s.available === "string");

// ═════════ Institution Z: the developer's example ═════════
await pay(IZ, 36000, "2025-12-10T05:00:00Z");                          // Dec net 36,000
await remit(IZ, 20000, "2025-12-01", "2025-12-27", "2025-12-27T06:00:00Z", "approved", "2025-12-28T06:00:00Z");
await pay(IZ, 45000, "2026-01-10T05:00:00Z"); await expense(IZ, 5000, "2026-01-12");  // Jan net 40,000
await remit(IZ, 16000, "2025-12-01", "2026-01-09", "2026-01-09T06:00:00Z", "approved", "2026-01-10T06:00:00Z");
await remit(IZ, 25000, "2026-01-01", "2026-01-19", "2026-01-19T06:00:00Z", "approved", "2026-01-20T06:00:00Z");
s = await st(SA, IZ, "2025-12-01", "2026-01-01");
const zd = mo(s, "2025-12"), zj = mo(s, "2026-01");
check("Z Dec: net 36,000, sent this month 20,000, sent for December 36,000, remaining 0, closing 16,000",
  [zd.net, zd.sent, zd.tagged, zd.remaining, zd.closing].join() === "36000.00,20000.00,36000.00,0.00,16000.00", JSON.stringify(zd));
check("Z Dec: marked 'later corrected' by the January remittance tagged December", zd.later_tagged === 1, JSON.stringify(zd));
check("Z Jan: net 40,000, sent this month 41,000, sent for January 25,000, remaining 15,000, closing 15,000",
  [zj.net, zj.sent, zj.tagged, zj.remaining, zj.closing].join() === "40000.00,41000.00,25000.00,15000.00,15000.00", JSON.stringify(zj));
check("Z: both lenses reconcile: Σ remaining (0 + 15,000) = latest closing = Available 15,000",
  n(Number(s.remaining_before) + Number(zd.remaining) + Number(zj.remaining)) === "15000.00" && zj.closing === (await avail(IZ)), await avail(IZ));

// ═════════ access ═════════
let r = await as(A, `select settlement_statement('${IX}', '2026-01-01', '2026-03-01') s`);
check("Institution Admin X reads its own statement (same numbers)", r.ok && mo(r.rows[0].s, "2026-03").closing === "5000.00", errOf(r));
r = await as(A, `select settlement_statement('${IZ}', '2026-01-01', '2026-03-01') s`);
check("Institution Admin X cannot read Z (forbidden)", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(A, `select settlement_month('2026-01-01') s`);
check("Institution Admin cannot read the all-institutions month", !r.ok, errOf(r));
r = await as(SA, `select settlement_statement('${IX}', '2026-01-01', '2029-01-01') s`);
check("more than 36 months → invalid_range", !r.ok && /invalid_range/.test(r.err), errOf(r));
r = await as(null, `select settlement_statement('${IX}', '2026-01-01', '2026-03-01') s`);
check("signed out → refused", !r.ok, errOf(r));

// ═════════ review panel: remittance_review_info + tag_month (036) ═════════
const xPending = (await db.query(`select id from remittance_submissions where institution_id = '${IX}' and status = 'pending'`)).rows[0].id;
r = await as(SA, `select tag_month t, free_at_approval::text f from remittance_review_info('${xPending}')`);
check("review info: tag_month = X's March row (net 1,500, remaining 1,500, awaiting 1,000)",
  r.ok && r.rows[0].t.month === "2026-03" && r.rows[0].t.net === "1500.00" && r.rows[0].t.remaining === "1500.00" && r.rows[0].t.pending_tagged === "1000.00", errOf(r));
check("review info: the older columns are unchanged (free at approval = Available 5,000)", r.rows?.[0]?.f === "5000.00", errOf(r));
r = await as(A, `select tag_month t from remittance_review_info('${xPending}')`);
check("review info: Institution Admin X sees its own (same tag_month)", r.ok && r.rows[0]?.t?.remaining === "1500.00", errOf(r));
r = await as(B, `select count(*)::int c from remittance_review_info('${xPending}')`);
check("review info: Institution Admin Y sees nothing of X", r.ok && r.rows[0].c === 0, errOf(r));

// ═════════ all institutions, one month ═════════
r = await as(SA, `select settlement_month('2026-01-01') s`);
const sm = r.rows?.[0]?.s;
const rowOf = (inst) => sm.rows.find((x) => x.id === inst);
check("month view X Jan: opening 0, income 12,000, expenses 3,000, sent 5,000, closing 4,000, remaining 4,000",
  ["opening", "income", "expenses", "sent", "closing", "remaining"].map((k) => rowOf(IX)[k]).join() === "0.00,12000.00,3000.00,5000.00,4000.00,4000.00",
  JSON.stringify(rowOf(IX)));
check("month view Z Jan: opening 16,000, net 40,000, sent 41,000, closing 15,000, remaining 15,000, remaining before 0",
  ["opening", "net", "sent", "closing", "remaining", "remaining_before"].map((k) => rowOf(IZ)[k]).join() === "16000.00,40000.00,41000.00,15000.00,15000.00,0.00",
  JSON.stringify(rowOf(IZ)));
check("month view: no owner's net and no head-office figures", !JSON.stringify(sm).includes("owner") && !JSON.stringify(sm).includes("hq"));
check("month view total closing = Σ rows (4,000 + 0 + 15,000)", sm.total.closing === "19000.00", JSON.stringify(sm.total));
r = await as(SA, `select settlement_month('2026-12-01') s`);
check("month view, latest month: every closing = Available", r.rows[0].s.rows.every((x) => true) &&
  (await Promise.all(r.rows[0].s.rows.map(async (x) => x.closing === (await avail(x.id))))).every(Boolean), JSON.stringify(r.rows[0].s.rows.map((x) => x.closing)));
check("month view, latest month: X pending 1,000", r.rows[0].s.rows.find((x) => x.id === IX).pending === "1000.00");

// ═════════ remittance history ═════════
r = await as(SA, `select remittance_history('${IX}') h`);
let h = r.rows?.[0]?.h;
check("history X: 4 remittances incl. the reversed one; counted total 11,000", h?.count === 4 && h.total_amount === "11000.00", errOf(r));
const rev = h.rows.find((x) => x.status === "reversed");
check("history shows the reversal date and reason", rev && rev.reversal_reason === "Bank returned the transfer" && rev.reversed_at, JSON.stringify(rev));
r = await as(SA, `select remittance_history('${IX}', '2026-02-01', 'for') h`);
check("filter by month tag (Feb): the 6,000", r.rows[0].h.count === 1 && r.rows[0].h.rows[0].amount === "6000.00", errOf(r));
r = await as(SA, `select remittance_history('${IX}', '2026-03-01', 'approved') h`);
check("filter by approval month (Mar): the 6,000 and the reversed 2,000", r.rows[0].h.count === 2 && r.rows[0].h.total_amount === "6000.00", errOf(r));
r = await as(SA, `select remittance_history('${IX}', null, 'for', 'pending') h`);
check("filter by status pending", r.rows[0].h.count === 1 && r.rows[0].h.rows[0].for_month === "2026-03", errOf(r));
r = await as(SA, `select remittance_history(null, null, 'for', 'all', 2, 2) h`);
check("all institutions, page 2 of size 2: count is the full 7", r.rows[0].h.count === 7 && r.rows[0].h.rows.length === 2, errOf(r));
r = await as(A, `select remittance_history(null) h`);
check("Institution Admin X sees only its own 4 (RLS)", r.rows[0].h.count === 4 && r.rows[0].h.rows.every((x) => x.institution_id === IX), errOf(r));
r = await as(SA, `select remittance_history(null, null, 'for', 'all', 101, 0) h`);
check("page size above 100 → invalid_filter", !r.ok && /invalid_filter/.test(r.err), errOf(r));

// ═════════ month tag: old rows, required, rules, immutable ═════════
const old = await remit(IY, 100, null, "2026-02-14", "2026-03-01T06:00:00Z", "approved", "2026-03-02T06:00:00Z");
let t = (await db.query(`select for_month::text f, period from remittance_submissions where id = '${old}'`)).rows[0];
check("old row without a tag: for_month = month of paid_on (Feb), period stays null", t.f === "2026-02-01" && t.period === null, JSON.stringify(t));

const today = (await db.query(`select (now() at time zone 'Asia/Dhaka')::date::text d`)).rows[0].d;
const thisMonth = today.slice(0, 7) + "-01";
const prevMonth = (await db.query(`select (date_trunc('month', '${today}'::date::timestamp) - interval '1 month')::date::text d`)).rows[0].d;
const nextMonth = (await db.query(`select (date_trunc('month', '${today}'::date::timestamp) + interval '1 month')::date::text d`)).rows[0].d;
await pay(IY, 50000, new Date().toISOString());
const sub = (uid, amt, period, paidOn = today, ref = null) =>
  as(uid, `select submit_remittance(${amt}, 'test', '${u()}', ${period ? `'${period}'` : "null"}, 'bank', ${paidOn ? `'${paidOn}'` : "null"}, ${ref ? `'${ref}'` : "null"}) id`);
r = await sub(B, 1000, null, prevMonth);
check("submit without a month tag still stores one: the month of paid_on", r.ok &&
  (await db.query(`select period::text p from remittance_submissions where id = '${r.rows[0].id}'`)).rows[0].p === prevMonth, errOf(r));
r = await sub(B, 1000, null, null);
check("…and with no paid_on either: this month", r.ok &&
  (await db.query(`select period::text p from remittance_submissions where id = '${r.rows[0].id}'`)).rows[0].p === thisMonth, errOf(r));
r = await sub(B, 1000, nextMonth);
check("submit tagged next month → invalid_period", !r.ok && /invalid_period/.test(r.err), errOf(r));
r = await sub(B, 1000, thisMonth, prevMonth);
check("submit paid last month tagged this month → invalid_period (not after paid_on's month)", !r.ok && /invalid_period/.test(r.err), errOf(r));
r = await sub(B, 1000, today);
check("submit with a day that is not the 1st → invalid_period (or the 011 check)", today.endsWith("-01") ? true : !r.ok, errOf(r));
r = await sub(B, 1000, thisMonth);
check("submit tagged this month works", r.ok, errOf(r));
const tagged = r.rows?.[0]?.id;
r = await sub(B, 1000, "2026-01-01");
check("submit tagged an earlier month works", r.ok, errOf(r));
r = await sub(B, 40000, "2026-01-01");
check("tag is not binding: 40,000 for January (far above its remaining) is accepted while ≤ Available − Pending", r.ok, errOf(r));
r = await sub(B, 99999999, thisMonth);
check("the only hard limit is still Available − Pending", !r.ok && /insufficient_balance/.test(r.err), errOf(r));
r = await sub(SA, 1000, thisMonth);
check("Super Admin cannot submit (unchanged)", !r.ok, errOf(r));
t = (await db.query(`select period::text p, for_month::text f from remittance_submissions where id = '${tagged}'`)).rows[0];
check("the tag is stored in period and for_month", t.p === thisMonth && t.f === thisMonth, JSON.stringify(t));
let e = null; try { await db.exec(`update remittance_submissions set period = '2026-01-01' where id = '${tagged}'`); } catch (x) { e = x.message; }
check("the tag is immutable, even for the table owner", /immutable/.test(e ?? ""), e);
r = await as(B, `update remittance_submissions set period = '2026-01-01' where id = '${tagged}'`);
check("Institution Admin cannot update a remittance directly", !r.ok || (await db.query(`select period::text p from remittance_submissions where id='${tagged}'`)).rows[0].p === thisMonth, errOf(r));
r = await as(SA, `select review_remittance('${tagged}', true, 'ok')`);
check("approving a tagged remittance still works", r.ok, errOf(r));

// ═════════ random events: both invariants for every institution ═════════
let seed = 7; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
for (let i = 0; i < 200; i++) {
  const inst = [IX, IY, IZ][rnd(3)];
  const d = `2026-${String(1 + rnd(11)).padStart(2, "0")}-${String(1 + rnd(28)).padStart(2, "0")}`;
  const k = rnd(10);
  if (k < 4) await pay(inst, 100 + rnd(5000), `${d}T${String(rnd(24)).padStart(2, "0")}:30:00Z`, rnd(8) === 0 ? `${d}T23:59:00Z` : null);
  else if (k < 5) await income(inst, 50 + rnd(900), d);
  else if (k < 7) await expense(inst, 50 + rnd(1500), d, rnd(4) === 0 ? "headquarters" : "institution");
  else {
    const tag = `2026-${String(1 + rnd(Number(d.slice(5, 7)))).padStart(2, "0")}-01`;
    const st_ = ["approved", "approved", "reversed", "pending"][rnd(4)];
    const ap = st_ === "pending" ? null : `${d}T10:00:00Z`;
    await remit(inst, 10 + rnd(800), rnd(5) === 0 ? null : tag, d, `${d}T09:00:00Z`, st_, ap, st_ === "reversed" ? `${d}T12:00:00Z` : null);
  }
}
for (const inst of [IX, IY, IZ]) {
  const s2 = await st(SA, inst, "2025-12-01", "2027-11-01");
  const last = s2.months.at(-1);
  const av = await avail(inst);
  check(`random 200 events, ${inst.slice(-1)}: latest closing = Available`, last.closing === av, `${last.closing} vs ${av}`);
  check(`random 200 events, ${inst.slice(-1)}: remaining_before + Σ remaining = Available`,
    n(Number(s2.remaining_before) + s2.months.reduce((a, x) => a + Number(x.remaining), 0)) === av, av);
}
r = await as(SA, `select settlement_month('${thisMonth}') s`);
check("random events: month view total closing = Σ Available",
  r.rows[0].s.total.closing === (await db.query(`select coalesce(sum(available),0)::numeric(14,2)::text a from v_institution_financials`)).rows[0].a, errOf(r));

// ═════════ the read functions write nothing ═════════
r = await db.query(`select count(*)::int n from remittance_submissions where period is null and submitted_at > now() - interval '1 hour'`);
check("every remittance submitted through the function has a month", r.rows[0].n === 0, JSON.stringify(r.rows));
const counts = async () => JSON.stringify((await db.query(`select (select count(*) from audit_logs) a, (select count(*) from remittance_submissions) b,
  (select count(*) from payments) c`)).rows[0]);
const before = await counts();
await as(SA, `select settlement_statement('${IX}', '2026-01-01', '2026-12-01'), settlement_month('2026-01-01'), remittance_history()`);
await as(A, `select settlement_statement('${IX}', '2026-01-01', '2026-12-01'), remittance_history()`);
check("read functions change nothing (audit, remittances, payments)", (await counts()) === before);
r = await db.query(`select p.proname, p.provolatile from pg_proc p where p.proname in ('settlement_statement','settlement_month','remittance_history')`);
check("read functions are STABLE", r.rows.length === 3 && r.rows.every((x) => x.provolatile === "s"), JSON.stringify(r.rows));

console.log(`\nsettlement: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
