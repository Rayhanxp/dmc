import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { SettingsView, type AuditItem } from "@/components/settings/settings-view";
import type { Locale } from "@/i18n/config";
import { REAL_EMPTY_ROWS } from "../sa-sample";

export const metadata = { title: "Kosh · SA settings preview (dev)" };

const i = (n: number) => ({ name: REAL_EMPTY_ROWS[n].name, name_bn: REAL_EMPTY_ROWS[n].name_bn });
// Invented audit entries (sample only): the artboard's rows on the real institutions.
const SAMPLE_AUDIT: AuditItem[] = [
  { id: "1", action: "submit_remittance", createdAt: "2026-12-09T11:20:00Z", actor: "Mizanur Rahman", institution: i(3), amount: "140000.00", ref: "PS-0145" },
  { id: "2", action: "submit_remittance", createdAt: "2026-12-09T08:05:00Z", actor: "Shirin Sultana", institution: i(1), amount: "200000.00", ref: "PS-0146" },
  { id: "3", action: "approve_remittance", createdAt: "2026-12-02T05:30:00Z", actor: "Super Admin", institution: i(4), amount: "120000.00", ref: null },
  { id: "4", action: "reject_remittance", createdAt: "2026-12-01T10:02:00Z", actor: "Super Admin", institution: i(1), amount: "50000.00", ref: null },
  { id: "5", action: "void_payment", createdAt: "2026-11-30T12:44:00Z", actor: "Farhana Akter", institution: i(2), amount: "1500.00", ref: null },
];

// Dev-only preview of the real Settings view. ?v=sample: sample audit rows; ?v=real (default): empty log; ?v=error: log failed.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const v = (await searchParams).v ?? "real";
  return (
    <SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0, "/dev/ui/sa-overview")} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <SettingsView locale={(await getLocale()) as Locale} name="Super Admin" email="owner@example.com" lastChanged="14 Dec 2026"
        audit={v === "error" ? null : v === "sample" ? SAMPLE_AUDIT : []} auditHref="/dev/ui/sa-settings" />
    </SuperAdminShell>
  );
}
