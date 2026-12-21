import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SettlementMonthView } from "@/components/settlement/settlement-month-view";
import type { Locale } from "@/i18n/config";
import { sampleMonthView } from "../settlement-sample";

export const metadata = { title: "CMS · SA settlement by month preview (dev)" };

// Dev-only preview of the Super Admin's all-institutions month view (6f). Invented figures. ?v=none no activity.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const months = Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(2026, 11 - i, 1)).toISOString().slice(0, 7));
  const month = months.includes(sp.month ?? "") ? sp.month! : "2026-11";
  return (
    <NavPathOverride path="/settlements"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 1)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <SettlementMonthView d={sampleMonthView(sp.v !== "none", month)} months={months} locale={(await getLocale()) as Locale} />
    </SuperAdminShell></NavPathOverride>
  );
}
