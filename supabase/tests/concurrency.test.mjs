// Real-Postgres concurrency test. Needs a THROWAWAY database whose name contains "test".
//   TEST_DATABASE_URL=postgres://postgres@localhost:5432/kosh_test node supabase/tests/concurrency.test.mjs
// It DROPS the public and auth schemas of that database. Never point it at Supabase or production.
import pg from "pg";
import { readFileSync, readdirSync } from "node:fs";

const url = process.env.TEST_DATABASE_URL;
if (!url) { console.error("Set TEST_DATABASE_URL (throwaway database)."); process.exit(2); }
const dbName = new URL(url).pathname.slice(1);
if (!/test/i.test(dbName)) { console.error(`Refusing: database "${dbName}" does not contain "test".`); process.exit(2); }

const admin = new pg.Client({ connectionString: url }); await admin.connect();
await admin.query(`drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  end $$;
  grant all on schema public to public;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon; grant usage on schema public to anon, authenticated;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await admin.query(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await admin.query(readFileSync(dir + f, "utf8"));

const id = () => crypto.randomUUID();
const A = id(), SA = id(), IA = id();
const students = Array.from({ length: 6 }, () => id());
await admin.query(`
 insert into auth.users(id,email) values ('${A}','a'),('${SA}','s');
 insert into profiles values ('${A}','A','institution_admin',true,now()),('${SA}','S','super_admin',true,now());
 insert into institutions(id,name,code) values ('${IA}','Inst A','DMC-001');
 insert into institution_admins values ('${A}','${IA}');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('f0000000-0000-0000-0000-00000000000a','${IA}','Tuition','one_time',1000);
 ${students.map((s, i) => `insert into students(id,institution_id,student_code,full_name) values ('${s}','${IA}','S${i}','Student ${i}');
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${s}','f0000000-0000-0000-0000-00000000000a',1000,'2026-12-01');`).join("\n")}
 select _generate_obligations('2026-12-01');`);

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };

// one connection per task, all fired together after every connection is ready
async function race(uid, calls) {
  const clients = await Promise.all(calls.map(async () => {
    const c = new pg.Client({ connectionString: url }); await c.connect();
    await c.query(`set role authenticated`); await c.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
    return c;
  }));
  const res = await Promise.allSettled(calls.map((sql, i) => clients[i].query(sql)));
  await Promise.all(clients.map((c) => c.end()));
  return res.map((r) => (r.status === "fulfilled" ? { ok: true, rows: r.value.rows } : { ok: false, err: r.reason.message }));
}
const q = async (sql) => (await admin.query(sql)).rows;
const fin = async () => (await q(`select collections::numeric c, expenses::numeric e, pending_remittance::numeric p, approved_remittance::numeric r, available::numeric a, available_to_remit::numeric x from _financials('${IA}')`))[0];

// C1: 25 parallel payments of 100 against 1000 due -> exactly 10 succeed
let res = await race(A, Array.from({ length: 25 }, () => `select record_payment('${students[0]}', 100, 'cash', null, '${id()}', p_allow_repeat => true)`));
let okN = res.filter((r) => r.ok).length;
check("C1: 25 parallel payments vs 1000 due: exactly 10 succeed", okN === 10, `succeeded=${okN} errors=${[...new Set(res.filter(r=>!r.ok).map(r=>r.err))]}`);
let t = (await q(`select coalesce(sum(amount),0)::numeric s, count(*)::int n from payments where student_id='${students[0]}'`))[0];
check("C1: total collected is exactly 1000 (never over-collected)", Number(t.s) === 1000 && t.n === 10, JSON.stringify(t));
let o = (await q(`select sum(amount_outstanding)::numeric o, min(amount_outstanding)::numeric m from v_obligation_balances where student_id='${students[0]}'`))[0];
check("C1: outstanding is 0 and never negative", Number(o.o) === 0 && Number(o.m) >= 0, JSON.stringify(o));
let rc = (await q(`select receipt_no from payments where student_id='${students[0]}' order by receipt_no`)).map((r) => Number(r.receipt_no.slice(-6)));
check("C1: receipt numbers unique and gap-free (1..10)", rc.join() === "1,2,3,4,5,6,7,8,9,10", rc.join());

// C2: same request id fired 15 times in parallel -> one payment, no client-visible error
const same = id();
res = await race(A, Array.from({ length: 15 }, () => `select record_payment('${students[1]}', 100, 'cash', null, '${same}') as id`));
let n2 = (await q(`select count(*)::int n from payments where student_id='${students[1]}'`))[0].n;
check("C2: same request id x15 in parallel creates exactly 1 payment", n2 === 1, `payments=${n2}`);
check("C2: every duplicate call gets a clean answer (no error)", res.every((r) => r.ok), JSON.stringify(res.filter(r=>!r.ok).map(r=>r.err).slice(0,2)));
check("C2: all calls return the same payment id", new Set(res.filter((r) => r.ok).map((r) => r.rows[0].id)).size === 1);

// C2b: same request id in parallel for income -> one row, no error
const sameInc = id();
res = await race(A, Array.from({ length: 10 }, () => `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 50, '2026-12-01', null, '${sameInc}') as id`));
check("C2b: income duplicate x10 in parallel: 1 row, no errors", res.every((r) => r.ok) && (await q(`select count(*)::int n from other_incomes where client_request_id='${sameInc}'`))[0].n === 1, JSON.stringify(res.filter(r=>!r.ok).slice(0,1)));
await admin.query(`set role authenticated; select set_config('request.jwt.claim.sub','${A}',false); select void_income((select id from other_incomes where client_request_id='${sameInc}'), 'Test cleanup entry'); reset role;`);

// C2c: retry AFTER the student's dues are fully paid must still return the original payment
const lastReq = id();
await race(A, [`select record_payment('${students[2]}', 1000, 'cash', null, '${lastReq}')`]);
res = await race(A, Array.from({ length: 5 }, () => `select record_payment('${students[2]}', 1000, 'cash', null, '${lastReq}') as id`));
check("C2c: late retry after dues hit zero returns the same payment, not 'no_dues'", res.every((r) => r.ok) && new Set(res.map((r) => r.rows[0].id)).size === 1, JSON.stringify(res.filter(r=>!r.ok).slice(0,1)));
await admin.query(`set role authenticated; select set_config('request.jwt.claim.sub','${A}',false); select void_payment((select id from payments where client_request_id='${lastReq}'), 'Test cleanup payment'); reset role;`);

// C3: remittance race. available = 1000 (S0) + 100 (S1) = 1100
let f = await fin();
check("setup: available = 1100", Number(f.a) === 1100, JSON.stringify(f));
res = await race(A, Array.from({ length: 20 }, () => `select submit_remittance(100, null, '${id()}')`));
okN = res.filter((r) => r.ok).length;
f = await fin();
check("C3: 20 parallel remittances of 100 vs 1100 available: exactly 11 accepted", okN === 11 && Number(f.p) === 1100, `ok=${okN} fin=${JSON.stringify(f)}`);
check("C3: available-to-remit is exactly 0 (never negative)", Number(f.x) === 0, JSON.stringify(f));

// C4: concurrent review of the same submission -> exactly one approval
const [sub] = await q(`select id from remittance_submissions limit 1`);
res = await race(SA, Array.from({ length: 10 }, () => `select review_remittance('${sub.id}', true, null)`));
check("C4: 10 parallel approvals: exactly 1 succeeds", res.filter((r) => r.ok).length === 1, JSON.stringify(res.map(r=>r.ok?'ok':r.err).slice(0,3)));
check("C4: exactly 1 approval row", (await q(`select count(*)::int n from remittance_approvals where submission_id='${sub.id}'`))[0].n === 1);

// C5: reject all remaining pending -> frees the reserve; then race expenses against remittances
const pend = await q(`select id from remittance_submissions where status='pending'`);
for (const p of pend) await admin.query(`set role authenticated; select set_config('request.jwt.claim.sub','${SA}',false); select review_remittance('${p.id}', false, 'Reset for test'); reset role;`);
f = await fin();
check("setup: after rejects, to-remit = 1100 − 100 approved = 1000", Number(f.x) === 1000, JSON.stringify(f));
const mix = [];
for (let i = 0; i < 12; i++) mix.push(`select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 100, '2026-12-01', null, '${id()}')`);
for (let i = 0; i < 12; i++) mix.push(`select submit_remittance(100, null, '${id()}')`);
res = await race(A, mix);
f = await fin();
check("C5: expenses + remittances racing never exceed balance", Number(f.x) >= 0, JSON.stringify(f));
check("C5: exactly 10 of 24 competing 100-unit claims win (1000 free)", res.filter((r) => r.ok).length === 10, `ok=${res.filter(r=>r.ok).length}`);

// C6: void the same payment 10x in parallel
const [pay] = await q(`select id from payments where student_id='${students[1]}'`);
await admin.query(`select 1`);
// free funds first so the void is allowed
await admin.query(`update remittance_submissions set status = status where false`);
const pendNow = await q(`select id from remittance_submissions where status='pending'`);
for (const p of pendNow) await admin.query(`set role authenticated; select set_config('request.jwt.claim.sub','${SA}',false); select review_remittance('${p.id}', false, 'Free funds'); reset role;`);
const exps = await q(`select id from expenses where status='confirmed'`);
for (const e of exps) await admin.query(`set role authenticated; select set_config('request.jwt.claim.sub','${A}',false); select void_expense('${e.id}', 'Cleanup for test'); reset role;`);
res = await race(A, Array.from({ length: 10 }, () => `select void_payment('${pay.id}', 'Race void test')`));
check("C6: 10 parallel voids of one payment: exactly 1 succeeds", res.filter((r) => r.ok).length === 1, JSON.stringify(res.map(r=>r.ok?'ok':r.err.slice(0,30))));
f = await fin();
check("C6: collections dropped by exactly 100 once (1000)", Number(f.c) === 1000, JSON.stringify(f));

// C7: void a payment racing a remittance that needs those funds
f = await fin();
const free = Number(f.x);
const [p0] = await q(`select id, amount::numeric a from payments where student_id='${students[0]}' and status='confirmed' limit 1`);
res = await race(A, [`select void_payment('${p0.id}', 'Race void vs remit')`, `select submit_remittance(${free}, null, '${id()}')`]);
f = await fin();
check("C7: void vs remittance race never leaves a negative balance", Number(f.x) >= 0 && Number(f.a) >= 0, `${JSON.stringify(f)} results=${JSON.stringify(res.map(r=>r.ok?'ok':r.err.slice(0,40)))}`);

// ---- Migration 016: approve-time balance re-check, under real concurrency (fresh institution B) ----
const B = id(), IB = id();
await admin.query(`insert into auth.users(id,email) values ('${B}','b'); insert into profiles values ('${B}','B','institution_admin',true,now());
  insert into institutions(id,name,code) values ('${IB}','Inst B','WTI-002'); insert into institution_admins values ('${B}','${IB}');`);
const one = async (uid, sql) => (await race(uid, [sql]))[0];
const finB = async () => (await q(`select available::numeric a, pending_remittance::numeric p, approved_remittance::numeric r from _financials('${IB}')`))[0];

// C8: approve vs void of the income that backs it, at the same moment: the void is refused, the approval stands.
const incB = (await one(B, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, '2026-12-01', null, '${id()}') id`)).rows[0].id;
const subB = (await one(B, `select submit_remittance(1000, null, '${id()}') id`)).rows[0].id;
res = await Promise.all([race(SA, [`select review_remittance('${subB}', true, null)`]), race(B, [`select void_income('${incB}', 'Race void vs approve')`])]);
let fb = await finB();
check("C8: approve vs void race: approval succeeds", res[0][0].ok, res[0][0].err);
check("C8: approve vs void race: void refused (funds_committed)", !res[1][0].ok && /funds_committed/.test(res[1][0].err), res[1][0].err);
check("C8: available exactly 0, never negative", Number(fb.a) === 0, JSON.stringify(fb));

