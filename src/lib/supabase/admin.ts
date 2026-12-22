import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service role: bypasses RLS. Only for admin invite, ban/unban, seeding, the cached CMS logo path (src/lib/media/platform.ts)
// and the sign-in ID lookup + throttle (src/lib/login-guard.ts).
// Never import from client code.
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
