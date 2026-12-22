import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SettingsView, type AuditPreviewRow } from "@/components/settings/settings-view";
import type { Locale } from "@/i18n/config";
import { REAL_EMPTY_ROWS } from "../sa-sample";
import { samplePic } from "../media/sample-pic";

export const metadata = { title: "CMS · SA settings preview (dev)" };

const inst = (i: number) => ({ name: REAL_EMPTY_ROWS[i].name, name_bn: REAL_EMPTY_ROWS[i].name_bn });
// Invented entries for the preview only.
const AUDIT: AuditPreviewRow[] = [
  { id: "5", at: "2026-12-09T11:20:00Z", who: "Mizanur Rahman", action: "submit_remittance", inst: inst(4), ref: "PS-0145" },
  { id: "4", at: "2026-12-09T08:05:00Z", who: "Shirin Sultana", action: "submit_remittance", inst: inst(1), ref: "PS-0146" },
  { id: "3", at: "2026-12-02T05:30:00Z", who: "Super Admin", action: "approve_remittance", inst: inst(3), ref: null },
  { id: "2", at: "2026-12-01T10:02:00Z", who: "Super Admin", action: "reject_remittance", inst: inst(1), ref: null },
  { id: "1", at: "2026-11-30T12:44:00Z", who: "Farhana Akter", action: "void_payment", inst: inst(2), ref: null },
];

// Dev-only preview of the real Settings view. ?v=sample (default) | none (no audit entries yet). ?pic=1: own picture and
// the CMS logo (6d), drawn in code. Saving a name or a logo needs a signed-in Super Admin and fails here.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const on = sp.pic === "1";
  const cms = on ? samplePic(205, "logo") : null;
  return (
    <NavPathOverride path="/settings"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0)} institutionCount={5} cmsLogo={cms}
      user={{ name: "Super Admin", role: "Platform owner", email: "S01 · owner@example.com", avatar: on ? samplePic(30) : null }}>
      <SettingsView name="Super Admin" email="owner@example.com" loginId="S01" lastChanged="2 Nov 2026"
        audit={sp.v === "none" ? [] : AUDIT} locale={(await getLocale()) as Locale} avatar={on ? samplePic(30) : null} platformLogo={cms} />
    </SuperAdminShell></NavPathOverride>
  );
}
