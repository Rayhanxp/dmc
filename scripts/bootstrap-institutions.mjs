// Creates the real institutions listed in scripts/institutions.initial.json — once.
//
//   Dry run (default, writes nothing):
//     node --env-file=.env.local scripts/bootstrap-institutions.mjs
//   Apply:
//     node --env-file=.env.local scripts/bootstrap-institutions.mjs --confirm
//
// Signs in as the Super Admin (SUPER_ADMIN_EMAIL, password asked at the prompt or SUPER_ADMIN_PASSWORD) and calls the
// same SECURITY DEFINER function as the app's "create institution" form, so every row is validated and audit-logged
// under the Super Admin. No service-role key is used. Re-running never duplicates and never changes an existing
// institution. Institution Admins are invited from the app, not here. This script never creates students or payments.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { plan, rpcArgs, validate } from "./lib/institution-plan.mjs";

const args = new Set(process.argv.slice(2));
const confirm = args.has("--confirm");
const fileArg = process.argv.slice(2).find((a) => a.startsWith("--file="));
const file = fileArg ? fileArg.slice(7) : new URL("./institutions.initial.json", import.meta.url);

const die = (m) => { console.error(m); process.exit(1); };
const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: anon, SUPER_ADMIN_EMAIL: email } = process.env;
if (!url || !anon) die("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY (run with --env-file=.env.local).");
if (!email) die("Set SUPER_ADMIN_EMAIL, e.g.  SUPER_ADMIN_EMAIL=you@example.com node --env-file=.env.local scripts/bootstrap-institutions.mjs");

const desired = JSON.parse(readFileSync(file, "utf8")).institutions;
const problems = validate(desired);
if (problems.length) die("institutions file has problems:\n  - " + problems.join("\n  - "));

async function askPassword() {
  if (process.env.SUPER_ADMIN_PASSWORD) return process.env.SUPER_ADMIN_PASSWORD;
  if (!process.stdin.isTTY) die("No terminal to ask for the password. Set SUPER_ADMIN_PASSWORD for this one command (Git Bash: use `winpty node ...` to get a prompt).");
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (!rl.muted) rl.output.write(s); };
  const p = new Promise((res) => rl.question(`Password for ${email}: `, (a) => { rl.close(); process.stdout.write("\n"); res(a); }));
  rl.muted = true;
  return p;
}

const sb = createClient(url, anon, { auth: { persistSession: false } });
const { error: loginErr } = await sb.auth.signInWithPassword({ email, password: await askPassword() });
if (loginErr) die("Login failed: " + loginErr.message);
const { data: isSa } = await sb.rpc("is_super_admin");
if (!isSa) die("This account is not an active Super Admin. Nothing done.");

const { data: existing, error: readErr } = await sb.from("institutions").select("code, name, name_bn, address, eiin, board_college_code, established_year");
if (readErr) die("Could not read institutions (is migration 011 applied?): " + readErr.message);

const steps = plan(desired, existing ?? []);
console.log(`\nTarget: ${new URL(url).host}   Mode: ${confirm ? "APPLY" : "DRY RUN (nothing will be written)"}\n`);
for (const s of steps) {
  if (s.action === "create") console.log(`  + create   ${s.code}  ${s.name}`);
  if (s.action === "skip") {
    console.log(`  = exists   ${s.code}  ${s.name}  (left unchanged)`);
    for (const d of s.diffs) console.log(`      note: ${d.field} differs  file="${d.file}"  db="${d.db ?? ""}"  — DB value kept`);
  }
  if (s.action === "conflict") console.log(`  ! conflict ${s.code}  ${s.name}  — ${s.reason}; not created`);
}
const todo = steps.filter((s) => s.action === "create");
if (!confirm) {
  console.log(`\n${todo.length} to create. Re-run with --confirm to apply.`);
  process.exit(0);
}
let made = 0;
for (const s of todo) {
  const { error } = await sb.rpc("create_institution", rpcArgs(s.row));
  if (error) { console.error(`  ✗ ${s.code}: ${error.message}`); continue; }
  made++;
  console.log(`  ✓ created ${s.code}`);
}
await sb.auth.signOut();
console.log(`\nDone: ${made} created, ${steps.length - todo.length} unchanged${made < todo.length ? `, ${todo.length - made} failed` : ""}.`);
if (made < todo.length) process.exit(1);
