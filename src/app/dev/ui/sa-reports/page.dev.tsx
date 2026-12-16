import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { ReportsView } from "@/components/reports/reports-view";
import { readParams, type ReportData } from "@/lib/reports";
import { subMoney, sumMoney } from "@/lib/money";
import type { Locale } from "@/i18n/config";
import { REAL_EMPTY_ROWS, SAMPLE_ROWS } from "../sa-sample";

export const metadata = { title: "Kosh · SA reports preview (dev)" };

// Dev-only preview of the real Reports view with invented figures (never in any database).
// The view's own query params work (report, fy/fm/ty/tm, page); &v=none shows the empty state, &v=fail the load error.
const MONTHS: [string, string, string, string][] = [
  ["2026-07", "1184500.00", "12000.00", "402300.50"], ["2026-08", "962000.00", "0.00", "388000.00"],
  ["2026-09", "1290750.00", "45000.00", "512400.00"], ["2026-10", "1045000.00", "8000.00", "430000.00"],
  ["2026-11", "1378250.50", "0.00", "498750.00"], ["2026-12", "642000.00", "0.00", "211500.00"],
];
const inst = (n: number) => ({ name: SAMPLE_ROWS[n].name, name_bn: SAMPLE_ROWS[n].name_bn, code: SAMPLE_ROWS[n].code });
const NAMES = ["Rahim Uddin", "Fatema Akter", "Sabbir Hossain", "Nusrat Jahan", "Mehedi Hasan", "Tania Sultana", "Arif Chowdhury", "Shirin Begum"];

function sample(kind: ReportData["kind"]): ReportData {
  if (kind === "monthly") {
    const months = MONTHS.map(([month, c, o, e]) => ({ month, collections: c, other_income: o, expenses: e, hq_expenses: "0.00",
      net: subMoney(sumMoney([c, o]), e) }));
    return { kind, months, total: { month: "", collections: "6502500.50", other_income: "65000.00", expenses: "2442950.50", hq_expenses: "0.00", net: "4124550.00" } };
  }
  if (kind === "payments") return { kind, count: 186, summary: { confirmedCount: 183, confirmedTotal: "6502500.50", voidedCount: 3 },
    rows: NAMES.map((s, i) => ({ id: `p${i}`, receiptNo: `${SAMPLE_ROWS[i % 5].code}-2026-${String(1840 - i).padStart(5, "0")}`,
      paidAt: `2026-12-${String(14 - i).padStart(2, "0")}T0${4 + (i % 5)}:15:00Z`, inst: inst(i % 5), studentCode: `S${2400 + i}`, student: s,
      method: ["cash", "bkash", "bank", "nagad"][i % 4], amount: ["2500.00", "12500.00", "1800.50", "45000.00"][i % 4], status: i === 3 ? "voided" : "confirmed" })) };
  if (kind === "dues") return { kind, count: 323, summary: { owing: 323, outstanding: "1149500.00" },
    rows: NAMES.map((s, i) => ({ id: `d${i}`, inst: inst(i % 5), studentCode: `S${2300 + i}`, student: s, className: ["HSC BMT 11", "SSC Voc 9", "BA 1st year"][i % 3],
      totalDue: `${36000 - i * 2500}.00`, totalPaid: `${12000 - i * 800}.00`, outstanding: `${24000 - i * 1700}.00`, oldest: `2026-0${1 + (i % 6)}` })) };
  return { kind, rows: SAMPLE_ROWS.map((r) => ({ id: r.id, name: r.name, name_bn: r.name_bn, code: r.code, collections: r.collections,
    other_income: r.otherIncome, expenses: r.expenses, hq_expenses: "0.00", approved: r.approved, pending: r.pending,
    available: subMoney(sumMoney([r.collections, r.otherIncome]), sumMoney([r.expenses, r.approved])), owner_net: r.approved })) };
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const p = readParams(sp, true);
  const data = sp.v === "fail" ? null : sp.v === "none"
    ? (p.report === "monthly" ? { kind: "monthly" as const, months: [], total: { month: "", collections: "0.00", other_income: "0.00", expenses: "0.00", hq_expenses: "0.00", net: "0.00" } }
      : p.report === "institutions" ? { kind: "institutions" as const, rows: [] } : { ...sample(p.report), rows: [], count: 0 } as ReportData)
    : sample(p.report);
  return (
    <NavPathOverride path="/reports"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <ReportsView basePath="/dev/ui/sa-reports" isSuper p={p} data={data} failed={data === null} institutions={REAL_EMPTY_ROWS}
        locale={(await getLocale()) as Locale} minYear={2017} maxYear={2026} />
    </SuperAdminShell></NavPathOverride>
  );
}
