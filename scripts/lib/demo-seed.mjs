// Client-demo data for the STAGING project (docs/STAGING-DEMO.md), called by scripts/staging-seed.mjs AFTER its four
// guards and the marker check have passed. Nothing here decides where it writes: it gets the guarded connection.
//
// Rule 4: every money-moving write goes through the app's own SECURITY DEFINER functions, called as the demo user
// (SET LOCAL ROLE authenticated + JWT claims, exactly like a signed-in request): create_institution, create_student,
// record_payment, void_payment, waive_obligation, add_opening_balance, record_income, record_expense,
// submit_remittance, review_remittance, reverse_remittance. No direct insert into a ledger table. Consequence (the
// functions use now()): receipts and approvals are dated today; months of fees, expense/income dates and remittance
// periods are backdated through the functions' own parameters.
//
// Everything is in ONE transaction. Before COMMIT the totals the database computes (v_institution_financials, the
// same view the dashboards read) are compared with the totals this script added up itself; any difference → ROLLBACK.
import { randomUUID } from "node:crypto";
import { DEMO_INSTITUTIONS, DEMO_OWNER, paymentsFor, studentsFor, taka } from "./demo-plan.mjs";

export const DEMO_EMAILS = [DEMO_OWNER.email, ...DEMO_INSTITUTIONS.map((i) => i.admin.email)];
const CODES = DEMO_INSTITUTIONS.map((i) => i.code);

/** Whole taka only: a numeric from Postgres ("1500.00") → 1500. Anything with paisa is refused (no float money). */
const int = (v) => {
  const s = String(v);
  if (!/^-?\d+(\.0+)?$/.test(s)) throw new Error(`expected whole taka, got ${s}`);
  return parseInt(s, 10);
};

/** Dry-run checks shared by every mode: the schema is new enough, a real staging Super Admin exists. */
export async function demoPrecheck(db) {
  const problems = [];
  // The app on main needs 033 (platform_settings) and 034 (its service-role read); without them the shells fail.
  const fn = await db.query(`select to_regprocedure('fee_overview()') is not null as f032,
    (to_regclass('public.platform_settings') is not null
      and has_table_privilege('service_role', 'public.platform_settings', 'select')) as f034,
    to_regprocedure('record_expense(uuid,numeric,date,text,uuid,payment_method,text,uuid)') is not null as f027`);
  if (!fn.rows[0].f032 || !fn.rows[0].f027 || !fn.rows[0].f034) problems.push("migrations up to 034 are not all applied (docs/STAGING.md §2: runs 1–5)");
  const sa = await db.query(`select p.id from profiles p join auth.users u on u.id = p.id
     where p.role = 'super_admin' and p.is_active and lower(u.email) <> all($1::text[]) order by p.created_at limit 1`, [DEMO_EMAILS]);
  if (!sa.rows[0]) problems.push("no Super Admin yet: create the staging owner first (docs/STAGING.md §6)");
  const existing = (await db.query(`select code from institutions where code = any($1::text[])`, [CODES])).rows.map((r) => r.code);
  // Not a refusal: other institutions (e.g. SYN-099, or the real five bootstrapped into staging) would show up next to
  // the demo on the Super Admin pages. The developer decides; a full reset (docs/STAGING-DEMO.md) leaves only the demo.
  const others = (await db.query(`select code from institutions where code <> all($1::text[]) order by code`, [CODES])).rows.map((r) => r.code);
  return { problems, existing, actor: sa.rows[0]?.id, others };
}

export function describePlan() {
  const lines = [`Demo plan (synthetic, staging only):`, `  accounts: ${DEMO_OWNER.email} (Super Admin, demo)`];
  for (const i of DEMO_INSTITUTIONS) {
    lines.push(`  ${i.code} ${i.name}: ${i.students} students, ${i.classes.length} classes, admin ${i.admin.email}`);
  }
  lines.push(`  ~6 months of fees, payments (most paid, some dues), 6 opening balances, 1 waiver, 1 voided receipt,`,
    `  expenses + other income, 1 head-office expense, remittances (approved, 1 reversed, 1 pending).`);
  return lines.join("\n");
}

/** Find-or-create the demo Auth users (no password: the developer sets it with --demo-password). */
export async function ensureDemoUsers({ admin, db, local }) {
  const ids = {};
  if (local) {
    for (const email of DEMO_EMAILS) {
      const found = (await db.query(`select id from auth.users where email = $1 order by id limit 1`, [email])).rows[0];
      ids[email] = found?.id ?? (await db.query(`insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id`, [email])).rows[0].id;
    }
    return ids;
  }
  const known = await findUsers(admin);
  for (const email of DEMO_EMAILS) {
    if (known[email]) { ids[email] = known[email]; continue; }
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { synthetic_demo: true } });
    if (error) throw new Error(`could not create ${email}: ${error.message}`);
    ids[email] = data.user.id;
  }
  return ids;
}

