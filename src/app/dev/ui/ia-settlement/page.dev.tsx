import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { InstitutionSettlementView } from "@/components/settlement/settlement-view";
import { readHistoryParams } from "@/lib/settlement-data";
import type { Locale } from "@/i18n/config";
import { samplePage } from "../settlement-sample";

export const metadata = { title: "CMS · Institution settlement preview (dev)" };

// Dev-only preview of the Institution Admin's settlement page (6f). Invented amounts; never written to any database.
// ?v=none a fresh institution with no activity.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <NavPathOverride path="/settlement"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <InstitutionSettlementView d={samplePage(sp.v !== "none", readHistoryParams(sp), sp.month)} basePath="/dev/ui/ia-settlement" locale={(await getLocale()) as Locale} />
    </InstitutionShell></NavPathOverride>
  );
}
