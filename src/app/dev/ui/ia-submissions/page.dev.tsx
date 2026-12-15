import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SubmissionHistory, type HistoryRow } from "@/components/submissions/submission-history";
import type { Locale } from "@/i18n/config";

export const metadata = { title: "Kosh · Institution submission history preview (dev)" };

// Dev-only preview of the Institution Admin's submission history (legacy layout until Phase 5), with a reversed approval.
// Invented amounts and references; never written to any database.
const ROWS: HistoryRow[] = [
  { id: "s1", ps_no: "PS-0148", amount: "100000.00", note: null, status: "pending", submitted_at: "2026-12-07T05:10:00Z", review_note: null, reversal: null },
  { id: "s2", ps_no: "PS-0140", amount: "90000.00", note: "bKash 8BX2KQ7TRE", status: "reversed", submitted_at: "2026-11-20T06:30:00Z", review_note: null,
    reversal: { reason: "The money never reached our account; it was approved by mistake.", reversed_at: "2026-12-10T05:40:00Z" } },
  { id: "s3", ps_no: "PS-0143", amount: "75000.00", note: null, status: "approved", submitted_at: "2026-11-28T10:00:00Z", review_note: null, reversal: null },
  { id: "s4", ps_no: "PS-0131", amount: "50000.00", note: null, status: "rejected", submitted_at: "2026-11-01T09:45:00Z",
    review_note: "Reference does not match the bank statement", reversal: null },
];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const none = (await searchParams).v === "none";
  return (
    <NavPathOverride path="/submissions"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <div style={{ maxWidth: 720 }}>
        <SubmissionHistory rows={none ? [] : ROWS} locale={(await getLocale()) as Locale} />
      </div>
    </InstitutionShell></NavPathOverride>
  );
}
