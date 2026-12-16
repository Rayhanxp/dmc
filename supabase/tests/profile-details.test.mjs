// Migration 011: institution profile, immutable code, entry details (PS no, reference, method, period), archive reason.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon, service_role; grant usage on schema public to anon, authenticated, service_role;
  grant all on all tables in schema public to service_role;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(dir + f, "utf8"));
await db.exec(`grant all on all tables in schema public to service_role;`);

const A = crypto.randomUUID(), SA = crypto.randomUUID();
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${SA}','s');
 insert into profiles values ('${A}','A','institution_admin',true,now()),('${SA}','S','super_admin',true,now());`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();

// ── institution profile ──
let r = await as(SA, "authenticated", `select create_institution(p_name => 'Uttara Management College', p_code => 'umc-005',
  p_address => 'House 14, Road 08, Sector 06, Uttara, Dhaka-1230', p_name_bn => 'উত্তরা ম্যানেজমেন্ট কলেজ',
  p_eiin => '132509', p_board_college_code => '50137', p_established_year => 2005) id`);
check("create_institution with full profile", r.ok, r.err);
const UMC = r.rows?.[0]?.id;
r = await as(SA, "authenticated", `select code, address, name_bn, eiin, board_college_code, established_year, phone from institutions where id='${UMC}'`);
const row = r.rows?.[0];
check("profile stored, code upper-cased, phone left empty", row?.code === "UMC-005" && row?.eiin === "132509" && row?.board_college_code === "50137" && row?.established_year === 2005 && row?.phone === null && row?.name_bn === "উত্তরা ম্যানেজমেন্ট কলেজ", JSON.stringify(row));
r = await as(SA, "authenticated", `select details from audit_logs where entity='institution' and entity_id='${UMC}'`);
check("audit log has the profile fields", r.rows?.[0]?.details?.eiin === "132509" && r.rows?.[0]?.details?.address?.startsWith("House 14"), JSON.stringify(r.rows));
r = await as(SA, "authenticated", `select create_institution('No Address College', 'NAC-006', '  ')`);
check("address is required", !r.ok && /address_required/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_institution('Bad Code', 'DMC001', 'Dhaka')`);
check("code format enforced (XXX-000)", !r.ok && /institutions_code_format/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_institution('Bad EIIN', 'BEI-007', 'Dhaka', p_eiin => '12AB')`);
check("EIIN must be 6 digits", !r.ok && /eiin_format/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_institution('Dup EIIN', 'DUP-008', 'Dhaka', p_eiin => '132509')`);
check("EIIN unique", !r.ok && /institutions_eiin_key/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_institution('Dup Board', 'DUP-009', 'Dhaka', p_board_college_code => '50137')`);
check("board college code unique", !r.ok && /board_code_key/.test(r.err), r.err);
r = await as(SA, "authenticated", `select create_institution('Dup Code', 'UMC-005', 'Dhaka')`);
check("internal code unique", !r.ok && /institutions_code_key|duplicate/.test(r.err), r.err);
r = await as(A, "authenticated", `select create_institution('Evil', 'EVL-010', 'Dhaka')`);
check("institution admin cannot create", !r.ok && /forbidden/.test(r.err), r.err);

// ── code immutable at DB level, for everyone ──
r = await as(SA, "service_role", `update institutions set code = 'XXX-999' where id='${UMC}'`);
check("service_role cannot change code", !r.ok && /immutable/.test(r.err), r.err);
r = await db.query(`update institutions set code = 'XXX-999' where id='${UMC}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("table owner cannot change code", !r.ok && /immutable/.test(r.err), r.err);
r = await as(SA, "service_role", `update institutions set phone = '01711-000000' where id='${UMC}'`);
check("other profile fields can still be updated (server)", r.ok, r.err);
r = await as(SA, "authenticated", `update institutions set phone = '01800000000' where id='${UMC}' returning id`);
check("no direct client update (only via functions)", !r.ok || (r.rows ?? []).length === 0, JSON.stringify(r));

// status reason
r = await as(SA, "authenticated", `select set_institution_status('${UMC}', 'inactive', 'Session closed for renovation')`);
check("status change with reason", r.ok, r.err);
r = await as(SA, "authenticated", `select status::text, status_reason from institutions where id='${UMC}'`);
check("reason stored", r.rows?.[0]?.status_reason === "Session closed for renovation", JSON.stringify(r.rows));
await as(SA, "authenticated", `select set_institution_status('${UMC}', 'active')`);

// ── entries for an institution admin ──
await db.exec(`insert into institution_admins values ('${A}','${UMC}');
 insert into students(id,institution_id,student_code,full_name) values ('10000000-0000-0000-0000-000000000001','${UMC}','S1','Test Student');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('f0000000-0000-0000-0000-000000000001','${UMC}','Tuition','monthly',1000);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${UMC}','10000000-0000-0000-0000-000000000001','f0000000-0000-0000-0000-000000000001',1000,'2026-10-01');
 select _generate_obligations('2026-12-01');`);
r = await as(A, "authenticated", `select record_payment('10000000-0000-0000-0000-000000000001', 2000, 'bkash', null, '${u()}', p_reference => ' 9K3X4F7QLM ') id`);
check("payment with reference", r.ok, r.err);
const pay = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select reference, receipt_no from payments where id='${pay}'`);
check("reference trimmed, receipt uses immutable code", r.rows?.[0]?.reference === "9K3X4F7QLM" && r.rows?.[0]?.receipt_no.startsWith("UMC-"), JSON.stringify(r.rows));
r = await as(A, "authenticated", `select record_payment('10000000-0000-0000-0000-000000000001', 1, 'cash', null, '${u()}') id`);
check("payment without reference still works (old call shape)", r.ok, r.err);
r = await as(SA, "service_role", `update payments set reference = 'CHANGED' where id='${pay}'`);
check("payment reference immutable", !r.ok && /immutable/.test(r.err), r.err);

r = await as(A, "authenticated", `select record_expense((select id from finance_categories where kind='expense' and code='other' and institution_id=my_institution_id()), 450, '2026-12-01', null, '${u()}', 'bkash') id`);
check("expense with method", r.ok, r.err);
const exp = r.rows?.[0]?.id;
r = await as(SA, "service_role", `update expenses set method = 'cash' where id='${exp}'`);
check("expense method immutable", !r.ok && /immutable/.test(r.err), r.err);

// remittance
r = await as(A, "authenticated", `select submit_remittance(1000, null, '${u()}', '2026-11-01', 'bank', '2026-12-01', 'TRX-88231947') id`);
check("remittance with period/method/paid_on/reference", r.ok, r.err);
const s1 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select ps_no, period::text, method::text, paid_on::text, reference from remittance_submissions where id='${s1}'`);
check("PS-0001 assigned, details stored", r.rows?.[0]?.ps_no === "PS-0001" && r.rows?.[0]?.period === "2026-11-01" && r.rows?.[0]?.reference === "TRX-88231947", JSON.stringify(r.rows));
r = await as(A, "authenticated", `select submit_remittance(100, null, '${u()}', p_reference => 'trx-8823 1947')`);
check("duplicate reference (case/space-insensitive) rejected", !r.ok && /duplicate_reference/.test(r.err), r.err);
r = await as(A, "authenticated", `select submit_remittance(100, null, '${u()}', p_period => '2026-11-15')`);
check("period must be a month start", !r.ok && /invalid_period/.test(r.err), r.err);
r = await as(A, "authenticated", `select submit_remittance(100, null, '${u()}', p_period => '2999-01-01')`);
check("future period rejected", !r.ok && /invalid_period/.test(r.err), r.err);
r = await as(A, "authenticated", `select submit_remittance(100, null, '${u()}', p_paid_on => '2999-01-01')`);
check("future payment date rejected", !r.ok && /future_date/.test(r.err), r.err);
r = await as(A, "authenticated", `select submit_remittance(5000, null, '${u()}')`);
check("cap unchanged: above Available − Pending rejected", !r.ok && /insufficient_balance/.test(r.err), r.err);
r = await as(SA, "authenticated", `select review_remittance('${s1}', false, 'Reference mismatch')`);
check("super admin rejects PS-0001", r.ok, r.err);
r = await as(A, "authenticated", `select submit_remittance(1000, 'corrected', '${u()}', p_reference => 'TRX-88231947') id`);
check("rejected reference can be resubmitted", r.ok, r.err);
const s2 = r.rows?.[0]?.id;
r = await as(A, "authenticated", `select ps_no from remittance_submissions where id='${s2}'`);
check("next PS number is PS-0002", r.rows?.[0]?.ps_no === "PS-0002", JSON.stringify(r.rows));
r = await as(SA, "service_role", `update remittance_submissions set reference = 'X-123' where id='${s2}'`);
check("submission details immutable", !r.ok && /immutable/.test(r.err), r.err);
r = await as(SA, "authenticated", `select review_remittance('${s2}', true, null)`);
check("approval still works with the detail guard", r.ok, r.err);

// students archive reason
// 020: status changes only through set_student_status (which also stops the fees).
r = await as(A, "authenticated", `update students set status = 'inactive' where student_code = 'S1'`);
check("direct status update denied (020)", !r.ok, JSON.stringify(r));
r = await as(A, "authenticated", `select set_student_status((select id from students where student_code = 'S1'), 'inactive', 'x')`);
check("archive reason too short rejected", !r.ok && /reason_required/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_student_status((select id from students where student_code = 'S1'), 'inactive', 'Transferred to another school')`);
r = await as(A, "authenticated", `select status_changed_at, status_reason from students where student_code = 'S1'`);
check("archive with reason stamps status_changed_at", r.ok && r.rows?.[0]?.status_changed_at && r.rows[0].status_reason === "Transferred to another school", JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
