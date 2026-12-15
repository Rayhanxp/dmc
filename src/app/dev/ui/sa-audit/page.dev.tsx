import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { AuditView } from "@/components/audit/audit-view";
import { readAuditParams, type AuditRow } from "@/lib/audit";
import type { Locale } from "@/i18n/config";
import { REAL_EMPTY_ROWS, SAMPLE_ROWS } from "../sa-sample";

export const metadata = { title: "Kosh · SA audit log preview (dev)" };

// Dev-only preview of the real audit view with invented entries (never in any database). The view's own filters
// work on the sample; &v=none shows the empty state, &v=fail the load error.
const inst = (n: number) => ({ name: SAMPLE_ROWS[n].name, name_bn: SAMPLE_ROWS[n].name_bn, code: SAMPLE_ROWS[n].code });
const SA = "a0000000-0000-4000-8000-000000000001", IA = "a0000000-0000-4000-8000-000000000002", IB = "a0000000-0000-4000-8000-000000000003";
const ROWS: AuditRow[] = [
  { action: "approve_remittance", actorId: SA, who: "Super Admin", inst: inst(1), details: { amount: 200000, note: null } },
  { action: "submit_remittance", actorId: IA, who: "Mizanur Rahman", inst: inst(4), details: { amount: 140000, ps_no: "PS-0145", period: "2026-12-01", method: "bank", paid_on: "2026-12-09", reference: "DBBL-TRX-88231907" } },
  { action: "record_payment", actorId: IB, who: "Shirin Sultana", inst: inst(1), details: { receipt_no: "WTI-002-2026-01839", amount: 12500, method: "bkash", reference: "BK8H2K1L0P" } },
  { action: "void_payment", actorId: IB, who: "Shirin Sultana", inst: inst(1), details: { reason: "Entered twice by mistake; the student paid once (receipt WTI-002-2026-01838 stays)." } },
  { action: "reject_remittance", actorId: SA, who: "Super Admin", inst: inst(1), details: { amount: 50000, note: "Bank slip does not match the reference. Please submit again with the correct slip." } },
  { action: "record_expense", actorId: IA, who: "Mizanur Rahman", inst: inst(4), details: { amount: 18500.5, category: "Electricity", method: "cash" } },
  { action: "record_income", actorId: IA, who: "Mizanur Rahman", inst: inst(4), details: { amount: 8000, source: "Hall rent" } },
  { action: "status_change", actorId: SA, who: "Super Admin", inst: inst(2), details: { status: "active" } },
  { action: "invite_link_created", actorId: SA, who: "Super Admin", inst: inst(3), details: {} },
  { action: "password_changed", actorId: SA, who: "Super Admin", inst: null, details: {} },
  { action: "create", actorId: SA, who: "Super Admin", inst: inst(0), details: { code: "DMC-001", name: SAMPLE_ROWS[0].name, name_bn: SAMPLE_ROWS[0].name_bn, address: "Dhaka", established_year: 1998 } },
].map((r, i) => ({ ...r, id: `e${i}`, at: new Date(Date.UTC(2026, 11, 14 - i, 11 - (i % 5), 20)).toISOString() }));

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const p = readAuditParams(sp, true);
  const rows = sp.v === "none" ? [] : ROWS.filter((r) => (!p.action || r.action === p.action) && (!p.actor || r.actorId === p.actor));
  return (
    <NavPathOverride path="/audit-logs"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <AuditView basePath="/dev/ui/sa-audit" isSuper p={p} rows={rows} count={sp.v === "none" ? 0 : 137} failed={sp.v === "fail"}
        institutions={REAL_EMPTY_ROWS} actors={[{ id: SA, full_name: "Super Admin" }, { id: IA, full_name: "Mizanur Rahman" }, { id: IB, full_name: "Shirin Sultana" }]}
        locale={(await getLocale()) as Locale} minYear={2017} maxYear={2026} />
    </SuperAdminShell></NavPathOverride>
  );
}
