// Real sign-in test for phase 6g (migration 037 + the login action): the running app, a real Supabase Auth (GoTrue),
// real cookies, a real browser. Nothing is mocked. LOCAL Supabase stack only (`npx supabase start`).
//
//   1. Start the stack and apply the migrations to it (only to localhost).
//   2. Start the app against it, with a throwaway salt:
//        NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=… SUPABASE_SERVICE_ROLE_KEY=… \
//        NEXT_PUBLIC_SITE_URL=http://localhost:3100 LOGIN_HASH_SALT=local-test-salt-0123456789 npx next dev -p 3100
//   3. AUTH_TEST_APP=http://localhost:3100 AUTH_TEST_URL=http://127.0.0.1:54321 AUTH_TEST_SERVICE_KEY=… \
//        AUTH_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:auth-login
//
// Guards: every URL must be localhost / 127.0.0.1 — never staging, never production (rule 9). The test adds its own
// throwaway institution and accounts (random names) to that local database and leaves them there.
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";

const env = (k) => { const v = process.env[k]; if (!v) { console.error(`Set ${k} (local stack only).`); process.exit(2); } return v; };
const APP = env("AUTH_TEST_APP"), URL_ = env("AUTH_TEST_URL"), SERVICE = env("AUTH_TEST_SERVICE_KEY"), DB = env("AUTH_TEST_DB_URL");
for (const u of [APP, URL_, DB]) {
  const h = new URL(u).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(h)) { console.error(`Refusing: ${h} is not local.`); process.exit(2); }
}
let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
catch { console.error("This test needs Playwright + Chromium (see supabase/tests/storage/media-storage.test.mjs)."); process.exit(2); }

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 400))); };
const db = new pg.Client({ connectionString: DB }); await db.connect();
const q = async (sql, args) => (await db.query(sql, args)).rows;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = randomBytes(3).toString("hex");
const pw = (s) => `Pw-${s}-${randomBytes(6).toString("base64url")}`;

// English UI, so the checks read the messages from en.json.
const en = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../../../src/i18n/messages/en.json", import.meta.url), "utf8"));
const MSG = { wrong: en.auth.invalidCredentials, blocked: en.auth.tooManyAttempts };

// ── fixtures: one institution, one Super Admin (password set), through the same functions the app uses ──
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const code = `${L[randomBytes(1)[0] % 26]}${L[randomBytes(1)[0] % 26]}${L[randomBytes(1)[0] % 26]}-0${String(10 + (randomBytes(1)[0] % 90))}`;
const instId = (await q(`insert into institutions (name, code) values ($1, $2) returning id`, [`Login Test ${tag}`, code]))[0].id;
const saEmail = `sa-${tag}@example.com`, saPw = pw("sa");
const { data: saU, error: saErr } = await admin.auth.admin.createUser({ email: saEmail, password: saPw, email_confirm: true });
if (saErr) { console.error("createUser failed:", saErr.message); process.exit(1); }
const saId = (await q(`insert into profiles (id, full_name, role, password_set_at) values ($1, $2, 'super_admin', now()) returning login_id`,
  [saU.user.id, `Owner ${tag}`]))[0].login_id;
check("fixture: the new Super Admin got an S-ID from the database", /^S[0-9]{2}$/.test(saId), saId);
await q(`delete from login_attempts`);

const browser = await chromium.launch();
const ctxFor = async (ip) => {
  const c = await browser.newContext({ extraHTTPHeaders: ip ? { "x-forwarded-for": ip } : {} });
  await c.addCookies([{ name: "kosh-lang", value: "en", url: APP }]);
  return c;
};
async function signIn(page, login, password) {
  await page.goto(`${APP}/login`);
  await page.fill('input[name="login"]', login);
  await page.fill('input[name="password"]', password);
  await Promise.all([page.waitForLoadState("networkidle"), page.click('button[type="submit"]')]);
  await page.waitForTimeout(300);
  const alert = await page.locator(".auth-err").textContent().catch(() => null);
  return { url: new URL(page.url()).pathname, alert: alert?.trim() ?? null };
}

