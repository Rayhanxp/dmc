import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { PLATFORM_TAG } from "./platform-tag";

/**
 * The CMS logo's storage PATH (migration 033, platform_settings), cached across requests so the shells pay +0 queries.
 * The cache is shared by every user, so it cannot use a user's cookies: it reads the one row with the service-role client
 * (server-only; the path is the same for everyone and is not secret — the file itself stays in the private bucket and
 * is signed per request with the user's own session in shellMedia). Revalidated by tag when the Super Admin uploads or
 * removes the logo (src/actions/media.ts), and at most every hour anyway.
 * A failure throws INSIDE the cache, so it is never stored (a brief outage must not hide the logo for an hour);
 * the caller sees null — the "C" mark — and the error is logged.
 */
const cachedPath = unstable_cache(async (): Promise<string | null> => {
  const { data, error } = await createAdminClient().from("platform_settings").select("logo_path").maybeSingle();
  if (error) throw new Error(`platform_settings: ${error.message}`);
  return (data?.logo_path as string | null) ?? null;
}, ["platform-logo-path"], { tags: [PLATFORM_TAG], revalidate: 3600 });

export async function platformLogoPath(): Promise<string | null> {
  try {
    return await cachedPath();
  } catch (e) {
    console.error("platform logo path:", e instanceof Error ? e.message : e);
    return null;
  }
}
