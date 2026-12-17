import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SaFinanceView } from "@/components/super-admin/sa-finance-view";
import { readSaFinanceParams, recentMonths } from "@/lib/sa-params";
import type { Locale } from "@/i18n/config";
import { sampleFinance } from "../sa6b-sample";

export const metadata = { title: "CMS · SA income & expenses preview (dev)" };

// Dev-only preview with invented figures (never in any database). ?v=none shows the empty state.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = "2026-12-17";
  return (
    <NavPathOverride path="/income-expenses"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <SaFinanceView d={sampleFinance(sp.v === "none")} p={readSaFinanceParams(sp, today)} today={today} months={recentMonths(today)} locale={(await getLocale()) as Locale} />
    </SuperAdminShell></NavPathOverride>
  );
}
