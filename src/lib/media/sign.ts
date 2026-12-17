import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET, SIGN_SECONDS } from "./paths";

/**
 * Signed URLs for every image a page shows, in ONE Storage call (≤ 6 queries per page). Signed with the user's own
 * session, so Storage RLS decides again: a path the user may not read simply gets no URL (the initials avatar shows).
 * Never throws for a missing file; a Storage outage is logged and the page shows initials instead of failing.
 */
export async function signMedia(sb: SupabaseClient, paths: (string | null | undefined)[]): Promise<Record<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  if (!list.length) return {};
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(list, SIGN_SECONDS);
  if (error) { console.error("media sign failed:", error.message); return {}; }
  const out: Record<string, string> = {};
  for (const r of data ?? []) if (r.path && r.signedUrl && !r.error) out[r.path] = r.signedUrl;
  return out;
}
