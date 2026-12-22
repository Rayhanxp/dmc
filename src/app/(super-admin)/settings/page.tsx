import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SettingsView, type AuditPreviewRow } from "@/components/settings/settings-view";
import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { shellMedia } from "@/lib/media/shell";
import { contactEmail } from "@/lib/login-id";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("settings"))("title")}` };
}

// Queries: session (cached) + the newest 5 audit entries (index audit_logs_created_idx). The profile picture URL is the
// layout's cached one (no extra call); so is the CMS logo URL (033, cached path, same Storage call).
export default async function Settings() {
  const me = await requireRole("super_admin");
  const sb = await createClient();
  const [audit, locale, pics] = await Promise.all([
    sb.from("audit_logs").select("id, action, details, created_at, profiles(full_name), institutions(name, name_bn)")
      .order("created_at", { ascending: false }).limit(5),
    getLocale(),
    shellMedia(null, me.avatarThumbPath),
  ]);
  if (audit.error) throw new Error(`audit_logs: ${audit.error.message}`);
  const rows: AuditPreviewRow[] = (audit.data ?? []).map((r) => {
    const d = (r.details ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id), at: r.created_at, action: r.action,
      who: (r.profiles as unknown as { full_name: string } | null)?.full_name ?? null,
      inst: (r.institutions as unknown as { name: string; name_bn: string | null } | null) ?? null,
      ref: typeof d.ps_no === "string" ? d.ps_no : null,
    };
  });
  return <SettingsView name={me.fullName} email={contactEmail(me.email)} loginId={me.loginId} lastChanged={me.passwordSetAt ? formatDate(me.passwordSetAt, locale as Locale) : null}
    audit={rows} locale={locale as Locale} avatar={pics.avatar} platformLogo={pics.platform} />;
}
