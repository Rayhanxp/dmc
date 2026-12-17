import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { platformLogoPath } from "./platform";
import { signMedia } from "./sign";

/**
 * The institution row the Institution Admin shell shows (name, code, logo path), plus its info fields (6d: Settings
 * shows them read-only). React cache: the layout and a page that needs the same row (Settings) share one query per request.
 */
export type InstitutionShell = {
  name: string; name_bn: string | null; code: string; logo_path: string | null; address: string | null; phone: string | null;
  eiin: string | null; board_college_code: string | null; established_year: number | null;
};

export const institutionShell = cache(async (id: string) => {
  const sb = await createClient();
  const { data, error } = await sb.from("institutions").select("name, name_bn, code, logo_path, address, phone, eiin, board_college_code, established_year").eq("id", id).maybeSingle();
  if (error) throw new Error(`institution: ${error.message}`);
  return data as InstitutionShell | null;
});

/**
 * Signed URLs for the shell pictures (institution logo, own avatar thumbnail, CMS logo): one Storage call, none when all
 * are empty. The CMS logo path comes from a cross-request cache (+0 queries). Cached per request, so Settings reuses
 * the layout's URLs instead of signing again (≤ 6 queries per page).
 */
export const shellMedia = cache(async (logoPath: string | null, avatarThumb: string | null) => {
  const platformPath = await platformLogoPath();
  const urls = await signMedia(await createClient(), [logoPath, avatarThumb, platformPath]);
  return { logo: logoPath ? urls[logoPath] ?? null : null, avatar: avatarThumb ? urls[avatarThumb] ?? null : null,
    platform: platformPath ? urls[platformPath] ?? null : null };
});
