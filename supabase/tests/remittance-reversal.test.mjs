// Migrations 018a/018b: reverse a mistaken remittance approval (option A). Local PGlite only.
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
await db.exec(`insert into auth.users(id,email) values ('${SA}','s'); insert into profiles (id, full_name, role) values ('${SA}','Owner','super_admin');`);
for (const [i, k] of ["A", "B"].entries()) {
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
const submit = async (k, amt, ref = null) => (await as(ADM[k], "authenticated",
  `select submit_remittance(${amt}, null, '${u()}', null, 'bank', null, ${ref ? `'${ref}'` : "null"}) id`)).rows?.[0]?.id;
const approve = (id) => as(SA, "authenticated", `select review_remittance('${id}', true, null)`);
const ps = async (id) => (await db.query(`select ps_no from remittance_submissions where id='${id}'`)).rows[0].ps_no;
const reverse = (id, psNo, reason = "Money never reached the owner account", req = u(), who = SA) =>
  as(who, "authenticated", `select reverse_remittance('${id}', '${reason.replace(/'/g, "''")}', '${psNo}', '${req}') id`);
const fin = async (k) => (await db.query(`select available::numeric a, approved_remittance::numeric r from _financials('${INST[k]}')`)).rows[0];
const status = async (id) => (await db.query(`select status from remittance_submissions where id='${id}'`)).rows[0].status;
const n = (x) => Number(x);

// Setup: A has 1000, submits 600 (with a reference) and 300; 600 approved.
await income("A", 1000);
const s1 = await submit("A", 600, "TRX 123"), s2 = await submit("A", 300);
let r = await approve(s1);
check("setup: approve 600", r.ok, r.err);
const ps1 = await ps(s1);
let f = await fin("A");
check("before: available 400, approved 600", n(f.a) === 400 && n(f.r) === 600, JSON.stringify(f));

// Who may reverse
r = await reverse(s1, ps1, undefined, u(), ADM.A);
check("Institution Admin cannot reverse (forbidden)", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select reverse_remittance('${s1}', 'Money never arrived', '${ps1}', '${u()}')`);
check("anon cannot call reverse_remittance", !r.ok && /permission denied/.test(r.err), r.err);

// Input checks
r = await reverse(s1, "PS-9999");
check("wrong PS number refused (ps_mismatch)", !r.ok && /ps_mismatch/.test(r.err), r.err);
r = await reverse(s1, ps1, "too short");
check("reason under 10 characters refused (reason_required)", !r.ok && /reason_required/.test(r.err), r.err);
r = await reverse(s2, await ps(s2));
check("pending submission cannot be reversed (not_approved)", !r.ok && /not_approved/.test(r.err), r.err);
check("nothing written by refused calls", n((await db.query(`select count(*) c from remittance_reversals`)).rows[0].c) === 0);

// The reversal
const req = u();
r = await reverse(s1, ps1.toLowerCase(), "Money never reached the owner account", req);
check("Super Admin reverses with matching PS (case-insensitive) and reason", r.ok, r.err);
const revId = r.rows?.[0]?.id;
check("status is now reversed", (await status(s1)) === "reversed");
f = await fin("A");
check("after: Available back to 1000, approved 0", n(f.a) === 1000 && n(f.r) === 0, JSON.stringify(f));
check("approval row is kept", n((await db.query(`select count(*) c from remittance_approvals where submission_id='${s1}'`)).rows[0].c) === 1);
const row = (await db.query(`select status, reviewed_at is not null reviewed from remittance_submissions where id='${s1}'`)).rows[0];
check("review fields unchanged (reviewed_at kept)", row.reviewed === true);
const aud = (await db.query(`select details from audit_logs where action='reverse_remittance' and entity_id='${s1}'`)).rows;
check("audit row written with amount, PS no. and reason", aud.length === 1 && n(aud[0].details.amount) === 600 && aud[0].details.ps_no === ps1
  && /never reached/.test(aud[0].details.reason) && !!aud[0].details.approved_at, JSON.stringify(aud));

// Idempotency and finality
r = await reverse(s1, ps1, "Money never reached the owner account", req);
check("same request id again returns the same reversal, writes nothing", r.ok && r.rows[0].id === revId, JSON.stringify(r));
check("still exactly one reversal row and one audit row",
  n((await db.query(`select count(*) c from remittance_reversals`)).rows[0].c) === 1
  && n((await db.query(`select count(*) c from audit_logs where action='reverse_remittance'`)).rows[0].c) === 1);
r = await reverse(s1, ps1);
check("second reversal with a new request id refused (already_reversed)", !r.ok && /already_reversed/.test(r.err), r.err);
r = await reverse(s2, await ps(s2), "Money never reached the owner account", req);
check("reusing a request id for another submission refused (duplicate_request)", !r.ok && /duplicate_request/.test(r.err), r.err);
r = await as(SA, "authenticated", `select review_remittance('${s1}', true, null)`);
check("a reversed submission cannot be approved again (not_pending)", !r.ok && /not_pending/.test(r.err), r.err);

// Guards: nothing deleted or edited, even by a privileged session
await db.exec("set role postgres").catch(() => {});
r = await db.query(`update remittance_submissions set status='approved' where id='${s1}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("reversed -> approved by raw update blocked (final)", !r.ok && /final/.test(r.err), r.err);
r = await db.query(`update remittance_submissions set status='reversed' where id='${s2}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("pending -> reversed by raw update blocked", !r.ok && /only an approved/.test(r.err), r.err);
r = await db.query(`update remittance_reversals set reason='changed later on' where id='${revId}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("reversal row cannot be edited", !r.ok && /immutable/.test(r.err), r.err);
r = await db.query(`delete from remittance_reversals where id='${revId}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("reversal row cannot be deleted", !r.ok && /cannot be deleted/.test(r.err), r.err);
r = await db.query(`truncate remittance_reversals`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("reversal table cannot be truncated", !r.ok && /cannot be truncated/.test(r.err), r.err);
r = await as(SA, "authenticated", `insert into remittance_reversals (submission_id, institution_id, amount, reason, reversed_by, client_request_id)
  values ('${s2}', '${INST.A}', 300, 'direct insert attempt', '${SA}', '${u()}')`);
check("no direct insert even for Super Admin", !r.ok && /permission denied/.test(r.err), r.err);

// Totals exclude the reversed approval everywhere
const y = `extract(year from now() at time zone 'Asia/Dhaka')::int`;
const pt = (await as(SA, "authenticated", `select approved_remittance from institution_period_totals(make_date(${y},1,1), make_date(${y},12,31)) where institution_id='${INST.A}'`)).rows[0];
check("institution_period_totals: reversed approval not counted", n(pt.approved_remittance) === 0, JSON.stringify(pt));
const mr = (await as(SA, "authenticated", `select coalesce(sum(approved),0) s from v_monthly_remittance where institution_id='${INST.A}'`)).rows[0];
check("v_monthly_remittance: reversed approval not counted", n(mr.s) === 0, JSON.stringify(mr));
const ov = (await as(SA, "authenticated", `select * from remittance_overview('${INST.A}')`)).rows[0];
check("remittance_overview: received 0, reversed 1 / 600, all 2", n(ov.received_total) === 0 && ov.reversed_count === 1 && n(ov.reversed_total) === 600 && ov.all_count === 2, JSON.stringify(ov));
const ri = (await as(SA, "authenticated", `select * from remittance_review_info('${s1}')`)).rows[0];
check("review info shows reversal (who, why, when) and approval time", ri.reversed_by_name === "Owner" && /never reached/.test(ri.reversal_reason) && !!ri.reversed_at && !!ri.approved_at, JSON.stringify(ri));

// Reference of a reversed submission can be used again; available covers the resubmission
const s3 = await submit("A", 600, "TRX 123");
check("reference of the reversed submission can be reused", !!s3);
r = await approve(s3);
check("resubmission approved; Available follows (1000 − 600 = 400)", r.ok && n((await fin("A")).a) === 400, r.err);

// RLS: an Institution Admin sees only their own reversal; status + reason readable for their list
await income("B", 500);
const b1 = await submit("B", 500); await approve(b1);
await reverse(b1, await ps(b1), "Wrong institution chosen by mistake");
r = await as(ADM.A, "authenticated", `select submission_id, reason from remittance_reversals`);
check("Institution Admin A sees only A's reversal", r.ok && r.rows.length === 1 && r.rows[0].submission_id === s1, JSON.stringify(r));
r = await as(ADM.B, "authenticated", `select s.status, v.reason from remittance_submissions s join remittance_reversals v on v.submission_id = s.id`);
check("Institution Admin B reads own reversed status and reason", r.ok && r.rows.length === 1 && r.rows[0].status === "reversed" && /Wrong institution/.test(r.rows[0].reason), JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int c from remittance_reversals`);
check("Super Admin sees all reversals", r.rows?.[0]?.c === 2, JSON.stringify(r));

const fn = (await db.query(`select prosecdef from pg_proc where proname='reverse_remittance'`)).rows[0];
check("reverse_remittance is security definer", fn?.prosecdef === true);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
