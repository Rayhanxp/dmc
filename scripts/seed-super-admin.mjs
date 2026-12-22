// Usage: node --env-file=.env.local scripts/seed-super-admin.mjs you@example.com "Full Name"
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

const [email, fullName] = process.argv.slice(2);
if (!email || !fullName) { console.error("Usage: seed-super-admin.mjs <email> <full name>"); process.exit(1); }
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) { console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local"); process.exit(1); }

const sb = createClient(url, key, { auth: { persistSession: false } });
const password = randomBytes(12).toString("base64url");
const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
if (error) { console.error(error.message); process.exit(1); }
// Migration 037 assigns the admin ID (S01, S02, …) as the row is written.
const { data: p, error: e2 } = await sb.from("profiles").insert({ id: data.user.id, full_name: fullName, role: "super_admin" }).select("login_id").single();
if (e2) { console.error(e2.message); process.exit(1); }
console.log(`Super Admin created.\nAdmin ID (sign in with this): ${p.login_id}\nEmail: ${email}\nTemporary password: ${password}\nYou will be asked to choose your own password at first sign-in.`);
