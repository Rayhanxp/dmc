// Migration 033 (6d, docs/plans/phase-6d-profile-settings.md): own name, CMS logo, institution info.
//  - set_my_name: any active admin, own name only, 2–100 characters, audited (profile_rename, from/to).
//  - platform_settings: one row, readable by signed-in users, never written directly; set/clear_platform_logo are the
//    Super Admin's only, check the file exists, audit, and return the old path for the server to delete.
//  - update_institution_info: Super Admin only; code / status / logo untouched; duplicate EIIN refused; audit lists
//    only the changed fields.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon, service_role; grant usage on schema public to anon, authenticated, service_role;`);
const dir = new URL("../migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
await db.exec(readFileSync(new URL("./storage-stub.sql", import.meta.url), "utf8"));
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(dir + f, "utf8"));

const A = crypto.randomUUID(), B = crypto.randomUUID(), SA = crypto.randomUUID(), SA2 = crypto.randomUUID(), OFF = crypto.randomUUID();
const IA = "00000000-0000-0000-0000-00000000000a", IB = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
 insert into auth.users(id,email) values ('${A}','a'),('${B}','b'),('${SA}','s'),('${SA2}','s2'),('${OFF}','o');
 insert into profiles(id,full_name,role) values ('${A}','Kamal Hossain','institution_admin'),('${B}','B Admin','institution_admin'),
   ('${SA}','Owner','super_admin'),('${SA2}','Partner','super_admin'),('${OFF}','Old Admin','institution_admin');
 insert into institutions(id,name,code,address,eiin) values ('${IA}','Inst A','AAA-001','Dhaka','123456'),('${IB}','Inst B','BBB-002','Mirpur','654321');
 insert into institution_admins values ('${A}','${IA}'),('${B}','${IB}'),('${OFF}','${IA}');
 update profiles set is_active = false where id = '${OFF}';`);
async function as(uid, sql, role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ""}', false);`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; } catch (e) { return { ok: false, err: e.message }; } finally { await db.exec("reset role"); }
}
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 600))); };
const errOf = (r) => (r.ok ? "ok " + JSON.stringify(r.rows).slice(0, 300) : r.err);
const q1 = async (sql) => (await db.query(sql)).rows[0];
const lastAudit = (action) => q1(`select actor_id, institution_id, entity, entity_id, details from audit_logs where action = '${action}' order by id desc limit 1`);
const count = async (action) => (await q1(`select count(*)::int n from audit_logs where action = '${action}'`)).n;
const name = async (id) => (await q1(`select full_name from profiles where id = '${id}'`)).full_name;
const u = () => crypto.randomUUID();
const file = async (path) => db.exec(`insert into storage.objects (bucket_id, name) values ('media', '${path}')`);
let r;

// ═════════ set_my_name ═════════
r = await as(SA, `select set_my_name('  Rayhan   Ahmed ')`);
check("SA renames self (spaces trimmed and collapsed)", r.ok && (await name(SA)) === "Rayhan Ahmed", errOf(r));
let a = await lastAudit("profile_rename");
check("…audited profile_rename from/to, actor = self, no institution", a.actor_id === SA && a.institution_id === null && a.entity_id === SA
  && a.details.from === "Owner" && a.details.to === "Rayhan Ahmed", JSON.stringify(a));
r = await as(A, `select set_my_name('কামাল হোসেন')`);
check("IA renames self (Bengali allowed)", r.ok && (await name(A)) === "কামাল হোসেন", errOf(r));
a = await lastAudit("profile_rename");
check("…audit carries the IA's institution", a.actor_id === A && a.institution_id === IA && a.details.from === "Kamal Hossain", JSON.stringify(a));
r = await as(A, `select set_my_name('কামাল হোসেন')`);
check("same name again: no_change", !r.ok && /no_change/.test(r.err), errOf(r));
r = await as(A, `select set_my_name('K')`);
check("1 character: invalid_name", !r.ok && /invalid_name/.test(r.err), errOf(r));
r = await as(A, `select set_my_name('${"x".repeat(101)}')`);
check("101 characters: invalid_name", !r.ok && /invalid_name/.test(r.err), errOf(r));
r = await as(A, `select set_my_name('${"x".repeat(100)}')`);
check("100 characters: ok", r.ok, errOf(r));
r = await as(A, `select set_my_name(null)`);
check("null: invalid_name", !r.ok && /invalid_name/.test(r.err), errOf(r));
r = await as(OFF, `select set_my_name('Back Again')`);
check("an inactive admin cannot rename self", !r.ok && /forbidden/.test(r.err) && (await name(OFF)) === "Old Admin", errOf(r));
r = await as(null, `select set_my_name('Nobody')`);
check("no session: forbidden", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, `select set_my_name('Nobody')`, "anon");
check("anon cannot call set_my_name", !r.ok, errOf(r));
check("only the caller's own row changed (B and SA2 untouched)", (await name(B)) === "B Admin" && (await name(SA2)) === "Partner");
r = await as(A, `update profiles set full_name = 'Direct' where id = '${A}' returning id`);
check("direct profile update refused", !r.ok || r.rows.length === 0, errOf(r));
const sig = await q1(`select pg_get_function_identity_arguments('set_my_name'::regproc) args`);
check("set_my_name takes only the name (no user id: own name only)", sig.args === "p_full_name text", sig.args);

