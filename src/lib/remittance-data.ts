import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// Read-only loaders for the Super Admin "Payment submissions" screen (migration 015). Every figure is computed in
// the database (NUMERIC strings, never summed here) and every list is one page (performance budget B1–B5).
// RLS applies: these run with the caller's session. A failed query throws (the page shows the error, never zeros).

export const PAGE_SIZE = 25;
export const TABS = ["pending", "approved", "rejected", "all"] as const;
export type Tab = (typeof TABS)[number];
export type Method = "cash" | "bkash" | "nagad" | "bank" | "other";
export type RemStatus = "pending" | "approved" | "rejected";

export type PaymentsQuery = { tab: Tab; institution: string | null; period: string | null; q: string; page: number; id: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** ?tab=&inst=&period=YYYY-MM&q=&page=&id= ; anything unknown falls back to the default. */
export function parsePaymentsQuery(sp: Record<string, string | undefined>): PaymentsQuery {
  const tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "pending";
  return {
    tab,
    institution: sp.inst && UUID.test(sp.inst) ? sp.inst : null,
    period: sp.period && MONTH.test(sp.period) ? sp.period : null,
    q: (sp.q ?? "").trim().slice(0, 60),
    page: Math.min(10_000, Math.max(1, Math.floor(Number(sp.page)) || 1)),
    id: sp.id && UUID.test(sp.id) ? sp.id : null,
  };
}

export type RemSummary = {
  pendingTotal: string; pendingCount: number; approvedMonthTotal: string; approvedMonthCount: number;
  rejectedMonthTotal: string; rejectedMonthCount: number; receivedTotal: string;
  tabs: Record<Tab, number>;
};

export type RemRow = {
  id: string; psNo: string; institutionId: string; institution: { name: string; name_bn: string | null; code: string };
  amount: string; period: string | null; method: Method | null; paidOn: string | null; reference: string | null; note: string | null;
  status: RemStatus; submittedAt: string; reviewedAt: string | null; reviewNote: string | null;
};

export type ReviewContext = {
  available: string; availableAfter: string; receivedTotal: string; receivedAfter: string;
  withinBalance: boolean; referenceReuseCount: number; submittedBy: string | null;
};

export type InstitutionOption = { id: string; name: string; name_bn: string | null; code: string };

function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const toRow = (r: Raw): RemRow => ({
  id: r.id as string, psNo: r.ps_no as string, institutionId: r.institution_id as string,
  institution: { name: r.institution_name as string, name_bn: str(r.institution_name_bn), code: r.institution_code as string },
  amount: String(r.amount), period: str(r.period), method: (r.method as Method | null) ?? null, paidOn: str(r.paid_on),
  reference: str(r.reference), note: str(r.note), status: r.status as RemStatus, submittedAt: r.submitted_at as string,
  reviewedAt: str(r.reviewed_at), reviewNote: str(r.review_note),
});

const filters = (q: PaymentsQuery) => ({ p_institution: q.institution, p_period: q.period ? `${q.period}-01` : null, p_q: q.q || null });

export async function loadRemSummary(sb: SupabaseClient, q: PaymentsQuery): Promise<RemSummary> {
  const rows = must<Raw[]>(await sb.rpc("remittance_summary", filters(q)), "remittance_summary");
  const r = rows[0] ?? {};
  return {
    pendingTotal: String(r.pending_total ?? "0.00"), pendingCount: Number(r.pending_count ?? 0),
    approvedMonthTotal: String(r.approved_month_total ?? "0.00"), approvedMonthCount: Number(r.approved_month_count ?? 0),
    rejectedMonthTotal: String(r.rejected_month_total ?? "0.00"), rejectedMonthCount: Number(r.rejected_month_count ?? 0),
    receivedTotal: String(r.received_total ?? "0.00"),
    tabs: { pending: Number(r.tab_pending ?? 0), approved: Number(r.tab_approved ?? 0), rejected: Number(r.tab_rejected ?? 0), all: Number(r.tab_all ?? 0) },
  };
}

/** One page of the list plus the number of rows matching the filters. */
export async function loadRemPage(sb: SupabaseClient, q: PaymentsQuery, pageSize = PAGE_SIZE, page = q.page): Promise<{ rows: RemRow[]; total: number }> {
  const rows = must<Raw[]>(await sb.rpc("remittance_list", {
    p_status: q.tab === "all" ? null : q.tab, ...filters(q), p_limit: pageSize, p_offset: (page - 1) * pageSize,
  }), "remittance_list");
  return { rows: rows.map(toRow), total: Number(rows[0]?.total_count ?? 0) };
}

/** One submission by id (any status), for the review panel when it is not on the current page. */
export async function loadRemById(sb: SupabaseClient, id: string): Promise<RemRow | null> {
  const r = must<Raw | null>(await sb.from("remittance_submissions")
    .select("id, ps_no, institution_id, amount, period, method, paid_on, reference, note, status, submitted_at, reviewed_at, review_note, institutions(name, name_bn, code)")
    .eq("id", id).maybeSingle(), "remittance_submissions");
  if (!r) return null;
  const i = r.institutions as { name: string; name_bn: string | null; code: string };
  return toRow({ ...r, institution_name: i.name, institution_name_bn: i.name_bn, institution_code: i.code });
}

export async function loadReviewContext(sb: SupabaseClient, id: string): Promise<ReviewContext | null> {
  const rows = must<Raw[]>(await sb.rpc("remittance_review_context", { p_id: id }), "remittance_review_context");
  const r = rows[0];
  if (!r) return null;
  return {
    available: String(r.available), availableAfter: String(r.available_after), receivedTotal: String(r.received_total),
    receivedAfter: String(r.received_after), withinBalance: r.within_balance === true,
    referenceReuseCount: Number(r.reference_reuse_count ?? 0), submittedBy: str(r.submitted_by_name),
  };
}

/** For the Institution filter (a small set: one row per institution). */
export async function loadInstitutionOptions(sb: SupabaseClient): Promise<InstitutionOption[]> {
  return must<InstitutionOption[]>(await sb.from("institutions").select("id, name, name_bn, code").order("code"), "institutions");
}
