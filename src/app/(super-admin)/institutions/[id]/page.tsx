import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { setStatus } from "@/actions/institutions";
import { AdminsPanel, type AdminRow } from "@/components/admins/admins-panel";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { currentEmailMode } from "@/lib/auth-link-server";
import { institutionName } from "@/i18n/format";

// Phase 2 scope: status + Admins (invite / reset links). The full institution profile is rebuilt in Phase 4.
export default async function InstitutionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [supabase, t, locale] = await Promise.all([createClient(), getTranslations("institution"), getLocale()]);
  const { data: inst, error } = await supabase.from("institutions").select("id, name, name_bn, code, address, status").eq("id", id).maybeSingle();
  if (error) throw new Error(`institution lookup failed: ${error.message}`);
  if (!inst) notFound();

  const { data: rows, error: aErr } = await supabase.from("institution_admins")
    .select("user_id, profiles(full_name, is_active, password_set_at)").eq("institution_id", id);
  if (aErr) throw new Error(`admin lookup failed: ${aErr.message}`);
  // Emails live in auth.users, which only the service role can read (server only; the layout checked the role).
  const admin = createAdminClient();
  const admins: AdminRow[] = await Promise.all((rows ?? []).map(async (r) => {
    const p = r.profiles as unknown as { full_name: string; is_active: boolean; password_set_at: string | null };
    const { data } = await admin.auth.admin.getUserById(r.user_id);
    return { id: r.user_id, name: p.full_name, email: data.user?.email ?? null,
      status: !p.is_active ? "inactive" : p.password_set_at ? "active" : "pending" } satisfies AdminRow;
  }));
  admins.sort((a, b) => a.name.localeCompare(b.name));

  const name = institutionName(inst, locale);
  const next = inst.status === "active" ? "inactive" : "active";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 860 }}>
        <PageHeader title={name}
          sub={<>{inst.code} · {inst.address ?? t("noAddress")} · {inst.status === "active" ? <Chip tone="ok">{t("active")}</Chip> : <Chip tone="nt">{t("inactive")}</Chip>}</>}
          actions={<form action={setStatus.bind(null, inst.id, next)}>
            <Button type="submit" variant={next === "inactive" ? "danger" : "secondary"}>{next === "inactive" ? t("deactivate") : t("activate")}</Button>
          </form>} />
        {inst.status === "inactive" && <Notice tone="wn">{t("inactiveNote")}</Notice>}
        <AdminsPanel institutionId={inst.id} institutionName={name} admins={admins} emailMode={currentEmailMode()} />
      </div>
  );
}
