import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SettingsView, type AuditItem } from "@/components/settings/settings-view";
import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("settings"))("title")}` };
}

// One query: the latest 5 audit entries (index audit_logs_created_idx, migration 015). The profile comes from the
// session that the layout already loaded (cached per request).
export default async function Page() {
  const me = await requireRole("super_admin");
  const [r, locale] = await Promise.all([
    (await createClient()).from("audit_logs")
      .select("id, action, details, created_at, profiles(full_name), institutions(name, name_bn)")
      .order("created_at", { ascending: false }).limit(5),
    getLocale(),
  ]);
  if (r.error) console.error("settings: audit_logs failed:", r.error.message);
  const audit: AuditItem[] | null = r.error ? null : (r.data ?? []).map((x) => {
    const d = (x.details ?? {}) as Record<string, unknown>;
    return {
      id: String(x.id), action: x.action as string, createdAt: x.created_at as string,
      actor: (x.profiles as unknown as { full_name: string } | null)?.full_name ?? null,
      institution: (x.institutions as unknown as { name: string; name_bn: string | null } | null) ?? null,
      amount: typeof d.amount === "number" || typeof d.amount === "string" ? d.amount : null,
      ref: typeof d.ps_no === "string" ? d.ps_no : typeof d.code === "string" ? d.code : null,
    };
  });
  return <SettingsView locale={locale as Locale} name={me.fullName} email={me.email ?? null}
    lastChanged={me.passwordSetAt ? formatDate(me.passwordSetAt, locale as Locale) : null} audit={audit} />;
}
