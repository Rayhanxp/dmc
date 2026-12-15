import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { PaymentsView } from "@/components/payments/payments-view";
import { parsePaymentsQuery } from "@/lib/remittance-data";
import type { Locale } from "@/i18n/config";
import { EMPTY_REM_SUMMARY, REAL_EMPTY_ROWS, SAMPLE_REMITTANCES, SAMPLE_REM_SUMMARY, SAMPLE_REVIEW_CONTEXT } from "../sa-sample";

export const metadata = { title: "Kosh · SA payment submissions preview (dev)" };

// Dev-only preview of the real Payment submissions view. ?v=real (default): no submissions yet — what production
// shows today. ?v=sample: the artboard's rows (invented) on the real five institutions. &dlg=approve|reject opens a dialog.
// Tabs filter the sample here; the real page asks SQL (remittance_list) for one page.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sample = sp.v === "sample";
  const query = parsePaymentsQuery(sp);
  const all = sample ? SAMPLE_REMITTANCES : [];
  const rows = query.tab === "all" ? all : all.filter((r) => r.status === query.tab);
  const selected = sample ? (all.find((r) => r.id === query.id) ?? (query.tab === "pending" ? rows[0] : null) ?? null) : null;
  const summary = sample ? SAMPLE_REM_SUMMARY : EMPTY_REM_SUMMARY;
  const institutions = REAL_EMPTY_ROWS.map((r) => ({ id: r.id, name: r.name, name_bn: r.name_bn, code: r.code }));
  return (
    <SuperAdminShell {...superAdminNav(await getTranslations("nav"), summary.pendingCount, "/dev/ui/sa-overview")} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <PaymentsView locale={(await getLocale()) as Locale} query={query} today="2026-12-14" summary={summary} rows={rows}
        total={sample ? summary.tabs[query.tab] : 0} selected={selected} context={selected ? SAMPLE_REVIEW_CONTEXT : null}
        institutions={institutions} basePath="/dev/ui/sa-payments" reviewPreview={sp.dlg === "approve" || sp.dlg === "reject" ? sp.dlg : undefined} />
    </SuperAdminShell>
  );
}
