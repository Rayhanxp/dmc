// Migration 032 (6c, docs/plans/phase-6-fee-management.md): fee_overview() and class_charge_history() — read only, own
// institution only, numbers equal to hand-counted values, archived classes / categories excluded where they should be,
// and a class default change never changes a current student's fee (decision 1 = A).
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

const A = crypto.randomUUID(), A2 = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${A2}','a2'),('${B}','b'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','Admin A','institution_admin'),('${A2}','Second A','institution_admin'),
   ('${B}','Admin B','institution_admin'),('${SA}','Owner','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${A2}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const val = async (uid, sql) => { const r = await as(uid, "authenticated", sql); if (!r.ok) throw new Error(r.err); return Object.values(r.rows[0])[0]; };
const ov = async (uid) => val(uid, `select fee_overview()`);
const ym = (d) => (d instanceof Date ? d.toISOString().slice(0, 7) : String(d).slice(0, 7));
const clock = (d) => db.exec(`create or replace function _today() returns date language sql stable as $$ select date '${d}' $$`);
const hash = async () => (await db.query(`select md5(
   (select coalesce(string_agg(row(id, amount, start_month, end_month, is_active)::text, ',' order by id), '') from fee_assignments)
 || (select coalesce(string_agg(row(id, amount_due)::text, ',' order by id), '') from fee_obligations)
 || (select coalesce(string_agg(row(class_id, fee_type_id, amount)::text, ',' order by class_id, fee_type_id), '') from class_fees)
 || (select count(*)::text from audit_logs)) h`)).rows[0].h;

await clock("2026-03-15");

// ───────── setup, institution A ─────────
// Categories: Tuition (monthly 1000), Lab (monthly 300), Exam (one-time 500), Admission (one-time, admission only),
// Old (monthly, archived). Classes: Class 9 (Tuition 1000 + Lab 300), Class 10 (Tuition 1200), Old class (archived).
const tuition = await val(A, `select create_fee_type('Tuition', 'monthly', 1000, 'বেতন')`);
const lab = await val(A, `select create_fee_type('Lab', 'monthly', 300)`);
const exam = await val(A, `select create_fee_type('Exam', 'one_time', 500, 'পরীক্ষা ফি')`);
await val(A, `select add_fee_types_from_template('[{"key":"admission_registration","amount":"3000"}]')`);
const old = await val(A, `select create_fee_type('Old', 'monthly', 50)`);
await val(A, `select set_fee_type_active('${old}', false)`);
const c9 = await val(A, `select create_class('Class 9', 'নবম')`);
const c10 = await val(A, `select create_class('Class 10')`);
const cOld = await val(A, `select create_class('Old class')`);
await val(A, `select set_class_fees('${c9}', '[{"fee_type_id":"${tuition}","amount":"1000"},{"fee_type_id":"${lab}","amount":"300"}]')`);
await val(A, `select set_class_fees('${c10}', '[{"fee_type_id":"${tuition}","amount":"1200"}]')`);
// Students: s1 Class 9 with the class defaults; s2 Class 9 with its own Tuition 900 and no Lab; s3 Class 9 then
// inactive; s4 Class 10 defaults; s5 in the old class, which is then archived.
const s1 = await val(A, `select create_student('S-1', 'One', '${c9}', 'A')`);
const s2 = await val(A, `select create_student('S-2', 'Two', '${c9}', 'A', null, null, null, null, null, false, '[{"fee_type_id":"${tuition}","amount":"900"}]')`);
const s3 = await val(A, `select create_student('S-3', 'Three', '${c9}', 'B')`);
await val(A, `select set_student_status('${s3}', 'inactive', 'left')`);
const s4 = await val(A, `select create_student('S-4', 'Four', '${c10}')`);
await val(A, `select create_student('S-5', 'Five', '${cOld}')`);
await val(A, `select set_class_archived('${cOld}', true)`);
// Institution B: one class, one student, one charge — never visible to A.
const bt = await val(B, `select create_fee_type('B Tuition', 'monthly', 700)`);
const bx = await val(B, `select create_fee_type('B Exam', 'one_time', 250)`);
const cb = await val(B, `select create_class('B class')`);
await val(B, `select set_class_fees('${cb}', '[{"fee_type_id":"${bt}","amount":"700"}]')`);
await val(B, `select create_student('B-1', 'Bee', '${cb}')`);
await val(B, `select charge_class_fee('${cb}', null, '${bx}', date '2026-04-01', null, true)`);

// ───────── fee_overview ─────────
let o = await ov(A);
// Hand count for March 2026, active students only: s1 Tuition 1000 + Lab 300 = 1300; s2 Tuition 900 (≠ 1000: different);
// s4 Tuition 1200; s3 inactive → out; s5 in an archived class but active → counted in the KPI total (still charged),
// its class not listed. s5 has no class default (archived class has none) → "different".
check("month = this month (Asia/Dhaka clock)", o.month === "2026-03-01", o.month);
check("KPI: active monthly categories = 2 (Tuition, Lab; archived Old excluded)", o.kpi.monthly_categories === 2, JSON.stringify(o.kpi));
check("KPI: active one-time categories = 2 (Exam, Admission)", o.kpi.one_time_categories === 2, JSON.stringify(o.kpi));
check("KPI: this month's monthly total = 3400.00 (1300 + 900 + 1200; s5 has no monthly fee)", o.kpi.monthly_total === "3400.00", o.kpi.monthly_total);
check("KPI: students with a different amount = 1 (s2)", o.kpi.different === 1, JSON.stringify(o.kpi));
const cls = Object.fromEntries(o.classes.map((c) => [c.class_id, c]));
check("classes: only the 2 not-archived classes", o.classes.length === 2 && cls[c9] && cls[c10] && !cls[cOld], JSON.stringify(o.classes));
check("Class 9: 2 active, 1 different, 2200.00 a month", cls[c9]?.active_students === 2 && cls[c9]?.different === 1 && cls[c9]?.monthly_total === "2200.00", JSON.stringify(cls[c9]));
check("sections: active students' sections only (A; s3 in B is inactive)", JSON.stringify(o.sections) === '["A"]', JSON.stringify(o.sections));
check("Class 10: 1 active, 0 different, 1200.00", cls[c10]?.active_students === 1 && cls[c10]?.different === 0 && cls[c10]?.monthly_total === "1200.00", JSON.stringify(cls[c10]));
let ft = Object.fromEntries(o.fee_types.map((f) => [f.fee_type_id, f]));
check("fee types: all 5 of A listed (archived included for the table), no Previous balance", o.fee_types.length === 5 && ft[old], JSON.stringify(o.fee_types));
check("Tuition: 4 ever (s1–s4), 3 active now (s3 inactive)", ft[tuition]?.students === 4 && ft[tuition]?.active_students === 3, JSON.stringify(ft[tuition]));
check("Lab: 2 ever (s1, s3), 1 active now", ft[lab]?.students === 2 && ft[lab]?.active_students === 1, JSON.stringify(ft[lab]));
check("Exam: nobody yet", ft[exam]?.students === 0 && ft[exam]?.active_students === 0, JSON.stringify(ft[exam]));
check("same 'ever' count as fee_type_summary (decides if billing may change)",
  (await as(A, "authenticated", `select * from fee_type_summary()`)).rows.every((x) => ft[x.fee_type_id]?.students === x.students));

// Decision 1 = A: changing the class default does NOT change current students' fees; the page shows them as different.
const ledger = async () => (await db.query(`select md5(
   (select coalesce(string_agg(row(id, amount, start_month, end_month, is_active)::text, ',' order by id), '') from fee_assignments)
 || (select coalesce(string_agg(row(id, amount_due)::text, ',' order by id), '') from fee_obligations)) h`)).rows[0].h;
const h0 = await ledger();
await val(A, `select set_class_fees('${c9}', '[{"fee_type_id":"${tuition}","amount":"1100"},{"fee_type_id":"${lab}","amount":"300"}]')`);
const amt = (await db.query(`select amount::text a from fee_assignments where student_id = '${s1}' and fee_type_id = '${tuition}'`)).rows;
check("class default 1000 → 1100: s1's own Tuition stays 1000", amt.length === 1 && amt[0].a === "1000.00", JSON.stringify(amt));
o = await ov(A);
check("…now s1 and s2 differ from the default: Class 9 different = 2, KPI = 2; total unchanged 3400.00",
  o.classes.find((c) => c.class_id === c9)?.different === 2 && o.kpi.different === 2 && o.kpi.monthly_total === "3400.00", JSON.stringify(o.kpi));
check("…no student assignment and no due changed", h0 === (await ledger()));

// A one-time charge to Class 9 for April (s1, s2) shows as active for Exam (still to come).
await val(A, `select charge_class_fee('${c9}', null, '${exam}', date '2026-04-01', null, true)`);
o = await ov(A); ft = Object.fromEntries(o.fee_types.map((f) => [f.fee_type_id, f]));
check("Exam charged to Class 9 for April: 2 students, 2 active (upcoming)", ft[exam]?.students === 2 && ft[exam]?.active_students === 2, JSON.stringify(ft[exam]));
check("…a one-time charge does not count as a different monthly amount", o.kpi.different === 2 && o.kpi.monthly_total === "3400.00", JSON.stringify(o.kpi));
// Next month the one-time fee of a past month is no longer "upcoming".
await clock("2026-05-10");
o = await ov(A); ft = Object.fromEntries(o.fee_types.map((f) => [f.fee_type_id, f]));
check("in May: April's exam is no longer active-upcoming; still 2 ever", ft[exam]?.active_students === 0 && ft[exam]?.students === 2, JSON.stringify(ft[exam]));
await clock("2026-03-15");

// ───────── class_charge_history ─────────
await val(A2, `select charge_class_fee('${c10}', null, '${exam}', date '2026-05-01', 700, true)`);
let r = await as(A, "authenticated", `select * from class_charge_history(25, 0)`);
let h = r.rows ?? [];
check("history: A's two charges, newest first, B's not included", r.ok && h.length === 2 && h[0].class_id === c10 && h[1].class_id === c9, JSON.stringify(r.err ?? h));
check("newest: Class 10, Exam, May, 700.00 × 1 = 700.00, by the second admin (name visible)",
  h[0]?.class_name === "Class 10" && h[0]?.fee_name === "Exam" && ym(h[0]?.month) === "2026-05",
  JSON.stringify(h[0]));
check("…amounts as charged", h[0] && Number(h[0].amount) === 700 && h[0].students === 1 && Number(h[0].total) === 700 && h[0].actor_name === "Second A", JSON.stringify(h[0]));
check("older: Class 9 (Bengali name too), 500.00 × 2 = 1000.00 by Admin A", h[1]?.class_name === "Class 9" && h[1]?.class_name_bn === "নবম"
  && Number(h[1]?.amount) === 500 && h[1]?.students === 2 && Number(h[1]?.total) === 1000 && h[1]?.actor_name === "Admin A", JSON.stringify(h[1]));
check("total_count = 2 on every row", h.every((x) => Number(x.total_count) === 2));
r = await as(A, "authenticated", `select * from class_charge_history(1, 1)`);
check("pagination: limit 1 offset 1 → the older one, total still 2", r.ok && r.rows.length === 1 && r.rows[0].class_id === c9 && Number(r.rows[0].total_count) === 2, JSON.stringify(r));
r = await as(A, "authenticated", `select * from class_charge_history(1000, -5)`);
check("limit capped at 100, negative offset treated as 0", r.ok && r.rows.length === 2, JSON.stringify(r.err));
// A renamed class shows today's name; the category keeps the name it had when charged.
await val(A, `select update_class('${c9}', 'Class Nine', 'নবম শ্রেণি', null, 0)`);
await val(A, `select update_fee_type('${exam}', 'Exam fee', 'one_time', 500)`);
h = (await as(A, "authenticated", `select * from class_charge_history(25, 0)`)).rows;
check("renamed class → today's name; category name as charged", h[1]?.class_name === "Class Nine" && h[1]?.class_name_bn === "নবম শ্রেণি" && h[1]?.fee_name === "Exam", JSON.stringify(h[1]));

// ───────── isolation and access ─────────
o = await ov(B);
check("B sees only B: 1 class, 2 categories, 700.00 a month", o.classes.length === 1 && o.classes[0].class_id === cb && o.fee_types.length === 2
  && o.kpi.monthly_total === "700.00", JSON.stringify(o));
h = (await as(B, "authenticated", `select * from class_charge_history(25, 0)`)).rows;
check("B's history: only B's one charge", h.length === 1 && h[0].class_id === cb && h[0].fee_name === "B Exam", JSON.stringify(h));
check("…no class or fee of A in B's overview", !JSON.stringify(o).includes(c9) && !JSON.stringify(o).includes(tuition));
r = await as(SA, "authenticated", `select fee_overview()`);
check("Super Admin: fee_overview forbidden (own institution only)", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(SA, "authenticated", `select * from class_charge_history()`);
check("Super Admin: class_charge_history forbidden", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select fee_overview()`);
check("anon: fee_overview not callable", !r.ok, r.err);
r = await as(null, "anon", `select * from class_charge_history()`);
check("anon: class_charge_history not callable", !r.ok, r.err);

// ───────── read only ─────────
const h1 = await hash();
await ov(A); await as(A, "authenticated", `select * from class_charge_history(25, 0)`); await ov(B);
check("calling both functions changes nothing (assignments, dues, class fees, audit log)", h1 === (await hash()));
const vol = (await db.query(`select proname, provolatile, prosecdef from pg_proc where proname in ('fee_overview','class_charge_history') order by 1`)).rows;
check("both are stable; fee_overview is security invoker (RLS), class_charge_history definer with explicit scope",
  vol.length === 2 && vol.every((x) => x.provolatile === "s") && vol.find((x) => x.proname === "fee_overview").prosecdef === false
  && vol.find((x) => x.proname === "class_charge_history").prosecdef === true, JSON.stringify(vol));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
