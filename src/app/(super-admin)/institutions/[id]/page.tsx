import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRow } from "@/components/admins/admins-panel";
import { InstitutionDetailView } from "@/components/institutions/institution-detail-view";
import { currentEmailMode } from "@/lib/auth-link-server";
import { loadAvailable, loadInstitutionProfile, loadInstitutionRows, loadYearMonths } from "@/lib/institution-data";
import { dhakaToday } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Year figures = this calendar year (Asia/Dhaka, 1 Jan → today). Dues and available balance = all time, as of today.
export default async function InstitutionDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const sb = await createClient();
  const inst = await loadInstitutionProfile(sb, id);
  if (!inst) notFound();

  const today = dhakaToday();
  const year = +today.slice(0, 4);
  const [rows, available, months, locale, adminRows] = await Promise.all([
    loadInstitutionRows(sb, `${year}-01-01`, today), loadAvailable(sb, id), loadYearMonths(sb, year, id), getLocale(),
    sb.from("institution_admins").select("user_id, profiles(full_name, is_active, password_set_at)").eq("institution_id", id),
  ]);
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error("institution totals missing for an institution the caller can see");
  if (adminRows.error) throw new Error(`admin lookup failed: ${adminRows.error.message}`);

  // Emails live in auth.users, which only the service role can read (server only; the layout checked the role).
  const admin = createAdminClient();
  const admins: AdminRow[] = await Promise.all((adminRows.data ?? []).map(async (r) => {
    const p = r.profiles as unknown as { full_name: string; is_active: boolean; password_set_at: string | null };
    const { data } = await admin.auth.admin.getUserById(r.user_id);
    return { id: r.user_id, name: p.full_name, email: data.user?.email ?? null,
      status: !p.is_active ? "inactive" : p.password_set_at ? "active" : "pending" } satisfies AdminRow;
  }));
  admins.sort((a, b) => a.name.localeCompare(b.name));

  return <InstitutionDetailView inst={inst} row={row} available={available} months={months} admins={admins}
    emailMode={currentEmailMode()} locale={locale as Locale} year={year} today={today} created={sp.created === "1"} />;
}