// ═════════ 1. Super Admin signs in by ID (lower case, spaces) ═════════
let ctx = await ctxFor("198.51.100.10"), page = await ctx.newPage();
let r = await signIn(page, ` ${saId.toLowerCase()} `, saPw);
check(`Super Admin signs in with " ${saId.toLowerCase()} " (case and spaces ignored)`, !r.alert && !r.url.startsWith("/login"), JSON.stringify(r));

// ═════════ 2. invite an Institution Admin WITHOUT email: synthetic Auth email, ID shown with the link ═════════
await page.goto(`${APP}/admins`);
await page.fill('.am-invite input[name="fullName"]', `Admin ${tag}`);
await page.selectOption('.am-invite select[name="institutionId"]', instId);
await Promise.all([page.waitForSelector(".lm-idv", { timeout: 30000 }), page.click('.am-invite button[type="submit"]')]);
const iaId = (await page.locator(".lm-idv").textContent())?.trim();
const link = await page.locator('input[aria-label="Link"]').inputValue();
const num = code.slice(-3);
check(`invite without email → the modal shows ID A${num}01`, iaId === `A${num}01`, iaId);
check("…and a one-time link to /auth/confirm", link.startsWith(`${APP}/auth/confirm`) || link.includes("/auth/confirm"), link.slice(0, 80));
const iaRow = (await q(`select p.id, p.login_id, u.email from profiles p join auth.users u on u.id = p.id where p.login_id = $1`, [iaId]))[0];
check("the admin's Auth email is the hidden synthetic one (GoTrue accepted it)", /^u-[0-9a-f]{16}@admin\.cms\.invalid$/.test(iaRow?.email ?? ""), iaRow?.email);
const shown = await page.locator(".modal, [role=dialog]").first().textContent();
check("the synthetic email is never shown in the modal", !shown?.includes("admin.cms.invalid"), shown?.slice(0, 200));
await ctx.close();

// ═════════ 3. the new admin opens the link, chooses a password, then signs in by ID ═════════
const iaPw = pw("ia");
ctx = await ctxFor("198.51.100.20"); page = await ctx.newPage();
await page.goto(link);
await Promise.all([page.waitForURL(/set-password/, { timeout: 30000 }), page.click('button[type="submit"]')]);
const sub = await page.locator("body").textContent();
check("set-password page names the account by its ID, not the synthetic email", sub.includes(iaId) && !sub.includes("admin.cms.invalid"));
await page.fill('input[name="password"]', iaPw); await page.fill('input[name="confirm"]', iaPw);
await Promise.all([page.waitForURL((u) => !/set-password/.test(u.pathname), { timeout: 30000 }), page.click('button[type="submit"]')]);
check("password chosen → lands in the app", !new URL(page.url()).pathname.startsWith("/login"), page.url());
await ctx.clearCookies(); await ctx.addCookies([{ name: "kosh-lang", value: "en", url: APP }]);
r = await signIn(page, iaId, iaPw);
check(`Institution Admin signs in with ${iaId} + password`, !r.alert && r.url !== "/login", JSON.stringify(r));
const settings = await (await page.goto(`${APP}/account/settings`)).text();
check("own Settings shows the admin ID", settings.includes(iaId));
await ctx.close();

// ═════════ 4. wrong password / unknown ID: the same message ═════════
ctx = await ctxFor("198.51.100.30"); page = await ctx.newPage();
const wrongPw = await signIn(page, iaId, "not-the-password");
const unknown = await signIn(page, "A99999", "not-the-password");
const unknownSa = await signIn(page, "S99", iaPw);
check("wrong password → generic message", wrongPw.alert === MSG.wrong, JSON.stringify(wrongPw));
check("unknown ID → exactly the same message", unknown.alert === MSG.wrong && unknownSa.alert === MSG.wrong, JSON.stringify([unknown, unknownSa]));
check("a student-style number gets the same message", (await signIn(page, "01262778", "x")).alert === MSG.wrong);
await ctx.close();

