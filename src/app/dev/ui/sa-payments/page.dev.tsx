import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { PaymentsView } from "@/components/payments/payments-view";
import { oldestFirst, parseSubmissionsQuery } from "@/lib/remittance-data";
import type { Locale } from "@/i18n/config";
import { SUMMARY } from "../finance-sample";
import { EMPTY_REM_OVERVIEW, REAL_EMPTY_ROWS, SAMPLE_REM_OVERVIEW, SAMPLE_SUBMISSIONS, sampleReviewInfo } from "../sa-sample";

export const metadata = { title: "Kosh · SA payment submissions preview (dev)" };

// Dev-only preview of the real Payment submissions view. ?v=sample (default) | none; the list's own query params work
// (tab, id); &over=1 shows a submission above the available balance with a reused reference.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const none = sp.v === "none";
  const query = parseSubmissionsQuery(sp);
  // Same order as loadSubmissions: pending oldest first (review queue), other tabs newest first.
  const rows = none ? [] : SAMPLE_SUBMISSIONS.filter((r) => query.tab === "all" || r.status === query.tab)
    .sort((a, b) => (oldestFirst(query.tab) ? 1 : -1) * a.submittedAt.localeCompare(b.submittedAt));
  const selected = none ? null : (query.id ? SAMPLE_SUBMISSIONS.find((r) => r.id === query.id) ?? null : rows[0] ?? null);
  const base = selected ? sampleReviewInfo(selected) : null;
  const info = base && sp.over === "1" ? { ...base, available: "80000.00", freeAtApproval: "80000.00", referenceUses: 1 } : base;
  return (
    <NavPathOverride path="/payments"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), none ? 0 : 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <PaymentsView query={query} locale={(await getLocale()) as Locale} today="2026-12-14"
        overview={none ? EMPTY_REM_OVERVIEW : SAMPLE_REM_OVERVIEW} rows={rows} total={none ? 0 : query.tab === "pending" ? 4 : rows.length}
        institutions={REAL_EMPTY_ROWS} selected={selected} info={info} money={selected ? SUMMARY : null} requestId="00000000-0000-4000-8000-00000000dead" />
    </SuperAdminShell></NavPathOverride>
  );
}