// ═════════ platform_settings + CMS logo ═════════
check("platform_settings has exactly one row, empty logo", (await q1(`select count(*)::int n, max(logo_path) p from platform_settings`)).n === 1);
r = await as(A, `select logo_path from platform_settings`);
check("IA can read platform_settings", r.ok && r.rows.length === 1, errOf(r));
r = await as(null, `select logo_path from platform_settings`, "anon");
check("anon cannot read platform_settings", !r.ok, errOf(r));
for (const [who, uid] of [["SA", SA], ["IA", A]]) {
  r = await as(uid, `update platform_settings set logo_path = 'platform/x.webp' returning id`);
  check(`${who}: direct update refused`, !r.ok || r.rows.length === 0, errOf(r));
  r = await as(uid, `insert into platform_settings (id) values (true)`);
  check(`${who}: direct insert refused`, !r.ok, errOf(r));
  r = await as(uid, `delete from platform_settings returning id`);
  check(`${who}: direct delete refused`, !r.ok || r.rows.length === 0, errOf(r));
}
const p1 = `platform/${u()}.webp`, p2 = `platform/${u()}.jpg`;
r = await as(SA, `select set_platform_logo('${p1}')`);
check("file not uploaded yet: file_missing", !r.ok && /file_missing/.test(r.err), errOf(r));
await file(p1); await file(p2);
await file(`logos/${IA}/${u()}.webp`);
r = await as(SA, `select set_platform_logo('logos/${IA}/${u()}.webp')`);
check("a path outside platform/: invalid_path", !r.ok && /invalid_path/.test(r.err), errOf(r));
r = await as(SA, `select set_platform_logo('platform/../x.webp')`);
check("a crafted path: invalid_path", !r.ok && /invalid_path/.test(r.err), errOf(r));
r = await as(A, `select set_platform_logo('${p1}')`);
check("IA cannot set the CMS logo", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select set_platform_logo('${p1}') x`);
check("SA sets the CMS logo; no old file", r.ok && JSON.stringify(r.rows[0].x.old) === "[]", errOf(r));
const ps = await q1(`select logo_path, updated_by from platform_settings`);
check("…stored with who changed it", ps.logo_path === p1 && ps.updated_by === SA, JSON.stringify(ps));
check("…audited platform_logo_set (no institution)", (await count("platform_logo_set")) === 1 && (await lastAudit("platform_logo_set")).institution_id === null);
r = await as(SA2, `select set_platform_logo('${p2}') x`);
check("another SA replaces it; the old path comes back for deletion", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([p1]), errOf(r));
check("…audited platform_logo_replace", (await count("platform_logo_replace")) === 1);
r = await as(A, `select logo_path from platform_settings`);
check("IA sees the new path", r.ok && r.rows[0].logo_path === p2, errOf(r));
r = await as(A, `select clear_platform_logo()`);
check("IA cannot remove the CMS logo", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(SA, `select clear_platform_logo() x`);
check("SA removes it; the old path comes back", r.ok && JSON.stringify(r.rows[0].x.old) === JSON.stringify([p2]), errOf(r));
check("…logo is empty and platform_logo_remove audited", (await q1(`select logo_path from platform_settings`)).logo_path === null && (await count("platform_logo_remove")) === 1);
r = await as(SA, `select clear_platform_logo()`);
check("remove again: no_photo", !r.ok && /no_photo/.test(r.err), errOf(r));

// ═════════ update_institution_info ═════════
const inst = (id) => q1(`select name, name_bn, code, address, phone, eiin, board_college_code, established_year, status, logo_path from institutions where id = '${id}'`);
const before = await inst(IA);
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', 'ঢাকা ম্যানেজমেন্ট কলেজ', 'Dhaka', '01712 345678', '123456', null, 1998)`);
check("SA updates an institution's info", r.ok, errOf(r));
const after = await inst(IA);
check("…new values stored", after.name === "Dhaka Management College" && after.name_bn === "ঢাকা ম্যানেজমেন্ট কলেজ" && after.phone === "01712 345678"
  && after.established_year === 1998, JSON.stringify(after));
check("…code, status and logo unchanged", after.code === before.code && after.status === before.status && after.logo_path === before.logo_path, JSON.stringify(after));
a = await lastAudit("institution_update");
check("…audit lists ONLY the changed fields, from → to", JSON.stringify(Object.keys(a.details).sort()) === JSON.stringify(["established_year", "name", "name_bn", "phone"])
  && a.details.name.from === "Inst A" && a.details.name.to === "Dhaka Management College" && a.details.phone.from === null
  && a.institution_id === IA && a.actor_id === SA, JSON.stringify(a));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', 'ঢাকা ম্যানেজমেন্ট কলেজ', 'Dhaka', '01712 345678', '123456', null, 1998)`);
