import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { OverviewView } from "@/components/overview/overview-view";
import { resolvePeriod } from "@/lib/period";
import type { Locale } from "@/i18n/config";
import { NO_PENDING, REAL_EMPTY_ROWS, SAMPLE_PENDING, SAMPLE_ROWS, sampleMonths } from "../sa-sample";

export const metadata = { title: "Kosh · SA overview preview (dev)" };

// Dev-only preview of the real Overview view. ?v=real (default): the five real institutions, no activity — what
// production shows today. ?v=sample: invented figures to compare with design/SA-Overview.dc.html. ?v=none: no institutions.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = "2026-12-14";
  const period = resolvePeriod({ p: sp.p, from: sp.from, to: sp.to }, today);
  const v = sp.v ?? "real";
  const rows = v === "none" ? [] : v === "sample" ? SAMPLE_ROWS : REAL_EMPTY_ROWS;
  const pending = v === "sample" ? SAMPLE_PENDING : NO_PENDING;
  return (
    <NavPathOverride path="/dev/ui/sa-overview"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), pending.count, "/dev/ui/sa-overview")} institutionCount={rows.length}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <OverviewView period={period} today={today} locale={(await getLocale()) as Locale} rows={rows}
        prevCollections={v === "sample" ? "5960000.00" : "0.00"} pending={pending} months={sampleMonths(period.year, v === "sample")} />
    </SuperAdminShell></NavPathOverride>
  );
}
