import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { OverviewView } from "@/components/overview/overview-view";
import { resolvePeriod } from "@/lib/period";
import { subMoney, sumMoney } from "@/lib/money";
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
  // Owner's net (5.4): approved received − invented head-office expenses; the total adds the rows (never written anywhere).
  const HQ = ["120000.00", "45000.00", "0.00", "30000.00", "15500.50"];
  const byInst = new Map(rows.map((r, i) => {
    const hq = v === "sample" ? HQ[i % HQ.length] : "0.00";
    return [r.id, { received: r.approved, hq, net: subMoney(r.approved, hq) }] as const;
  }));
  const sum = (k: "received" | "hq" | "net") => sumMoney([...byInst.values()].map((x) => x[k]));
  const ownerNet = { total: { received: sum("received"), hq: sum("hq"), net: sum("net") }, byInst };
  return (
    <NavPathOverride path="/dev/ui/sa-overview"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), pending.count, "/dev/ui/sa-overview")} institutionCount={rows.length}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <OverviewView period={period} today={today} locale={(await getLocale()) as Locale} rows={rows}
        prevCollections={v === "sample" ? "5960000.00" : "0.00"} pending={pending} months={sampleMonths(period.year, v === "sample")} ownerNet={ownerNet} />
    </SuperAdminShell></NavPathOverride>
  );
}
