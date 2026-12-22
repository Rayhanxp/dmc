// Logout regression test (security): the running app, a real Supabase Auth (GoTrue), real cookies, a real browser.
// Nothing is mocked. LOCAL Supabase stack only — same setup as admin-login.test.mjs (see its header):
//
//   AUTH_TEST_APP=http://localhost:3100 AUTH_TEST_URL=http://127.0.0.1:54321 AUTH_TEST_SERVICE_KEY=… \
//     AUTH_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:auth-logout
//
// Bug it guards: the Logout item sat in the user menu, which closed (unmounted) on click before the browser sent the
// form, so the browser dropped it ("Form submission canceled because the form is not connected"): the session stayed,
// and another role could not sign in in the same browser. Before the fix, checks 1–4 fail.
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
catch { console.error("This test needs Playwright + Chromium."); process.exit(2); }

let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + String(x).slice(0, 300))); };
const db = new pg.Client({ connectionString: DB }); await db.connect();
const q = async (sql, args) => (await db.query(sql, args)).rows;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = randomBytes(3).toString("hex");
const pw = (s) => `Pw-${s}-${randomBytes(6).toString("base64url")}`;

// ── fixtures: one institution, one Super Admin, one Institution Admin (passwords set), random names ──
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const code = `${L[randomBytes(1)[0] % 26]}${L[randomBytes(1)[0] % 26]}${L[randomBytes(1)[0] % 26]}-0${String(10 + (randomBytes(1)[0] % 90))}`;
const instId = (await q(`insert into institutions (name, code) values ($1, $2) returning id`, [`Logout Test ${tag}`, code]))[0].id;
async function account(role, name) {
  const password = pw(role);
  const { data, error } = await admin.auth.admin.createUser({ email: `${role}-lo-${tag}@example.com`, password, email_confirm: true });
  if (error) { console.error("createUser failed:", error.message); process.exit(1); }
  const id = data.user.id;
  await q(`insert into profiles (id, full_name, role, password_set_at) values ($1, $2, $3, now())`, [id, name, role]);
  if (role === "institution_admin") await q(`insert into institution_admins (user_id, institution_id) values ($1, $2)`, [id, instId]);
  const loginId = (await q(`select login_id from profiles where id = $1`, [id]))[0].login_id;
  return { id, loginId, password };
}
const sa = await account("super_admin", `Owner ${tag}`);
const ia = await account("institution_admin", `Admin ${tag}`);
await q(`delete from login_attempts`);

const browser = await chromium.launch();
const newCtx = async (mobile = false) => {
  const c = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
  await c.addCookies([{ name: "kosh-lang", value: "en", url: APP }]);
  return c;
};
const authCookies = async (c) => (await c.cookies()).filter((k) => k.name.startsWith("sb-"));
const path = (p) => new URL(p.url()).pathname;
async function signIn(page, who) {
  await page.goto(`${APP}/login`);
  await page.fill('input[name="login"]', who.loginId);
  await page.fill('input[name="password"]', who.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => {}), page.click('button[type="submit"]')]);
  await page.waitForLoadState("networkidle");
  return path(page);
}
const loginFormVisible = (page) => page.locator('input[name="login"]').isVisible().catch(() => false);
async function logoutDesktop(page) {
  await page.click(".um");
  await Promise.all([page.waitForURL(/\/login/, { timeout: 15000 }).catch(() => {}), page.click('[role="menu"] button[type="submit"]')]);
  await page.waitForLoadState("networkidle");
}