// C9: balance dropped outside the functions; approve one submission while the other is being rejected, many times.
//     Whatever order the lock gives, approved money never exceeds what the institution has.
let c9bad = 0, c9ok = 0;
for (let round = 0; round < 10; round++) {
  await one(B, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, '2026-12-01', null, '${id()}')`);
  const x = (await one(B, `select submit_remittance(500, null, '${id()}') id`)).rows[0].id;
  const y = (await one(B, `select submit_remittance(500, null, '${id()}') id`)).rows[0].id;
  await admin.query(`insert into expenses (institution_id, category, category_id, amount, expense_date, client_request_id, created_by)
    values ('${IB}', 'Raw', (select id from finance_categories where institution_id='${IB}' and kind='expense' and code='other'), 400, '2026-12-01', '${id()}', '${B}')`); // now available 600, pending 1000
  const rr = await race(SA, [`select review_remittance('${x}', true, null)`, `select review_remittance('${y}', false, 'Race reject')`]);
  if (rr[0].ok) c9ok++;
  else if (!/insufficient_balance_at_approval/.test(rr[0].err)) c9bad++;
  if (!rr[1].ok) c9bad++;
  fb = await finB();
  if (Number(fb.a) < 0) c9bad++;
  // clean up the round: whatever is still pending gets rejected, and the leftover balance is spent so rounds stay independent
  for (const p of await q(`select id from remittance_submissions where institution_id='${IB}' and status='pending'`))
    await one(SA, `select review_remittance('${p.id}', false, 'Round cleanup')`);
  fb = await finB();
  if (Number(fb.a) > 0) await admin.query(`insert into expenses (institution_id, category, category_id, amount, expense_date, client_request_id, created_by)
    values ('${IB}', 'Raw', (select id from finance_categories where institution_id='${IB}' and kind='expense' and code='other'), ${fb.a}, '2026-12-01', '${id()}', '${B}')`);
}
check("C9: approve vs reject race x10: only insufficient_balance_at_approval or success, balance never negative", c9bad === 0, `bad=${c9bad}`);
console.log(`info C9: ${c9ok}/10 rounds approved (the reject took the lock first), the rest refused at approval`);

// C10: 10 parallel approvals of the same over-budget submission: all refused, nothing written.
await one(B, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, '2026-12-01', null, '${id()}')`);
const z = (await one(B, `select submit_remittance(1000, null, '${id()}') id`)).rows[0].id;
await admin.query(`insert into expenses (institution_id, category, category_id, amount, expense_date, client_request_id, created_by)
  values ('${IB}', 'Raw', (select id from finance_categories where institution_id='${IB}' and kind='expense' and code='other'), 1, '2026-12-01', '${id()}', '${B}')`);
