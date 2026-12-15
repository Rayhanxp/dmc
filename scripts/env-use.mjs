// Switch .env.local between production and staging without ever printing a key.
//   npm run env:use -- staging       copies .env.staging    → .env.local
//   npm run env:use -- production    copies .env.production → .env.local
//   npm run env:use                  shows which project .env.local points to now
// Restart `npm run dev` after switching (Next.js reads .env.local at start).
// Checks before copying: the staging file must be KOSH_ENV=staging, must not point to the production project and must
// match its STAGING_PROJECT_REF; the production file must point to the production project. A .env.local that is not
// a copy of either file is backed up first (.env.local.backup-<time>, also git-ignored), never lost.
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { describeEnv, parseEnv, PRODUCTION_REF, stagingProblems } from "./lib/env-guard.mjs";

const target = process.argv[2];
const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : null);
const show = (label, text) => {
  if (text === null) return console.log(`${label}: (no file)`);
  const d = describeEnv(parseEnv(text));
  console.log(`${label}: ${d.kind.toUpperCase()}${d.ref ? ` (project ${d.ref})` : ""}`);
};

if (!target) { show(".env.local", read(".env.local")); process.exit(0); }
if (!["staging", "production"].includes(target)) { console.error('Usage: npm run env:use -- staging | production'); process.exit(2); }

const source = target === "staging" ? ".env.staging" : ".env.production";
const text = read(source);
if (text === null) {
  console.error(`${source} not found. Create it from ${target === "staging" ? ".env.staging.example" : ".env.example"} (docs/STAGING.md).`);
  process.exit(1);
}
const env = parseEnv(text);
if (target === "staging") {
  const problems = stagingProblems(env);
  if (problems.length) { console.error(`Refusing: ${source} is not a safe staging file:\n - ${problems.join("\n - ")}`); process.exit(1); }
} else {
  const d = describeEnv(env);
  if (d.ref !== PRODUCTION_REF) { console.error(`Refusing: ${source} does not point to the production project (${PRODUCTION_REF}).`); process.exit(1); }
  if (env.KOSH_ENV === "staging" || env.NEXT_PUBLIC_KOSH_ENV === "staging") { console.error(`Refusing: ${source} says staging.`); process.exit(1); }
}

const current = read(".env.local");
if (current !== null && current !== read(".env.staging") && current !== read(".env.production")) {
  const backup = `.env.local.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  copyFileSync(".env.local", backup);
  console.log(`Backed up the old .env.local to ${backup}`);
}
copyFileSync(source, ".env.local");
show("Now .env.local", read(".env.local"));
console.log("Restart `npm run dev` to use it.");
