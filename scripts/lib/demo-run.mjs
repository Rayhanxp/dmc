// The --demo modes of scripts/staging-seed.mjs. Runs only after that script's four guards, the service-key check and
// the marker check passed; `db` is the guarded staging connection. Returns the process exit code. Never prints a key,
// a password or a connection string.
import { createClient } from "@supabase/supabase-js";
import { DEMO_EMAILS, demoPrecheck, demoTotals, describePlan, ensureDemoUsers, findUsers, seedDemo, totalsTable } from "./demo-seed.mjs";
import { PASSWORD_MIN_DEMO } from "./demo-plan.mjs";

export async function runDemo({ db, env, local, confirm, totalsOnly, password }) {
  if (totalsOnly) {
    const rows = await demoTotals(db);
    if (!rows.length) { console.log("No demo institutions yet."); return 0; }
    console.log(totalsTable(rows));
    return 0;
  }
  if (password !== null) return setPasswords({ db, env, local, which: password });

  const { problems, existing, actor, others } = await demoPrecheck(db);
  if (others.length) console.log(`Note: staging also has ${others.join(", ")}; they will appear next to the demo on the Super Admin pages.`);
  if (existing.length) problems.push(`demo already seeded (${existing.join(", ")} exist). To start over, reset staging (docs/STAGING-DEMO.md §Reset).`);
  if (problems.length) { console.error(`Refusing (nothing written):\n - ${problems.join("\n - ")}`); return 1; }
  console.log(describePlan());
  if (!confirm) { console.log("Dry run: nothing written. Add --confirm to write."); return 0; }

  const admin = local ? null : adminClient(env);
  const ids = await ensureDemoUsers({ admin, db, local }); // Auth accounts first (outside the transaction; reused on a re-run)
  await db.query("begin");
  try {
    const totals = await seedDemo(db, { ids, actor });
    await db.query("commit");
    console.log(`\nDone. Totals checked against the database (v_institution_financials):\n${totalsTable(totals)}`);
    console.log(`\nNext: set the demo accounts' password:  npm run staging:seed -- --demo-password all  (docs/STAGING-DEMO.md)`);
    return 0;
  } catch (e) {
    await db.query("rollback").catch(() => {});
    console.error("Failed, nothing written to the database:", e.message);
    return 1;
  }
}

function adminClient(env) {
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Password for demo accounts ONLY (the emails in demo-plan.mjs; a real account can never be named here). The value
 * comes from $DEMO_PASSWORD, set by the developer in their own terminal; it is never printed or written to a file.
 * Afterwards it signs in once as each account and calls mark_password_set('set') (the app's own function), so the
 * first login does not ask for a new password.
 */
async function setPasswords({ db, env, local, which }) {
  const targets = which === "all" ? DEMO_EMAILS : DEMO_EMAILS.filter((e) => e === which.toLowerCase());
  if (!targets.length) { console.error(`--demo-password takes "all" or one of: ${DEMO_EMAILS.join(", ")}`); return 2; }
  const pw = process.env.DEMO_PASSWORD ?? "";
  if (pw.length < PASSWORD_MIN_DEMO || pw.length > 72) {
    console.error(`Set DEMO_PASSWORD first (${PASSWORD_MIN_DEMO}–72 characters), without showing it:\n  read -s -p "Demo password: " DEMO_PASSWORD; echo; export DEMO_PASSWORD`);
    return 2;
  }
  if (local) { // no Auth server locally: only the app-side flag, exactly as mark_password_set does it
    for (const email of targets) {
      await db.query(`update profiles set password_set_at = now() where id in (select id from auth.users where email = $1)`, [email]);
    }
    console.log(`Local test: password_set_at set for ${targets.length} account(s).`);
    return 0;
  }
  const admin = adminClient(env);
  const users = await findUsers(admin);
  let failed = 0;
  for (const email of targets) {
    const id = users[email];
    const linked = id && (await db.query(`select login_id from profiles where id = $1`, [id])).rows[0];
    if (!linked) { console.error(`  ${email}: no demo account yet (run --demo --confirm first)`); failed++; continue; }
    const { error } = await admin.auth.admin.updateUserById(id, { password: pw });
    if (error) { console.error(`  ${email}: ${error.message}`); failed++; continue; }
    const user = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const signIn = await user.auth.signInWithPassword({ email, password: pw });
    if (signIn.error) { console.error(`  ${email}: password set, sign-in check failed: ${signIn.error.message}`); failed++; continue; }
    const mark = await user.rpc("mark_password_set", { p_kind: "set" });
    await user.auth.signOut();
    if (mark.error) { console.error(`  ${email}: password set, mark_password_set failed: ${mark.error.message}`); failed++; continue; }
    console.log(`  ${email}: password set, sign-in ok — admin ID ${linked.login_id ?? "(none: migration 037 not applied)"}`);
  }
  return failed ? 1 : 0;
}