// ═════════ 1–4. Super Admin: login → Logout (user menu) → login page, no session, Back shows nothing ═════════
let ctx = await newCtx(), page = await ctx.newPage();
check("Super Admin signs in → /overview", (await signIn(page, sa)) === "/overview", path(page));
await page.goto(`${APP}/institutions`); await page.waitForLoadState("networkidle");
await logoutDesktop(page);
check("1. Logout (user menu) shows the LOGIN page with the form", path(page) === "/login" && await loginFormVisible(page), path(page));
check("2. no Supabase auth cookie is left in the browser", (await authCookies(ctx)).length === 0, (await authCookies(ctx)).map((c) => c.name));
await page.goBack(); await page.waitForLoadState("networkidle");
const backBody = await page.locator("body").innerText();
check("3. browser Back does not reveal the protected page (→ login)", path(page) === "/login" && !backBody.includes(`Owner ${tag}`), `${path(page)} ${backBody.slice(0, 80)}`);
for (const p of ["/overview", "/institutions", "/payments", "/dashboard"]) {
  await page.goto(`${APP}${p}`);
  check(`4. after logout ${p} redirects to /login`, path(page) === "/login", path(page));
}

// ═════════ 5. a DIFFERENT role signs in in the same browser context ═════════
check("5. Institution Admin signs in in the same browser → /dashboard", (await signIn(page, ia)) === "/dashboard", path(page));
const iaBody = await page.locator("body").innerText();
check("   …and sees their institution, not the Super Admin's pages", iaBody.includes(`Logout Test ${tag}`) && !iaBody.includes(`Owner ${tag}`));
await page.goto(`${APP}/overview`);
check("   …a Super Admin page sends them to their own home", path(page) === "/dashboard", path(page));

// ═════════ 6. Institution Admin logs out from the mobile "More" sheet; the Super Admin signs in again ═════════
await ctx.close(); ctx = await newCtx(true); page = await ctx.newPage();
await signIn(page, ia);
await page.click('.tabbar button[aria-haspopup="dialog"]');
await Promise.all([page.waitForURL(/\/login/, { timeout: 15000 }).catch(() => {}), page.click('.sheet button[type="submit"]')]);
await page.waitForLoadState("networkidle");
check("6. Logout from the mobile sheet → login page, no auth cookie", path(page) === "/login" && (await authCookies(ctx)).length === 0, path(page));
check("   …and the Super Admin can sign in right after", (await signIn(page, sa)) === "/overview", path(page));
await ctx.close();

// ═════════ 7. the logout endpoint: POST only, same origin only ═════════
ctx = await newCtx(); page = await ctx.newPage();
await signIn(page, sa);
const get = await page.request.get(`${APP}/auth/logout`, { maxRedirects: 0 });
check("7. GET /auth/logout does not sign out (405)", get.status() === 405 && (await authCookies(ctx)).length > 0, get.status());
const cross = await page.request.post(`${APP}/auth/logout`, { maxRedirects: 0, headers: { origin: "https://evil.example" } });
check("   POST from another site is refused (403) and the session stays", cross.status() === 403 && (await authCookies(ctx)).length > 0, cross.status());
await page.goto(`${APP}/overview`);
check("   …still signed in after both", path(page) === "/overview", path(page));
await logoutDesktop(page);
check("   a second Logout after the first one still lands on the login page", await (async () => {
  const r = await page.request.post(`${APP}/auth/logout`, { headers: { origin: APP } });
  return r.ok() && new URL(r.url()).pathname === "/login";
})());
await ctx.close();

// ═════════ 8. a deactivated admin is still blocked ═════════
ctx = await newCtx(); page = await ctx.newPage();
await signIn(page, ia);
await q(`update profiles set is_active = false where id = $1`, [ia.id]);
await page.goto(`${APP}/dashboard`); await page.waitForLoadState("networkidle");
check("8. an admin deactivated mid-session is signed out on the next page (→ /login?error=inactive)",
  path(page) === "/login" && new URL(page.url()).searchParams.get("error") === "inactive" && (await authCookies(ctx)).length === 0, page.url());
const again = await signIn(page, ia);
check("   …and cannot sign in again", again === "/login", again);
await q(`update profiles set is_active = true where id = $1`, [ia.id]);
await ctx.close();

await browser.close(); await db.end();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