export async function findUsers(admin) {
  const out = {};
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`could not list users: ${error.message}`);
    for (const u of data.users) if (u.email && DEMO_EMAILS.includes(u.email.toLowerCase())) out[u.email.toLowerCase()] = u.id;
    if (data.users.length < 200) break;
  }
  return out;
}

/** Writes the whole demo. Caller has opened the transaction; throws on any problem (caller rolls back). */
export async function seedDemo(db, { ids, actor, log = console.log }) {
  const asUser = async (uid) => {
    await db.query("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`,
      [uid, JSON.stringify({ sub: uid, role: "authenticated" })]);
    await db.query("set local role authenticated");
  };
  const asOwner = () => db.query("reset role");
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];

  const { month, today } = await one(`select _this_month()::text as month, _today()::text as today`);
  const monthBack = (n) => one(`select ($1::date - make_interval(months => $2::int))::date::text as d`, [month, n]).then((r) => r.d);
  // A day inside month (n months back), never after today.
  const dayIn = async (n, day) => one(`select least(($1::date - make_interval(months => $2::int))::date + ($3::int - 1), $4::date)::text as d`,
    [month, n, day, today]).then((r) => r.d);

  const owner = ids[DEMO_OWNER.email];
  await asOwner();
  await db.query(`select link_super_admin($1, $2, $3)`, [owner, `${DEMO_OWNER.name} (synthetic)`, actor]);

  const expect = {};
  for (const inst of DEMO_INSTITUTIONS) {
    const e = (expect[inst.code] = { students: 0, collections: 0, other_income: 0, expenses: 0, approved: 0, pending: 0, hq: 0, voided: 0 });
    // ── institution, as the demo Super Admin ──
    await asUser(owner);
    const instId = (await one(`select create_institution($1, $2, $3, $4) as id`, [inst.name, inst.code, inst.address, inst.name_bn])).id;
    await asOwner();
    const adminId = ids[inst.admin.email];
    await db.query(`select link_institution_admin($1, $2, $3, $4)`, [adminId, inst.admin.name, instId, owner]);

    // ── setup, as its Institution Admin ──
    await asUser(adminId);
    await db.query(`select add_classes_from_template($1::text[])`, [inst.classes.map((c) => c.key)]);
    const feeItems = [{ key: "admission_registration", amount: inst.admission }, { key: "monthly_tuition", amount: inst.classes[0].tuition }];
    if (inst.exam) feeItems.push({ key: "exam", amount: inst.exam });
    await db.query(`select add_fee_types_from_template($1::jsonb)`, [JSON.stringify(feeItems)]);
    const types = Object.fromEntries((await db.query(`select template_key, id from fee_types where institution_id = $1`, [instId])).rows
      .map((r) => [r.template_key, r.id]));
    const classes = (await db.query(`select c.id, t.key as template_key from classes c
      join class_templates t on lower(t.name) = lower(c.name) where c.institution_id = $1`, [instId])).rows;
    const classId = (key) => {
      const c = classes.find((x) => x.template_key === key);
      if (!c) throw new Error(`class ${key} missing in ${inst.code}`);
      return c.id;
    };
    for (const c of inst.classes) {
      await db.query(`select set_class_fees($1, $2::jsonb)`, [classId(c.key), JSON.stringify([
        { fee_type_id: types.admission_registration, amount: inst.admission }, { fee_type_id: types.monthly_tuition, amount: c.tuition }])]);
    }

    // ── students (admission with past months of fees, confirmed total from the app's own preview) ──
    const studs = studentsFor(inst);
    const sid = {};
    for (const s of studs) {
      const cls = classId(inst.classes[s.classIdx].key);
      const admitted = await dayIn(s.monthsBack, 1 + (s.k % 9));
      const preview = (await one(`select preview_admission($1, $2::date, null, null, false, false) as p`, [cls, admitted])).p;
      sid[s.code] = (await one(`select create_student(p_code => $1, p_name => $2, p_class => $3, p_admitted_on => $4::date,
        p_backfill_total => $5::numeric, p_father_name => $6) as id`, [s.code, s.name, cls, admitted, preview.total, s.father])).id;
      if (s.opening) await db.query(`select add_opening_balance($1, $2, $3)`, [sid[s.code], s.opening, "Previous balance before this system (synthetic)"]);
      e.students++;
    }

    const outstanding = async (studentId) =>
      int((await one(`select coalesce(sum(amount_outstanding), 0) as o from v_obligation_balances where student_id = $1`, [studentId])).o);
    const pay = async (studentId, amount, k, note) => {
      const method = k % 5 === 0 ? "bkash" : k % 7 === 0 ? "bank" : "cash";
      const ref = method === "cash" ? null : `DEMO-${method.toUpperCase()}-${inst.code}-${k}`;
      const id = (await one(`select record_payment($1, $2, $3::payment_method, $4, $5, $6, null, true) as id`,
        [studentId, amount, method, note, randomUUID(), ref])).id;
      e.collections += amount;
      return id;
    };

    // ── the voided receipt (first institution): a wrong amount, voided with a reason, then the right ones ──
    if (inst.exampleExtras) {
      const s = studs.find((x) => x.pattern === "full");
      const wrong = (await one(`select record_payment($1, 1000, 'cash', 'Entered by mistake (synthetic)', $2, null, null, true) as id`,
        [sid[s.code], randomUUID()])).id;
      e.collections += 1000;
      await db.query(`select void_payment($1, $2)`, [wrong, "Wrong amount entered by mistake — synthetic demo"]);
      e.collections -= 1000;
      e.voided++;
    }

    // ── payments by pattern ──
    for (const s of studs) {
      const monthly = inst.classes[s.classIdx].tuition;
      for (const amount of paymentsFor(s.pattern, await outstanding(sid[s.code]), monthly)) {
        await pay(sid[s.code], amount, s.k, s.pattern === "full" ? null : "Part payment (synthetic)");
      }
    }

    // ── the waiver (first institution): this month's tuition of a student who still owes it ──
    if (inst.exampleExtras) {
      const s = studs.find((x) => x.pattern === "keep1");
      const ob = await one(`select b.obligation_id from v_obligation_balances b join fee_assignments a on a.id = b.assignment_id
          where b.student_id = $1 and b.period = $2::date and a.fee_type_id = $3 and b.amount_outstanding > 0`,
      [sid[s.code], month, types.monthly_tuition]);
      if (!ob) throw new Error("no obligation to waive");
      await db.query(`select waive_obligation($1, $2)`, [ob.obligation_id, "Fee waived: family hardship (synthetic demo)"]);
      // this month's exam fee for one class (a one-time charge made from the Fees page)
      if (inst.exam) {
        await db.query(`select charge_class_fee($1, null, $2, $3::date, $4, true)`, [classId(inst.classes[0].key), types.exam, month, inst.exam]);
      }
    }

    // ── other income and expenses (dated across the months) ──
    const cats = Object.fromEntries((await db.query(`select kind || ':' || code as k, id from finance_categories where institution_id = $1 and code is not null`,
      [instId])).rows.map((r) => [r.k, r.id]));
    for (const [code, amount, back, desc] of inst.income) {
      await db.query(`select record_income($1, $2, $3::date, $4, $5)`, [cats[`income:${code}`], amount, await dayIn(back, 12), desc, randomUUID()]);
      e.other_income += amount;
    }
    const expense = async (code, amount, date, desc) => {
      await db.query(`select record_expense($1, $2, $3::date, $4, $5, 'cash', 'institution', null)`, [cats[`expense:${code}`], amount, date, desc, randomUUID()]);
      e.expenses += amount;
    };
    for (let back = 5; back >= 0; back--) {
      if (back === 0) continue; // this month's salary is left for the live demo ("record one expense")
      await expense("salary", inst.expenses.salary, await dayIn(back, 28), "Staff salary (synthetic)");
      await expense("utilities", inst.expenses.utilities, await dayIn(back, 20), "Electricity and water bill (synthetic)");
    }
    for (const [code, amount, back] of inst.expenses.extra) await expense(code, amount, await dayIn(back, 15), `${code[0].toUpperCase()}${code.slice(1)} (synthetic)`);

    // ── remittances: submitted by the institution, reviewed by the demo owner ──
    for (const [back, amount, outcome] of inst.remittances) {
      await asUser(adminId);
      const period = await monthBack(back);
      const paidOn = await dayIn(back - 1, 5); // paid early the next month (never after today)
      const rid = (await one(`select submit_remittance($1, $2, $3, $4::date, 'bank', $5::date, $6) as id`,
        [amount, "Monthly remittance (synthetic)", randomUUID(), period, paidOn, `DEMO-${inst.code}-${period.slice(0, 7)}`])).id;
      if (outcome === "pending") { e.pending += amount; continue; }
      await asUser(owner);
      await db.query(`select review_remittance($1, true, $2)`, [rid, "Received (synthetic)"]);
      if (outcome === "reversed") {
        const ps = (await one(`select ps_no from remittance_submissions where id = $1`, [rid])).ps_no;
        await db.query(`select reverse_remittance($1, $2, $3, $4)`, [rid, "Bank returned the transfer — synthetic demo", ps, randomUUID()]);
      } else {
        e.approved += amount;
      }
    }

    // ── head-office expense (paid by the owner for this institution) ──
    if (inst.hqExpense) {
      await asUser(owner);
      const h = inst.hqExpense;
      await db.query(`select record_expense($1, $2, $3::date, $4, $5, 'bank', 'headquarters', $6)`,
        [cats[`expense:${h.category}`], h.amount, await dayIn(h.monthsBack, 18), h.desc, randomUUID(), instId]);
      e.hq += h.amount;
    }
    log(`  ${inst.code}: ${e.students} students written`);
  }

  await asOwner();
  await db.query(`insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
    select $1, id, 'staging_seed', 'institution', id::text, jsonb_build_object('demo', true) from institutions where code = any($2::text[])`, [owner, CODES]);

  // ── the database's own totals must equal what this script added up ──
  const totals = await demoTotals(db);
  const diff = [];
  for (const t of totals) {
    const e = expect[t.code];
    const want = { collections: e.collections, other_income: e.other_income, expenses: e.expenses, approved: e.approved,
      pending: e.pending, hq: e.hq, students: e.students,
      available: e.collections + e.other_income - e.expenses - e.approved };
    for (const [k, v] of Object.entries(want)) if (t[k] !== v) diff.push(`${t.code} ${k}: database ${t[k]}, expected ${v}`);
  }
  if (diff.length) throw new Error(`totals do not match:\n  ${diff.join("\n  ")}`);
  return totals;
}

