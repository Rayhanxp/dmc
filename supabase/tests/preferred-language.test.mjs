// Migration 012: profiles.preferred_language + set_my_language().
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


const A = crypto.randomUUID(), B = crypto.randomUUID();
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b');
 insert into profiles values ('${A}','A','institution_admin',true,now()),('${B}','B','super_admin',true,now());`);
async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const lang = async (id) => (await db.query(`select preferred_language from profiles where id='${id}'`)).rows[0].preferred_language;

check("existing profiles start with no choice (null)", (await lang(A)) === null && (await lang(B)) === null);
let r = await as(A, "authenticated", `select set_my_language('en')`);
check("user sets own language", r.ok && (await lang(A)) === "en", r.err);
check("other user's row untouched", (await lang(B)) === null);
r = await as(A, "authenticated", `select set_my_language('bn')`);
check("user can switch back", r.ok && (await lang(A)) === "bn", r.err);
r = await as(A, "authenticated", `select set_my_language('fr')`);
check("unknown language rejected", !r.ok && /invalid_language/.test(r.err), r.err);
r = await as(A, "authenticated", `select set_my_language(null)`);
check("null rejected", !r.ok && /invalid_language/.test(r.err), r.err);
check("rejected calls left the value alone", (await lang(A)) === "bn");
r = await as(null, "anon", `select set_my_language('en')`);
check("anon cannot call it", !r.ok && /permission denied/.test(r.err), r.err);
r = await as(null, "authenticated", `select set_my_language('en')`);
check("authenticated role without a user id is refused", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(A, "authenticated", `update profiles set preferred_language = 'en' where id = '${A}'`);
check("no direct UPDATE on profiles for clients", !r.ok && /permission denied/.test(r.err), r.err);
r = await as(A, "authenticated", `update profiles set role = 'super_admin' where id = '${A}'`);
check("role still cannot be self-changed", !r.ok && /permission denied/.test(r.err), r.err);
r = await db.query(`update profiles set preferred_language = 'de' where id = '${A}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("check constraint holds even for the table owner", !r.ok && /profiles_preferred_language_check/.test(r.err), r.err);
r = await as(B, "authenticated", `select preferred_language from profiles where id = '${B}'`);
check("user can read own preference", r.ok && r.rows.length === 1, r.err);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
