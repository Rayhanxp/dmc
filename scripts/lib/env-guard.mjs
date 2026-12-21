// Guards for the staging project (docs/STAGING.md). Pure functions, so tests/env-guard.test.mjs can check them.
// Nothing here prints or returns a key: only project refs (the public part of the Supabase URL) and env names.

/** The real production project ("dmc"). Synthetic data must never reach it, whatever any env file says. */
export const PRODUCTION_REF = "kbuebhmagvimmsskwavt";
/** Staging marker row (docs/staging/staging-marker.sql), created by hand in the staging project only. */
export const MARKER_SQL = "select name from kosh_meta.environment";

/** "https://abcd.supabase.co" → "abcd"; null when it is not a Supabase project URL. */
export function projectRef(url) {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    const m = /^([a-z0-9]{20})\.supabase\.(co|in)$/.exec(host);
    return m ? m[1] : null;
  } catch { return null; }
}

/** The ref inside a Postgres connection string: db.<ref>.supabase.co, or the pooler user postgres.<ref>. */
export function dbRef(dbUrl) {
  if (!dbUrl) return null;
  try {
    const u = new URL(dbUrl);
    const host = /^db\.([a-z0-9]{20})\.supabase\.(co|in)$/.exec(u.hostname);
    if (host) return host[1];
    const user = /^postgres\.([a-z0-9]{20})$/.exec(decodeURIComponent(u.username));
    return user ? user[1] : null;
  } catch { return null; }
}

/** Parse a .env file's text (KEY=value lines; # comments). Values are returned, never printed by callers. */
export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith("#")) continue;
    out[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

/**
 * Every reason the given environment must NOT receive synthetic data (empty list = staging, checks passed).
 * env: KOSH_ENV, NEXT_PUBLIC_SUPABASE_URL, STAGING_PROJECT_REF, and optionally STAGING_DATABASE_URL.
 */
export function stagingProblems(env) {
  const problems = [];
  const ref = projectRef(env.NEXT_PUBLIC_SUPABASE_URL);
  const expected = (env.STAGING_PROJECT_REF ?? "").trim();
  if (env.KOSH_ENV !== "staging") problems.push(`KOSH_ENV is "${env.KOSH_ENV ?? ""}", not "staging"`);
  if (!expected) problems.push("STAGING_PROJECT_REF is not set");
  else if (expected === PRODUCTION_REF) problems.push("STAGING_PROJECT_REF is the PRODUCTION project");
  if (!ref) problems.push("NEXT_PUBLIC_SUPABASE_URL is not a Supabase project URL");
  else if (ref === PRODUCTION_REF) problems.push("NEXT_PUBLIC_SUPABASE_URL points to the PRODUCTION project");
  else if (expected && ref !== expected) problems.push(`NEXT_PUBLIC_SUPABASE_URL is project ${ref}, STAGING_PROJECT_REF is ${expected}`);
  if (env.STAGING_DATABASE_URL !== undefined) {
    const d = dbRef(env.STAGING_DATABASE_URL);
    if (!d) problems.push("STAGING_DATABASE_URL is not a Supabase connection string (db.<ref>.supabase.co or user postgres.<ref>)");
    else if (d === PRODUCTION_REF) problems.push("STAGING_DATABASE_URL points to the PRODUCTION project");
    else if (expected && d !== expected) problems.push(`STAGING_DATABASE_URL is project ${d}, STAGING_PROJECT_REF is ${expected}`);
  }
  return problems;
}

/** What an env file is for, judged only by its contents (used by `npm run env:use`). */
export function describeEnv(env) {
  const ref = projectRef(env.NEXT_PUBLIC_SUPABASE_URL);
  return { ref, kind: ref === PRODUCTION_REF ? "production" : env.KOSH_ENV === "staging" ? "staging" : "other" };
}

/**
 * Extra check for scripts that also use SUPABASE_SERVICE_ROLE_KEY against staging (the demo seed creates Auth
 * accounts). A legacy JWT key names its project in the "ref" claim: it must be the staging project and role
 * service_role. A new-style secret key (sb_secret_…) carries no project, so it can only be used against
 * NEXT_PUBLIC_SUPABASE_URL, which stagingProblems() already pinned to staging. Never returns the key.
 */
export function serviceKeyProblems(env) {
  const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const expected = (env.STAGING_PROJECT_REF ?? "").trim();
  if (!key) return ["SUPABASE_SERVICE_ROLE_KEY is not set"];
  if (key.startsWith("sb_secret_")) return [];
  const parts = key.split(".");
  if (parts.length !== 3) return ["SUPABASE_SERVICE_ROLE_KEY is neither a JWT nor an sb_secret_ key"];
  let claims;
  try { claims = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); }
  catch { return ["SUPABASE_SERVICE_ROLE_KEY cannot be read"]; }
  const problems = [];
  if (claims.ref === PRODUCTION_REF) problems.push("SUPABASE_SERVICE_ROLE_KEY belongs to the PRODUCTION project");
  else if (claims.ref !== expected) problems.push(`SUPABASE_SERVICE_ROLE_KEY belongs to project ${claims.ref ?? "?"}, STAGING_PROJECT_REF is ${expected}`);
  if (claims.role !== "service_role") problems.push(`SUPABASE_SERVICE_ROLE_KEY has role "${claims.role ?? ""}", not service_role`);
  return problems;
}
