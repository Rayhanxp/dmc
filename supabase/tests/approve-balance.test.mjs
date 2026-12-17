// Migration 016: review_remittance re-checks Available − (other pending) at approve time. Local PGlite only.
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

const u = () => crypto.randomUUID();
const SA = u(), ADM = {}, INST = {};
const keys = ["A", "B", "C", "D"];
await db.exec(`insert into auth.users(id,email) values ('${SA}','s'); insert into profiles (id, full_name, role) values ('${SA}','Owner','super_admin');`);
for (const [i, k] of keys.entries()) {
  ADM[k] = u(); INST[k] = u();
  await db.exec(`insert into auth.users(id,email) values ('${ADM[k]}','${k}');
    insert into profiles (id, full_name, role) values ('${ADM[k]}','Admin ${k}','institution_admin');
    insert into institutions(id,name,code,address) values ('${INST[k]}','Inst ${k}','T${k}-00${i + 1}','Dhaka');
    insert into institution_admins values ('${ADM[k]}','${INST[k]}');`);
}
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const today = `(now() at time zone 'Asia/Dhaka')::date`;
const income = (k, amt) => as(ADM[k], "authenticated", `select record_income((select id from finance_categories where kind='income' and code='other' and institution_id=my_institution_id()), ${amt}, ${today}, null, '${u()}') id`);
const submit = async (k, amt) => (await as(ADM[k], "authenticated", `select submit_remittance(${amt}, null, '${u()}') id`)).rows?.[0]?.id;
const approve = (id) => as(SA, "authenticated", `select review_remittance('${id}', true, null)`);
const reject = (id, note = "Not covered") => as(SA, "authenticated", `select review_remittance('${id}', false, '${note}')`);
const fin = async (k) => (await db.query(`select available::text a, pending_remittance::text p, approved_remittance::text r from _financials('${INST[k]}')`)).rows[0];
const status = async (id) => (await db.query(`select status from remittance_submissions where id='${id}'`)).rows[0].status;
// A money-reducing write that skips the SQL functions (what a future buggy path, or a manual DB edit, could do).
const rawExpense = (k, amt) => db.exec(`insert into expenses (institution_id, category, category_id, amount, expense_date, client_request_id, created_by)
  values ('${INST[k]}', 'Raw', (select id from finance_categories where institution_id='${INST[k]}' and kind='expense' and code='other'), ${amt}, ${today}, '${u()}', '${ADM[k]}')`);

// A: two pending that together use the whole balance can both be approved (boundary: exactly equal is allowed).
await income("A", 1000);
const a1 = await submit("A", 600), a2 = await submit("A", 400);
let r = await approve(a1);
check("A: approve 600 of 1000 (other pending 400) succeeds", r.ok, r.err);
r = await approve(a2);
check("A: approve the remaining 400 (free exactly 400) succeeds", r.ok, r.err);
let f = await fin("A");
check("A: available 0, approved 1000, nothing pending", Number(f.a) === 0 && Number(f.r) === 1000 && Number(f.p) === 0, JSON.stringify(f));

// B: void after submit — the income that backs a pending submission cannot be voided, so approval still works.
const bInc = (await income("B", 500)).rows[0].id;
const b1 = await submit("B", 500);
r = await as(ADM.B, "authenticated", `select void_income('${bInc}', 'Entered twice')`);
check("B: voiding income that backs a pending submission is blocked (funds_committed)", !r.ok && /funds_committed/.test(r.err), r.err);
r = await approve(b1);
check("B: after the blocked void, approving the 500 succeeds", r.ok, r.err);
r = await as(ADM.B, "authenticated", `select void_income('${bInc}', 'Entered twice')`);
check("B: voiding it after approval is still blocked (money already sent)", !r.ok && /funds_committed/.test(r.err), r.err);

// C: balance dropped outside the functions after submit → approve is refused, nothing is written; reject still works.
await income("C", 1000);
const c1 = await submit("C", 800), c2 = await submit("C", 200);
await rawExpense("C", 100); // available 900, pending 1000
const auditBefore = (await db.query(`select count(*)::int n from audit_logs where entity_id='${c1}'`)).rows[0].n;
let ri = (await as(SA, "authenticated", `select free_at_approval::text f from remittance_review_info('${c1}')`)).rows?.[0]?.f;
check("C: review info shows the same free amount the approval checks (700.00)", ri === "700.00", ri);
ri = (await as(ADM.D, "authenticated", `select count(*)::int n from remittance_review_info('${c1}')`)).rows?.[0]?.n;
check("C: another institution's admin gets no review info (RLS)", ri === 0, ri);
r = await approve(c1);
check("C: approve 800 when free = 900 − 200 other pending = 700 → insufficient_balance_at_approval",
  !r.ok && /insufficient_balance_at_approval/.test(r.err), r.err);
check("C: refused approval leaves it pending", (await status(c1)) === "pending");
check("C: refused approval writes no approval row",
  (await db.query(`select count(*)::int n from remittance_approvals where submission_id='${c1}'`)).rows[0].n === 0);
check("C: refused approval writes no audit entry",
  (await db.query(`select count(*)::int n from audit_logs where entity_id='${c1}'`)).rows[0].n === auditBefore);
r = await reject(c1);
check("C: rejecting it still works (no balance check on reject)", r.ok, r.err);
r = await approve(c2);
check("C: after the reject, approve 200 (free 900) succeeds", r.ok, r.err);
f = await fin("C");
check("C: available 700.00, never negative", f.a === "700.00", JSON.stringify(f));

// D: other pending submissions are counted (the cap is Available − OTHER pending, not Available alone).
await income("D", 1000);
const d1 = await submit("D", 700), d2 = await submit("D", 300);
await rawExpense("D", 50); // available 950
r = await approve(d2);
check("D: approve 300 refused while 700 is pending (free 950 − 700 = 250)", !r.ok && /insufficient_balance_at_approval/.test(r.err), r.err);
r = await reject(d1);
check("D: reject the 700", r.ok, r.err);
r = await approve(d2);
check("D: now approve 300 (free 950) succeeds", r.ok, r.err);

// Unchanged behaviour.
r = await approve(d2);
check("approving twice: not_pending", !r.ok && /not_pending/.test(r.err), r.err);
const d3 = await submit("D", 10);
r = await as(SA, "authenticated", `select review_remittance('${d3}', false, ' ')`);
check("reject without a reason: note_required", !r.ok && /note_required/.test(r.err), r.err);
r = await as(ADM.D, "authenticated", `select review_remittance('${d3}', true, null)`);
check("Institution Admin cannot approve: forbidden", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(SA, "authenticated", `select review_remittance('${u()}', true, null)`);
check("unknown id: submission_not_found", !r.ok && /submission_not_found/.test(r.err), r.err);
r = await as(null, "anon", `select review_remittance('${d3}', true, null)`);
check("anon cannot call review_remittance", !r.ok && /permission denied/.test(r.err), r.err);
const p = (await db.query(`select prosecdef from pg_proc where proname='review_remittance'`)).rows;
check("exactly one review_remittance, security definer", p.length === 1 && p[0].prosecdef === true, JSON.stringify(p));
r = await approve(d3);
check("approve audit entry still written", r.ok && (await db.query(`select count(*)::int n from audit_logs where entity_id='${d3}' and action='approve_remittance'`)).rows[0].n === 1, r.err);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
