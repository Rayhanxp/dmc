import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// Sign-in by admin ID (phase 6g, migration 037). The ID → Auth email lookup and the failed-attempt throttle run with
// the service role, server-side only: login_prepare / login_record are never granted to anon or authenticated, so a
// browser can never turn an ID into an email. Raw IPs are never stored: only an HMAC with a server-only salt.

export type LoginPrep = { allowed: boolean; email: string | null };

export class LoginSetupError extends Error {}

/** HMAC of the client IP with LOGIN_HASH_SALT, or null when the request carries no IP. */
async function clientIpHash(): Promise<string | null> {
  const salt = process.env.LOGIN_HASH_SALT;
  if (!salt || salt.length < 16) throw new LoginSetupError("LOGIN_HASH_SALT is not set (server-only, at least 16 characters)");
  const h = await headers();
  // Vercel sets x-forwarded-for itself (the client's value is replaced), first entry = the client.
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim();
  return ip ? createHmac("sha256", salt).update("login-ip:" + ip).digest("hex") : null;
}

export async function loginPrepare(login: string): Promise<LoginPrep & { ipHash: string | null }> {
  const ipHash = await clientIpHash();
  // Named like the salt: a missing key is a setup problem (distinct message), not "try again later".
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) throw new LoginSetupError("SUPABASE_SERVICE_ROLE_KEY is not set (server-only)");
  const { data, error } = await createAdminClient().rpc("login_prepare", { p_login: login, p_ip_hash: ipHash });
  if (error) throw new Error(`login_prepare failed: ${error.code ?? ""} ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as LoginPrep | undefined;
  return { allowed: row?.allowed ?? false, email: row?.email ?? null, ipHash };
}

/** A failure adds a row for the ID and the IP; a success clears the ID's failures. Never logs the login or password. */
export async function loginRecord(login: string, ipHash: string | null, ok: boolean): Promise<void> {
  const { error } = await createAdminClient().rpc("login_record", { p_login: login, p_ip_hash: ipHash, p_ok: ok });
  if (error) console.error("login_record failed:", error.code ?? "", error.message);
}
