// Emergency password reset link, run on YOUR computer — for when the Super Admin forgot their own password
// (in link mode nobody else can make one). Uses the service role key from .env.local; never commit that file.
//
// Usage (Git Bash):  npm run auth:recovery-link -- you@example.com
//
// It prints a one-time /auth/confirm link (valid for the Email OTP Expiration, 24 h). Making a new one replaces
// the previous recovery link. It writes one audit row (reset_link_created, actor = none, source = script).
import { createClient } from "@supabase/supabase-js";
import { createInterface } from "node:readline/promises";
import { confirmUrl, normalizeSiteUrl } from "../src/lib/auth-links.ts";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) { console.error("Usage: npm run auth:recovery-link -- <email>"); process.exit(1); }
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, NEXT_PUBLIC_SITE_URL: rawSite } = process.env;
if (!url || !key) { console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local"); process.exit(1); }
const site = normalizeSiteUrl(process.argv[3] ?? rawSite);
if (!site) { console.error("NEXT_PUBLIC_SITE_URL missing or invalid (e.g. https://dmc-rust.vercel.app). You can pass it as a 2nd argument."); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout });
const again = (await rl.question(`Create a password reset link for ${email} on ${site}? Type the email again to confirm: `)).trim().toLowerCase();
rl.close();
if (again !== email) { console.error("Not confirmed — nothing done."); process.exit(1); }

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await sb.auth.admin.generateLink({ type: "recovery", email });
if (error || !data.user || !data.properties?.hashed_token) { console.error("generateLink failed:", error?.code, error?.message); process.exit(1); }

const { data: profile } = await sb.from("profiles").select("role, is_active, login_id").eq("id", data.user.id).maybeSingle();
if (!profile) console.warn("Warning: this account has no profile, so it cannot use the app even after a reset.");
else if (!profile.is_active) console.warn("Warning: this account is deactivated; a new password will not let it in.");

const { error: aErr } = await sb.from("audit_logs").insert({
  actor_id: null, action: "reset_link_created", entity: "profile", entity_id: data.user.id, details: { source: "script" },
});
if (aErr) { console.error("Audit write failed — not printing the link:", aErr.message); process.exit(1); }

console.log(`\nRole: ${profile?.role ?? "none"}   Admin ID (sign-in): ${profile?.login_id ?? "—"}\nOne-time link (24 h). Open it in a browser and press Continue:\n\n${confirmUrl(site, data.properties.hashed_token, "recovery")}\n`);
