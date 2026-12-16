import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionProfile } from "@/lib/auth";

/**
 * Which institution a CSV export reads (PR 5.3c). The Institution Admin: always their own. The Super Admin (read only):
 * only the institution named by `?inst=` (never "all institutions"), and its code goes into the file name so the file
 * says whose it is. Null = not allowed (403). RLS still decides every row.
 */
export async function exportScope(me: SessionProfile | null, url: URL, sb: SupabaseClient): Promise<{ inst: string; tag: string } | null> {
  if (!me || !me.passwordSetAt) return null;
  if (me.role === "institution_admin") return me.institutionId ? { inst: me.institutionId, tag: "" } : null;
  const inst = z.string().uuid().safeParse(url.searchParams.get("inst"));
  if (me.role !== "super_admin" || !inst.success) return null;
  const { data, error } = await sb.from("institutions").select("code").eq("id", inst.data).maybeSingle();
  if (error) throw new Error(`export institution: ${error.message}`);
  return data ? { inst: inst.data, tag: `${data.code}-` } : null;
}
