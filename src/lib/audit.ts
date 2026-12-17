import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addMonths, monthRange } from "@/lib/reports";

// Audit log (Phase 4c). One page per request, newest first. Every filter matches an index:
//   none → audit_logs_created_idx (015) · institution → audit_logs_inst_created_idx (008)
//   action → audit_logs_action_created_idx (017) · actor → audit_logs_actor_created_idx (017)
// RLS (001): Super Admin reads all rows, an Institution Admin only their institution's.

export const AUDIT_PAGE = 50;
/** Action codes written by the SQL functions, grouped for the filter. Unknown codes still list (shown as the code). */
export const AUDIT_GROUPS = {
  money: ["record_payment", "void_payment", "record_income", "void_income", "record_expense", "void_expense",
    "add_finance_category", "activate_finance_category", "deactivate_finance_category"],
  remittance: ["submit_remittance", "approve_remittance", "reject_remittance", "reverse_remittance"],
  school: ["class_create", "class_update", "class_archive", "class_restore", "classes_from_template", "class_fees_set",
    "fee_type_create", "fee_type_update", "fee_type_archive", "fee_type_restore", "fee_types_from_template"],
  students: ["student_create", "student_update", "student_deactivate", "student_graduate", "student_reactivate", "student_class_change", "student_fee_set", "class_fee_charge",
    "fee_backfill", "opening_balance_add", "opening_balance_bulk", "obligation_waive", "class_fee_waive", "student_import"],
  accounts: ["create", "status_change", "invite_admin", "invite_link_created", "reset_link_created", "password_set", "password_reset", "password_changed", "admin_deactivate", "admin_reactivate",
    "profile_rename", "institution_update", "platform_logo_set", "platform_logo_replace", "platform_logo_remove"],
} as const;
export const AUDIT_ACTIONS = Object.values(AUDIT_GROUPS).flat();
/** Actions only the Super Admin performs: an Institution Admin cannot read that actor's profile (RLS), so the row says "Super Admin". */
export const SUPER_ACTIONS: ReadonlySet<string> = new Set(["create", "status_change", "invite_admin", "invite_link_created", "reset_link_created", "admin_deactivate", "admin_reactivate", "institution_update", "approve_remittance", "reject_remittance", "reverse_remittance"]);

const int = z.coerce.number().int();
const schema = z.object({
  inst: z.string().uuid().optional().catch(undefined),
  actor: z.string().uuid().optional().catch(undefined),
  action: z.enum(AUDIT_ACTIONS as unknown as [string, ...string[]]).optional().catch(undefined),
  from: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().catch(undefined),
  to: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().catch(undefined),
  fy: int.min(2000).max(2100).optional().catch(undefined), fm: int.min(1).max(12).optional().catch(undefined),
  ty: int.min(2000).max(2100).optional().catch(undefined), tm: int.min(1).max(12).optional().catch(undefined),
  page: int.min(1).max(100000).catch(1),
});
export type AuditParams = { from: string; to: string; inst: string | null; actor: string | null; action: string | null; page: number };

/** Defaults: the last 12 months. Institution and actor filters are Super Admin only (RLS limits an Institution Admin anyway). */
export function readAuditParams(raw: Record<string, string | undefined>, isSuper: boolean): AuditParams {
  const p = schema.parse(raw);
  const { from, to } = monthRange(p, 11, 1200);
  return { from, to, inst: isSuper ? p.inst ?? null : null, actor: isSuper ? p.actor ?? null : null, action: p.action ?? null, page: p.page };
}

export type AuditRow = {
  id: string; at: string; action: string; actorId: string | null; who: string | null;
  inst: { name: string; name_bn: string | null; code: string } | null; details: Record<string, unknown>;
};

const dhakaStart = (m: string) => `${m}-01T00:00:00+06:00`;

/** One page + exact count for the filtered range (one query). */
export async function loadAudit(sb: SupabaseClient, p: AuditParams): Promise<{ rows: AuditRow[]; count: number }> {
  let q = sb.from("audit_logs")
    .select("id, action, actor_id, details, created_at, profiles(full_name), institutions(name, name_bn, code)", { count: "exact" })
    .gte("created_at", dhakaStart(p.from)).lt("created_at", dhakaStart(addMonths(p.to, 1)));
  if (p.inst) q = q.eq("institution_id", p.inst);
  if (p.actor) q = q.eq("actor_id", p.actor);
  if (p.action) q = q.eq("action", p.action);
  const from = (p.page - 1) * AUDIT_PAGE;
  const { data, error, count } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + AUDIT_PAGE - 1);
  if (error) throw new Error(`audit_logs: ${error.message}`);
  return {
    count: count ?? 0,
    rows: (data ?? []).map((r) => ({
      id: String(r.id), at: r.created_at as string, action: r.action as string, actorId: (r.actor_id as string | null) ?? null,
      who: (r.profiles as unknown as { full_name: string } | null)?.full_name ?? null,
      inst: (r.institutions as unknown as AuditRow["inst"]) ?? null,
      details: (r.details ?? {}) as Record<string, unknown>,
    })),
  };
}
