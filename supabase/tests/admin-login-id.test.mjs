// 6g (migration 037): admin login ID, backfill, lookup for sign-in, throttle. Local PGlite only, hand-made fixtures.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon, service_role; grant usage on schema public to anon, authenticated, service_role;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
const files = readdirSync(dir).sort();
const before = files.filter((f) => f < "037");
const rest = files.filter((f) => f >= "037");
for (const f of before) await db.exec(readFileSync(dir + f, "utf8"));

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
const u = () => crypto.randomUUID();
async function as(role, uid, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows) : r.err);
const idOf = async (id) => (await db.query(`select login_id from profiles where id = '${id}'`)).rows[0]?.login_id;

// ═════════ before 037: the admins that exist today ═════════
const I1 = u(), I2 = u(), I3 = u();
const SA1 = u(), SA2 = u(), A11 = u(), A12 = u(), A21 = u();
await db.exec(`
  insert into institutions (id, name, code) values ('${I1}', 'Inst One', 'DMC-001'), ('${I2}', 'Inst Two', 'WTI-002'), ('${I3}', 'Inst Three', 'VTC-003');
  insert into auth.users (id, email) values ('${SA1}', 'owner@x.com'), ('${SA2}', 'owner2@x.com'), ('${A11}', 'ia1@x.com'),
    ('${A12}', 'ia2@x.com'), ('${A21}', 'ia3@x.com');
  insert into profiles (id, full_name, role, created_at) values
    ('${SA2}', 'Second Owner', 'super_admin', '2025-02-01'), ('${SA1}', 'Owner', 'super_admin', '2025-01-01'),
    ('${A12}', 'IA Two', 'institution_admin', '2025-03-02'), ('${A11}', 'IA One', 'institution_admin', '2025-03-01'),
    ('${A21}', 'IA Three', 'institution_admin', '2025-03-03');
  insert into institution_admins (user_id, institution_id) values ('${A11}', '${I1}'), ('${A12}', '${I1}'), ('${A21}', '${I2}');`);
for (const f of rest) await db.exec(readFileSync(dir + f, "utf8"));

// ═════════ backfill ═════════
check("backfill: Super Admins by creation order → S01, S02", (await idOf(SA1)) === "S01" && (await idOf(SA2)) === "S02", `${await idOf(SA1)} ${await idOf(SA2)}`);
check("backfill: DMC-001 admins by creation order → A00101, A00102", (await idOf(A11)) === "A00101" && (await idOf(A12)) === "A00102");
check("backfill: WTI-002's admin → A00201", (await idOf(A21)) === "A00201");
check("backfill: every admin has an ID", (await db.query(`select count(*)::int n from profiles where login_id is null`)).rows[0].n === 0);

// ═════════ new admins (any path gets an ID) ═════════
const A13 = u(), A31 = u(), SA3 = u(), SA4 = u();
await db.exec(`insert into auth.users (id, email) values ('${A13}', 'a00103@admin.cms.invalid'), ('${A31}', 'ia31@x.com'),
  ('${SA3}', 's03@admin.cms.invalid'), ('${SA4}', 'seed@x.com')`);
await db.query(`select link_institution_admin('${A13}', 'IA Four', '${I1}', '${SA1}')`);
check("new admin in DMC-001 continues the serial → A00103", (await idOf(A13)) === "A00103", await idOf(A13));
await db.query(`select link_institution_admin('${A31}', 'IA Five', '${I3}', '${SA1}')`);
check("first admin of VTC-003 → A00301", (await idOf(A31)) === "A00301", await idOf(A31));
await db.query(`select link_super_admin('${SA3}', 'Third Owner', '${SA1}')`);
check("new Super Admin via link_super_admin → S03", (await idOf(SA3)) === "S03", await idOf(SA3));
await db.exec(`insert into profiles (id, full_name, role) values ('${SA4}', 'Seeded Owner', 'super_admin')`);
check("Super Admin written directly (seed script path) → S04", (await idOf(SA4)) === "S04", await idOf(SA4));
await db.exec(`update profiles set is_active = false where id = '${A12}'`);
const A14 = u();
await db.exec(`insert into auth.users (id, email) values ('${A14}', 'ia14@x.com')`);
await db.query(`select link_institution_admin('${A14}', 'IA Six', '${I1}', '${SA1}')`);
check("a deactivated admin keeps A00102 and the number is never reused (next → A00104)",
  (await idOf(A12)) === "A00102" && (await idOf(A14)) === "A00104", `${await idOf(A12)} ${await idOf(A14)}`);
