// Migration 013: profiles.password_set_at, mark_password_set(), log_auth_link().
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
const files = readdirSync(dir).sort();
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
const BEFORE = files.filter((f) => f < "013");
const AFTER = files.filter((f) => f >= "013");
for (const f of BEFORE) await db.exec(readFileSync(dir + f, "utf8"));

// State before 013: SA has signed in before, IA1 too, IA2 was invited but never signed in.
const SA = crypto.randomUUID(), IA1 = crypto.randomUUID(), IA2 = crypto.randomUUID(), OFF = crypto.randomUUID();
const inst = (await db.query(`insert into institutions (name, code) values ('Test College', 'TST-001') returning id`)).rows[0].id;
await db.exec(`
 insert into auth.users(id,email,last_sign_in_at) values ('${SA}','sa',now()),('${IA1}','ia1',now()),('${IA2}','ia2',null),('${OFF}','off',now());
 insert into profiles (id, full_name, role) values ('${SA}','SA','super_admin'),('${IA1}','IA1','institution_admin'),('${IA2}','IA2','institution_admin');
 insert into profiles (id, full_name, role, is_active) values ('${OFF}','Off SA','super_admin',false);
 insert into institution_admins values ('${IA1}','${inst}',now()),('${IA2}','${inst}',now());`);
for (const f of AFTER) await db.exec(readFileSync(dir + f, "utf8"));
await db.exec(`grant all on all tables in schema public to service_role;`);

async function as(uid, role, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const setAt = async (id) => (await db.query(`select password_set_at from profiles where id='${id}'`)).rows[0].password_set_at;
const audits = async (action) => (await db.query(`select * from audit_logs where action='${action}' order by id`)).rows;

// Backfill
check("backfill: signed-in Super Admin is not forced to set a password", (await setAt(SA)) !== null);
check("backfill: signed-in admin keeps working", (await setAt(IA1)) !== null);
check("backfill: never-signed-in invited admin must set a password", (await setAt(IA2)) === null);

// mark_password_set
let r = await as(IA2, "authenticated", `select mark_password_set('set')`);
check("user marks own password as set", r.ok && (await setAt(IA2)) !== null, r.err);
let a = await audits("password_set");
check("audit row: password_set with actor + institution", a.length === 1 && a[0].actor_id === IA2 && a[0].institution_id === inst && a[0].entity_id === IA2, JSON.stringify(a));
r = await as(SA, "authenticated", `select mark_password_set('changed')`);
a = await audits("password_changed");
check("Super Admin change is audited with no institution", r.ok && a.length === 1 && a[0].institution_id === null, r.err);
r = await as(IA1, "authenticated", `select mark_password_set('reset')`);
check("reset kind accepted", r.ok && (await audits("password_reset")).length === 1, r.err);
r = await as(IA1, "authenticated", `select mark_password_set('hacked')`);
check("unknown kind rejected", !r.ok && /invalid_kind/.test(r.err), r.err);
r = await as(IA1, "authenticated", `select mark_password_set(null)`);
check("null kind rejected", !r.ok && /invalid_kind/.test(r.err), r.err);
r = await as(null, "anon", `select mark_password_set('set')`);
check("anon cannot call mark_password_set", !r.ok && /permission denied/.test(r.err), r.err);
r = await as(null, "authenticated", `select mark_password_set('set')`);
check("no user id → forbidden", !r.ok && /forbidden/.test(r.err), r.err);
const stranger = crypto.randomUUID();
r = await as(stranger, "authenticated", `select mark_password_set('set')`);
check("user without a profile is refused (and nothing audited)", !r.ok && /no_profile/.test(r.err) && (await audits("password_set")).length === 1, r.err);
r = await as(IA1, "authenticated", `update profiles set password_set_at = null where id = '${IA1}'`);
check("no direct UPDATE on profiles", !r.ok && /permission denied/.test(r.err), r.err);
check("mark_password_set has no parameter for another user (signature)", (await db.query(`select pg_get_function_arguments('mark_password_set'::regproc) a`)).rows[0].a === "p_kind text");

// log_auth_link
r = await as(SA, "authenticated", `select log_auth_link('${IA2}', 'invite')`);
a = await audits("invite_link_created");
check("Super Admin logs an invite link: actor SA, target IA2, institution", r.ok && a.length === 1 && a[0].actor_id === SA && a[0].entity_id === IA2 && a[0].institution_id === inst, r.err ?? JSON.stringify(a));
check("audit row holds no link or token", a[0].details === null);
r = await as(SA, "authenticated", `select log_auth_link('${IA1}', 'recovery')`);
check("Super Admin logs a reset link", r.ok && (await audits("reset_link_created")).length === 1, r.err);
r = await as(IA1, "authenticated", `select log_auth_link('${IA2}', 'recovery')`);
check("Institution Admin cannot log links", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(OFF, "authenticated", `select log_auth_link('${IA2}', 'recovery')`);
check("inactive Super Admin cannot log links", !r.ok && /forbidden/.test(r.err), r.err);
r = await as(null, "anon", `select log_auth_link('${IA2}', 'invite')`);
check("anon cannot call log_auth_link", !r.ok && /permission denied/.test(r.err), r.err);
r = await as(SA, "authenticated", `select log_auth_link('${IA2}', 'magic')`);
check("unknown link kind rejected", !r.ok && /invalid_kind/.test(r.err), r.err);
r = await as(SA, "authenticated", `select log_auth_link('${stranger}', 'invite')`);
check("unknown user rejected", !r.ok && /no_profile/.test(r.err), r.err);

// Visibility
r = await as(IA1, "authenticated", `select id from audit_logs where action like 'password_%' and institution_id is null`);
check("admin does not see Super Admin's password events", r.ok && r.rows.length === 0, r.err);
r = await as(SA, "authenticated", `select id, password_set_at from profiles`);
check("Super Admin reads every admin's password state (pending status)", r.ok && r.rows.length === 4, r.err);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
