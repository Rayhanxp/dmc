import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { platformLogoPath } from "./platform";
import { PLATFORM_TAG } from "./platform-tag";
import { BUCKET, SIGN_SECONDS } from "./paths";

/**
 * The CMS logo for the signed-out pages (login, forgot password, links). Nobody is signed in there, so the signed URL
 * is made with the service role (server-only). Only the one platform logo the Super Admin chose to show is signed —
 * no other path is reachable here. Cached across requests (shorter than the URL's life) so the public login page
 * costs no Storage call per visit; revalidated with the logo path when the logo changes. Any failure: the "C" mark.
 */
const cachedUrl = unstable_cache(async (path: string): Promise<string | null> => {
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUrl(path, SIGN_SECONDS);
  if (error) throw new Error(`login logo sign failed: ${error.message}`); // thrown = not cached
  return data?.signedUrl ?? null;
}, ["login-logo-url"], { tags: [PLATFORM_TAG], revalidate: Math.floor(SIGN_SECONDS / 3) });

export async function loginLogoUrl(): Promise<string | null> {
  const path = await platformLogoPath();
  if (!path) return null;
  try {
    return await cachedUrl(path);
  } catch (e) {
    console.error("login logo:", e instanceof Error ? e.message : e);
    return null;
  }
}