await db.exec(`update admin_id_counters set last = 99 where scope = 'A:${I2}'`);
const A2x = u();
await db.exec(`insert into auth.users (id, email) values ('${A2x}', 'full@x.com')`);
let r = await db.query(`select link_institution_admin('${A2x}', 'IA Full', '${I2}', '${SA1}')`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("100th admin of one institution → admin_id_full (nothing written)", !r.ok && /admin_id_full/.test(r.err) &&
  (await db.query(`select count(*)::int n from profiles where id = '${A2x}'`)).rows[0].n === 0, errOf(r));

// ═════════ format, uniqueness, immutability ═════════
r = await db.query(`update profiles set login_id = 'A00199' where id = '${A11}'`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("login_id is immutable, even for the table owner", !r.ok && /immutable/.test(r.err), errOf(r));
const X = u();
await db.exec(`insert into auth.users (id, email) values ('${X}', 'x@x.com')`);
r = await db.query(`insert into profiles (id, full_name, role, login_id) values ('${X}', 'Bad', 'super_admin', 'X1')`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("bad format refused", !r.ok && /login_id_format/.test(r.err), errOf(r));
r = await db.query(`insert into profiles (id, full_name, role, login_id) values ('${X}', 'Dup', 'super_admin', 'S01')`).then(() => ({ ok: true }), (e) => ({ ok: false, err: e.message }));
check("duplicate ID refused", !r.ok && /login_id_key|duplicate/.test(r.err), errOf(r));
check("ID cannot collide with an 8-digit student ID (always starts with A or S)",
  (await db.query(`select count(*)::int n from profiles where login_id ~ '^[0-9]+$'`)).rows[0].n === 0);

// ═════════ login_prepare (service role) ═════════
const prep = async (login, ip = "ip-hash-aaaaaaaaaaaaaaaa1") => {
  const x = await as("service_role", null, `select allowed, email from login_prepare(${login === null ? "null" : `'${login}'`}, '${ip}')`);
  return x.ok ? x.rows[0] : { err: x.err };
};
const rec = (login, ok, ip = "ip-hash-aaaaaaaaaaaaaaaa1") => as("service_role", null, `select login_record('${login}', '${ip}', ${ok})`);
let p = await prep("A00101");
check("ID A00101 → its Auth email", p.allowed === true && p.email === "ia1@x.com", JSON.stringify(p));
p = await prep(" a00 101 ");
check("lower case and spaces are fine (' a00 101 ')", p.email === "ia1@x.com", JSON.stringify(p));
p = await prep("A00103");
check("an admin without a real email → its synthetic Auth email", p.email === "a00103@admin.cms.invalid", JSON.stringify(p));
p = await prep("S01");
check("Super Admin S01 → email", p.email === "owner@x.com", JSON.stringify(p));
p = await prep("A99999");
check("unknown ID → allowed, no email (the app answers like a wrong password)", p.allowed === true && p.email === null, JSON.stringify(p));
p = await prep("A00102");
check("deactivated admin → no email", p.allowed === true && p.email === null, JSON.stringify(p));
p = await prep("01262778");
check("a student-style number → no email", p.email === null, JSON.stringify(p));
p = await prep("IA1@X.COM");
check("email path (transition): any case → the admin's email", p.email === "ia1@x.com", JSON.stringify(p));
p = await prep("ia2@x.com");
check("email path: deactivated admin → no email", p.email === null, JSON.stringify(p));
p = await prep(null);
check("empty login → no email", p.allowed === true && p.email === null, JSON.stringify(p));

// ═════════ throttle ═════════
for (let i = 0; i < 4; i++) await rec("A00104", false);
p = await prep("A00104");
check("4 failures on one ID → still allowed", p.allowed === true && p.email === "ia14@x.com", JSON.stringify(p));
await rec("a00104", false);
p = await prep("A00104");
check("5th failure (typed in lower case) → that ID is blocked, no email returned", p.allowed === false && p.email === null, JSON.stringify(p));
p = await prep("A00103");
check("another ID from the same IP (5 failures < 20) → allowed", p.allowed === true, JSON.stringify(p));
p = await prep("A77777");
await rec("A77777", false); await rec("A77777", false); await rec("A77777", false); await rec("A77777", false); await rec("A77777", false);
p = await prep("A77777");
check("an ID that does not exist is blocked the same way (no hint that it does not exist)", p.allowed === false, JSON.stringify(p));
await db.exec(`update login_attempts set at = at - interval '16 minutes' where key_kind = 'id'`);
p = await prep("A00104");
check("after 15 minutes the ID is open again", p.allowed === true && p.email === "ia14@x.com", JSON.stringify(p));
await db.exec(`delete from login_attempts`);
for (let i = 0; i < 20; i++) await rec(`A5${String(i).padStart(4, "0")}`, false, "ip-hash-bbbbbbbbbbbbbbbb2");
p = await prep("A00101", "ip-hash-bbbbbbbbbbbbbbbb2");
check("20 failures from one IP → that IP is blocked for every ID", p.allowed === false, JSON.stringify(p));
p = await prep("A00101", "ip-hash-cccccccccccccccc3");
check("the same ID from another IP → allowed", p.allowed === true && p.email === "ia1@x.com", JSON.stringify(p));
await rec("A00201", false); await rec("A00201", false); await rec("A00201", false);
await rec("A00201", true);
const left = (await db.query(`select count(*)::int n from login_attempts where key_kind = 'id' and key_hash = encode(sha256(convert_to('A00201', 'UTF8')), 'hex')`)).rows[0].n;
check("a successful sign-in clears that ID's failures", left === 0, left);
check("the typed ID is stored only as a hash, never as text",
  (await db.query(`select count(*)::int n from login_attempts where key_hash like '%A00%' or key_hash like '%@%'`)).rows[0].n === 0);
await db.exec(`insert into login_attempts (key_kind, key_hash, at) values ('id', 'old-hash-0000000000001', now() - interval '25 hours')`);
await rec("A00101", false);
check("rows older than 24 hours are removed on the next record",
  (await db.query(`select count(*)::int n from login_attempts where key_hash = 'old-hash-0000000000001'`)).rows[0].n === 0);

// ═════════ access ═════════
for (const role of ["anon", "authenticated"]) {
  r = await as(role, SA1, `select * from login_prepare('A00101', 'ip-hash-aaaaaaaaaaaaaaaa1')`);
  check(`${role} cannot call login_prepare`, !r.ok && /permission denied/.test(r.err), errOf(r));
  r = await as(role, SA1, `select login_record('A00101', 'ip-hash-aaaaaaaaaaaaaaaa1', true)`);
  check(`${role} cannot call login_record`, !r.ok && /permission denied/.test(r.err), errOf(r));
  r = await as(role, SA1, `select count(*) from login_attempts`);
  check(`${role} cannot read login_attempts`, !r.ok && /permission denied/.test(r.err), errOf(r));
  r = await as(role, SA1, `select count(*) from admin_id_counters`);
  check(`${role} cannot read admin_id_counters`, !r.ok && /permission denied/.test(r.err), errOf(r));
  r = await as(role, SA1, `select _next_admin_serial('S')`);
  check(`${role} cannot take a serial`, !r.ok && /permission denied/.test(r.err), errOf(r));
}
r = await as("authenticated", A11, `update profiles set login_id = 'A00109' where id = '${A11}'`);
check("an admin cannot change its own ID (no UPDATE grant)", !r.ok, errOf(r));
r = await as("authenticated", A11, `select login_id from profiles where id = '${A11}'`);
check("an admin reads its own ID", r.ok && r.rows[0]?.login_id === "A00101", errOf(r));
r = await as("authenticated", A11, `select count(*)::int n from profiles where login_id is not null`);
check("an Institution Admin sees only its own row (RLS unchanged)", r.ok && r.rows[0].n === 1, errOf(r));

// ═════════ Admin management ═════════
r = await as("authenticated", SA1, `select admin_list('all', 'a001') l`);
const rows = r.rows?.[0]?.l?.rows ?? [];
check("admin_list: search by ID 'a001' finds DMC-001's four admins", r.ok && rows.length === 4 && rows.every((x) => x.login_id.startsWith("A001")), errOf(r));
r = await as("authenticated", SA1, `select admin_list('super') l`);
check("admin_list rows carry login_id", r.ok && r.rows[0].l.rows.map((x) => x.login_id).sort().join() === "S01,S02,S03,S04", errOf(r));
r = await as("authenticated", A11, `select admin_list('all') l`);
check("admin_list stays Super Admin only", !r.ok, errOf(r));

console.log(`\nadmin-login-id: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
