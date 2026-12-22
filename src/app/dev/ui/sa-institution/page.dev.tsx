import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { INST_TABS, InstitutionDetailView, type InstTab, type InstTabData } from "@/components/institutions/institution-detail-view";
import type { AdminRow } from "@/components/admins/admins-panel";
import { samplePic } from "../media/sample-pic";
import type { Locale } from "@/i18n/config";
import type { InstitutionView, InstPayment } from "@/lib/institution-data";
import type { ListParams } from "@/lib/students-data";
import { realProfile, sampleMonths } from "../sa-sample";
import { LIST } from "../ia-students/sample";
import { samplePage } from "../settlement-sample";
import { readHistoryParams } from "@/lib/settlement-data";
import { CATEGORIES, EMPTY_SUMMARY, MONTHS, SUMMARY, filtered, params } from "../finance-sample";

export const metadata = { title: "CMS · SA institution detail preview (dev)" };

const SAMPLE_ADMINS: AdminRow[] = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Kamal Hossain", loginId: "A00101", email: "kamal@example.com", status: "active" },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "Farhana Akter", loginId: "A00102", email: null, status: "pending" },
];

/** Invented figures (never written to any database). ?v=real shows a fresh institution: no activity, no admins. */
function sampleView(sample: boolean, inactive: boolean): InstitutionView {
  const months = sampleMonths(2026, sample);
  return {
    profile: realProfile(0, inactive), today: "2026-12-16", classes: sample ? 3 : 0, admins: sample ? ["Kamal Hossain"] : [],
    studentsTotal: sample ? 243 : 0, studentsActive: sample ? 160 : 0, outstanding: sample ? "153650.50" : "0.00", owing: sample ? 41 : 0,
    monthCollection: sample ? "413500.50" : "0.00",
    collections: sample ? "8963500.50" : "0.00", paymentsCount: sample ? 5810 : 0, otherIncome: sample ? "45000.00" : "0.00",
    expenses: sample ? "3408700.00" : "0.00", approved: sample ? "4340000.00" : "0.00",
    available: sample ? "253500.00" : "0.00", pending: sample ? "120000.00" : "0.00", pendingCount: sample ? 1 : 0, months,
    hqExpensesYear: sample ? "180000.00" : "0.00", received: sample ? "4340000.00" : "0.00", hqTotal: sample ? "210000.00" : "0.00",
    ownerNet: sample ? "4130000.00" : "0.00",
  };
}
const S = (n: number, name: string, code: string) => ({ studentId: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`, studentCode: code, studentName: name });
const PAYMENTS: InstPayment[] = [
  { id: "p1", receipt: "DMC-001-2026-005810", paidAt: "2026-12-15T05:12:00Z", amount: "3000.00", method: "cash", status: "confirmed", voidReason: null, ...S(1, "Nusrat Jahan", "2026-0012") },
  { id: "p2", receipt: "DMC-001-2026-005809", paidAt: "2026-12-15T04:40:00Z", amount: "1500.00", method: "bkash", status: "confirmed", voidReason: null, ...S(2, "Tanvir Hasan", "2026-0031") },
  { id: "p3", receipt: "DMC-001-2026-005808", paidAt: "2026-12-14T09:05:00Z", amount: "4500.00", method: "cash", status: "voided", voidReason: "Wrong student selected", ...S(3, "রাকিব হোসেন", "2026-0044") },
  { id: "p4", receipt: "DMC-001-2026-005807", paidAt: "2026-12-14T08:30:00Z", amount: "12000.00", method: "bank", status: "confirmed", voidReason: null, ...S(4, "Farhana Yasmin", "2025-0102") },
  { id: "p5", receipt: "DMC-001-2026-005806", paidAt: "2026-12-12T06:00:00Z", amount: "800.00", method: "nagad", status: "confirmed", voidReason: null, ...S(5, "Mahin Islam", "2026-0058") },
];

// Dev-only preview of the real institution page. ?tab=summary|classes|students|payments|expenses|settlement; ?v=sample (default: a fresh
// institution with no activity); &inactive=1 a deactivated institution; &created=1 the "just created" notice.
// 6d: &edit=1 opens the Edit info form; &pic=1 also shows the CMS logo in the sidebar.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sample = sp.v === "sample";
  const tab: InstTab = (INST_TABS as readonly string[]).includes(sp.tab ?? "") ? sp.tab as InstTab : "summary";
  const p: ListParams = { q: null, classId: null, status: "active", duesOnly: false, page: 1 };
  const empty = { ...LIST, rows: [], total: 0, counts: { active: 0, inactive: 0, graduated: 0 }, classCards: [], totalDue: "0.00", studentsWithDue: 0 };
  const body: InstTabData = tab === "classes" ? { tab, classes: sample ? LIST.classCards : [], totalDue: sample ? LIST.totalDue : "0.00",
      studentsWithDue: sample ? LIST.studentsWithDue : 0, active: sample ? LIST.counts.active : 0 }
    : tab === "students" ? { tab, p, data: sample ? { ...LIST, feeTypes: [] } : empty }
    : tab === "payments" ? { tab, rows: sample ? PAYMENTS : [], total: sample ? 5813 : 0, status: "all", page: 1 }
    : tab === "expenses" ? { tab, list: sample ? filtered(params(sp)) : { rows: [], total: 0 }, summary: sample ? SUMMARY : EMPTY_SUMMARY,
      categories: CATEGORIES, p: params(sp), months: MONTHS, today: "2026-12-16" }
    : tab === "settlement" ? { tab, ...samplePage(sample, readHistoryParams(sp), sp.month) }
    : { tab, admins: sample ? SAMPLE_ADMINS : [], emailMode: "link" };
  return (
    <NavPathOverride path="/institutions"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0, "/dev/ui/sa-institutions")} institutionCount={5} cmsLogo={sp.pic === "1" ? samplePic(205, "logo") : null}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <InstitutionDetailView editOpen={sp.edit === "1"} view={sampleView(sample, sp.inactive === "1")} body={body} locale={(await getLocale()) as Locale} created={sp.created === "1"}
        logo={sp.pic === "1" ? samplePic(245, "logo") : null} />
    </SuperAdminShell></NavPathOverride>
  );
}
