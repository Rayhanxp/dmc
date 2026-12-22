import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { InstitutionsView, parseInstitutionsQuery } from "@/components/institutions/institutions-view";
import type { InstitutionFormResult } from "@/actions/institutions";
import type { Msg } from "@/i18n/msg";
import type { Locale } from "@/i18n/config";
import { REAL_EMPTY_ROWS, SAMPLE_ROWS } from "../sa-sample";

export const metadata = { title: "CMS · SA institutions preview (dev)" };

// Dev-only preview of the real Institutions view. ?v=real (default) | sample | none; &add=1 opens the Add form,
// &err=1 shows it with field errors (as the server would return them).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const v = sp.v ?? "real";
  const rows = v === "none" ? [] : v === "sample" ? SAMPLE_ROWS : REAL_EMPTY_ROWS;
  const admins = v === "sample" ? { [rows[0].id]: ["Kamal Hossain"], [rows[2].id]: ["Farhana Akter", "Tanvir Ahmed"] } : {};
  const [ti, tv] = await Promise.all([getTranslations("institution"), getTranslations("validation")]);
  const err: InstitutionFormResult | undefined = sp.err ? { error: ti("fixFields") as Msg,
    fields: { code: ti("codeTaken") as Msg, eiin: tv("eiin") as Msg } } : undefined;
  return (
    <NavPathOverride path="/institutions"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0, "/dev/ui/sa-overview")} institutionCount={rows.length}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <InstitutionsView rows={rows} admins={admins} locale={(await getLocale()) as Locale} year={2026}
        query={parseInstitutionsQuery(sp)} showAdd={sp.add === "1"} addPreview={err} />
    </SuperAdminShell></NavPathOverride>
  );
}
