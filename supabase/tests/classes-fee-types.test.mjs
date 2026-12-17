// Migration 019: classes, class templates, class default fees, fee categories — audited functions only, RLS, summary.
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
 insert into profiles(id,full_name,role) values ('${A}','A','institution_admin'),('${B}','B','institution_admin'),('${SA}','S','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}');`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const one = async (uid, sql) => (await as(uid, "authenticated", sql)).rows?.[0];
const audits = async (action) => (await db.query(`select * from audit_logs where action = '${action}' order by id`)).rows;

// ── classes ──
let r = await as(A, "authenticated", `select create_class('  Class   6 ', 'ষষ্ঠ শ্রেণি', null, null) id`);
check("create_class trims and collapses spaces", r.ok, r.err);
const c6 = r.rows?.[0]?.id;
let row = await one(A, `select name, name_bn, sort_order, archived_at from classes where id='${c6}'`);
check("stored: name, Bangla name, first sort order 10", row?.name === "Class 6" && row?.name_bn === "ষষ্ঠ শ্রেণি" && row?.sort_order === 10, JSON.stringify(row));
let a = await audits("class_create");
check("class_create audited with actor and institution", a.length === 1 && a[0].actor_id === A && a[0].institution_id === IA && a[0].details.name === "Class 6", JSON.stringify(a));
r = await as(A, "authenticated", `select create_class('class 6')`);
check("duplicate name (any case) rejected", !r.ok && /duplicate_class/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_class('   ')`);
check("empty name rejected", !r.ok && /name_required/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_class('${"x".repeat(61)}')`);
check("name over 60 chars rejected", !r.ok && /name_too_long/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_class('Class 7', null, 'primary')`);
check("unknown level rejected", !r.ok && /invalid_level/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_class('Class 7', null, 'ssc_voc', 1000)`);
check("sort order over 999 rejected", !r.ok && /invalid_sort_order/.test(r.err), r.err);
r = await as(B, "authenticated", `select create_class('Class 6') id`);
check("same name allowed in another institution", r.ok, r.err);
const b6 = r.rows?.[0]?.id;

r = await as(A, "authenticated", `insert into classes(institution_id,name) values ('${IA}','Direct')`);
check("direct INSERT into classes denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `update classes set name='Hacked' where id='${c6}' returning id`);
check("direct UPDATE of classes denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `delete from classes where id='${c6}'`);
check("DELETE of classes denied", !r.ok, JSON.stringify(r));

r = await as(A, "authenticated", `select update_class('${c6}', 'Class Six', 'ষষ্ঠ শ্রেণি', 'ssc_voc', 5)`);
check("update_class works", r.ok, r.err);
a = await audits("class_update");
check("update audited with before/after of changed fields only",
  a.length === 1 && JSON.stringify(a[0].details.changes) === JSON.stringify({ name: ["Class 6", "Class Six"], level: [null, "ssc_voc"], sort_order: [10, 5] }), JSON.stringify(a));
await as(A, "authenticated", `select update_class('${c6}', 'Class Six', 'ষষ্ঠ শ্রেণি', 'ssc_voc', 5)`);
check("saving without changes writes no audit row", (await audits("class_update")).length === 1);
r = await as(A, "authenticated", `select update_class('${b6}', 'Mine now', null, null, 1)`);
check("A cannot update B's class", !r.ok && /not_found/.test(r.err), r.err);
row = await one(B, `select name from classes where id='${b6}'`);
check("B's class unchanged", row?.name === "Class 6", JSON.stringify(row));

r = await as(A, "authenticated", `select set_class_archived('${c6}', true)`);
check("archive class", r.ok, r.err);
row = await one(A, `select archived_at is not null archived from classes where id='${c6}'`);
check("archived_at set", row?.archived === true, JSON.stringify(row));
await as(A, "authenticated", `select set_class_archived('${c6}', true)`);
check("archiving twice is a no-op (one audit row)", (await audits("class_archive")).length === 1);
r = await as(A, "authenticated", `select set_class_archived('${c6}', false)`);
check("restore class audited", r.ok && (await audits("class_restore")).length === 1, r.err);

// ── visibility ──
r = await as(B, "authenticated", `select count(*)::int n from classes`);
check("B sees only own classes", r.rows?.[0]?.n === 1, JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int n from classes`);
check("Super Admin reads all classes", r.rows?.[0]?.n === 2, JSON.stringify(r));
r = await as(SA, "authenticated", `select create_class('SA class')`);
check("Super Admin cannot create classes (view-only)", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(SA, "authenticated", `select update_class('${c6}', 'x', null, null, 1)`);
check("Super Admin cannot update classes", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select create_class('anon')`);
check("anon cannot call create_class", !r.ok, JSON.stringify(r));
r = await as(null, "anon", `select * from classes`);
check("anon cannot read classes", !r.ok, JSON.stringify(r));

// ── templates ──
r = await as(A, "authenticated", `select count(*)::int n from class_templates`);
check("templates readable (7 rows)", r.rows?.[0]?.n === 7, JSON.stringify(r));
r = await as(A, "authenticated", `insert into class_templates values ('x','degree','X','X','X',1)`);
check("templates are read-only", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `select add_classes_from_template(array['hsc_bmt_11','hsc_bmt_12','degree_ba']) n`);
check("add 3 classes from template", r.ok && r.rows[0].n === 3, r.err ?? JSON.stringify(r.rows));
row = await one(A, `select name, name_bn, level from classes where name='Class 11 (HSC BMT)'`);
check("template class has Bangla name and level", row?.name_bn === "একাদশ শ্রেণি (এইচএসসি বিএমটি)" && row?.level === "hsc_bmt", JSON.stringify(row));
r = await as(A, "authenticated", `select add_classes_from_template(array['hsc_bmt_11','hsc_bmt_12','degree_ba']) n`);
check("running again adds nothing (idempotent)", r.ok && r.rows[0].n === 0, r.err ?? JSON.stringify(r.rows));
check("template audit: one row with count 3", (await audits("classes_from_template")).length === 1 && (await audits("classes_from_template"))[0].details.count === 3);
const ba = (await one(A, `select id from classes where name='BA'`)).id;
await as(A, "authenticated", `select set_class_archived('${ba}', true)`);
r = await as(A, "authenticated", `select add_classes_from_template(array['degree_ba']) n`);
check("archived class with the same name is not re-added", r.ok && r.rows[0].n === 0, r.err ?? JSON.stringify(r.rows));
r = await as(A, "authenticated", `select add_classes_from_template(array['nope'])`);
check("unknown template key rejected", !r.ok && /unknown_template/.test(r.err), r.err);
r = await as(A, "authenticated", `select add_classes_from_template(array[]::text[])`);
check("empty selection rejected", !r.ok && /nothing_selected/.test(r.err), r.err);
r = await as(SA, "authenticated", `select add_classes_from_template(array['masters_ma'])`);
check("Super Admin cannot add template classes", !r.ok && /forbidden/.test(r.err), r.err);

// ── fee categories ──
r = await as(A, "authenticated", `select create_fee_type(' Monthly tuition ', 'monthly', 2500) id`);
check("create_fee_type", r.ok, r.err);
const tuition = r.rows?.[0]?.id;
check("fee_type_create audited with amount", (await audits("fee_type_create"))[0]?.details?.amount === 2500);
const exam = (await one(A, `select create_fee_type('Exam fee', 'one_time', 1000) id`)).id;
const bTuition = (await one(B, `select create_fee_type('Tuition', 'monthly', 900) id`)).id;
r = await as(A, "authenticated", `select create_fee_type('monthly TUITION', 'monthly', 1)`);
check("duplicate category name rejected", !r.ok && /duplicate_fee_type/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_fee_type('X', 'monthly', 10)`);
check("one-letter name rejected", !r.ok && /name_too_short/.test(r.err), r.err);
for (const [v, why] of [["0", "zero"], ["-5", "negative"], ["10.001", "3 decimals"], ["10000000.01", "over 1 crore"]]) {
  r = await as(A, "authenticated", `select create_fee_type('Amount ${why}', 'monthly', ${v})`);
  check(`default amount rejected: ${why}`, !r.ok && /invalid_amount/.test(r.err), r.err);
}
r = await as(A, "authenticated", `update fee_types set default_amount = 1 where id='${tuition}' returning id`);
check("direct UPDATE of fee_types denied", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `select update_fee_type('${exam}', 'Examination fee', 'monthly', 1200)`);
check("billing can change while unused", r.ok, r.err);
r = await as(A, "authenticated", `select update_fee_type('${bTuition}', 'Mine', 'monthly', 1)`);
check("A cannot update B's category", !r.ok && /not_found/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_fee_type('SA fee', 'monthly', 1)`);
check("Super Admin cannot create categories", !r.ok && /forbidden/.test(r.err), r.err);

// A student with an assignment + generated obligations (owner seed: students/assignments stay direct until PR 5.2).
const S1 = "10000000-0000-0000-0000-000000000001", S2 = "10000000-0000-0000-0000-000000000002";
const c11 = (await one(A, `select id from classes where name='Class 11 (HSC BMT)'`)).id;
await db.exec(`
 insert into students(id,institution_id,student_code,full_name,class_id) values
   ('${S1}','${IA}','S1','One','${c11}'), ('${S2}','${IA}','S2','Two','${c11}');
 update students set status='inactive' where id='${S2}';
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${S1}','${tuition}',2500,'2026-10-01');
 select _generate_obligations('2026-12-01');`);
const obBefore = (await db.query(`select string_agg(period||':'||amount_due, ',' order by period) s from fee_obligations`)).rows[0].s;
r = await as(A, "authenticated", `select update_fee_type('${tuition}', 'Monthly tuition', 'one_time', 2500)`);
check("billing cannot change once assigned", !r.ok && /frequency_in_use/.test(r.err), r.err);
r = await as(A, "authenticated", `select update_fee_type('${tuition}', 'Monthly tuition fee', 'monthly', 3000)`);
check("name and default amount can change once assigned", r.ok, r.err);
const obAfter = (await db.query(`select string_agg(period||':'||amount_due, ',' order by period) s from fee_obligations`)).rows[0].s;
check("existing obligations untouched by a new default amount", obBefore === obAfter && obBefore === "2026-10-01:2500.00,2026-11-01:2500.00,2026-12-01:2500.00", `${obBefore} / ${obAfter}`);
row = await one(A, `select amount from fee_assignments where student_id='${S1}'`);
check("existing assignment keeps its amount", row?.amount === "2500.00", JSON.stringify(row));
check("fee_type_update audit shows the amount change", JSON.stringify((await audits("fee_type_update")).at(-1)?.details?.changes?.amount) === JSON.stringify([2500, 3000]));

// ── class default fees ──
const set = (uid, cls, fees) => as(uid, "authenticated", `select set_class_fees('${cls}', '${JSON.stringify(fees)}'::jsonb)`);
r = await set(A, c11, [{ fee_type_id: tuition, amount: "2500.00" }, { fee_type_id: exam, amount: "1200" }]);
check("set two class fees", r.ok, r.err);
r = await as(A, "authenticated", `select count(*)::int n from class_fees where class_id='${c11}'`);
check("two rows stored", r.rows?.[0]?.n === 2, JSON.stringify(r));
r = await set(A, c11, [{ fee_type_id: tuition, amount: "2600" }]);
check("replace: one changed, one removed", r.ok, r.err);
row = await one(A, `select count(*)::int n, max(amount) amt from class_fees where class_id='${c11}'`);
check("now one row with the new amount", row?.n === 1 && row?.amt === "2600.00", JSON.stringify(row));
a = await audits("class_fees_set");
check("class_fees_set audited with before/after", a.length === 2 && a[1].details.before["Monthly tuition fee"] === 2500 && a[1].details.after["Monthly tuition fee"] === 2600 && !("Examination fee" in a[1].details.after), JSON.stringify(a.at(-1)?.details));
await set(A, c11, [{ fee_type_id: tuition, amount: "2600.00" }]);
check("same fees again: no audit row", (await audits("class_fees_set")).length === 2);
r = await set(A, c11, [{ fee_type_id: bTuition, amount: "100" }]);
check("another institution's category rejected", !r.ok && /invalid_fee_type/.test(r.err), r.err);
r = await set(A, c11, [{ fee_type_id: tuition, amount: "1" }, { fee_type_id: tuition, amount: "2" }]);
check("same category twice rejected", !r.ok && /duplicate_fee_type/.test(r.err), r.err);
r = await set(A, c11, [{ fee_type_id: exam, amount: "0" }]);
check("zero amount rejected", !r.ok && /invalid_amount/.test(r.err), r.err);
r = await set(B, c11, []);
check("B cannot set A's class fees", !r.ok && /not_found/.test(r.err), r.err);
r = await set(SA, c11, []);
check("Super Admin cannot set class fees", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(A, "authenticated", `insert into class_fees(institution_id,class_id,fee_type_id,amount) values ('${IA}','${c11}','${exam}',5)`);
check("direct INSERT into class_fees denied", !r.ok, JSON.stringify(r));
r = await as(B, "authenticated", `select count(*)::int n from class_fees`);
check("B cannot read A's class fees", r.rows?.[0]?.n === 0, JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int n from class_fees`);
check("Super Admin reads class fees", r.rows?.[0]?.n === 1, JSON.stringify(r));

r = await as(A, "authenticated", `select set_fee_type_active('${exam}', false)`);
check("archive category", r.ok && (await audits("fee_type_archive")).length === 1, r.err);
r = await set(A, c11, [{ fee_type_id: tuition, amount: "2600" }, { fee_type_id: exam, amount: "1000" }]);
check("archived category cannot be a class default", !r.ok && /invalid_fee_type/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_fee_type_active('${exam}', true)`);
check("restore category", r.ok && (await audits("fee_type_restore")).length === 1, r.err);

// ── summary (counts and dues in SQL) ──
r = await as(A, "authenticated", `select c.name, s.active_students, s.total_students, s.outstanding from class_summary() s join classes c on c.id = s.class_id order by c.name`);
const byName = Object.fromEntries((r.rows ?? []).map((x) => [x.name, x]));
check("summary: Class 11 has 1 active of 2 and ৳ 7,500 due",
  byName["Class 11 (HSC BMT)"]?.active_students === 1 && byName["Class 11 (HSC BMT)"]?.total_students === 2 && byName["Class 11 (HSC BMT)"]?.outstanding === "7500.00", JSON.stringify(r));
check("summary: empty class shows zeros", byName["Class Six"]?.total_students === 0 && byName["Class Six"]?.outstanding === "0.00", JSON.stringify(byName["Class Six"]));
r = await as(B, "authenticated", `select count(*)::int n from class_summary()`);
check("B's summary has only B's classes", r.rows?.[0]?.n === 1, JSON.stringify(r));
r = await as(SA, "authenticated", `select count(*)::int n from class_summary('${IA}')`);
check("Super Admin summary for one institution (A has 4 classes)", r.rows?.[0]?.n === 4, JSON.stringify(r));

r = await as(A, "authenticated", `select fee_type_id, students from fee_type_summary()`);
check("fee_type_summary: tuition has 1 student, exam none", r.rows?.length === 1 && r.rows[0].fee_type_id === tuition && r.rows[0].students === 1, JSON.stringify(r));
r = await as(B, "authenticated", `select count(*)::int n from fee_type_summary()`);
check("B's fee_type_summary sees nothing of A", r.rows?.[0]?.n === 0, JSON.stringify(r));

// ── inactive institution ──
await db.exec(`update institutions set status='inactive' where id='${IA}'`);
r = await as(A, "authenticated", `select create_class('After close')`);
check("inactive institution: admin cannot write", !r.ok && /forbidden/.test(r.err), r.err);
await db.exec(`update institutions set status='active' where id='${IA}'`);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
