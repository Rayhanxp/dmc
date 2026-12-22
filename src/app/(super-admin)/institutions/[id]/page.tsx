import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { contactEmail } from "@/lib/login-id";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRow } from "@/components/admins/admins-panel";
import { INST_TABS, InstitutionDetailView, type InstTabData } from "@/components/institutions/institution-detail-view";
import { currentEmailMode } from "@/lib/auth-link-server";
import { loadInstitutionPayments, loadInstitutionView } from "@/lib/institution-data";
import { loadClassOverview, loadStudentList, readListParams } from "@/lib/students-data";
import { loadCategories, loadFinanceEntries, loadFinanceSummary, readFinanceParams } from "@/lib/finance-data";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { loadSettlementPage } from "@/lib/settlement-data";
import { dhakaToday } from "@/lib/period";
import type { Locale } from "@/i18n/config";
import { signMedia } from "@/lib/media/sign";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tabSchema = z.enum(INST_TABS).catch("summary");
const paySchema = z.object({ status: z.enum(["all", "confirmed", "voided"]).catch("all"), page: z.coerce.number().int().min(1).max(100000).catch(1) });

// Super Admin → one institution, read only (PR 5.3c). Queries: layout + 1 header (institution_view, 026: profile, KPIs,
// 12 months) + the chosen tab only, all in ONE parallel wave (rule 12):
//   summary  +1 admins (+ one auth lookup per admin for the email, service role, server only)   = 2
//   classes  +1 student_overview                                                                = 2
//   students +3 student_list (page + SQL dues), student_overview (counts), this institution's classes = 4
//   payments +1 one page of payments with the total                                             = 2
//   expenses +3 finance_summary, finance_entries (page + count + names), categories (5.4)        = 4
//   settlement +2 settlement_statement (the year), remittance_history (one page) (6f)            = 3
// Then + 1 Storage call signing the logo and (students tab) the page's thumbnails together; none when there is no picture.
// Year figures = this calendar year (Asia/Dhaka, 1 Jan → today). Dues and available balance = all time, as of today.
export default async function InstitutionDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const sb = await createClient();
  const tab = tabSchema.parse(sp.tab);

  const loadBody = async (): Promise<InstTabData> => {
    if (tab === "classes") return { tab, ...(await loadClassOverview(sb, id)) };
    if (tab === "settlement") return { tab, ...(await loadSettlementPage(sb, id, sp, dhakaMonth(), addMonths)) };
    if (tab === "students") {
      const p = readListParams(sp);
      return { tab, p, data: await loadStudentList(sb, id, p, true) };
    }
    if (tab === "expenses") {
      const p = readFinanceParams(sp);
      const [summary, list, categories] = await Promise.all([loadFinanceSummary(sb, id, p.month), loadFinanceEntries(sb, id, p), loadCategories(sb, id)]);
      const now = dhakaMonth();
      return { tab, p, summary, list, categories, today: dhakaToday(), months: Array.from({ length: 36 }, (_, i) => addMonths(now, -i)) };
    }
    if (tab === "payments") {
      const q = paySchema.parse(sp);
      return { tab, ...q, ...(await loadInstitutionPayments(sb, id, q.status, q.page)) };
    }
    const r = await sb.from("institution_admins").select("user_id, profiles(full_name, login_id, is_active, password_set_at)").eq("institution_id", id);
    if (r.error) throw new Error(`admin lookup failed: ${r.error.message}`);
    // Emails live in auth.users, which only the service role can read (server only; the layout checked the role).
    const admin = createAdminClient();
    const admins: AdminRow[] = await Promise.all((r.data ?? []).map(async (x) => {
      const p = x.profiles as unknown as { full_name: string; login_id: string | null; is_active: boolean; password_set_at: string | null };
      const { data } = await admin.auth.admin.getUserById(x.user_id);
      return { id: x.user_id, name: p.full_name, loginId: p.login_id, email: contactEmail(data.user?.email),
        status: !p.is_active ? "inactive" : p.password_set_at ? "active" : "pending" } satisfies AdminRow;
    }));
    admins.sort((a, b) => a.name.localeCompare(b.name));
    return { tab: "summary", admins, emailMode: currentEmailMode() };
  };

  const [view, body, locale] = await Promise.all([loadInstitutionView(sb, id), loadBody(), getLocale()]);
  if (!view) notFound();
  const logoPath = view.profile.logo_path ?? null;
  const rows = body.tab === "students" ? body.data.rows : [];
  const urls = await signMedia(sb, [logoPath, ...rows.map((r) => r.thumbPath)]);
  for (const r of rows) r.photo = r.thumbPath ? urls[r.thumbPath] ?? null : null;
  return <InstitutionDetailView view={view} body={body} locale={locale as Locale} created={sp.created === "1"}
    logo={logoPath ? urls[logoPath] ?? null : null} />;
}