res = await race(SA, Array.from({ length: 10 }, () => `select review_remittance('${z}', true, null)`));
check("C10: 10 parallel approvals of an over-budget submission: all refused", res.every((x) => !x.ok && /insufficient_balance_at_approval/.test(x.err)),
  JSON.stringify(res.map((x) => (x.ok ? "ok" : x.err.slice(0, 40))).slice(0, 3)));
check("C10: no approval row written", (await q(`select count(*)::int n from remittance_approvals where submission_id='${z}'`))[0].n === 0);

// ---- Migrations 018a/018b: reversal of a mistaken approval, under real concurrency (fresh institutions) ----
let nInst = 0;
async function freshInst() {
  const adm = id(), inst = id(); nInst++;
  await admin.query(`insert into auth.users(id,email) values ('${adm}','r${nInst}'); insert into profiles values ('${adm}','R${nInst}','institution_admin',true,now());
    insert into institutions(id,name,code) values ('${inst}','Rev ${nInst}','RV-${String(10 + nInst).padStart(3, "0")}'); insert into institution_admins values ('${adm}','${inst}');`);
  return { adm, inst };
}
const finOf = async (inst) => (await q(`select available::numeric a, available_to_remit::numeric x, approved_remittance::numeric r, pending_remittance::numeric p from _financials('${inst}')`))[0];
const psOf = async (sid) => (await q(`select ps_no from remittance_submissions where id='${sid}'`))[0].ps_no;
const rev = (sid, ps) => `select reverse_remittance('${sid}', 'Money never reached the owner account', '${ps}', '${id()}')`;

// C11: 10 parallel reversals of the same approved submission (different request ids): exactly one succeeds.
{
  const { adm, inst } = await freshInst();
  await one(adm, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, '2026-12-01', null, '${id()}')`);
  const s1 = (await one(adm, `select submit_remittance(800, null, '${id()}') id`)).rows[0].id;
  await one(SA, `select review_remittance('${s1}', true, null)`);
  const ps = await psOf(s1);
  res = await race(SA, Array.from({ length: 10 }, () => rev(s1, ps)));
  okN = res.filter((r) => r.ok).length;
  check("C11: 10 parallel reversals: exactly 1 succeeds", okN === 1, `ok=${okN} ${[...new Set(res.filter((r) => !r.ok).map((r) => r.err))]}`);
  check("C11: the other 9 refused as already_reversed", res.filter((r) => !r.ok).every((r) => /already_reversed/.test(r.err)));
  const f11 = await finOf(inst);
  check("C11: one reversal row, available back to 1000, approved 0",
    (await q(`select count(*)::int n from remittance_reversals where submission_id='${s1}'`))[0].n === 1 && Number(f11.a) === 1000 && Number(f11.r) === 0, JSON.stringify(f11));
}

// C12: reversal vs a new submission at the same moment, x10: the submit cap always holds (never over-committed).
{
  let bad = 0, submitted = 0;
  for (let round = 0; round < 10; round++) {
    const { adm, inst } = await freshInst();
    await one(adm, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, '2026-12-01', null, '${id()}')`);
    const s1 = (await one(adm, `select submit_remittance(1000, null, '${id()}') id`)).rows[0].id;
    await one(SA, `select review_remittance('${s1}', true, null)`);            // available 0
    const ps = await psOf(s1);
    const [rr, ss] = await Promise.all([race(SA, [rev(s1, ps)]), race(adm, [`select submit_remittance(600, null, '${id()}')`])]);
    if (!rr[0].ok) bad++;
    if (ss[0].ok) submitted++; else if (!/insufficient_balance/.test(ss[0].err)) bad++;
    const f12 = await finOf(inst);
    if (Number(f12.x) < 0 || Number(f12.a) !== 1000) bad++;
  }
  check("C12: reverse vs submit x10: reversal always succeeds, submit only within balance, never over-committed", bad === 0, `bad=${bad}`);
  console.log(`info C12: ${submitted}/10 rounds the submission got in (the reversal took the lock first)`);
}

