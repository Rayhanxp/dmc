import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { FinancialSummaryView } from "@/components/super-admin/financial-summary-view";
import { resolvePeriod } from "@/lib/period";
import type { Locale } from "@/i18n/config";
import { sampleSummary } from "../sa6b-sample";

export const metadata = { title: "CMS · SA financial summary preview (dev)" };

// Dev-only preview with invented figures (never in any database). ?v=none shows the empty state.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = "2026-12-17";
  const period = resolvePeriod({ p: sp.p, from: sp.from, to: sp.to }, today);
  return (
    <NavPathOverride path="/financial-overview"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <FinancialSummaryView d={sampleSummary(sp.v === "none")} period={period} today={today} locale={(await getLocale()) as Locale} />
    </SuperAdminShell></NavPathOverride>
  );
}
