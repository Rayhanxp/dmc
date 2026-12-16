import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";

// Settings → Fee categories / Classes: everything in one parallel wave of 5 queries (both template lists in one, 021) (RLS: own institution only).
// Counts and dues come from class_summary() in SQL (rule 12); money stays an exact NUMERIC string.

export type Frequency = "monthly" | "one_time";
export type FeeTypeRow = {
  id: string; name: string; nameBn: string | null; frequency: Frequency; amount: string; active: boolean;
  /** Charged only at admission (021). */ admissionOnly: boolean; templateKey: string | null;
};
export type ClassFee = { feeTypeId: string; amount: string };
export type ClassRow = {
  id: string; name: string; name_bn: string | null; level: string | null; sortOrder: number; archived: boolean;
  fees: ClassFee[]; activeStudents: number; totalStudents: number; outstanding: string;
};
export type TemplateRow = { key: string; name: string; name_bn: string; level: string; board: string };
export type FeeTemplateRow = { key: string; name: string; name_bn: string; frequency: Frequency; admission_only: boolean };
export type SchoolSettings = {
  feeTypes: FeeTypeRow[]; classes: ClassRow[]; templates: TemplateRow[]; feeTemplates: FeeTemplateRow[];
  /** Categories some student has (billing locked). */ assignedFeeTypes: string[];
};

const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);

function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? []) as T;
}

export async function loadSchoolSettings(sb: SupabaseClient): Promise<SchoolSettings> {
  const [ft, cl, sum, tp, fs] = await Promise.all([
    sb.from("fee_types").select("id, name, name_bn, frequency, default_amount, is_active, admission_only, template_key")
      .neq("frequency", "opening_balance").order("is_active", { ascending: false }).order("name").limit(200),
    sb.from("classes").select("id, name, name_bn, level, sort_order, archived_at, class_fees(fee_type_id, amount)")
      .order("sort_order").order("name").limit(300),
    sb.rpc("class_summary"),
    sb.rpc("school_templates"),
    sb.rpc("fee_type_summary"),
  ]);
  type FT = { id: string; name: string; name_bn: string | null; frequency: Frequency; default_amount: string; is_active: boolean;
    admission_only: boolean; template_key: string | null };
  type CL = { id: string; name: string; name_bn: string | null; level: string | null; sort_order: number; archived_at: string | null;
    class_fees: { fee_type_id: string; amount: string }[] | null };
  type SU = { class_id: string; active_students: number; total_students: number; outstanding: string };
  const tpl = must<{ classes?: TemplateRow[]; fees?: FeeTemplateRow[] } | null>(tp, "school_templates");
  const summary = new Map(must<SU[]>(sum, "class_summary").map((s) => [s.class_id, s]));
  return {
    feeTypes: must<FT[]>(ft, "fee_types").map((f) => ({ id: f.id, name: f.name, nameBn: f.name_bn, frequency: f.frequency,
      amount: money(f.default_amount), active: f.is_active, admissionOnly: !!f.admission_only, templateKey: f.template_key })),
    classes: must<CL[]>(cl, "classes").map((c) => {
      const s = summary.get(c.id);
      return {
        id: c.id, name: c.name, name_bn: c.name_bn, level: c.level, sortOrder: c.sort_order, archived: !!c.archived_at,
        fees: (c.class_fees ?? []).map((f) => ({ feeTypeId: f.fee_type_id, amount: money(f.amount) })),
        activeStudents: Number(s?.active_students ?? 0), totalStudents: Number(s?.total_students ?? 0), outstanding: money(s?.outstanding ?? 0),
      };
    }),
    templates: tpl?.classes ?? [],
    feeTemplates: tpl?.fees ?? [],
    assignedFeeTypes: must<{ fee_type_id: string; students: number }[]>(fs, "fee_type_summary").filter((x) => x.students > 0).map((x) => x.fee_type_id),
  };
}
