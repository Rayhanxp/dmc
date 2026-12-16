// 5.4 (migration 027): expenses from both sides, categories, Available / owner's net, shared visibility.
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

const A = crypto.randomUUID(), A2 = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
const S1 = "10000000-0000-0000-0000-000000000001";
const FT = "f0000000-0000-0000-0000-00000000000a";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${A2}','a2'),('${B}','b'),('${SA}','s');
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${A2}','Rina Akter','institution_admin'),
   ('${B}','B Admin','institution_admin'),('${SA}','Owner','super_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'),('${IB}','Inst B','BBB-002');
 insert into institution_admins values ('${A}','${IA}'),('${A2}','${IA}'),('${B}','${IB}');
 insert into students(id,institution_id,student_code,full_name) values ('${S1}','${IA}','S1','Rahim');
 insert into fee_types(id,institution_id,name,frequency,default_amount) values ('${FT}','${IA}','Tuition','monthly',100000);
 insert into fee_assignments(institution_id,student_id,fee_type_id,amount,start_month) values ('${IA}','${S1}','${FT}',100000,'2026-12-01');
 select _generate_obligations('2026-12-01');`);

async function as(uid, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows) : r.err);
const one = async (uid, sql) => { const r = await as(uid, sql); if (!r.ok) throw new Error(sql + " → " + r.err); return r.rows[0]; };
const cat = async (inst, kind, code) => (await db.query(`select id from finance_categories where institution_id='${inst}' and kind='${kind}' and code='${code}'`)).rows[0].id;
const today = (await db.query(`select (now() at time zone 'Asia/Dhaka')::date::text d`)).rows[0].d;
const month = today.slice(0, 7) + "-01";
const summary = async (uid, inst = IA) => (await one(uid, `select finance_summary('${inst}', '${month}') s`)).s;

// ═════════ categories: the fixed starting list, per institution ═════════
let r = await as(A, `select kind, string_agg(code, ',' order by sort_order) c from finance_categories group by kind order by kind`);
check("A sees the fixed expense list", r.rows?.find((x) => x.kind === "expense")?.c === "salary,rent,utilities,supplies,maintenance,transport,events,other", JSON.stringify(r.rows));
check("A sees the fixed income list", r.rows?.find((x) => x.kind === "income")?.c === "donation,rent_income,other", JSON.stringify(r.rows));
r = await as(A, `select count(*)::int n from finance_categories where institution_id <> '${IA}'`);
check("A sees no other institution's categories", r.rows?.[0]?.n === 0, errOf(r));
r = await as(SA, `select count(distinct institution_id)::int n from finance_categories`);
check("SA sees every institution's categories", r.rows?.[0]?.n === 2, errOf(r));
r = await as(SA, `select create_institution('Inst C', 'CCC-003', 'Dhaka') id`);
const IC = r.rows?.[0]?.id;
r = await as(SA, `select count(*)::int n from finance_categories where institution_id = '${IC}'`);
check("a new institution gets the starting list (11)", r.rows?.[0]?.n === 11, errOf(r));

const SAL = await cat(IA, "expense", "salary"), RENT = await cat(IA, "expense", "rent"), OTH = await cat(IA, "expense", "other");
const DON = await cat(IA, "income", "donation"), RENTB = await cat(IB, "expense", "rent");

// ═════════ section-3 example ═════════
r = await as(A, `select record_payment('${S1}', 100000, 'cash', null, '${u()}') id`);
check("collections 100,000", r.ok, errOf(r));
r = await as(A, `select record_expense('${SAL}', 10000, '${today}', 'December salary', '${u()}') id`);
check("institution pays salary 10,000", r.ok, errOf(r));
const salId = r.rows?.[0]?.id;
const remReq = u();
r = await as(A, `select submit_remittance(90000, 'December', '${remReq}', null, 'bank', '${today}', 'TRX-1') id`);
check("institution submits 90,000", r.ok, errOf(r));
const rem = r.rows?.[0]?.id;
r = await as(A, `select submit_remittance(90000, 'December', '${remReq}', null, 'bank', '${today}', 'TRX-1') id`);
check("same request id → same submission (idempotent)", r.rows?.[0]?.id === rem, errOf(r));
r = await as(SA, `select review_remittance('${rem}', true, 'Received')`);
check("SA approves 90,000", r.ok, errOf(r));
const hqReq = u();
r = await as(SA, `select record_expense('${RENT}', 30000, '${today}', 'Rent paid by head office', '${hqReq}', 'bank', 'headquarters', '${IA}') id`);
check("head office pays rent 30,000", r.ok, errOf(r));
const hqId = r.rows?.[0]?.id;
r = await as(SA, `select record_expense('${RENT}', 30000, '${today}', 'Rent paid by head office', '${hqReq}', 'bank', 'headquarters', '${IA}') id`);
check("same request id → same head-office expense", r.rows?.[0]?.id === hqId, errOf(r));

let sA = await summary(A), sS = await summary(SA);
check("Available 0 (head-office rent does not reduce it)", sA.available === 0 && sA.cap === 0, JSON.stringify(sA));
check("owner's net 60,000 = 90,000 − 30,000", sA.owner_net === 60000 && sA.approved === 90000 && sA.hq_total === 30000, JSON.stringify(sA));
check("institution's total expenses this month 40,000 (10,000 own + 30,000 head office)",
  sA.month_total === 40000 && sA.month_institution === 10000 && sA.month_hq === 30000 && sA.month_institution_count === 1 && sA.month_hq_count === 1, JSON.stringify(sA));
check("identical summary for the Institution Admin and the Super Admin", JSON.stringify(sA) === JSON.stringify(sS), JSON.stringify(sS));
r = await as(SA, `select available::text a, hq_expenses::text h, owner_net::text n, expenses::text e from v_institution_financials where institution_id='${IA}'`);
check("v_institution_financials agrees (available 0, hq 30,000, net 60,000, own expenses 10,000)",
  r.rows?.[0]?.a === "0.00" && r.rows?.[0]?.h === "30000.00" && r.rows?.[0]?.n === "60000.00" && r.rows?.[0]?.e === "10000.00", errOf(r));
r = await as(SA, `select institution_id is null t, received::text r, hq_expenses::text h, net::text n from owner_net_overview()`);
const tot = r.rows?.find((x) => x.t), rowA = r.rows?.length;
check("owner_net_overview: total row 90,000 / 30,000 / 60,000, one row per institution + total", tot?.r === "90000.00" && tot?.h === "30000.00" && tot?.n === "60000.00" && rowA === 4, errOf(r));
r = await as(SA, `select expenses::text e, hq_expenses::text h, net::text n from report_monthly('${month}', '${month}', '${IA}') where month is null`);
check("report_monthly: own 10,000 + head office 30,000, net = 100,000 − 40,000", r.rows?.[0]?.e === "10000.00" && r.rows?.[0]?.h === "30000.00" && r.rows?.[0]?.n === "60000.00", errOf(r));
r = await as(SA, `select expenses::text e, hq_expenses::text h from institution_period_totals('${month}', '${today}') where institution_id='${IA}'`);
check("institution_period_totals splits the two", r.rows?.[0]?.e === "10000.00" && r.rows?.[0]?.h === "30000.00", errOf(r));
r = await as(SA, `select count(*)::int n, max(expenses)::text e, max(hq_expenses)::text h from institution_period_totals('${month}', '${today}', '${IA}')`);
check("institution_period_totals(p_inst): one institution only, same figures", r.rows?.[0]?.n === 1 && r.rows?.[0]?.e === "10000.00" && r.rows?.[0]?.h === "30000.00", errOf(r));
r = await as(SA, `select (institution_view('${IA}')->'finance') f`);
check("institution_view carries received / hq / owner's net", r.rows?.[0]?.f?.owner_net === 60000 && r.rows?.[0]?.f?.hq_expenses === 30000, errOf(r));
r = await as(A, `select audit_logs.details from audit_logs where action = 'record_expense' and entity_id = '${hqId}'`);
check("audit row for the head-office expense says paid_by headquarters", r.rows?.[0]?.details?.paid_by === "headquarters", errOf(r));

// The remittance cap is unchanged by head-office expenses; institution spending is still capped.
r = await as(A, `select record_expense('${OTH}', 1, '${today}', null, '${u()}')`);
check("institution expense above Available − Pending refused", !r.ok && /insufficient_balance/.test(r.err), errOf(r));
r = await as(A, `select submit_remittance(1, null, '${u()}')`);
check("remittance above the cap refused", !r.ok && /insufficient_balance/.test(r.err), errOf(r));

// Reversal and void update the numbers.
const ps = (await db.query(`select ps_no from remittance_submissions where id='${rem}'`)).rows[0].ps_no;
r = await as(SA, `select reverse_remittance('${rem}', 'Money never reached the bank', '${ps}', '${u()}')`);
check("SA reverses the 90,000", r.ok, errOf(r));
sA = await summary(A);
check("after reversal: Available 90,000, owner's net −30,000", sA.available === 90000 && sA.owner_net === -30000, JSON.stringify(sA));
r = await as(SA, `select void_expense('${hqId}', 'Rent was paid twice')`);
check("SA voids the head-office rent", r.ok, errOf(r));
sA = await summary(A); sS = await summary(SA);
check("after void: owner's net 0, Available still 90,000, month total 10,000", sA.owner_net === 0 && sA.available === 90000 && sA.month_total === 10000 && sA.month_hq === 0, JSON.stringify(sA));
check("…still identical on both sides", JSON.stringify(sA) === JSON.stringify(sS));

// ═════════ paid_by enforcement ═════════
r = await as(A, `select record_expense('${RENT}', 10, '${today}', null, '${u()}', null, 'headquarters')`);
check("IA cannot pass paid_by headquarters", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(A, `select record_expense('${RENT}', 10, '${today}', null, '${u()}', null, 'headquarters', '${IA}')`);
check("…not even naming the own institution", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(A, `select record_expense('${RENTB}', 10, '${today}', null, '${u()}', null, 'institution', '${IB}')`);
check("IA cannot record for another institution", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(A, `select record_expense('${RENTB}', 10, '${today}', null, '${u()}')`);
check("IA cannot use another institution's category", !r.ok && /category_not_found/.test(r.err), errOf(r));
r = await as(A, `select record_expense('${DON}', 10, '${today}', null, '${u()}')`);
check("an income category is not an expense category", !r.ok && /category_not_found/.test(r.err), errOf(r));
r = await as(A, `select record_expense('${RENT}', 10, '${today}', null, '${u()}', null, 'anyone')`);
check("unknown paid_by refused", !r.ok && /invalid_paid_by/.test(r.err), errOf(r));
r = await as(SA, `select record_expense('${RENT}', 10, '${today}', null, '${u()}', null, 'institution', '${IA}')`);
check("SA cannot record an institution-paid expense", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select record_expense('${RENTB}', 10, '${today}', null, '${u()}', null, 'headquarters', '${IA}')`);
check("SA: category must belong to the named institution", !r.ok && /category_not_found/.test(r.err), errOf(r));
r = await as(SA, `select record_income('${DON}', 10, '${today}', null, '${u()}')`);
check("SA cannot record other income", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await db.query(`select count(*)::int n from expenses where paid_by not in ('institution','headquarters')`);
check("no other paid_by value exists", r.rows[0].n === 0);
r = await as(A, `update expenses set paid_by = 'headquarters' where id = '${salId}'`);
check("no direct update of paid_by (no grant)", !r.ok, errOf(r));
r = await db.query(`update expenses set paid_by = 'headquarters' where id = '${salId}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("paid_by is immutable even for the database owner", !r.ok && /immutable/.test(r.err), errOf(r));

// ═════════ who can void what ═════════
r = await as(A, `select record_income('${DON}', 5000, '${today}', 'Alumni gift', '${u()}') id`);
const incA = r.rows?.[0]?.id;
r = await as(A2, `select record_expense('${OTH}', 100, '${today}', 'Chalk', '${u()}') id`);
check("second admin of A records an expense", r.ok, errOf(r));
const expA2 = r.rows?.[0]?.id;
r = await as(A, `select void_expense('${expA2}', 'Not my entry but trying')`);
check("IA cannot void an expense another admin recorded", !r.ok && /not_own_entry/.test(r.err), errOf(r));
r = await as(A, `select record_expense('${OTH}', 100, '${today}', null, '${u()}') id`);
const expA = r.rows?.[0]?.id;
r = await as(SA, `select record_expense('${RENT}', 700, '${today}', 'Generator rent', '${u()}', null, 'headquarters', '${IA}') id`);
const hq2 = r.rows?.[0]?.id;
r = await as(A, `select void_expense('${hq2}', 'Head office entry, trying')`);
check("IA cannot void a head-office expense", !r.ok && /not_own_entry/.test(r.err), errOf(r));
r = await as(A, `select void_expense('${expA}', 'too short')`);
check("void reason under 10 characters refused", !r.ok && /reason_required/.test(r.err), errOf(r));
r = await as(A, `select void_expense('${expA}', 'Entered twice by mistake')`);
check("IA voids their own expense", r.ok, errOf(r));
r = await as(A, `select void_expense('${expA}', 'Entered twice by mistake')`);
check("…only once", !r.ok && /already_voided/.test(r.err), errOf(r));
r = await as(B, `select void_expense('${expA2}', 'Another institution tries')`);
check("IA-B cannot void A's expense", !r.ok && /entry_not_found/.test(r.err), errOf(r));
r = await as(SA, `select void_expense('${expA2}', 'Owner voids a wrong institution entry')`);
check("SA can void an institution-paid expense", r.ok, errOf(r));
r = await as(SA, `select void_income('${incA}', 'Owner tries to void income')`);
check("SA cannot void other income", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(A2, `select void_income('${incA}', 'Not my income entry')`);
check("IA cannot void income another admin recorded", !r.ok && /not_own_entry/.test(r.err), errOf(r));
r = await as(A, `select void_income('${incA}', 'short')`);
check("income void reason under 10 refused", !r.ok && /reason_required/.test(r.err), errOf(r));
r = await as(A, `select void_income('${incA}', 'Gift was cancelled')`);
check("IA voids their own income", r.ok, errOf(r));
r = await as(A, `select action, details from audit_logs where entity_id in ('${expA2}', '${incA}') and action like 'void_%' order by action`);
check("void audit rows carry reason, amount and paid_by", r.rows?.length === 2 && r.rows[0].details.paid_by === "institution" && r.rows[0].details.reason, errOf(r));
r = await as(A, `delete from expenses where id = '${expA}'`);
check("no deletes", !r.ok || (await db.query(`select 1 from expenses where id='${expA}'`)).rows.length === 1, errOf(r));

// ═════════ shared visibility (both ways) and isolation ═════════
const list = (uid, inst, extra = "") => as(uid, `select * from finance_entries('${inst}'${extra})`);
r = await list(A, IA, `, 'all', '${month}', null, null, 100, 0`);
const kinds = (r.rows ?? []).map((x) => `${x.kind}:${x.paid_by}:${x.recorder_name}`);
check("IA sees head-office entries with the recorder's name", kinds.includes("expense:headquarters:Owner"), JSON.stringify(kinds));
check("IA sees the other admin's entries with their name", kinds.includes("expense:institution:Rina Akter"), JSON.stringify(kinds));
const voidedHq = r.rows?.find((x) => x.id === hqId);
check("voided entries stay listed with reason and voider", voidedHq?.status === "voided" && voidedHq?.void_reason === "Rent was paid twice" && voidedHq?.voided_by_name === "Owner", JSON.stringify(voidedHq));
check("total_count = rows (one page)", r.rows?.length && Number(r.rows[0].total_count) === r.rows.length, errOf(r));
let rS = await list(SA, IA, `, 'all', '${month}', null, null, 100, 0`);
check("SA sees exactly the same entries", JSON.stringify(rS.rows) === JSON.stringify(r.rows), `${rS.rows?.length} vs ${r.rows?.length}`);
check("…including notes of the institution's entries", rS.rows?.some((x) => x.note === "December salary"));
r = await list(A, IA, `, 'expense', '${month}', null, 'headquarters', 100, 0`);
check("filter: expenses paid by head office", r.rows?.length === 2 && r.rows.every((x) => x.paid_by === "headquarters"), errOf(r));
r = await list(A, IA, `, 'income', '${month}', null, null, 100, 0`);
check("filter: other income only", r.rows?.length === 1 && r.rows[0].kind === "income", errOf(r));
r = await list(A, IA, `, 'all', '${month}', '${RENT}', null, 100, 0`);
check("filter: category", r.rows?.length === 2 && r.rows.every((x) => x.category_id === RENT), errOf(r));
r = await list(A, IA, `, 'all', '${month}', null, null, 2, 2`);
check("pagination: page 2 of size 2, total still counts all", r.rows?.length === 2 && Number(r.rows[0].total_count) === rS.rows.length, errOf(r));
r = await list(A, IA, `, 'all', null, null, null, 1000, 0`);
check("page size capped at 100", r.ok && r.rows.length <= 100, errOf(r));
r = await list(B, IA);
check("IA-B cannot list A's entries", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(B, `select finance_summary('${IA}')`);
check("IA-B cannot read A's summary", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(B, `select count(*)::int n from expenses where institution_id='${IA}'`);
check("IA-B sees none of A's expenses (RLS)", r.rows?.[0]?.n === 0, errOf(r));
r = await as(A, `select count(*)::int n from expenses where paid_by='headquarters'`);
check("IA sees head-office rows of its institution through RLS too", r.rows?.[0]?.n === 2, errOf(r));
r = await as(B, `select * from owner_net_overview()`);
check("IA-B: owner_net_overview shows only B (+ total of B)", r.ok && r.rows.every((x) => x.institution_id === null || x.institution_id === IB), errOf(r));
r = await as(null, `select * from finance_entries('${IA}')`);
check("no session: list refused", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, `select finance_summary('${IA}')`);
check("no session: summary refused", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, `select void_expense('${salId}', 'No session at all here')`);
check("no session: void refused", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, `select add_finance_category('expense', 'Nobody', '${IA}')`);
check("no session: add category refused", !r.ok && /forbidden/.test(r.err), errOf(r));

// ═════════ categories: add, deactivate, old records keep theirs ═════════
r = await as(A, `select add_finance_category('expense', 'Internet bill') id`);
check("IA adds a category", r.ok, errOf(r));
const NET = r.rows?.[0]?.id;
r = await as(A, `select add_finance_category('expense', '  internet   BILL ')`);
check("duplicate name (case/space) refused", !r.ok && /duplicate_category/.test(r.err), errOf(r));
r = await as(A, `select add_finance_category('expense', 'Salary')`);
check("a built-in's name refused", !r.ok && /duplicate_category/.test(r.err), errOf(r));
r = await as(A, `select add_finance_category('expense', 'X')`);
check("too short refused", !r.ok && /invalid_name/.test(r.err), errOf(r));
r = await as(A, `select add_finance_category('expense', 'Sneaky', '${IB}')`);
check("IA cannot add for another institution", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select add_finance_category('income', 'Hall booking', '${IA}') id`);
check("SA adds an income category for A", r.ok, errOf(r));
r = await as(B, `select count(*)::int n from finance_categories where name in ('Internet bill','Hall booking')`);
check("B does not see A's categories", r.rows?.[0]?.n === 0, errOf(r));
r = await as(A, `select record_expense('${NET}', 50, '${today}', 'November internet', '${u()}') id`);
const netExp = r.rows?.[0]?.id;
check("expense with the new category", r.ok, errOf(r));
r = await as(B, `select set_finance_category_active('${NET}', false)`);
check("IA-B cannot deactivate A's category", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(A, `select set_finance_category_active('${NET}', false)`);
check("IA deactivates it", r.ok, errOf(r));
r = await as(A, `select record_expense('${NET}', 50, '${today}', null, '${u()}')`);
check("an inactive category cannot be used for new entries", !r.ok && /category_inactive/.test(r.err), errOf(r));
r = await as(A, `select category_id::text c, category_name n from finance_entries('${IA}', 'expense', '${month}', '${NET}') where id = '${netExp}'`);
check("the old record keeps its category", r.rows?.[0]?.c === NET && r.rows?.[0]?.n === "Internet bill", errOf(r));
r = await as(A, `delete from finance_categories where id = '${NET}'`);
check("categories cannot be deleted by a client", !r.ok || (await db.query(`select 1 from finance_categories where id='${NET}'`)).rows.length === 1, errOf(r));
r = await db.query(`delete from finance_categories where id = '${NET}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("…nor by the database owner", !r.ok && /cannot be deleted/.test(r.err), errOf(r));
r = await db.query(`update finance_categories set name = 'Renamed' where id = '${NET}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("category names are immutable", !r.ok && /immutable/.test(r.err), errOf(r));
r = await as(SA, `select set_finance_category_active('${NET}', true)`);
check("SA re-activates it", r.ok, errOf(r));
r = await as(A, `select action from audit_logs where entity = 'finance_category' order by created_at, action`);
check("category changes are audited", r.rows?.length === 4, JSON.stringify(r.rows));

// ═════════ backfill path: old free-text rows get a category ═════════
const db2 = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db2.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon; grant usage on schema public to anon, authenticated;`);
const files = readdirSync(dir).sort();
await db2.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of files.filter((f) => f < "027")) await db2.exec(readFileSync(dir + f, "utf8"));
await db2.exec(`
 insert into auth.users(id,email) values ('${A}','a'); insert into profiles(id,full_name,role) values ('${A}','A','institution_admin');
 insert into institutions(id,name,code) values ('${IA}','Inst A','AAA-001'); insert into institution_admins values ('${A}','${IA}');
 insert into expenses (institution_id, category, amount, expense_date, client_request_id, created_by) values
   ('${IA}', 'Salary', 10, '2026-11-01', '${u()}', '${A}'), ('${IA}', 'Generator fuel', 20, '2026-11-02', '${u()}', '${A}'), ('${IA}', 'x', 5, '2026-11-02', '${u()}', '${A}');
 insert into other_incomes (institution_id, source, amount, income_date, client_request_id, created_by) values ('${IA}', 'Donation', 30, '2026-11-01', '${u()}', '${A}');`);
for (const f of files.filter((f) => f >= "027")) await db2.exec(readFileSync(dir + f, "utf8"));
r = await db2.query(`select e.category, coalesce(c.code, c.name) k, e.paid_by from expenses e join finance_categories c on c.id = e.category_id order by e.amount`);
check("backfill: 'Salary' → built-in salary, 'Generator fuel' → custom, 'x' → other; all paid_by institution",
  r.rows.map((x) => `${x.category}>${x.k}>${x.paid_by}`).join("|") === "x>other>institution|Salary>salary>institution|Generator fuel>Generator fuel>institution", JSON.stringify(r.rows));
r = await db2.query(`select coalesce(c.code, c.name) k from other_incomes o join finance_categories c on c.id = o.category_id`);
check("backfill: income 'Donation' → built-in donation", r.rows[0]?.k === "donation", JSON.stringify(r.rows));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
