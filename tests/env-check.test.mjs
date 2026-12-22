// Startup env check: names the missing sign-in variables, never prints a value.
import { missingServerEnv, reportMissingServerEnv } from "../src/lib/env-check.ts";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const full = { NEXT_PUBLIC_SUPABASE_URL: "http://x", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-value", SUPABASE_SERVICE_ROLE_KEY: "service-secret-value", LOGIN_HASH_SALT: "salt-secret-0123456789" };
ok(missingServerEnv(full).length === 0, "all set → nothing missing");
ok(JSON.stringify(missingServerEnv({ ...full, LOGIN_HASH_SALT: undefined })) === '["LOGIN_HASH_SALT"]', "missing salt");
ok(JSON.stringify(missingServerEnv({ ...full, LOGIN_HASH_SALT: "short" })) === '["LOGIN_HASH_SALT"]', "short salt");
ok(JSON.stringify(missingServerEnv({ ...full, SUPABASE_SERVICE_ROLE_KEY: "  " })) === '["SUPABASE_SERVICE_ROLE_KEY"]', "blank service key");
const lines = [];
const got = reportMissingServerEnv({ ...full, SUPABASE_SERVICE_ROLE_KEY: "", LOGIN_HASH_SALT: "zq7salt" }, (m) => lines.push(m));
ok(got.length === 2 && lines.length === 2, "one line per missing variable");
ok(lines[0].includes("SUPABASE_SERVICE_ROLE_KEY") && lines[1].includes("LOGIN_HASH_SALT"), "lines name the variable");
ok(!lines.join("\n").includes("zq7salt") && !lines.join("\n").includes("anon-value"), "no value is ever printed");
const none = []; reportMissingServerEnv(full, (m) => none.push(m)); ok(none.length === 0, "silent when all set");
console.log(`env-check: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
