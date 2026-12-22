/**
 * Server environment variables sign-in cannot work without. Checked once when a server instance starts
 * (src/instrumentation.ts) and named in the Vercel logs when missing. Only NAMES are ever logged, never a value.
 */
export const REQUIRED_SERVER_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "LOGIN_HASH_SALT",
] as const;

/** The names that are missing (or, for LOGIN_HASH_SALT, shorter than 16 characters). Pure: takes the env as input. */
export function missingServerEnv(env: Record<string, string | undefined>): string[] {
  return REQUIRED_SERVER_ENV.filter((k) => {
    const v = env[k]?.trim();
    return !v || (k === "LOGIN_HASH_SALT" && v.length < 16);
  });
}

/** One clear log line per missing variable; returns the names so callers/tests can check them. */
export function reportMissingServerEnv(env: Record<string, string | undefined> = process.env, log: (m: string) => void = console.error): string[] {
  const missing = missingServerEnv(env);
  for (const k of missing) {
    log(`[env] ${k} is missing${k === "LOGIN_HASH_SALT" ? " or shorter than 16 characters" : ""}: sign-in will not work. `
      + "Set it in Vercel → Project → Settings → Environment Variables (server-side, never NEXT_PUBLIC_ for secrets) and redeploy.");
  }
  return missing;
}
