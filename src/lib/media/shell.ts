import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { signMedia } from "./sign";

/**
 * The institution row the Institution Admin shell shows (name, code, logo path). React cache: the layout and a page
 * that needs the same row (Settings → logo) share one query per request.
 */
export const institutionShell = cache(async (id: string) => {
  const sb = await createClient();
  const { data, error } = await sb.from("institutions").select("name, name_bn, code, logo_path").eq("id", id).maybeSingle();
  if (error) throw new Error(`institution: ${error.message}`);
  return data as { name: string; name_bn: string | null; code: string; logo_path: string | null } | null;
});

/**
 * Signed URLs for the shell pictures (logo, own avatar thumbnail): one Storage call, none when both are empty. Cached
 * per request, so Settings reuses the layout's URLs instead of signing again (≤ 6 queries per page).
 */
export const shellMedia = cache(async (logoPath: string | null, avatarThumb: string | null) => {
  const urls = await signMedia(await createClient(), [logoPath, avatarThumb]);
  return { logo: logoPath ? urls[logoPath] ?? null : null, avatar: avatarThumb ? urls[avatarThumb] ?? null : null };
});
