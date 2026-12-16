import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { toDashboard } from "@/lib/dashboard-data";
import { formatLongDate } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const metadata = { title: "Kosh · Institution Admin dashboard preview (dev)" };

// Dev-only preview of /dashboard (PR 5.5). Invented sample in the shape dashboard_data returns; never written to any
// database. ?v=full (default) | empty (a new institution: nothing yet) | down (this month below last month, no pending).
const TODAY = "2026-12-16";
const cls = (id: string, name: string, name_bn: string | null, active: number, owing: number, due: string) => ({ id, name, name_bn, active, owing, due });
const FULL = {
  today: TODAY,
  institution: { name: "Dhaka Management College", name_bn: "ঢাকা ম্যানেজমেন্ট কলেজ", code: "DMC-001" },
  collections: { today: "18500.00", today_count: 12, month: "312000.00", month_count: 214, prev_same_days: "288900.00", change_pct: 8 },
  dues: { total: "486500.00", students: 96, no_class: "0.00" },
  classes: [cls("c9", "Class 9", "নবম শ্রেণি", 112, 24, "102000.00"), cls("c10", "Class 10", "দশম শ্রেণি", 108, 27, "125500.00"),
    cls("c11", "Class 11", "একাদশ শ্রেণি", 90, 19, "96000.00"), cls("c12", "Class 12", "দ্বাদশ শ্রেণি", 88, 26, "163000.00")],
  top: [
    { id: "s1", code: "60401", name: "Farhana Yasmin", class: "Class 12", class_bn: "দ্বাদশ শ্রেণি", section: "A", status: "active", oldest: "2026-07", due: "10500.00" },
    { id: "s2", code: "60419", name: "Mahin Islam", class: "Class 11", class_bn: "একাদশ শ্রেণি", section: "B", status: "active", oldest: "2026-08", due: "9000.00" },
    { id: "s3", code: "60496", name: "Samia Akter", class: "Class 10", class_bn: "দশম শ্রেণি", section: "A", status: "active", oldest: "2026-10", due: "7300.00" },
    { id: "s4", code: "60388", name: "Arif Rahman", class: "Class 9", class_bn: "নবম শ্রেণি", section: "B", status: "inactive", oldest: "2026-09", due: "6000.00" },
    { id: "s5", code: "60512", name: "সাদিয়া খাতুন", class: "Class 10", class_bn: "দশম শ্রেণি", section: "A", status: "active", oldest: "2026-11", due: "3000.00" },
  ],
  payments: [
    { id: "p1", receipt: "DMC-2026-000187", paid_at: "2026-12-16T10:20:00+06:00", amount: "700.00", method: "bkash", student_id: "s3", name: "Samia Akter", code: "60496", class: "Class 10", section: "A" },
    { id: "p2", receipt: "DMC-2026-000186", paid_at: "2026-12-16T09:55:00+06:00", amount: "1500.00", method: "cash", student_id: "s6", name: "Tanvir Hasan", code: "60497", class: "Class 10", section: "A" },
    { id: "p3", receipt: "DMC-2026-000185", paid_at: "2026-12-15T15:10:00+06:00", amount: "3000.00", method: "cash", student_id: "s7", name: "Nusrat Jahan", code: "60512", class: "Class 10", section: "B" },
    { id: "p4", receipt: "DMC-2026-000184", paid_at: "2026-12-15T11:40:00+06:00", amount: "1200.00", method: "nagad", student_id: "s8", name: "রাকিব হোসেন", code: "60388", class: "Class 9", section: "A" },
  ],
  expenses: [
    { id: "e1", date: "2026-12-16", amount: "28000.00", category_code: "salary", category_name: null, note: "Teacher salary", paid_by: "institution", recorder: "Md. Rayhan" },
    { id: "e2", date: "2026-12-15", amount: "25000.00", category_code: "rent", category_name: null, note: null, paid_by: "headquarters", recorder: "Owner" },
    { id: "e3", date: "2026-12-14", amount: "3200.00", category_code: "utilities", category_name: null, note: "Electricity", paid_by: "institution", recorder: "Md. Rayhan" },
  ],
  remittances: [
    { id: "r1", ps_no: "PS-0012", amount: "90000.00", status: "pending", submitted_at: "2026-12-15T12:00:00+06:00", method: "bkash" },
    { id: "r2", ps_no: "PS-0011", amount: "120000.00", status: "approved", submitted_at: "2026-12-02T12:00:00+06:00", method: "bank" },
    { id: "r3", ps_no: "PS-0010", amount: "40000.00", status: "rejected", submitted_at: "2026-11-20T12:00:00+06:00", method: "cash" },
  ],
  finance: { available: "142000.00", pending: "90000.00", cap: "52000.00", pending_count: 1, pending_since: "2026-12-15T12:00:00+06:00" },
};
const EMPTY = {
  today: TODAY, institution: FULL.institution,
  collections: { today: "0.00", today_count: 0, month: "0.00", month_count: 0, prev_same_days: "0.00", change_pct: null },
  dues: { total: "0.00", students: 0, no_class: "0.00" }, classes: [], top: [], payments: [], expenses: [], remittances: [],
  finance: { available: "0.00", pending: "0.00", cap: "0.00", pending_count: 0, pending_since: null },
};
const DOWN = {
  ...FULL,
  collections: { ...FULL.collections, month: "212000.00", prev_same_days: "288900.00", change_pct: -27 },
  dues: { ...FULL.dues, no_class: "4200.00", total: "490700.00", students: 98 },
  remittances: FULL.remittances.slice(1),
  finance: { available: "232000.00", pending: "0.00", cap: "232000.00", pending_count: 0, pending_since: null },
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const v = (await searchParams).v ?? "full";
  const raw = v === "empty" ? EMPTY : v === "down" ? DOWN : FULL;
  const locale = (await getLocale()) as Locale;
  const d = toDashboard(raw as Parameters<typeof toDashboard>[0]);
  return (
    <NavPathOverride path="/dashboard"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <DashboardView d={d} locale={locale} name="Kamal Hossain" greeting="evening" dateLabel={formatLongDate(TODAY, locale)} />
    </InstitutionShell></NavPathOverride>
  );
}