check("nothing changed: no_change (no audit row)", !r.ok && /no_change/.test(r.err) && (await count("institution_update")) === 1, errOf(r));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', null, 'Dhaka', null, '654321', null, null)`);
check("EIIN of another institution: eiin_taken", !r.ok && /eiin_taken/.test(r.err), errOf(r));
check("…and nothing changed", JSON.stringify(await inst(IA)) === JSON.stringify(after));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', null, 'Dhaka', null, '12AB', null, null)`);
check("bad EIIN format: invalid_eiin", !r.ok && /invalid_eiin/.test(r.err), errOf(r));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', null, 'Dhaka', 'abc', '123456', null, null)`);
check("bad phone: invalid_phone", !r.ok && /invalid_phone/.test(r.err), errOf(r));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', null, 'Dhaka', null, '123456', null, 1700)`);
check("year out of range: invalid_year", !r.ok && /invalid_year/.test(r.err), errOf(r));
r = await as(SA, `select update_institution_info('${IA}', 'DM', null, 'Dhaka', null, null, null, null)`);
check("name under 3 characters: name_required", !r.ok && /name_required/.test(r.err), errOf(r));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', null, '', null, null, null, null)`);
check("empty address: address_required", !r.ok && /address_required/.test(r.err), errOf(r));
r = await as(SA, `select update_institution_info('${u()}', 'Some College', null, 'Dhaka', null, null, null, null)`);
check("unknown institution: not_found", !r.ok && /not_found/.test(r.err), errOf(r));
r = await as(A, `select update_institution_info('${IA}', 'Renamed by IA', null, 'Dhaka', null, null, null, null)`);
check("IA cannot update even their own institution (option a)", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(B, `select update_institution_info('${IA}', 'Renamed by B', null, 'Dhaka', null, null, null, null)`);
check("another IA cannot update it", !r.ok && /forbidden/.test(r.err), errOf(r));
r = await as(null, `select update_institution_info('${IA}', 'Anon', null, 'Dhaka', null, null, null, null)`, "anon");
check("anon cannot call it", !r.ok, errOf(r));
r = await as(SA, `update institutions set name = 'Direct' where id = '${IA}' returning id`);
check("direct institution update refused, even for SA", !r.ok || r.rows.length === 0, errOf(r));
check("…info still as the SA saved it", JSON.stringify(await inst(IA)) === JSON.stringify(after));
r = await as(SA, `select update_institution_info('${IA}', 'Dhaka Management College', null, 'Dhaka', null, '123456', null, null)`);
a = await lastAudit("institution_update");
check("clearing fields is audited as to = null", r.ok && a.details.name_bn.to === null && a.details.phone.to === null && a.details.established_year.to === null, JSON.stringify(a));
const sig2 = await q1(`select pg_get_function_identity_arguments('update_institution_info'::regproc) args`);
check("update_institution_info has no code / status / logo argument", !/code text|status|logo/.test(sig2.args.replace("p_board_code text", "")), sig2.args);

// ═════════ function flags ═════════
const flags = (await db.query(`select p.proname, p.prosecdef, p.provolatile, p.proconfig from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname in ('set_my_name','set_platform_logo','clear_platform_logo','update_institution_info') order by 1`)).rows;
check("the four functions are SECURITY DEFINER, volatile, with a fixed search_path", flags.length === 4
  && flags.every((f) => f.prosecdef && f.provolatile === "v" && (f.proconfig ?? []).some((c) => c.startsWith("search_path="))), JSON.stringify(flags));
const grants = (await db.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('set_my_name','set_platform_logo','clear_platform_logo','update_institution_info')`)).rows;
check("anon cannot execute any of them; authenticated can", grants.every((g) => !g.anon && g.auth), JSON.stringify(grants));
const rls = await q1(`select relrowsecurity from pg_class where oid = 'public.platform_settings'::regclass`);
check("platform_settings has RLS on", rls.relrowsecurity === true);

// ═════════ 034: the server reads the CMS logo path with the service role (src/lib/media/platform.ts) ═════════
// Regression (after the 6d merge): 033 granted SELECT to authenticated only. A local Supabase stack hides that (its
// default privileges give service_role every new table); the production project has no such default, so the cached
// read failed with "permission denied for table platform_settings", the shells got null and a saved CMS logo never
// appeared. This harness, like production, has no default privileges.
check("service_role may SELECT platform_settings (explicit grant, 034)",
  (await q1(`select has_table_privilege('service_role', 'public.platform_settings', 'select') ok`)).ok === true);
await db.exec(`update platform_settings set logo_path = 'platform/00000000-0000-4000-8000-000000000001.webp' where id`);
const svc = await as(null, `select logo_path from platform_settings`, "service_role");
check("the service role reads the CMS logo path (what the shells show)", svc.ok && svc.rows[0]?.logo_path?.startsWith("platform/"), errOf(svc));
const svcW = await as(null, `update platform_settings set logo_path = null where id`, "service_role");
check("…but cannot change it (writes stay in set_platform_logo / clear_platform_logo)", !svcW.ok, errOf(svcW));
check("anon still cannot read platform_settings", !(await as(null, `select logo_path from platform_settings`, "anon")).ok);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