// ═════════ 5. throttle per ID: 5 failures (any IP) → blocked even with the right password ═════════
await q(`delete from login_attempts`);
for (let i = 0; i < 5; i++) {
  ctx = await ctxFor(`203.0.113.${50 + i}`); page = await ctx.newPage();
  await signIn(page, iaId, `wrong-${i}`); await ctx.close();
}
ctx = await ctxFor("203.0.113.99"); page = await ctx.newPage();
r = await signIn(page, iaId, iaPw);
check("after 5 failures on one ID from 5 IPs, the right password is refused with the 'too many' message", r.alert === MSG.blocked && r.url === "/login", JSON.stringify(r));
r = await signIn(page, saId, saPw);
check("…while another ID still signs in", !r.alert, JSON.stringify(r));
await ctx.close();
await q(`update login_attempts set at = at - interval '16 minutes'`);
ctx = await ctxFor("203.0.113.99"); page = await ctx.newPage();
r = await signIn(page, iaId, iaPw);
check("after 15 minutes the ID signs in again", !r.alert, JSON.stringify(r));
await ctx.close();

// ═════════ 6. throttle per IP: 20 failures from one IP → every ID blocked from that IP ═════════
await q(`delete from login_attempts`);
ctx = await ctxFor("192.0.2.77"); page = await ctx.newPage();
for (let i = 0; i < 20; i++) await signIn(page, `A9${String(i).padStart(4, "0")}`, "x");
r = await signIn(page, saId, saPw);
check("20 failures from one IP → the right password is refused from that IP", r.alert === MSG.blocked, JSON.stringify(r));
await ctx.close();
ctx = await ctxFor("192.0.2.78"); page = await ctx.newPage();
r = await signIn(page, saId, saPw);
check("…the same account from another IP signs in", !r.alert, JSON.stringify(r));
await ctx.close();
const raw = await q(`select count(*)::int n from login_attempts where key_hash like '%192.0.2%' or key_hash like '%A9%'`);
check("login_attempts holds hashes only (no raw IP, no typed ID)", raw[0].n === 0, raw[0].n);

// ═════════ 7. email sign-in still works during the transition (AUTH_LOGIN_EMAIL not off) ═════════
await q(`delete from login_attempts`);
ctx = await ctxFor("198.51.100.40"); page = await ctx.newPage();
r = await signIn(page, saEmail.toUpperCase(), saPw);
if (process.env.AUTH_TEST_EMAIL_OFF === "1") { // run with the app started with AUTH_LOGIN_EMAIL=off
  check("AUTH_LOGIN_EMAIL=off: the right email + password is refused with the generic message", r.alert === MSG.wrong, JSON.stringify(r));
  r = await signIn(page, saId, saPw);
  check("AUTH_LOGIN_EMAIL=off: the admin ID still signs in", !r.alert, JSON.stringify(r));
} else check("Super Admin signs in with the email (any case) while email sign-in is on", !r.alert, JSON.stringify(r));
await ctx.close();

// ═════════ 8. a deactivated admin cannot sign in (same generic message) ═════════
const iaUser = iaRow.id;
await q(`update profiles set is_active = false, status_reason = 'login test' where id = $1`, [iaUser]);
const { error: banErr } = await admin.auth.admin.updateUserById(iaUser, { ban_duration: "876000h" });
check("fixture: ban applied (as setAdminActive does)", !banErr, banErr?.message);
ctx = await ctxFor("198.51.100.50"); page = await ctx.newPage();
r = await signIn(page, iaId, iaPw);
check("deactivated admin with the right password → generic message, stays on /login", r.alert === MSG.wrong && r.url === "/login", JSON.stringify(r));
await ctx.close();
// …and even straight against Supabase Auth with the synthetic email, the ban holds.
const anonish = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const direct = await anonish.auth.signInWithPassword({ email: iaRow.email, password: iaPw });
check("…and Supabase Auth itself refuses the banned account", !!direct.error, direct.error?.message);

// ═════════ 9. reset link for an admin without email (the flow is unchanged) ═════════
const rec = await admin.auth.admin.generateLink({ type: "recovery", email: iaRow.email });
check("a recovery link can be made for the synthetic email (no mail is sent in link mode)", !rec.error && !!rec.data?.properties?.hashed_token, rec.error?.message);

await browser.close();
await db.end();
console.log(`\nadmin-login (real Auth): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
