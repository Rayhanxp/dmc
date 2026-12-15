import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { InstitutionDetailView } from "@/components/institutions/institution-detail-view";
import type { AdminRow } from "@/components/admins/admins-panel";
import type { Locale } from "@/i18n/config";
import { REAL_EMPTY_ROWS, SAMPLE_ROWS, realProfile, sampleMonths } from "../sa-sample";

export const metadata = { title: "Kosh · SA institution detail preview (dev)" };

const SAMPLE_ADMINS: AdminRow[] = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Kamal Hossain", email: "kamal@example.com", status: "active" },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "Farhana Akter", email: "farhana@example.com", status: "pending" },
];

// Dev-only preview of the real institution page. ?v=real (default: no activity, no admins) | sample;
// &inactive=1 shows a deactivated institution with a reason; &created=1 the "just created" notice.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sample = sp.v === "sample";
  return (
    <NavPathOverride path="/institutions"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0, "/dev/ui/sa-institutions")} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <InstitutionDetailView inst={realProfile(0, sp.inactive === "1")} row={(sample ? SAMPLE_ROWS : REAL_EMPTY_ROWS)[0]}
        available={sample ? "253500.00" : "0.00"} months={sampleMonths(2026, sample)} admins={sample ? SAMPLE_ADMINS : []}
        emailMode="link" locale={(await getLocale()) as Locale} year={2026} today="2026-12-14" created={sp.created === "1"} />
    </SuperAdminShell></NavPathOverride>
  );
}