/** Read-only: the numbers the dashboards show, per demo institution (whole taka). */
export async function demoTotals(db) {
  const r = await db.query(`
    select i.code, i.name,
      (select count(*) from students s where s.institution_id = i.id)::int as students,
      f.collections, f.other_income, f.expenses, f.approved_remittance as approved, f.pending_remittance as pending,
      f.available, f.available_to_remit as cap, f.hq_expenses as hq, f.owner_net,
      (select coalesce(sum(b.amount_outstanding), 0) from v_obligation_balances b where b.institution_id = i.id) as dues,
      (select count(*) from payments p where p.institution_id = i.id and p.status = 'confirmed')::int as receipts,
      (select count(*) from payments p where p.institution_id = i.id and p.status <> 'confirmed')::int as voided,
      (select count(*) from remittance_submissions x where x.institution_id = i.id and x.status = 'reversed')::int as reversed
    from institutions i join v_institution_financials f on f.institution_id = i.id
    where i.code = any($1::text[]) order by array_position($1::text[], i.code)`, [CODES]);
  return r.rows.map((x) => ({ ...x, ...Object.fromEntries(["collections", "other_income", "expenses", "approved", "pending", "available",
    "cap", "hq", "owner_net", "dues"].map((k) => [k, int(x[k])])) }));
}

