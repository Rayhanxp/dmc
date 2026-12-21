// Load test for the Students screens (performance budget B3/B8): synthetic 10,000 students and 100,000 payments
// in 5 institutions, then every query the Students, Settings and Collect pages run, as the Institution Admin (RLS on).
//
//   node supabase/tests/perf/students-10k.mjs                       → in-memory PGlite (default; nothing leaves the machine)
//   PERF_DATABASE_URL=postgres://postgres@localhost:5432/kosh_perf_test node supabase/tests/perf/students-10k.mjs
//                                                                    → a THROWAWAY local Postgres (name must contain "test")
//
// Never point it at Supabase: it refuses any host but localhost/127.0.0.1, and it DROPS the public and auth schemas.
// The data is synthetic and exists only in that throwaway database. Exit code 1 if a query is over budget or scans a
// growing table sequentially.
import { readFileSync, readdirSync } from "node:fs";

const BUDGET_MS = 50;          // B8: list / page queries
const AGG_BUDGET_MS = 300;     // B8: aggregates over a whole institution's history (Reports class)
const GROWING = new Set(["students", "fee_obligations", "fee_assignments", "payments", "payment_allocations", "student_class_history", "audit_logs"]);
const url = process.env.PERF_DATABASE_URL;

let exec, query, close, engine;
if (url) {
  const u = new URL(url);
  if (!["localhost", "127.0.0.1", "::1"].includes(u.hostname)) { console.error(`Refusing: host ${u.hostname} is not local.`); process.exit(2); }
  if (!/test/i.test(u.pathname)) { console.error(`Refusing: database "${u.pathname.slice(1)}" does not contain "test".`); process.exit(2); }
  const pg = (await import("pg")).default;
  const c = new pg.Client({ connectionString: url }); await c.connect();
  exec = (s) => c.query(s); query = (s, p) => c.query(s, p); close = () => c.end();
  engine = "Postgres " + (await c.query("show server_version")).rows[0].server_version + " (local)";
  await c.query(`drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
    end $$;
    grant all on schema public to public;`);
} else {
  const { PGlite } = await import("@electric-sql/pglite");
  const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
  const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  exec = (s) => db.exec(s); query = (s, p) => db.query(s, p); close = () => db.close();
  engine = "PGlite " + (await db.query("show server_version")).rows[0].server_version + " (in-memory, WASM)";
  await db.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;");
}
await exec(`create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon, service_role; grant usage on schema public to anon, authenticated, service_role;`);
const dir = new URL("../../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await exec(readFileSync(new URL("../storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await exec(readFileSync(dir + f, "utf8"));
// A fixed clock (December 2026), like the DB tests.
await exec(`create or replace function _today() returns date language sql stable as $$ select date '2026-12-15' $$`);

// ── synthetic data (deterministic) ──
// 5 institutions: one big (6,000 students) and four with 1,000 each = 10,000. 12 classes each, 90% active; student IDs from the 035 trigger.
// Per student: monthly tuition Jan–Dec 2026 + one admission fee = 13 obligations (130,000), and 10 payments
// (100,000), each paying one tuition month in full (one allocation each); 2% of payments voided.
const t0 = performance.now();
await exec(`
select setseed(0.42);
insert into auth.users(id, email) select ('00000000-0000-4000-a000-00000000000' || i)::uuid, 'admin' || i from generate_series(1, 5) i;
insert into profiles(id, full_name, role) select ('00000000-0000-4000-a000-00000000000' || i)::uuid, 'Admin ' || i, 'institution_admin' from generate_series(1, 5) i;
insert into auth.users(id, email) values ('00000000-0000-4000-a000-000000000009', 'owner');
insert into profiles(id, full_name, role) values ('00000000-0000-4000-a000-000000000009', 'Owner', 'super_admin');
insert into institutions(id, name, code) select ('00000000-0000-4000-b000-00000000000' || i)::uuid, 'Perf ' || i, 'PRF-00' || i from generate_series(1, 5) i;
insert into institution_admins select ('00000000-0000-4000-a000-00000000000' || i)::uuid, ('00000000-0000-4000-b000-00000000000' || i)::uuid from generate_series(1, 5) i;
insert into fee_types(institution_id, name, frequency, default_amount)
  select i.id, f.name, f.freq::fee_frequency, f.amt from institutions i,
  (values ('Tuition', 'monthly', 1200), ('Admission', 'one_time', 5000), ('Lab', 'monthly', 300), ('Exam', 'one_time', 800)) f(name, freq, amt);
insert into classes(institution_id, name, sort_order) select i.id, 'Class ' || n, n * 10 from institutions i, generate_series(1, 12) n;
insert into class_fees(institution_id, class_id, fee_type_id, amount)
  select c.institution_id, c.id, f.id, f.default_amount from classes c join fee_types f on f.institution_id = c.institution_id and f.name in ('Tuition', 'Admission');

create temp table seed_s as
  select gen_random_uuid() id, i.id inst, i.code, n,
         case when i.code = 'PRF-001' then 6000 else 1000 end as size
    from institutions i, generate_series(1, 6000) n
   where n <= case when i.code = 'PRF-001' then 6000 else 1000 end;
insert into students(id, institution_id, student_code, full_name, father_name, guardian_phone, student_phone, class_id, status, admitted_on)
  select s.id, s.inst, '2026-' || lpad(s.n::text, 5, '0'),
         (array['Rahim','Karim','Nusrat','Sadia','Tanvir','Imran','Farhana','Mehedi','Sumaiya','Arif','Jannat','Rakib','Tania','Hasan','Mitu'])[1 + (s.n * 7) % 15]
           || ' ' || (array['Uddin','Ahmed','Islam','Hossain','Akter','Rahman','Khan','Chowdhury','Sarkar','Begum','Mia','Talukder'])[1 + (s.n * 11) % 12]
           || ' ' || s.n,
         'Father ' || s.n, '017' || lpad(((s.n * 7919 + ascii(right(s.code, 1)) * 13) % 100000000)::text, 8, '0'),
         case when s.n % 3 = 0 then '018' || lpad(((s.n * 104729 + ascii(right(s.code, 1)) * 17) % 100000000)::text, 8, '0') end,
         (select c.id from classes c where c.institution_id = s.inst and c.sort_order = 10 * (1 + s.n % 12)),
         (case when s.n % 20 = 0 then 'inactive' when s.n % 20 = 1 then 'graduated' else 'active' end)::student_status,
         date '2026-01-01'
    from seed_s s;
insert into fee_assignments(institution_id, student_id, fee_type_id, amount, start_month, end_month, ended_reason)
  select s.inst, s.id, f.id, f.default_amount, date '2026-01-01',
         case when s.n % 20 in (0, 1) and f.frequency = 'monthly' then date '2026-12-01' end,
         case when s.n % 20 in (0, 1) and f.frequency = 'monthly' then 'status' end
    from seed_s s join fee_types f on f.institution_id = s.inst and f.name in ('Tuition', 'Admission');
insert into fee_obligations(institution_id, assignment_id, student_id, period, amount_due)
  select fa.institution_id, fa.id, fa.student_id, m::date, fa.amount
    from fee_assignments fa join fee_types f on f.id = fa.fee_type_id,
         generate_series(date '2026-01-01', case when f.frequency = 'monthly' then date '2026-12-01' else date '2026-01-01' end, interval '1 month') m;
insert into student_class_history(institution_id, student_id, kind, to_class_id, effective_month, changed_by)
  select s.institution_id, s.id, 'admission', s.class_id, date '2026-01-01', ia.user_id
    from students s join institution_admins ia on ia.institution_id = s.institution_id;

create temp table seed_p as
  select gen_random_uuid() id, o.id obligation, o.institution_id inst, o.student_id, o.amount_due, o.period,
         row_number() over (partition by o.institution_id order by o.period, o.student_id) rn
    from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id join fee_types f on f.id = fa.fee_type_id
   where f.name = 'Tuition' and o.period <= date '2026-10-01';
insert into payments(id, institution_id, student_id, receipt_no, amount, method, paid_at, status, client_request_id, created_by, voided_at, voided_by, void_reason)
  select p.id, p.inst, p.student_id, i.code || '-2026-' || lpad(p.rn::text, 6, '0'), p.amount_due,
         (array['cash','bkash','nagad','bank'])[1 + p.rn % 4]::payment_method,
         p.period + interval '4 days' + (p.rn % 600) * interval '1 minute',
         case when p.rn % 50 = 0 then 'voided' else 'confirmed' end::payment_status, gen_random_uuid(), ia.user_id,
         case when p.rn % 50 = 0 then p.period + interval '5 days' end, case when p.rn % 50 = 0 then ia.user_id end,
         case when p.rn % 50 = 0 then 'Synthetic void' end
    from seed_p p join institutions i on i.id = p.inst join institution_admins ia on ia.institution_id = p.inst;
insert into payment_allocations(institution_id, payment_id, obligation_id, amount) select inst, id, obligation, amount_due from seed_p;
-- 5.4: income & expenses, both sides. 8,000 expenses (1 in 8 paid by head office, 1 in 40 voided) and 2,000 other
-- incomes per institution over 2026, plus 60 approved remittances each. Synthetic, in this throwaway database only.
insert into expenses(institution_id, category, category_id, amount, expense_date, description, status, client_request_id, created_by,
                     voided_at, voided_by, void_reason, method, paid_by)
  select i.id, c.code, c.id, 100 + (n * 37) % 9000, date '2026-01-01' + (n % 349), 'Synthetic expense ' || n,
         case when n % 40 = 0 then 'voided' else 'confirmed' end::entry_status, gen_random_uuid(),
         case when n % 8 = 0 then '00000000-0000-4000-a000-000000000009'::uuid else ia.user_id end,
         case when n % 40 = 0 then timestamptz '2026-12-01' end, case when n % 40 = 0 then ia.user_id end,
         case when n % 40 = 0 then 'Synthetic void reason' end,
         (array['cash','bkash','nagad','bank'])[1 + n % 4]::payment_method,
         case when n % 8 = 0 then 'headquarters' else 'institution' end
    from institutions i join institution_admins ia on ia.institution_id = i.id, generate_series(1, 8000) n,
         lateral (select id, code from finance_categories f where f.institution_id = i.id and f.kind = 'expense' order by f.sort_order offset (n % 8) limit 1) c;
insert into other_incomes(institution_id, source, category_id, amount, income_date, description, client_request_id, created_by)
  select i.id, c.code, c.id, 200 + (n * 53) % 5000, date '2026-01-01' + (n % 349), 'Synthetic income ' || n, gen_random_uuid(), ia.user_id
    from institutions i join institution_admins ia on ia.institution_id = i.id, generate_series(1, 2000) n,
         lateral (select id, code from finance_categories f where f.institution_id = i.id and f.kind = 'income' order by f.sort_order offset (n % 3) limit 1) c;
insert into remittance_submissions(institution_id, ps_no, amount, status, client_request_id, submitted_by, submitted_at, reviewed_by, reviewed_at)
  select i.id, 'PS-' || i.code || '-' || lpad(n::text, 4, '0'), 1000 + n, 'approved', gen_random_uuid(), ia.user_id, timestamptz '2026-01-05' + n * interval '5 days',
         '00000000-0000-4000-a000-000000000009', timestamptz '2026-01-06' + n * interval '5 days'
    from institutions i join institution_admins ia on ia.institution_id = i.id, generate_series(1, 60) n;
-- 6f: the approval rows behind those approved remittances (the settlement's "sent this month" reads them).
insert into remittance_approvals(submission_id, institution_id, amount, approved_by, approved_at)
  select id, institution_id, amount, reviewed_by, reviewed_at from remittance_submissions where status = 'approved';
analyze;`);
const seedMs = performance.now() - t0;
const counts = (await query(`select (select count(*) from students) s, (select count(*) from fee_obligations) o,
  (select count(*) from payments) p, (select count(*) from payment_allocations) a`)).rows[0];

// ── the queries, as the Institution Admin of the big institution ──
const A = "00000000-0000-4000-a000-000000000001", INST = "00000000-0000-4000-b000-000000000001";
await exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
const pick = (await query(`select id, class_id, guardian_phone, student_no from students where institution_id = $1 and status = 'active' order by student_code limit 1 offset 2500`, [INST])).rows[0];

/** Function body with its parameters as $n → a prepared statement, so EXPLAIN shows the real plan (SQL functions
 *  with SET search_path are not inlined, so EXPLAIN of the call shows only "Function Scan"). */
async function bodyOf(fn) {
  const r = (await query(`select p.prosrc, p.proargnames, p.pronargs, pg_get_function_identity_arguments(p.oid) args
    from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn])).rows[0];
  let sql = r.prosrc;
  const names = (r.proargnames ?? []).slice(0, r.pronargs);
  names.forEach((n, i) => { sql = sql.replace(new RegExp(`\\b${n}\\b`, "g"), `$${i + 1}`); });
  const types = r.args ? r.args.split(", ").map((a) => a.split(" ").slice(1).join(" ")) : [];
  return { sql: sql.trim().replace(/;$/, ""), types };
}
/** B3: a Seq Scan on a growing table that throws away most of what it reads (an index would have helped). A scan that
 *  keeps most rows (e.g. one institution holding 60% of the table) is the right plan and is listed but not flagged. */
const seqScans = (plan, out = []) => {
  if (plan["Node Type"] === "Seq Scan" && GROWING.has(plan["Relation Name"])) {
    const kept = plan["Actual Rows"] * (plan["Actual Loops"] ?? 1), removed = (plan["Rows Removed by Filter"] ?? 0) * (plan["Actual Loops"] ?? 1);
    out.push({ rel: plan["Relation Name"], bad: removed > kept && removed > 1000 });
  }
  for (const p of plan.Plans ?? []) seqScans(p, out);
  return out;
};
const lit = (v) => (v === null ? "null" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
let n = 0;
const results = [];
async function measure(name, call, fn, args, budget = BUDGET_MS) {
  // Warm once, then the median of 5 timed calls (client round trip, incl. JSON).
  await query(call);
  const times = [];
  for (let i = 0; i < 5; i++) { const s = performance.now(); await query(call); times.push(performance.now() - s); }
  times.sort((a, b) => a - b);
  let explainSql;
  if (fn) {
    const { sql, types } = typeof fn === "string" ? await bodyOf(fn) : fn;
    const stmt = `perf_${++n}`;
    await exec(`prepare ${stmt}(${types.join(", ")}) as ${sql}`);
    explainSql = `execute ${stmt}(${args.map(lit).join(", ")})`;
  } else explainSql = call;
  const explain = async () => {
    const r = (await query(`explain (analyze, format json) ${explainSql}`)).rows[0]["QUERY PLAN"];
    return typeof r === "string" ? JSON.parse(r) : r;
  };
  const plan = await explain();
  const found = seqScans(plan[0].Plan);
  // A wasteful scan: is there an index the planner could use? Re-plan with seq scans off; if the scan is gone, the index
  // exists and the planner chose the scan on cost (small table). If it stays, an index is missing (B3 fails).
  let missing = [];
  if (found.some((x) => x.bad)) {
    await exec("set enable_seqscan = off");
    const again = seqScans((await explain())[0].Plan);
    await exec("reset enable_seqscan");
    missing = found.filter((x) => x.bad && again.some((y) => y.rel === x.rel)).map((x) => x.rel);
  }
  const scans = [...new Set(found.map((x) => x.rel + (missing.includes(x.rel) ? " (NO INDEX)" : x.bad ? " (cost choice; index ok)" : "")))];
  const exe = plan[0]["Execution Time"];
  results.push({ name, budget, median: times[2], exe, scans, ok: times[2] <= budget && missing.length === 0 });
}
/** student_list is plpgsql (EXECUTE … USING): EXPLAIN the exact SQL it builds, with the same parameters. */
async function sl(cls, sec, st, q, lim, off, dues = false) {
  const sql = (await query(`select _student_list_sql($1, $2, $3, $4, $5, $6) s`, [cls, sec, st, q, INST, dues])).rows[0].s;
  return [{ sql, types: ["uuid", "uuid", "text", "student_status", "text", "text", "int", "int"] },
    [INST, cls, sec, st, q ? `%${q}%` : null, q ? `%${q.replace(/\D/g, "")}%` : null, lim, off]];
}

await measure("Students list, page 1 (active)", `select * from student_list(null, null, 'active', null, 50, 0, '${INST}')`, ...(await sl(null, null, "active", null, 50, 0)));
await measure("Students list, page 51 (offset 2500)", `select * from student_list(null, null, 'active', null, 50, 2500, '${INST}')`, ...(await sl(null, null, "active", null, 50, 2500)));
await measure("Students list, all statuses", `select * from student_list(null, null, null, null, 50, 0, '${INST}')`, ...(await sl(null, null, null, null, 50, 0)));
await measure("Students list, one class", `select * from student_list('${pick.class_id}', null, 'active', null, 50, 0, '${INST}')`, ...(await sl(pick.class_id, null, "active", null, 50, 0)));
await measure("Search: name 'nusrat'", `select * from student_list(null, null, 'active', 'nusrat', 50, 0, '${INST}')`, ...(await sl(null, null, "active", "nusrat", 50, 0)));
await measure("Search: old number '2026-0251'", `select * from student_list(null, null, null, '2026-0251', 50, 0, '${INST}')`, ...(await sl(null, null, null, "2026-0251", 50, 0)));
{ // 035: the student ID as shown (II-YY-SSSS), and the last digits of a student's own phone.
  const id = `${pick.student_no.slice(0, 2)}-${pick.student_no.slice(2, 4)}-${pick.student_no.slice(4)}`;
  await measure(`Search: student ID '${id}'`, `select * from student_list(null, null, null, '${id}', 50, 0, '${INST}')`, ...(await sl(null, null, null, id, 50, 0)));
  const sp = (await query(`select student_phone from students where institution_id = $1 and student_phone is not null order by student_no limit 1 offset 100`, [INST])).rows[0].student_phone;
  await measure(`Search: student phone '${sp.slice(-6)}'`, `select * from student_list(null, null, null, '${sp.slice(-6)}', 50, 0, '${INST}')`, ...(await sl(null, null, null, sp.slice(-6), 50, 0)));
}
await measure(`Search: phone '${pick.guardian_phone.slice(-6)}'`, `select * from student_list(null, null, null, '${pick.guardian_phone.slice(-6)}', 50, 0, '${INST}')`, ...(await sl(null, null, null, pick.guardian_phone.slice(-6), 50, 0)));
await measure("Search: no match 'zzzz'", `select * from student_list(null, null, null, 'zzzz', 50, 0, '${INST}')`, ...(await sl(null, null, null, "zzzz", 50, 0)));
// 022b: "With dues only" (any status) and the overview (counts, sections, class cards, total due) that replaced student_filters.
// Dues-only needs every student's balance (for the page total), so it is an institution-wide aggregate (300 ms class),
// like the overview: measured ≈ 110–120 ms on 6,000 students who all owe (worst case). A cheaper variant (semi-join on
// per-obligation sums) measured slower (≈ 150 ms). A stored per-student balance is the fix if real data needs it (5.3a).
await measure("Students list, with dues only", `select * from student_list(null, null, null, null, 50, 0, '${INST}', true)`, ...(await sl(null, null, null, null, 50, 0, true)), AGG_BUDGET_MS);
await measure("Overview (counts, class cards, total due)", `select student_overview('${INST}')`, "student_overview", [INST], AGG_BUDGET_MS);
await measure("Profile (details, fees, dues, totals, what is due)", `select student_profile('${pick.id}')`, "student_profile", [pick.id]);
await measure("Profile payments, page 1 (+total, what each paid for)", `select student_payments('${pick.id}', 10, 0)`, "student_payments", [pick.id, 10, 0]);
{ // Past months preview (read-only). Seeded students are charged from admission, so this is usually the refusal
  // (already_charged) path, which runs the same plan checks; median of 5 either way.
  const fee = (await query(`select id from fee_types where institution_id = $1 and frequency = 'monthly' order by name limit 1`, [INST])).rows[0]?.id;
  const adm = (await query(`select date_trunc('month', admitted_on)::date::text m from students where id = $1`, [pick.id])).rows[0].m;
  const times = []; let outcome = "ok";
  for (let i = 0; i < 6; i++) {
    const s0 = performance.now();
    try { await query(`select preview_backfill('${pick.id}', '${fee}', '${adm}')`); } catch (e) { outcome = /already_charged/.test(e.message) ? "already charged" : e.message.slice(0, 40); }
    if (i) times.push(performance.now() - s0);
  }
  times.sort((x, y) => x - y);
  results.push({ name: `Past months: preview (${outcome})`, budget: BUDGET_MS, median: times[2], exe: times[2], scans: ["(plpgsql; median of 5)"], ok: times[2] <= BUDGET_MS });
}
await measure("Settings: class summary", `select * from class_summary('${INST}')`, "class_summary", [INST], AGG_BUDGET_MS);
// 021: charge a one-time fee to a whole class (biggest class ≈ 500 students). Preview reads only; the first confirm
// writes ≈ 475 assignments + obligations (this month) + 1 audit row; a second confirm is the idempotent path.
const exam = (await query(`select id from fee_types where institution_id = $1 and name = 'Exam'`, [INST])).rows[0].id;
const big = (await query(`select class_id, count(*) n from students where institution_id = $1 and status = 'active' group by class_id order by n desc limit 2`, [INST])).rows;
const thisMonth = (await query(`select _this_month()::text m`)).rows[0].m;
await measure(`Charge class: preview (${big[0].n} active)`, `select charge_class_fee('${big[0].class_id}', null, '${exam}', '${thisMonth}', null, false)`);
{
  const s0 = performance.now();
  const r = (await query(`select charge_class_fee('${big[1].class_id}', null, '${exam}', '${thisMonth}', null, true) p`)).rows[0].p;
  const ms = performance.now() - s0;
  const created = (typeof r === "string" ? JSON.parse(r) : r).created;
  results.push({ name: `Charge class: confirm (${created} created)`, budget: AGG_BUDGET_MS, median: ms, exe: ms, scans: ["(single write, timed once)"], ok: ms <= AGG_BUDGET_MS });
}
await measure("Charge class: confirm again (no-op)", `select charge_class_fee('${big[1].class_id}', null, '${exam}', '${thisMonth}', null, true)`);
// 5.3a collect fee: the search page (active students who owe, 20 a page), one student's options, the receipt, the
// statement, recording and voiding a payment, and the whole CSV export (pages of 100, as the route does).
await measure("Collect: search (active, owing, 20)", `select * from student_list(null, null, 'active', null, 20, 0, '${INST}', true)`, ...(await sl(null, null, "active", null, 20, 0, true)), AGG_BUDGET_MS);
await measure("Collect: search 'nusrat' (owing)", `select * from student_list(null, null, 'active', 'nusrat', 20, 0, '${INST}', true)`, ...(await sl(null, null, "active", "nusrat", 20, 0, true)), AGG_BUDGET_MS);
await measure("Collect: one student's options", `select collect_options('${pick.id}')`);
await measure("Statement (charges + payments)", `select student_statement('${pick.id}')`);
{
  const owing = (await query(`select student_id from v_student_dues where institution_id = $1 and outstanding >= 100 limit 1`, [INST])).rows[0].student_id;
  const s0 = performance.now();
  const id = (await query(`select record_payment('${owing}', 100, 'cash', null, gen_random_uuid(), null, null, true) id`)).rows[0].id;
  const ms = performance.now() - s0;
  results.push({ name: "Record payment (allocate, receipt no.)", budget: BUDGET_MS, median: ms, exe: ms, scans: ["(single write, timed once)"], ok: ms <= BUDGET_MS });
  await measure("Receipt data", `select receipt_data('${id}')`);
  const s1 = performance.now();
  await query(`select void_payment('${id}', 'perf test: wrong student')`);
  const vms = performance.now() - s1;
  results.push({ name: "Void payment", budget: BUDGET_MS, median: vms, exe: vms, scans: ["(single write, timed once)"], ok: vms <= BUDGET_MS });
}
{
  const s0 = performance.now(); let rows = 0;
  for (let off = 0; ; off += 100) {
    const r = await query(`select * from student_list(null, null, null, null, 100, ${off}, '${INST}', false)`);
    rows += r.rows.length; if (r.rows.length < 100) break;
  }
  const ms = performance.now() - s0;
  results.push({ name: `Export CSV: all ${rows} students (pages of 100)`, budget: 5000, median: ms, exe: ms, scans: ["(whole export, timed once)"], ok: ms <= 5000 });
}
// 5.3b: /dues (owing students, any status; totals in the same call via window functions) and a 500-row bulk
// previous-balance preview + confirm. (The class-wide waiver was removed in 025.)
{
  const month = (await query(`select (_this_month() - interval '2 months')::date::text m`)).rows[0].m;
  // dues_list is plpgsql (EXECUTE … USING): EXPLAIN the exact SQL _dues_sql builds, with the same parameters.
  const D = async (cls, st, mo, sort, off) => {
    const sql = (await query(`select _dues_sql($1, null, $2, $3, $4, true) s`, [cls, st, mo, sort])).rows[0].s;
    return [`select * from dues_list(${lit(cls)}, null, ${st ? `'${st}'` : "null"}, ${lit(mo)}, '${sort}', 50, ${off}, '${INST}')`,
      { sql, types: ["uuid", "uuid", "text", "student_status", "date", "int", "int"] }, [INST, cls, null, st, mo, 50, off], AGG_BUDGET_MS];
  };
  await measure("Dues: page 1 (any status, largest)", ...await D(null, null, null, "amount", 0));
  await measure("Dues: page 2 (offset 50)", ...await D(null, null, null, "amount", 50));
  await measure("Dues: oldest due first", ...await D(null, null, null, "oldest", 0));
  await measure("Dues: one class", ...await D(pick.class_id, null, null, "amount", 0));
  await measure("Dues: one month (owed that month)", ...await D(null, null, month, "amount", 0));
  await measure("Dues: graduated only", ...await D(null, "graduated", null, "amount", 0));
  await measure("Collect: search, any status (owing, 20)", `select * from student_list(null, null, null, null, 20, 0, '${INST}', true)`, ...(await sl(null, null, null, null, 20, 0, true)), AGG_BUDGET_MS);
  const e0 = performance.now();
  const ex = (await query(`select dues_export(null, null, null, null, 'amount', '${INST}') e`)).rows[0].e;
  const ems = performance.now() - e0, erows = (typeof ex === "string" ? JSON.parse(ex) : ex).rows.length;
  results.push({ name: `Dues CSV: all ${erows} owing (one call)`, budget: 5000, median: ems, exe: ems, scans: ["(whole export, timed once)"], ok: ems <= 5000 });

  const codes = (await query(`select student_no from students s where institution_id = $1
     and not exists (select 1 from fee_obligations o join fee_assignments fa on fa.id = o.assignment_id
       join fee_types f on f.id = fa.fee_type_id and f.frequency = 'opening_balance' where o.student_id = s.id)
     order by student_no limit 500`, [INST])).rows.map((r) => r.student_no);
  const rowsJson = JSON.stringify(codes.map((c, i) => ({ code: c, amount: String(500 + i), note: i % 3 ? null : "old ledger" }))).replace(/'/g, "''");
  const ocall = `select preview_opening_balances('${rowsJson}'::jsonb) p`;
  const op = (await query(ocall)).rows[0].p, oprev = typeof op === "string" ? JSON.parse(op) : op;
  await measure(`Bulk previous balance: preview (${oprev.count} rows)`, ocall);
  const o0 = performance.now();
  await query(`select add_opening_balances('${rowsJson}'::jsonb, 'perf test: carried over', ${oprev.total}, gen_random_uuid())`);
  const oms = performance.now() - o0;
  results.push({ name: `Bulk previous balance: confirm (${oprev.ok} rows)`, budget: 2000, median: oms, exe: oms, scans: ["(single write, timed once)"], ok: oms <= 2000 && oprev.errors === 0 });
}
// 5.3c: the Super Admin's read-only institution page (RLS: is_super_admin() sees every institution; each query names one).
await exec(`select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000009', false);`);
await measure("SA: institution header (institution_view)", `select institution_view('${INST}')`, "institution_view", [INST], AGG_BUDGET_MS);
await measure("SA: Classes tab (student_overview)", `select student_overview('${INST}')`, "student_overview", [INST], AGG_BUDGET_MS);
await measure("SA: Students tab, page 1", `select * from student_list(null, null, 'active', null, 50, 0, '${INST}')`, ...(await sl(null, null, "active", null, 50, 0)));
await measure("SA: Students tab, dues only", `select * from student_list(null, null, null, null, 50, 0, '${INST}', true)`, ...(await sl(null, null, null, null, 50, 0, true)), AGG_BUDGET_MS);
// Payments tab = what PostgREST runs: one page (embedded student) + the exact count, index payments(institution_id, paid_at desc).
await measure("SA: Payments tab, page 1 (25)", `select p.id, p.receipt_no, p.paid_at, p.amount, p.method, p.status, p.void_reason, s.student_code, s.full_name
  from payments p left join students s on s.id = p.student_id where p.institution_id = '${INST}' order by p.paid_at desc, p.id desc limit 25 offset 0`);
await measure("SA: Payments tab, page 200 (offset 4975)", `select p.id, p.receipt_no, p.paid_at, p.amount, p.method, p.status, p.void_reason, s.student_code, s.full_name
  from payments p left join students s on s.id = p.student_id where p.institution_id = '${INST}' order by p.paid_at desc, p.id desc limit 25 offset 4975`);
await measure("SA: Payments tab, exact count", `select count(*) from payments where institution_id = '${INST}'`);
await measure("SA: Payments tab, voided only", `select p.id from payments p where p.institution_id = '${INST}' and p.status = 'voided' order by p.paid_at desc, p.id desc limit 25`);
await measure("SA: read-only profile", `select student_profile('${pick.id}')`, "student_profile", [pick.id]);
// 5.4: Income & expenses (finance_entries / finance_summary, security definer with an explicit access check) and the
// Super Admin overview's owner's net, first as the Super Admin (still set above), then as the Institution Admin.
{
  const month = "2026-11";
  const cat = (await query(`select id from finance_categories where institution_id = $1 and kind = 'expense' and code = 'salary'`, [INST])).rows[0].id;
  const E = (type, cat_, by, lim, off) => `select * from finance_entries('${INST}', '${type}', '${month}-01', ${lit(cat_)}, ${lit(by)}, ${lim}, ${off})`;
  await measure("SA: Expenses tab, page 1 (all, 25)", E("all", null, null, 25, 0));
  await measure("SA: owner's net, all institutions", `select * from owner_net_overview()`, null, null, AGG_BUDGET_MS);
  await measure("SA: money summary (finance_summary)", `select finance_summary('${INST}', '${month}-01')`, null, null, AGG_BUDGET_MS);
  await exec(`select set_config('request.jwt.claim.sub', '${A}', false);`);
  await measure("IA: Income & expenses, page 1 (all)", E("all", null, null, 25, 0));
  await measure("IA: expenses only, head office", E("expense", null, "headquarters", 25, 0));
  await measure("IA: one category (salary)", E("expense", cat, null, 25, 0));
  await measure("IA: other income only", E("income", null, null, 25, 0));
  await measure("IA: page 20 (offset 475)", E("all", null, null, 25, 475));
  await measure("IA: cards + month summary", `select finance_summary('${INST}', '${month}-01')`, null, null, AGG_BUDGET_MS);
  {
    const s0 = performance.now(); let rows = 0;
    for (let off = 0; off < 5000; off += 100) {
      const r = await query(E("all", null, null, 100, off)); rows += r.rows.length; if (r.rows.length < 100) break;
    }
    const ms = performance.now() - s0;
    results.push({ name: `Finance CSV: one month, ${rows} rows`, budget: 5000, median: ms, exe: ms, scans: ["(whole export, timed once)"], ok: ms <= 5000 });
  }
  const s0 = performance.now();
  await query(`select record_expense((select id from finance_categories where institution_id = '${INST}' and kind = 'expense' and code = 'other'), 1, '2026-12-14', 'perf', gen_random_uuid())`);
  const ms = performance.now() - s0;
  results.push({ name: "Record expense (cap check)", budget: BUDGET_MS, median: ms, exe: ms, scans: ["(single write, timed once)"], ok: ms <= BUDGET_MS });
}
// 5.3d: existing-students import, 500 rows into the biggest institution (6,000 students): preview, confirm (one
// transaction: 500 students + monthly assignments + past months + 1 in 3 with a previous balance), then the same file
// again (every row already there: skipped, nothing written). Budget: 2 s each (the brief: 500 rows < 2 s).
{
  const cls = (await query(`select name from classes where institution_id = $1 order by sort_order`, [INST])).rows.map((r) => r.name);
  const rows = Array.from({ length: 500 }, (_, i) => ({
    name: `Import Kid ${i + 1}`, class: cls[i % cls.length], father_name: `Import Father ${i + 1}`,
    phone: `0171${String(1000000 + i).slice(-7)}`, admitted_on: "2025-01-10", fee_start: i % 4 === 0 ? "2026-09" : "2026-12",
    ...(i % 5 === 0 ? { monthly_fee: "1000" } : {}), ...(i % 3 === 0 ? { previous_balance: String(300 + i) } : {}),
  }));
  const rj = JSON.stringify(rows).replace(/'/g, "''");
  const pcall = `select preview_student_import('${rj}'::jsonb) p`;
  const pv = (await query(pcall)).rows[0].p, prev = typeof pv === "string" ? JSON.parse(pv) : pv;
  await measure(`Import: preview (${prev.count} rows, ${prev.errors} errors)`, pcall, null, null, 2000);
  const i0 = performance.now();
  const done = (await query(`select import_students('${rj}'::jsonb, 'perf test: before Kosh', ${prev.total}, true, gen_random_uuid()) r`)).rows[0].r;
  const ims = performance.now() - i0, dn = typeof done === "string" ? JSON.parse(done) : done;
  results.push({ name: `Import: confirm (${dn.created} students, ${prev.past_rows} with past months)`, budget: 2000, median: ims, exe: ims,
    scans: ["(single write, timed once)"], ok: ims <= 2000 && prev.errors === 0 && dn.created === 500 });
  await measure("Import: same file again (preview, all there)", pcall, null, null, 2000);
  const a0 = performance.now();
  const again = (await query(`select import_students('${rj}'::jsonb, 'perf test: before Kosh', 0, false, gen_random_uuid()) r`)).rows[0].r;
  const ams = performance.now() - a0, ag = typeof again === "string" ? JSON.parse(again) : again;
  results.push({ name: `Import: same file again (confirm, ${ag.created} created)`, budget: 2000, median: ams, exe: ams, scans: ["(single write, timed once)"],
    ok: ams <= 2000 && ag.created === 0 && ag.skipped === 500 });
}
// 5.5: the Institution Admin dashboard (one call: dashboard_data) and the Super Admin overview (one call: overview_data,
// whose institution table is institution_rows). Budget: 300 ms each (the 5.5 brief). The old view is timed for comparison.
{
  await exec(`select set_config('request.jwt.claim.sub', '${A}', false);`);
  await measure("IA: dashboard (dashboard_data)", `select dashboard_data()`, null, null, 300);
  await exec(`select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000009', false);`);
  await measure("SA: dashboard of one institution", `select dashboard_data('${INST}')`, null, null, 300);
  await measure("SA: overview table (institution_rows)", `select institution_rows('2026-12-01', '2026-12-31')`, null, null, 300);
  await measure("SA: overview (overview_data, one call)", `select overview_data('2026-12-01', '2026-12-31', '2026-11-01', '2026-11-30', 2026)`, null, null, 300);
  await measure("SA: old v_institution_stats (comparison)", `select * from v_institution_stats`, null, null, 5000);
}
// 6b: the four Super Admin pages (031). Every function is plpgsql, so the timings are of the call (the plan column
// shows only the function scan). Lists budget 50 ms; whole-portfolio aggregates 300 ms; CSV exports timed once.
{
  await exec(`select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000009', false);`);
  const L = (inst, q, dues, lim, off, st = null) =>
    `select * from sa_student_list(${lit(inst)}, null, ${st ? lit(st) + "::student_status" : "null"}, ${lit(q)}, ${dues}, ${lim}, ${off})`;
  await measure("6b: SA students, all institutions, page 1", L(null, null, false, 50, 0));
  await measure("6b: SA students, page 100 (offset 4950)", L(null, null, false, 50, 4950));
  await measure("6b: SA students, one institution", L(INST, null, false, 50, 0));
  await measure("6b: SA students, search by name", L(null, "Student 12", false, 50, 0));
  await measure("6b: SA students, search by phone", L(null, String(pick.guardian_phone ?? "01712345").slice(-6), false, 50, 0));
  await measure("6b: SA students, with dues only", L(null, null, true, 50, 0), null, null, AGG_BUDGET_MS);
  await measure("6b: SA students, overview (counts, dues)", `select sa_student_overview()`, null, null, AGG_BUDGET_MS);
  await measure("6b: financial summary, one month", `select financial_summary('2026-11-01', '2026-11-30')`, null, null, AGG_BUDGET_MS);
  await measure("6b: financial summary, year (12 months)", `select financial_summary('2026-01-01', '2026-12-31')`, null, null, AGG_BUDGET_MS);
  const F = (inst, type, code, by, off) => `select * from sa_finance_entries(${lit(inst)}, '${type}', '2026-11-01', null, ${lit(code)}, ${lit(by)}, 25, ${off})`;
  const T = (inst, code, by) => `select sa_finance_totals(${lit(inst)}, '2026-11-01', null, ${lit(code)}, ${lit(by)})`;
  await measure("6b: SA income & expenses, page 1", F(null, "all", null, null, 0));
  await measure("6b: SA income & expenses, page 20", F(null, "all", null, null, 475));
  await measure("6b: SA expenses, salary, head office", F(null, "expense", "salary", "headquarters", 0));
  await measure("6b: SA income & expenses, one institution", F(INST, "all", null, null, 0));
  await measure("6b: SA income & expenses, totals", T(null, null, null), null, null, AGG_BUDGET_MS);
  await measure("6b: SA expenses totals, salary", T(null, "salary", null), null, null, AGG_BUDGET_MS);
  await measure("6b: admin list", `select admin_list('all', null, 50, 0)`);
  await measure("6b: admin list, search", `select admin_list('all', 'admin 3', 50, 0)`);
  {
    const s0 = performance.now(); let rows = 0;
    for (let off = 0; off < 50000; off += 100) {
      const r = await query(L(null, null, false, 100, off)); rows += r.rows.length; if (r.rows.length < 100) break;
    }
    const ms = performance.now() - s0;
    results.push({ name: `6b: SA students CSV, ${rows} rows`, budget: 30000, median: ms, exe: ms, scans: ["(whole export, timed once)"], ok: ms <= 30000 });
  }
  {
    const s0 = performance.now(); let rows = 0;
    for (let off = 0; off < 20000; off += 100) {
      const r = await query(F(null, "all", null, null, off).replace(", 25, ", ", 100, ")); rows += r.rows.length; if (r.rows.length < 100) break;
    }
    const ms = performance.now() - s0;
    results.push({ name: `6b: SA finance CSV, one month, ${rows} rows`, budget: 10000, median: ms, exe: ms, scans: ["(whole export, timed once)"], ok: ms <= 10000 });
  }
}
// 6c: Institution Admin → Fee management (032). fee_overview() is one aggregate over the institution's current
// assignments (300 ms); class_charge_history() is one page of the audit log (50 ms). Synthetic audit rows are added
// first so the history has something to page through and the index choice is tested against a busy audit log:
// 3,000 class charges (far more than a college makes in years) among 60,000 other audit rows.
{
  await exec("reset role");
  await exec(`insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details, created_at)
    select '${A}', '${INST}', 'payment_recorded', 'payment', null, '{}'::jsonb, now() - (g || ' minutes')::interval
      from generate_series(1, 60000) g`);
  await exec(`insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details, created_at)
    select '${A}', '${INST}', 'class_fee_charge', 'class', c.id::text,
           jsonb_build_object('name', c.name, 'section', null, 'fee', 'Exam', 'month', '2026-12-01', 'amount', 1500,
                              'students', 40, 'total', 60000),
           now() - (g || ' hours')::interval
      from generate_series(1, 3000) g
      cross join lateral (select id, name from classes where institution_id = '${INST}' order by id offset (g % 5) limit 1) c`);
  await exec("analyze audit_logs");
  await exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
  await measure("6c: fee overview (KPIs, matrix, stats)", `select fee_overview()`, null, null, AGG_BUDGET_MS);
  const H = { sql: `select a.id, a.created_at, c.name, p.full_name, count(*) over () from audit_logs a
      left join classes c on c.id::text = a.entity_id and c.institution_id = a.institution_id
      left join profiles p on p.id = a.actor_id
     where a.institution_id = $1 and a.action = 'class_fee_charge' order by a.created_at desc, a.id desc limit $2 offset $3`,
    types: ["uuid", "int", "int"] };
  await measure("6c: recent charges, page 1", `select * from class_charge_history(25, 0)`, H, [INST, 25, 0]);
  await measure("6c: recent charges, page 40 (offset 975)", `select * from class_charge_history(25, 975)`, H, [INST, 25, 975]);
}
// 6d (033): the cached CMS logo path read (platform_settings, one row; budget 5 ms) and the Super Admin's institution
// info edit (update_institution_info: row lock, diff, update, one audit row; budget 50 ms). Each timed edit changes
// the address, so no call is refused as no_change; set_my_name is timed the same way for reference.
{
  await exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
  await measure("6d: CMS logo path (platform_settings)", `select logo_path from platform_settings`, null, null, 5);
  await exec(`select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000009', false);`);
  const timed = async (name, budget, sqlFor) => {
    await query(sqlFor(0));
    const times = [];
    for (let i = 1; i <= 5; i++) { const s0 = performance.now(); await query(sqlFor(i)); times.push(performance.now() - s0); }
    times.sort((a, b) => a - b);
    results.push({ name, budget, median: times[2], exe: times[2], scans: ["(write, median of 5 calls)"], ok: times[2] <= budget });
  };
  await timed("6d: update_institution_info (SA)", 50, (i) =>
    `select update_institution_info('${INST}', 'Perf Institution 1', null, 'Perf address ${i}', null, null, null, null)`);
  await timed("6d: set_my_name (SA, own)", 50, (i) => `select set_my_name('Perf Owner ${i}')`);
}
// 6f (036): owner's monthly settlement. settlement_statement / settlement_month are aggregates over an institution's whole
// history (300 ms); remittance_history is one page (50 ms); remittance_review_info now carries the tagged month's
// statement row (300 ms, it runs one statement for one month).
{
  const SAU = "00000000-0000-4000-a000-000000000009";
  await exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${SAU}', false);`);
  await measure("6f: settlement statement, one year (SA)", `select settlement_statement('${INST}', '2026-01-01', '2026-12-01')`, null, null, AGG_BUDGET_MS);
  await measure("6f: settlement, all institutions, one month", `select settlement_month('2026-12-01')`, null, null, AGG_BUDGET_MS);
  await measure("6f: remittance history, one institution, page 1", `select remittance_history('${INST}')`, null, null, BUDGET_MS);
  await measure("6f: remittance history, all, one tagged month", `select remittance_history(null, '2026-06-01', 'for')`, null, null, BUDGET_MS);
  const sub = (await query(`select id from remittance_submissions where institution_id = '${INST}' order by submitted_at desc limit 1`)).rows[0].id;
  await measure("6f: review info incl. tagged month", `select * from remittance_review_info('${sub}')`, null, null, AGG_BUDGET_MS);
  await exec(`select set_config('request.jwt.claim.sub', '${A}', false);`);
  await measure("6f: settlement statement, one year (IA, own)", `select settlement_statement('${INST}', '2026-01-01', '2026-12-01')`, null, null, AGG_BUDGET_MS);
  await measure("6f: submit form month room, 24 months (IA)", `select settlement_statement('${INST}', '2025-01-01', '2026-12-01')`, null, null, AGG_BUDGET_MS);
}
await exec("reset role");

const pad = (s, w) => String(s).padEnd(w);
console.log(`\nEngine: ${engine}`);
console.log(`Data: ${counts.s} students, ${counts.o} obligations, ${counts.p} payments, ${counts.a} allocations (5 institutions; seeded in ${(seedMs / 1000).toFixed(1)} s)`);
console.log(`As the Institution Admin of the biggest institution (6,000 students), RLS on. Median of 5 calls (client round trip);
"plan exec" = EXPLAIN ANALYZE of the function body. A scan that discards most rows is re-planned with seq scans off:
"(cost choice; index ok)" = the index exists and the planner chose the scan on cost; "(NO INDEX)" = B3 fails.\n`);
console.log(pad("Query", 40) + pad("budget", 9) + pad("median", 10) + pad("plan exec", 11) + "seq scans");
for (const r of results) console.log(pad(r.name, 40) + pad(r.budget + " ms", 9) + pad(r.median.toFixed(1) + " ms", 10) + pad(r.exe.toFixed(1) + " ms", 11)
  + (r.scans.join(", ") || "none") + (r.ok ? "" : "   ← OVER"));
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} within budget`);
await close();
process.exit(bad.length ? 1 : 0);
