// SYNTHETIC data for the STAGING project only (docs/STAGING.md). Never production, never any other project.
//   npm run staging:seed                       dry run: checks everything, writes nothing
//   npm run staging:seed -- --confirm          writes (default 600 students)
//   npm run staging:seed -- --confirm --students 5000
// Reads .env.staging (not .env.local), so a switched .env.local can never redirect it.
//
// Refuses unless ALL of these hold (scripts/lib/env-guard.mjs):
//   1. KOSH_ENV=staging and STAGING_PROJECT_REF set, and it is not the production ref;
//   2. NEXT_PUBLIC_SUPABASE_URL and STAGING_DATABASE_URL both point to that same staging project, never production;
//   3. the database has the staging marker row (docs/staging/staging-marker.sql, run by hand in staging only).
// Everything it creates is obviously fake: one institution "SYN-099", students "Synthetic Student N" with codes SYN-…,
// guardian phones 0170000xxxx. It writes in one transaction; running it again adds nothing (the institution exists).
// It never prints a key or a connection string.
//
// Client demo (docs/STAGING-DEMO.md), same four guards, then:
//   npm run staging:seed -- --demo                     dry run: checks, prints the plan, writes nothing
//   npm run staging:seed -- --demo --confirm           3 synthetic institutions + demo accounts + months of history
//   npm run staging:seed -- --demo-password all        sets the demo accounts' password from $DEMO_PASSWORD (never printed)
//   npm run staging:seed -- --demo-totals              read-only: the numbers the dashboards should show
import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import { dbRef, MARKER_SQL, parseEnv, serviceKeyProblems, stagingProblems } from "./lib/env-guard.mjs";

const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const demo = args.includes("--demo");
const demoTotalsOnly = args.includes("--demo-totals");
const pwArg = args.indexOf("--demo-password");
const demoPassword = pwArg >= 0 ? (args[pwArg + 1] ?? "") : null;
const nArg = args.indexOf("--students");
const students = nArg >= 0 ? Number(args[nArg + 1]) : 600;
if (!Number.isInteger(students) || students < 1 || students > 20000) { console.error("--students must be 1 … 20000"); process.exit(2); }

const envFile = process.env.STAGING_ENV_FILE ?? ".env.staging";
if (!existsSync(envFile)) { console.error(`${envFile} not found (see docs/STAGING.md).`); process.exit(1); }
const env = parseEnv(readFileSync(envFile, "utf8"));

// Local test mode (only for checking this script's SQL on a throwaway local database, never Supabase):
// STAGING_SEED_LOCAL_TEST=1 and a localhost database whose name contains "test". The marker row is still required.
const local = process.env.STAGING_SEED_LOCAL_TEST === "1";
let target;
if (local) {
  const u = new URL(env.STAGING_DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/test/i.test(u.pathname)) { console.error("Local test mode needs a localhost database named *test*."); process.exit(1); }
  target = `local test database ${u.pathname.slice(1)}`;
} else {
  const problems = stagingProblems(env);
  if (env.STAGING_DATABASE_URL === undefined || env.STAGING_DATABASE_URL === "") problems.push("STAGING_DATABASE_URL is not set");
  if (problems.length) { console.error(`Refusing (nothing written):\n - ${problems.join("\n - ")}`); process.exit(1); }
  target = `staging project ${dbRef(env.STAGING_DATABASE_URL)}`;
}
const demoMode = demo || demoTotalsOnly || demoPassword !== null;
// The demo also uses the service-role key (Auth accounts): it must belong to the same staging project.
if (demoMode && !local) {
  const keyProblems = serviceKeyProblems(env);
  if (keyProblems.length) { console.error(`Refusing (nothing written):\n - ${keyProblems.join("\n - ")}`); process.exit(1); }
}

