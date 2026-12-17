// Unit tests for scripts/lib/env-guard.mjs (docs/STAGING.md): synthetic data can only go to the staging project.
import { dbRef, describeEnv, parseEnv, PRODUCTION_REF, projectRef, serviceKeyProblems, stagingProblems } from "../scripts/lib/env-guard.mjs";

let failed = 0, passed = 0;
const eq = (got, want, label) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) passed++; else { failed++; console.log("FAIL", label, "got", g, "want", w); } };
const ok = (c, label) => eq(!!c, true, label);
const STG = "abcdefghijklmnopqrst";
const good = { KOSH_ENV: "staging", STAGING_PROJECT_REF: STG, NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co`,
  STAGING_DATABASE_URL: `postgresql://postgres.${STG}:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres` };

eq(projectRef(`https://${PRODUCTION_REF}.supabase.co`), PRODUCTION_REF, "project ref from URL");
eq(projectRef("http://localhost:54321"), null, "not a Supabase URL");
eq(dbRef(`postgresql://postgres:pw@db.${STG}.supabase.co:5432/postgres`), STG, "ref from direct connection host");
eq(dbRef(good.STAGING_DATABASE_URL), STG, "ref from pooler user");
eq(dbRef("postgres://postgres@localhost/x"), null, "local URL has no ref");
eq(stagingProblems(good), [], "a correct staging env passes");
ok(stagingProblems({ ...good, KOSH_ENV: "production" }).length, "KOSH_ENV must be staging");
ok(stagingProblems({ ...good, STAGING_PROJECT_REF: "" }).length, "STAGING_PROJECT_REF required");
ok(stagingProblems({ ...good, STAGING_PROJECT_REF: PRODUCTION_REF, NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co` })
  .some((p) => /PRODUCTION/.test(p)), "production ref as STAGING_PROJECT_REF is refused");
ok(stagingProblems({ ...good, NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co` }).some((p) => /PRODUCTION/.test(p)), "production URL refused");
ok(stagingProblems({ ...good, STAGING_DATABASE_URL: `postgresql://postgres:pw@db.${PRODUCTION_REF}.supabase.co:5432/postgres` })
  .some((p) => /PRODUCTION/.test(p)), "production database refused even if the URL is staging");
ok(stagingProblems({ ...good, NEXT_PUBLIC_SUPABASE_URL: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co" }).length, "URL of another project refused");
ok(stagingProblems({ ...good, STAGING_DATABASE_URL: "postgres://postgres@localhost:5432/postgres" }).length, "non-Supabase database refused");
const parsed = parseEnv(`# comment\nKOSH_ENV=staging\nA="quoted"\n  B = x \n#C=1\n`);
eq([parsed.KOSH_ENV, parsed.A, parsed.B, parsed.C], ["staging", "quoted", "x", undefined], "parseEnv");
eq(describeEnv({ NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co`, KOSH_ENV: "staging" }).kind, "production", "production URL is production whatever KOSH_ENV says");
eq(describeEnv(good).kind, "staging", "staging env");
// service-role key (demo seed): a JWT names its project; it must be staging, never production
const jwt = (claims) => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
eq(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: STG, role: "service_role" }) }), [], "staging service key passes");
ok(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: PRODUCTION_REF, role: "service_role" }) }).some((p) => /PRODUCTION/.test(p)), "production service key refused");
ok(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: "zzzzzzzzzzzzzzzzzzzz", role: "service_role" }) }).length, "other project's key refused");
ok(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: STG, role: "anon" }) }).length, "anon key refused");
ok(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: "" }).length, "missing key refused");
ok(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: "nonsense" }).length, "garbage key refused");
eq(serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_abc" }), [], "new-style secret key relies on the URL guard");
ok(!serviceKeyProblems({ ...good, SUPABASE_SERVICE_ROLE_KEY: jwt({ ref: PRODUCTION_REF, role: "service_role" }) }).join(" ").includes("sig"), "never echoes the key");
console.log(`env-guard: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
