import "server-only";
import { getLocale } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { createClient } from "@/lib/supabase/server";
import { loadAudit, readAuditParams } from "@/lib/audit";
import { dhakaMonth } from "@/lib/reports";
import type { AuditViewProps } from "./audit-view";

const none = Promise.resolve({ data: [], error: null });

/**
 * Everything the audit view needs in one parallel wave: the page (+count), and for the Super Admin the filter lists
 * (institutions; people, capped at 200, admins only grow with institutions). ≤ 3 queries + the cached session.
 */
export async function loadAuditPage(raw: Record<string, string | undefined>, basePath: string, isSuper: boolean): Promise<AuditViewProps> {
  const p = readAuditParams(raw, isSuper);
  const sb = await createClient(); // RLS: an Institution Admin only ever reads their own institution's rows
  const [locale, insts, actors, page] = await Promise.all([
    getLocale(),
    isSuper ? sb.from("institutions").select("id, name, name_bn").order("code") : none,
    isSuper ? sb.from("profiles").select("id, full_name").order("full_name").limit(200) : none,
    loadAudit(sb, p).catch((e: unknown) => { console.error("audit failed:", e instanceof Error ? e.message : e); return null; }),
  ]);
  const year = +dhakaMonth(0).slice(0, 4);
  return { basePath, isSuper, p, rows: page?.rows ?? [], count: page?.count ?? 0, failed: page === null,
    institutions: insts.data ?? [], actors: actors.data ?? [], locale: locale as Locale, minYear: year - 9, maxYear: year };
}