// C13: reversing one approval while approving another of the same institution, x10: 016's check stays exact.
{
  let bad = 0, approvedN = 0;
  for (let round = 0; round < 10; round++) {
    const { adm, inst } = await freshInst();
    await one(adm, `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), 1000, '2026-12-01', null, '${id()}')`);
    const s1 = (await one(adm, `select submit_remittance(600, null, '${id()}') id`)).rows[0].id;
    const s2 = (await one(adm, `select submit_remittance(400, null, '${id()}') id`)).rows[0].id;
    await one(SA, `select review_remittance('${s1}', true, null)`);
    await admin.query(`insert into expenses (institution_id, category, category_id, amount, expense_date, client_request_id, created_by)
      values ('${inst}', 'Raw', (select id from finance_categories where institution_id='${inst}' and kind='expense' and code='other'), 300, '2026-12-01', '${id()}', '${adm}')`);        // available 100, s2 (400) not covered
    const ps = await psOf(s1);
    const rr = await race(SA, [rev(s1, ps), `select review_remittance('${s2}', true, null)`]);
    if (!rr[0].ok) bad++;
    if (rr[1].ok) approvedN++; else if (!/insufficient_balance_at_approval/.test(rr[1].err)) bad++;
    const f13 = await finOf(inst);
    if (Number(f13.a) < 0) bad++;
  }
  check("C13: reverse vs approve-other x10: approval only when covered, balance never negative", bad === 0, `bad=${bad}`);
  console.log(`info C13: ${approvedN}/10 rounds approved (the reversal took the lock first), the rest refused at approval`);
}

// C14 (021): 10 parallel confirms of the same class charge -> each student charged exactly once, one audit row.
//      10 parallel "add from template" -> one category, one audit row.
{
  const cls = id(), exam = id();
  await admin.query(`
    insert into classes(id,institution_id,name) values ('${cls}','${IA}','Class C14');
    insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${exam}','${IA}','Exam C14','one_time',500);
    ${Array.from({ length: 30 }, (_, i) => `insert into students(institution_id,student_code,full_name,class_id) values ('${IA}','C14-${i}','C14 ${i}','${cls}');`).join("\n")}`);
  const month = (await q(`select (_this_month() + interval '1 month')::date::text m`))[0].m;
  let res = await race(A, Array.from({ length: 10 }, () => `select charge_class_fee('${cls}', null, '${exam}', date '${month}', null, true) p`));
  const created = res.filter((r) => r.ok).reduce((n, r) => n + r.rows[0].p.created, 0);
  check("C14: 10 parallel class charges: no error", res.every((r) => r.ok), JSON.stringify(res.filter((r) => !r.ok).map((r) => r.err).slice(0, 2)));
  check("C14: 30 students charged exactly once in total", created === 30
    && (await q(`select count(*)::int n from fee_assignments where fee_type_id='${exam}'`))[0].n === 30, `created=${created}`);
  check("C14: one audit row", (await q(`select count(*)::int n from audit_logs where action='class_fee_charge' and entity_id='${cls}'`))[0].n === 1);
  res = await race(A, Array.from({ length: 10 }, () => `select add_fee_types_from_template('[{"key":"form_fillup","amount":"300"}]') n`));
  check("C14: 10 parallel template adds: one category, one audit row", res.every((r) => r.ok)
    && (await q(`select count(*)::int n from fee_types where institution_id='${IA}' and template_key='form_fillup'`))[0].n === 1
    && (await q(`select count(*)::int n from audit_logs where action='fee_types_from_template'`))[0].n === 1, JSON.stringify(res.filter((r) => !r.ok).slice(0, 1)));
}

// C15 (022b): 10 parallel backfills of the same months -> created once; 10 parallel "previous balance" -> one;
//      payments and waivers racing on one obligation -> paid + waived never exceeds what was due.
{
  const sb = id(), sc = id(), sd = id(), tu = id();
  const m = (await q(`select (_this_month() - interval '3 months')::date::text a, _this_month()::text t`))[0];
  await admin.query(`
    insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${tu}','${IA}','Tuition C15','monthly',1500);
    insert into students(id,institution_id,student_code,full_name,admitted_on) values
      ('${sb}','${IA}','C15-B','C15 B','${m.a}'), ('${sc}','${IA}','C15-C','C15 C','${m.t}'), ('${sd}','${IA}','C15-D','C15 D','${m.t}');
    insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values
      ('${IA}','${sb}','${tu}',1500,'${m.t}'), ('${IA}','${sd}','${tu}',1000,'${m.t}');
    select _generate_obligations('${m.t}');`);
  let res = await race(A, Array.from({ length: 10 }, () => `select backfill_fee('${sb}', '${tu}', date '${m.a}', 4500) p`));
  check("C15: 10 parallel backfills: exactly one succeeds", res.filter((r) => r.ok).length === 1
    && res.filter((r) => !r.ok).every((r) => /already_charged/.test(r.err)), JSON.stringify(res.map((r) => r.ok || r.err)));
  check("C15: each month charged once (4 months, no duplicate)", (await q(`select count(*)::int n, count(distinct period)::int d from fee_obligations where student_id='${sb}'`))
    .every((x) => x.n === 4 && x.d === 4));
  res = await race(A, Array.from({ length: 10 }, () => `select add_opening_balance('${sc}', 700, 'Old ledger C15')`));
  check("C15: 10 parallel previous balances: one", res.filter((r) => r.ok).length === 1
    && (await q(`select count(*)::int n from fee_obligations where student_id='${sc}'`))[0].n === 1, JSON.stringify(res.map((r) => r.ok || r.err)));
  const ob = (await q(`select id from fee_obligations where student_id='${sd}'`))[0].id;
  res = await race(A, Array.from({ length: 10 }, (_, i) => i % 2 ? `select waive_obligation('${ob}', 'Race waiver reason C15')`
                                                                   : `select record_payment('${sd}', 300, 'cash', null, '${id()}', p_allow_repeat => true)`));
  const b = (await q(`select amount_paid::numeric p, amount_waived::numeric w, amount_outstanding::numeric o from v_obligation_balances where obligation_id='${ob}'`))[0];
  check("C15: payment + waiver race: paid + waived = 1000 exactly, outstanding 0", Number(b.p) + Number(b.w) === 1000 && Number(b.o) === 0
    && (await q(`select count(*)::int n from fee_waivers where obligation_id='${ob}'`))[0].n === 1, JSON.stringify(b));
}

