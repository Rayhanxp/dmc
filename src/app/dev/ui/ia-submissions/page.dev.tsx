import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SubmitView } from "@/components/submissions/submit-view";
import type { Locale } from "@/i18n/config";
import { EMPTY_SUMMARY, SUBMISSIONS, SUMMARY } from "../finance-sample";
import { sampleStatement } from "../settlement-sample";
import { subMoney } from "@/lib/money";

export const metadata = { title: "CMS · Institution payment-to-owner preview (dev)" };

// Dev-only preview of the Institution Admin's payment-to-owner page (5.4): balance line, form, history with a
// reversed approval. Invented amounts and references; never written to any database. ?v=none nothing sent yet.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const none = sp.v === "none";
  const status = (["pending", "approved", "rejected", "reversed"] as const).find((s) => s === sp.status) ?? "all";
  const rows = none ? [] : SUBMISSIONS.filter((r) => status === "all" || r.status === status);
  const room = sampleStatement(!none).months.map((m) => ({ month: m.month, net: m.net, tagged: m.tagged, pendingTagged: m.pendingTagged,
    room: subMoney(m.remaining, m.pendingTagged) }));
  return (
    <NavPathOverride path="/submissions"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <SubmitView s={none ? EMPTY_SUMMARY : SUMMARY} rows={rows} total={rows.length} p={{ status, page: 1 }} locale={(await getLocale()) as Locale}
        today="2026-12-16" requestId="00000000-0000-4000-8000-000000000999" room={room} />
    </InstitutionShell></NavPathOverride>
  );
}
