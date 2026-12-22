// Runs once when a server instance starts (Next.js instrumentation hook). Names any missing sign-in variable in the
// server logs (Vercel → Logs), so a broken login is diagnosable without guessing. Never logs a value.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportMissingServerEnv } = await import("@/lib/env-check");
  reportMissingServerEnv();
}