export function totalsTable(rows) {
  const cols = [["", (r) => r.code], ["Students", (r) => String(r.students)], ["Collections", (r) => taka(r.collections)],
    ["Other income", (r) => taka(r.other_income)], ["Expenses", (r) => taka(r.expenses)], ["Remitted (approved)", (r) => taka(r.approved)],
    ["Pending", (r) => taka(r.pending)], ["Available", (r) => taka(r.available)], ["Can remit (cap)", (r) => taka(r.cap)],
    ["HQ expense", (r) => taka(r.hq)], ["Owner's net", (r) => taka(r.owner_net)], ["Dues", (r) => taka(r.dues)]];
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const all = { code: "ALL", students: sum("students"), ...Object.fromEntries(["collections", "other_income", "expenses", "approved", "pending",
    "available", "cap", "hq", "owner_net", "dues"].map((k) => [k, sum(k)])) };
  const lines = cols.map(([h, f]) => [h, ...[...rows, all].map(f)]);
  const w = [...rows, all].map((_, j) => Math.max(...lines.map((l) => l[j + 1].length)));
  const hw = Math.max(...cols.map((c) => c[0].length));
  return lines.map((l) => `${l[0].padEnd(hw)}  ${l.slice(1).map((v, j) => v.padStart(w[j])).join("  ")}`).join("\n");
}
