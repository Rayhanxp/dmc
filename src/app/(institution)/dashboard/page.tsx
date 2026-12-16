import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dhakaGreeting, loadDashboard } from "@/lib/dashboard-data";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { formatLongDate } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("dashboard"))("title")}` };
}

// Institution Admin dashboard (5.5). Queries: the layout's (session, institution) + ONE here: dashboard_data (029),
// which returns every KPI, the dues by class, the top 5, and the recent payments, expenses and remittances (rule 12).
export default async function Dashboard() {
  const me = await requireRole("institution_admin");
  const [d, locale] = await Promise.all([loadDashboard(await createClient()), getLocale()]);
  return <DashboardView d={d} locale={locale as Locale} name={me.fullName} greeting={dhakaGreeting()}
    dateLabel={formatLongDate(d.today, locale as Locale)} />;
}