const db = new pg.Client({ connectionString: env.STAGING_DATABASE_URL, ssl: local ? false : { rejectUnauthorized: false } });
await db.connect();
try {
  const marker = await db.query(MARKER_SQL).then((r) => r.rows, () => []);
  if (!marker.some((r) => r.name === "staging")) {
    console.error(`Refusing (nothing written): ${target} has no staging marker. Run docs/staging/staging-marker.sql there first — in STAGING only.`);
    process.exit(1);
  }
  console.log(`Target: ${target} (marker ok)`);
  if (demoMode) {
    const { runDemo } = await import("./lib/demo-run.mjs");
    const code = await runDemo({ db, env, local, confirm, totalsOnly: demoTotalsOnly, password: demoPassword });
    await db.end().catch(() => {});
    process.exit(code);
  }
  const existing = (await db.query(`select id from institutions where code = 'SYN-099'`)).rows[0];
  if (existing) { console.log("SYN-099 already exists: nothing to do (synthetic data is added once)."); process.exit(0); }
  console.log(`Plan: 1 institution SYN-099, 7 classes (templates), 4 fee categories (templates), ${students} synthetic students
      (90% active, 5% inactive, 5% graduated), this month's fees for active students.`);
  if (!confirm) { console.log("Dry run: nothing written. Add --confirm to write."); process.exit(0); }

  await db.query("begin");
  await db.query(`
    insert into institutions (name, code) values ('Synthetic Institute (staging only)', 'SYN-099');
    insert into fee_types (institution_id, name, name_bn, frequency, default_amount, admission_only, template_key)
      select i.id, t.name, t.name_bn, t.frequency, a.amount, t.admission_only, t.key
        from institutions i, fee_type_templates t
        join (values ('admission_registration', 3000), ('form_fillup', 2500), ('monthly_tuition', 1200), ('exam', 800)) a(key, amount) on a.key = t.key
       where i.code = 'SYN-099';
    insert into classes (institution_id, name, name_bn, level, sort_order)
      select i.id, t.name, t.name_bn, t.level, t.sort_order from institutions i, class_templates t where i.code = 'SYN-099';
    insert into class_fees (institution_id, class_id, fee_type_id, amount)
      select c.institution_id, c.id, f.id, f.default_amount + (c.sort_order * 10)
        from classes c join fee_types f on f.institution_id = c.institution_id and f.template_key in ('monthly_tuition', 'admission_registration')
        join institutions i on i.id = c.institution_id and i.code = 'SYN-099';`);
  await db.query(`
    with inst as (select id from institutions where code = 'SYN-099'),
    cls as (select id, row_number() over (order by sort_order) - 1 as k, count(*) over () as n from classes where institution_id = (select id from inst))
    -- 035: the student ID is given by the trigger; the old number shows the row is synthetic. No section / roll.
    insert into students (institution_id, student_code, full_name, class_id, father_name, guardian_phone, status, admitted_on)
    select (select id from inst), 'SYN-' || lpad(g::text, 5, '0'), 'Synthetic Student ' || g,
           (select id from cls where k = g % (select max(n) from cls)),
           'Synthetic Father ' || g, '0170000' || lpad((g % 10000)::text, 4, '0'),
           (case when g % 20 = 0 then 'inactive' when g % 20 = 1 then 'graduated' else 'active' end)::student_status,
           _today()
      from generate_series(1, $1::int) g`, [students]);
  await db.query(`
    insert into fee_assignments (institution_id, student_id, fee_type_id, amount, start_month)
    select s.institution_id, s.id, cf.fee_type_id, cf.amount, _this_month()
      from students s join class_fees cf on cf.class_id = s.class_id
     where s.institution_id = (select id from institutions where code = 'SYN-099') and s.status = 'active'`);
  await db.query(`select _generate_obligations(_this_month(), (select id from institutions where code = 'SYN-099'))`);
  await db.query(`
    insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
    select null, id, 'staging_seed', 'institution', id::text, jsonb_build_object('students', $1::int) from institutions where code = 'SYN-099'`, [students]);
  await db.query("commit");
  const c = (await db.query(`select (select count(*) from students s join institutions i on i.id = s.institution_id where i.code = 'SYN-099')::int s,
    (select count(*) from fee_obligations o join institutions i on i.id = o.institution_id where i.code = 'SYN-099')::int o`)).rows[0];
  console.log(`Done: ${c.s} synthetic students, ${c.o} obligations in SYN-099 (${target}).`);
} catch (e) {
  await db.query("rollback").catch(() => {});
  console.error("Failed, nothing written:", e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