// C16 (023): record_payment under races — one request id = one payment; many different payments never take more
//      than is owed; two payments for the same ticked month -> one.
{
  const se = id(), tu = id();
  const m = (await q(`select (_this_month() - interval '1 month')::date::text p, _this_month()::text t`))[0];
  await admin.query(`
    insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${tu}','${IA}','Tuition C16','monthly',1500);
    insert into students(id,institution_id,student_code,full_name) values ('${se}','${IA}','C16-E','C16 E');
    insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${se}','${tu}',1500,'${m.p}');
    select _generate_obligations('${m.t}');`);
  const owed = async () => (await q(`select coalesce(sum(amount_outstanding),0)::text o from v_obligation_balances where student_id='${se}'`))[0].o;
  const rq = id();
  let res = await race(A, Array.from({ length: 10 }, () => `select record_payment('${se}', 500, 'cash', null, '${rq}') p`));
  check("C16: 10 parallel calls with one request id: one payment, all get its id", res.every((r) => r.ok)
    && new Set(res.map((r) => r.rows[0].p)).size === 1 && (await q(`select count(*)::int n from payments where student_id='${se}'`))[0].n === 1,
    JSON.stringify(res.map((r) => r.ok || r.err)));
  res = await race(A, Array.from({ length: 10 }, () => `select record_payment('${se}', 1000, 'cash', null, '${id()}', p_allow_repeat => true) p`));
  check("C16: 10 parallel 1,000.00 payments on 2,500.00 owed: exactly 2 succeed, the rest overpayment",
    res.filter((r) => r.ok).length === 2 && res.filter((r) => !r.ok).every((r) => /overpayment/.test(r.err)) && (await owed()) === "500.00",
    JSON.stringify(res.map((r) => r.ok || r.err)) + await owed());
  const ob = (await q(`select obligation_id id from v_obligation_balances where student_id='${se}' and amount_outstanding > 0`))[0].id;
  res = await race(A, Array.from({ length: 10 }, () => `select record_payment('${se}', 500, 'cash', null, '${id()}', p_obligations => array['${ob}'::uuid], p_allow_repeat => true) p`));
  check("C16: 10 parallel payments for the same ticked month: one", res.filter((r) => r.ok).length === 1
    && res.filter((r) => !r.ok).every((r) => /no_dues|invalid_selection/.test(r.err)) && (await owed()) === "0.00",
    JSON.stringify(res.map((r) => r.ok || r.err)));
  check("C16: allocations never exceed what was due", (await q(`select bool_and(amount_paid <= amount_due) ok from v_obligation_balances where student_id='${se}'`))[0].ok === true);
}

