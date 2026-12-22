import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import type { FeeTemplateRow, FeeTypeRow, Frequency } from "@/lib/school-data";

/**
 * Institution Admin → Fee management (/fees, 6c, docs/plans/phase-6-fee-management.md). Read side only: every change
 * on the page goes through the existing audited SECURITY DEFINER functions (server actions in src/actions/classes.ts).
 * Queries (rule 12): fee categories, open classes with their default fees, fee_overview() — plus ONE for the tab:
 * the fee templates (categories tab) or one page of recent class charges (one-time charge tab). Layout + ≤ 4.
 */
export const FEES_TABS = ["classes", "categories", "charges"] as const;
export type FeesTab = (typeof FEES_TABS)[number];
export const CHARGE_PAGE = 25;
/** `archived`: also show archived fee categories (off by default, 6i). */
export type FeesParams = { tab: FeesTab; page: number; archived: boolean };

export function readFeesParams(raw: Record<string, string | undefined>): FeesParams {
  const tab = (FEES_TABS as readonly string[]).includes(raw.tab ?? "") ? (raw.tab as FeesTab) : "classes";
  const n = Number(raw.page);
  return { tab, page: tab === "charges" && Number.isInteger(n) && n >= 1 && n <= 10000 ? n : 1, archived: raw.arch === "1" };
}
export function feesQuery(p: FeesParams, over: Partial<FeesParams> = {}): string {
  const x = { ...p, ...over };
  const q = new URLSearchParams();
  if (x.tab !== "classes") q.set("tab", x.tab);
  if (x.tab === "charges" && x.page > 1) q.set("page", String(x.page));
  if (x.archived) q.set("arch", "1");
  const s = q.toString();
  return s ? `?${s}` : "";
}

export type FeeClass = {
  id: string; name: string; name_bn: string | null; fees: { feeTypeId: string; amount: string }[];
  activeStudents: number; /** Active students paying a monthly amount different from this class's default. */ different: number;
  /** What this month's monthly fees of the class's active students come to (assignments, not defaults). */ monthlyTotal: string;
};
export type FeeStat = { students: number; activeStudents: number };
export type ChargeRow = {
  id: string; at: string; classId: string | null; className: string; classNameBn: string | null; section: string | null;
  fee: string; month: string; amount: string; students: number; total: string; by: string | null;
};
export type FeesData = {
  month: string;
  kpi: { monthlyCategories: number; oneTimeCategories: number; monthlyTotal: string; different: number };
  feeTypes: FeeTypeRow[]; classes: FeeClass[]; stats: Record<string, FeeStat>; sections: string[];
  feeTemplates: FeeTemplateRow[] | null; charges: { rows: ChargeRow[]; total: number } | null;
};

const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? []) as T;
}

export async function loadFees(sb: SupabaseClient, p: FeesParams): Promise<FeesData> {
  const [ft, cl, ov, tp, ch] = await Promise.all([
    sb.from("fee_types").select("id, name, name_bn, frequency, default_amount, is_active, admission_only, template_key")
      .neq("frequency", "opening_balance").order("is_active", { ascending: false }).order("name").limit(200),
    sb.from("classes").select("id, name, name_bn, class_fees(fee_type_id, amount)").is("archived_at", null)
      .order("sort_order").order("name").limit(300),
    sb.rpc("fee_overview"),
    p.tab === "categories" ? sb.rpc("school_templates") : null,
    p.tab === "charges" ? sb.rpc("class_charge_history", { p_limit: CHARGE_PAGE, p_offset: (p.page - 1) * CHARGE_PAGE }) : null,
  ]);
  type FT = { id: string; name: string; name_bn: string | null; frequency: Frequency; default_amount: string; is_active: boolean;
    admission_only: boolean; template_key: string | null };
  type CL = { id: string; name: string; name_bn: string | null; class_fees: { fee_type_id: string; amount: string }[] | null };
  type OV = { month: string; kpi: { monthly_categories: number; one_time_categories: number; monthly_total: string; different: number };
    classes: { class_id: string; active_students: number; different: number; monthly_total: string }[];
    fee_types: { fee_type_id: string; students: number; active_students: number }[]; sections: string[] };
  type CH = { id: number; created_at: string; class_id: string | null; class_name: string; class_name_bn: string | null; section: string | null;
    fee_name: string; month: string; amount: string; students: number; total: string; actor_name: string | null; total_count: number };
  const o = must<OV>(ov, "fee_overview");
  const per = new Map(o.classes.map((c) => [c.class_id, c]));
  const chRows = ch ? must<CH[]>(ch, "class_charge_history") : null;
  return {
    month: String(o.month).slice(0, 7),
    kpi: { monthlyCategories: Number(o.kpi.monthly_categories), oneTimeCategories: Number(o.kpi.one_time_categories),
      monthlyTotal: money(o.kpi.monthly_total), different: Number(o.kpi.different) },
    feeTypes: must<FT[]>(ft, "fee_types").map((f) => ({ id: f.id, name: f.name, nameBn: f.name_bn, frequency: f.frequency,
      amount: money(f.default_amount), active: f.is_active, admissionOnly: !!f.admission_only, templateKey: f.template_key })),
    classes: must<CL[]>(cl, "classes").map((c) => {
      const s = per.get(c.id);
      return { id: c.id, name: c.name, name_bn: c.name_bn, fees: (c.class_fees ?? []).map((f) => ({ feeTypeId: f.fee_type_id, amount: money(f.amount) })),
        activeStudents: Number(s?.active_students ?? 0), different: Number(s?.different ?? 0), monthlyTotal: money(s?.monthly_total ?? 0) };
    }),
    stats: Object.fromEntries(o.fee_types.map((f) => [f.fee_type_id, { students: Number(f.students), activeStudents: Number(f.active_students) }])),
    sections: o.sections ?? [],
    feeTemplates: tp ? (must<{ fees?: FeeTemplateRow[] } | null>(tp, "school_templates")?.fees ?? []) : null,
    charges: chRows ? {
      total: Number(chRows[0]?.total_count ?? 0),
      rows: chRows.map((r) => ({ id: String(r.id), at: r.created_at, classId: r.class_id, className: r.class_name, classNameBn: r.class_name_bn,
        section: r.section, fee: r.fee_name, month: String(r.month).slice(0, 7), amount: money(r.amount), students: Number(r.students),
        total: money(r.total), by: r.actor_name })),
    } : null,
  };
}