// C17 (024): bulk previous balance racing payments, a single entry and itself — no deadlock, one previous balance
//      per student, one result per request id. (The class-wide waiver part was removed with the feature in 025;
//      payment vs single waiver is C15.)
{
  const cls = id(), tu = id(), kids = Array.from({ length: 8 }, () => id()).sort();
  const m = (await q(`select (_this_month() - interval '1 month')::date::text p, _this_month()::text t`))[0];
  await admin.query(`
    insert into classes(id,institution_id,name) values ('${cls}','${IA}','C17 class');
    insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${tu}','${IA}','Tuition C17','monthly',1000);
    ${kids.map((k, i) => `insert into students(id,institution_id,student_code,full_name,class_id,status) values
      ('${k}','${IA}','C17-${i}','C17 ${i}','${cls}', '${i % 3 === 2 ? "graduated" : "active"}');
    insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${k}','${tu}',1000,'${m.p}');`).join("\n")}
    select _generate_obligations('${m.t}');`);
  let res;
  // 1) bulk previous balance: 6 different requests with the same rows, plus payments and a single entry at once
  const rows = JSON.stringify(kids.slice(0, 4).map((k, i) => ({ code: `C17-${i}`, amount: "250" })));
  const bulk = () => `select add_opening_balances('${rows}'::jsonb, 'C17 old register', 1000, '${id()}') r`;
  res = await race(A, [bulk(), bulk(), bulk(), `select add_opening_balance('${kids[1]}', 99, 'C17 single')`,
    ...kids.slice(4).map((k) => `select record_payment('${k}', 100, 'cash', null, '${id()}', p_allow_repeat => true) p`), bulk(), bulk(), bulk()]);
  check("C17: bulk previous balance x6 + single + payments: no deadlock", res.every((r) => r.ok || !/deadlock/.test(r.err)), JSON.stringify(res.map((r) => r.ok || r.err)));
  const per = await q(`select s.student_code c, count(*)::int n from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id
      join fee_types ft on ft.id = fa.fee_type_id and ft.frequency = 'opening_balance' join students s on s.id = o.student_id
      where s.class_id = '${cls}' group by s.student_code`);
  check("C17: …at most one previous balance per student", per.every((x) => x.n === 1), JSON.stringify(per));
  const writers = [...res.slice(0, 4), ...res.slice(8)], pays = res.slice(4, 8);
  check("C17: …exactly one bulk request (or the single entry first) won; the others refused cleanly",
    writers.filter((r) => r.ok).length >= 1 && res.slice(0, 3).concat(res.slice(8)).filter((r) => r.ok).length <= 1
    && writers.filter((r) => !r.ok).every((r) => /rows_invalid|opening_exists/.test(r.err)), JSON.stringify(res.map((r) => r.ok || r.err)));
  // kids 4, 6, 7 are active and owe; kid 5 is graduated and was never charged (refused: no_dues)
  check("C17: …payments in the same moment went through (none blocked)", [0, 2, 3].every((i) => pays[i].ok) && /no_dues/.test(pays[1].err ?? ""),
    JSON.stringify(pays.map((r) => r.ok || r.err)));
  // 2) one bulk request id x6 → one result
  const rq2 = id(), rows2 = JSON.stringify(kids.slice(4, 6).map((k, i) => ({ code: `C17-${i + 4}`, amount: "10" })));
  res = await race(A, Array.from({ length: 6 }, () => `select add_opening_balances('${rows2}'::jsonb, 'C17 old register', 20, '${rq2}') r`));
  check("C17: one bulk request id x6 → same result, written once", res.every((r) => r.ok) && new Set(res.map((r) => JSON.stringify(r.rows[0].r))).size === 1
    && (await q(`select count(*)::int n from audit_logs where action = 'opening_balance_bulk' and details->>'request' = '${rq2}'`))[0].n === 1,
    JSON.stringify(res.map((r) => r.ok || r.err)));
}

// C18 (027): remittance submits racing institution expenses AND head-office expenses. Head-office expenses never touch
// the cap; submits + institution expenses together never exceed Available − Pending; one request id = one row.
{
  const { adm, inst } = await freshInst();
  const ft = id(), kid = id();
  await admin.query(`insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${ft}','${inst}','Tuition','one_time',1000);
    insert into students(id,institution_id,student_code,full_name) values ('${kid}','${inst}','K1','Kid');
    insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${inst}','${kid}','${ft}',1000,'2026-12-01');
    select _generate_obligations('2026-12-01');`);
  await one(adm, `select record_payment('${kid}', 1000, 'cash', null, '${id()}')`);
  const catE = (await q(`select id from finance_categories where institution_id='${inst}' and kind='expense' and code='other'`))[0].id;
  const exp = () => `select record_expense('${catE}', 100, '2026-12-02', null, '${id()}')`;
  const hq = () => `select record_expense('${catE}', 100, '2026-12-02', null, '${id()}', null, 'headquarters', '${inst}')`;
  const sub = () => `select submit_remittance(100, null, '${id()}')`;
  const calls = [...Array.from({ length: 8 }, exp), ...Array.from({ length: 8 }, sub)];
  const hqCalls = Array.from({ length: 10 }, hq);
  const [r1, r2] = await Promise.all([race(adm, calls), race(SA, hqCalls)]);
  const won = r1.filter((x) => x.ok).length;
  const fb = await finOf(inst);
  check("C18: 16 competing 100-unit claims vs 1000 free: exactly 10 win", won === 10, `won=${won} ${JSON.stringify(r1.filter(x=>!x.ok).map(x=>x.err.slice(0,30)).slice(0,3))}`);
  check("C18: …every loser is insufficient_balance", r1.filter((x) => !x.ok).every((x) => /insufficient_balance/.test(x.err)));
  check("C18: cap exactly 0, never negative", Number(fb.x) === 0 && Number(fb.a) >= 0, JSON.stringify(fb));
  check("C18: all 10 head-office expenses recorded in the same moment, none refused", r2.every((x) => x.ok), JSON.stringify(r2.filter(x=>!x.ok).slice(0,1)));
  const hqSum = (await q(`select coalesce(sum(amount),0)::numeric s from expenses where institution_id='${inst}' and paid_by='headquarters'`))[0].s;
  check("C18: head-office total 1000 did not change Available", Number(hqSum) === 1000 && Number(fb.a) + Number(fb.p) + Number(fb.r) >= 0, `${hqSum} ${JSON.stringify(fb)}`);
  const rq = id();
  const dup = await race(adm, Array.from({ length: 10 }, () => `select submit_remittance(1, null, '${rq}') id`));
  check("C18: one submit request id x10 when the cap is 0 → all refused, nothing written", dup.every((x) => !x.ok) &&
    (await q(`select count(*)::int n from remittance_submissions where client_request_id='${rq}'`))[0].n === 0);
  const rqh = id();
  const dupH = await race(SA, Array.from({ length: 10 }, () => `select record_expense('${catE}', 5, '2026-12-02', null, '${rqh}', null, 'headquarters', '${inst}') id`));
  check("C18: one head-office request id x10 → one expense, same id everywhere", dupH.every((x) => x.ok) && new Set(dupH.map((x) => x.rows[0].id)).size === 1 &&
    (await q(`select count(*)::int n from expenses where client_request_id='${rqh}'`))[0].n === 1, JSON.stringify(dupH.filter(x=>!x.ok).slice(0,1)));
}

// C19 (028): existing-students import under races — the same file with 6 different request ids imports each student
// once (the others see a changed preview and write nothing); one request id x6 = one result; an import racing a single
// admission with the same code, payments and a bulk previous balance: no deadlock, codes stay unique.
{
  const { adm, inst } = await freshInst();
  const cls = id(), tu = id(), kid = id();
  const m = (await q(`select _this_month()::text t, to_char(_this_month() - interval '2 months', 'YYYY-MM') p`))[0];
  await admin.query(`insert into classes(id,institution_id,name) values ('${cls}','${inst}','C19 class');
    insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${tu}','${inst}','Tuition C19','monthly',1000);
    insert into class_fees(institution_id,class_id,fee_type_id,amount) values ('${inst}','${cls}','${tu}',1000);
    insert into students(id,institution_id,student_code,full_name,class_id) values ('${kid}','${inst}','K-1','Kid','${cls}');
    insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${inst}','${kid}','${tu}',1000,'${m.t}');
    select _generate_obligations('${m.t}');`);
  const rows = Array.from({ length: 40 }, (_, i) => ({ name: `C19 Kid ${i}`, class: "C19 class", roll: String(i + 1), fee_start: i % 2 ? m.t.slice(0, 7) : m.p,
    ...(i % 4 === 0 ? { previous_balance: "100" } : {}), ...(i === 3 ? { code: "C19-X" } : {}) }));
  const rj = JSON.stringify(rows).replace(/'/g, "''");
  const pv = (await race(adm, [`select preview_student_import('${rj}'::jsonb) p`]))[0].rows[0].p;
  const imp = (rq = id()) => `select import_students('${rj}'::jsonb, 'C19 before Kosh', ${pv.total}, true, '${rq}') r`;
  let res = await race(adm, [imp(), imp(), imp(), `select create_student('C19-X', 'Hand Made', '${cls}', null, 99) id`,
    `select record_payment('${kid}', 100, 'cash', null, '${id()}') p`, imp(), imp(), imp()]);
  check("C19: same file x6 + a single admission + a payment: no deadlock", res.every((r) => r.ok || !/deadlock/.test(r.err)), JSON.stringify(res.map((r) => r.ok || r.err)));
  const imps = [...res.slice(0, 3), ...res.slice(5)];
  const won = imps.filter((r) => r.ok);
  const nStud = (await q(`select count(*)::int n from students where institution_id='${inst}' and full_name like 'C19 Kid %'`))[0].n;
  const handFirst = res[3].ok;
  // If the single admission took C19-X first, every import refuses that row (rows_invalid); otherwise exactly one import wins.
  check("C19: …each student imported at most once; at most one import won",
    won.length <= 1 && (won.length === 1 ? nStud === 40 : nStud === 0) && (handFirst || won.length === 1),
    `won=${won.length} n=${nStud} hand=${handFirst} ${JSON.stringify(imps.map((r) => r.ok || r.err))}`);
  check("C19: …the losers refused cleanly (preview changed / rows invalid / code taken), nothing half-written",
    imps.filter((r) => !r.ok).every((r) => /preview_changed|rows_invalid|duplicate_student_code/.test(r.err)), JSON.stringify(imps.map((r) => r.ok || r.err)));
  check("C19: …student codes unique (case ignored)", (await q(`select count(*)::int n from (select lower(student_code) c from students where institution_id='${inst}' group by 1 having count(*) > 1) d`))[0].n === 0);
  check("C19: …the payment went through", res[4].ok, res[4].err);
  const ob = (await q(`select count(*)::int n from fee_obligations o join fee_assignments fa on fa.id=o.assignment_id join fee_types ft on ft.id=fa.fee_type_id
     where o.institution_id='${inst}' and ft.frequency='opening_balance'`))[0].n;
  check("C19: …one previous balance per imported student who had one", ob === (won.length ? 10 : 0), `ob=${ob}`);
  // one request id x6 → one result, written once (fresh file so it has something to write)
  const rows2 = Array.from({ length: 20 }, (_, i) => ({ name: `C19 Late ${i}`, class: "C19 class", roll: String(200 + i), fee_start: m.t.slice(0, 7) }));
  const rj2 = JSON.stringify(rows2).replace(/'/g, "''");
  const pv2 = (await race(adm, [`select preview_student_import('${rj2}'::jsonb) p`]))[0].rows[0].p;
  const rq = id();
  res = await race(adm, Array.from({ length: 6 }, () => `select import_students('${rj2}'::jsonb, 'C19 before Kosh', ${pv2.total}, false, '${rq}') r`));
  check("C19: one request id x6 → same result, 20 students once, one summary audit row",
    res.every((r) => r.ok) && new Set(res.map((r) => JSON.stringify(r.rows[0].r))).size === 1
    && (await q(`select count(*)::int n from students where institution_id='${inst}' and full_name like 'C19 Late %'`))[0].n === 20
    && (await q(`select count(*)::int n from audit_logs where action='student_import' and details->>'request'='${rq}'`))[0].n === 1,
    JSON.stringify(res.map((r) => r.ok || r.err)));
}

// C20 (6b, 031): two Super Admins deactivate each other at the same moment → exactly one succeeds, one stays active.
{
  const X = id(), Y = id();
  await admin.query(`insert into auth.users(id,email) values ('${X}','x'),('${Y}','y');
    insert into profiles(id,full_name,role) values ('${X}','X','super_admin'),('${Y}','Y','super_admin');
    update profiles set is_active = false where role = 'super_admin' and id not in ('${X}','${Y}');`);
  let okRounds = 0;
  for (let round = 0; round < 8; round++) {
    await admin.query(`update profiles set is_active = true, status_reason = null where id in ('${X}','${Y}')`);
    const cx = new pg.Client({ connectionString: url }), cy = new pg.Client({ connectionString: url });
    await cx.connect(); await cy.connect();
    for (const [c, u] of [[cx, X], [cy, Y]]) { await c.query(`set role authenticated`); await c.query(`select set_config('request.jwt.claim.sub', $1, false)`, [u]); }
    const r = await Promise.allSettled([cx.query(`select set_admin_active('${Y}', false, 'race')`), cy.query(`select set_admin_active('${X}', false, 'race')`)]);
    await cx.end(); await cy.end();
    const won = r.filter((x) => x.status === "fulfilled").length;
    const errs = r.filter((x) => x.status === "rejected").map((x) => x.reason.message);
    const active = (await q(`select count(*)::int n from profiles where role='super_admin' and is_active`))[0].n;
    if (won === 1 && active === 1 && errs.every((e) => /last_super_admin|forbidden/.test(e))) okRounds++;
    else console.log(`C20 round ${round}: won=${won} active=${active} ${errs}`);
  }
  check("C20: two Super Admins deactivating each other at once → exactly one wins, one stays active (8 rounds)", okRounds === 8, `${okRounds}/8`);
}

// ---- Migration 035: Student ID under real concurrency ----
// C21: 30 single admissions and one 40-row import into the same institution-year, all fired at once: every ID distinct,
// the serials are exactly 1…70 after the ones already used (no gaps when nothing fails), no deadlock.
{
  const cls = (await race(A, [`select create_class('ID Race') id`]))[0].rows[0].id;
  const month = (await q(`select to_char(_this_month(), 'YYYY-MM') m`))[0].m;
  const yy = month.slice(2, 4);
  const before = Number((await q(`select coalesce(max(substring(student_no from 5)::int), 0) n from students
                                    where institution_id = '${IA}' and substring(student_no from 3 for 2) = '${yy}'`))[0].n);
  const rows = Array.from({ length: 40 }, (_, i) => ({ name: `Imported ${i}`, class: "ID Race", father_name: `Father ${i}`, fee_start: month }));
  const calls = [
    ...Array.from({ length: 30 }, (_, i) => `select create_student(null, 'Racer ${i}', '${cls}') id`),
    `select import_students('${JSON.stringify(rows)}'::jsonb, 'Race import', 0, false, '${id()}') r`,
  ];
  const res = await race(A, calls);
  check("C21: 30 admissions + a 40-row import in parallel all succeed (no deadlock)", res.every((r) => r.ok),
    JSON.stringify(res.filter((r) => !r.ok).map((r) => r.err).slice(0, 3)));
  const got = (await q(`select student_no s from students where institution_id = '${IA}' and class_id = '${cls}' order by 1`)).map((x) => x.s);
  check("C21: 70 students, 70 distinct IDs", got.length === 70 && new Set(got).size === 70, `${got.length} / ${new Set(got).size}`);
  const serials = got.map((x) => Number(x.slice(4)));
  check("C21: serials are exactly the next 70 (no gap, no reuse)", serials.every((n, i) => n === before + 1 + i), `${serials[0]}…${serials.at(-1)} after ${before}`);
  check("C21: every ID is II-YY of this institution and year", got.every((x) => x.startsWith(`01${yy}`)), got.slice(0, 3).join());
  const imported = (await q(`select student_no s from students where full_name like 'Imported %' order by substring(full_name from 10)::int`)).map((x) => x.s);
  check("C21: the import's 40 IDs follow file order", imported.every((x, i) => i === 0 || x > imported[i - 1]), imported.slice(0, 5).join());
}

// ---- Migration 037: admin login ID under real concurrency ----
// C22: 20 Institution Admins linked into one institution at the same moment (service-role path, one connection each):
// 20 distinct IDs, exactly the next 20 serials, no deadlock. Plus 5 Super Admins at once → 5 distinct S-IDs.
{
  const I = id();
  await admin.query(`insert into institutions(id,name,code) values ('${I}','ID Race Inst','IDR-042')`);
  const actor = (await q(`select id from profiles where role = 'super_admin' and is_active limit 1`))[0].id; // C20 deactivated SA
  const users = Array.from({ length: 20 }, () => id()), supers = Array.from({ length: 5 }, () => id());
  await admin.query(`insert into auth.users(id,email) select unnest($1::uuid[]), 'x'`, [[...users, ...supers]]);
  const clients = await Promise.all([...users, ...supers].map(async () => { const c = new pg.Client({ connectionString: url }); await c.connect(); return c; }));
  const res = await Promise.allSettled([
    ...users.map((u, i) => clients[i].query(`select link_institution_admin('${u}', 'Racer ${i}', '${I}', '${actor}')`)),
    ...supers.map((u, i) => clients[20 + i].query(`select link_super_admin('${u}', 'Owner ${i}', '${actor}')`)),
  ]);
  await Promise.all(clients.map((c) => c.end()));
  check("C22: 20 Institution Admins + 5 Super Admins linked at once all succeed", res.every((r) => r.status === "fulfilled"),
    JSON.stringify(res.filter((r) => r.status === "rejected").map((r) => r.reason.message).slice(0, 3)));
  const ids = (await q(`select login_id from profiles where id = any('{${users.join(",")}}'::uuid[]) order by 1`)).map((r) => r.login_id);
  check("C22: 20 distinct IDs, exactly A04201…A04220", ids.length === 20 && ids.every((x, i) => x === `A042${String(i + 1).padStart(2, "0")}`), ids.join());
  const sids = (await q(`select login_id from profiles where id = any('{${supers.join(",")}}'::uuid[])`)).map((r) => r.login_id);
  check("C22: 5 Super Admins → 5 distinct S-IDs", sids.length === 5 && new Set(sids).size === 5 && sids.every((x) => /^S[0-9]{2}$/.test(x)), sids.join());
}

// C23: 50 failed sign-ins on one ID fired at once (service-role path): every one is counted (no lost update), and the ID
// is blocked afterwards.
{
  await admin.query(`do $$ begin if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if; end $$;
    grant execute on function login_prepare(text, text), login_record(text, text, boolean), _login_key(text) to service_role;
    grant usage on schema public, auth to service_role;`);
  const clients = await Promise.all(Array.from({ length: 50 }, async () => { const c = new pg.Client({ connectionString: url }); await c.connect(); await c.query("set role service_role"); return c; }));
  const res = await Promise.allSettled(clients.map((c) => c.query(`select login_record('A04201', 'ip-hash-race-0000000001', false)`)));
  await Promise.all(clients.map((c) => c.end()));
  check("C23: 50 failed sign-ins at once all recorded without error", res.every((r) => r.status === "fulfilled"),
    JSON.stringify(res.filter((r) => r.status === "rejected").map((r) => r.reason.message).slice(0, 2)));
  const n = (await q(`select count(*)::int n from login_attempts where key_kind = 'id' and key_hash = encode(sha256(convert_to('A04201', 'UTF8')), 'hex')`))[0].n;
  check("C23: 50 rows for that ID", n === 50, n);
  const sc = new pg.Client({ connectionString: url }); await sc.connect(); await sc.query("set role service_role");
  const p = (await sc.query(`select allowed, email from login_prepare('A04201', 'ip-hash-other-00000001')`)).rows;
  await sc.end();
  check("C23: the ID is blocked afterwards", p[0]?.allowed === false, JSON.stringify(p));
}

await admin.end();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
