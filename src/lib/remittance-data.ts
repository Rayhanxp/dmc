import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";

// Read-only loaders for Payment submissions (Super Admin). Every query runs with the caller's session (RLS applies).
// Totals come from SQL (migration 015); the list is paginated in the database (performance rule B1).

export const TABS = ["pending", "approved", "rejected", "reversed", "all"] as const;
export type Tab = (typeof TABS)[number];
export const PAGE_SIZE = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SubmissionsQuery = { tab: Tab; q: string; inst: string | null; period: string | null; page: number; id: string | null };

/** ?tab=&q=&inst=&period=YYYY-MM&page=&id= ; anything unknown falls back to the default. */
export function parseSubmissionsQuery(sp: Record<string, string | undefined>): SubmissionsQuery {
  const tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "pending";
  // Search is matched with ILIKE inside a PostgREST filter: keep only characters a PS number or a bank reference uses.
  const q = (sp.q ?? "").replace(/[^A-Za-z0-9 \-_/]/g, "").trim().slice(0, 40);
  const inst = sp.inst && UUID.test(sp.inst) ? sp.inst : null;
  const period = sp.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.period) ? sp.period : null;
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const id = sp.id && UUID.test(sp.id) ? sp.id : null;
  return { tab, q, inst, period, page, id };
}

export type Method = "cash" | "bkash" | "nagad" | "bank" | "other";
export type SubmissionRow = {
  id: string; psNo: string | null; institutionId: string; instName: string; instNameBn: string | null; instCode: string;
  amount: string; period: string | null; method: Method | null; paidOn: string | null; reference: string | null; note: string | null;
  status: "pending" | "approved" | "rejected" | "reversed"; submittedAt: string; reviewedAt: string | null; reviewNote: string | null;
};

export type RemittanceOverview = {
  pendingCount: number; pendingTotal: string; approvedMonthCount: number; approvedMonthTotal: string;
  rejectedMonthCount: number; rejectedMonthTotal: string; receivedTotal: string;
  reversedCount: number; reversedTotal: string;
  counts: Record<Tab, number>;
};

/** freeAtApproval = Available − pending of OTHER submissions: exactly what review_remittance checks (migration 016).
 *  approvedAt / reversed* (migration 018b): when it was approved, and who reversed it, when and why (null unless reversed). */
export type ReviewInfo = {
  available: string; receivedTotal: string; referenceUses: number; submitter: string | null; freeAtApproval: string;
  approvedAt: string | null; reversedAt: string | null; reversedBy: string | null; reversalReason: string | null;
  /** 6f: the month this remittance is for (statement row): net, approved for it, still awaiting for it, remaining. */
  tag: { net: string; tagged: string; pendingTagged: string; remaining: string } | null;
};

const money = (v: unknown) => sumMoney([v as string | null]);
const SELECT = "id, ps_no, institution_id, amount, period:for_month, method, paid_on, reference, note, status, submitted_at, reviewed_at, review_note, institutions(name, name_bn, code)";

function toRow(r: Record<string, unknown>): SubmissionRow {
  const i = (r.institutions ?? {}) as { name?: string; name_bn?: string | null; code?: string };
  return {
    id: r.id as string, psNo: (r.ps_no as string | null) ?? null, institutionId: r.institution_id as string,
    instName: i.name ?? "", instNameBn: i.name_bn ?? null, instCode: i.code ?? "",
    amount: money(r.amount), period: (r.period as string | null) ?? null, method: (r.method as Method | null) ?? null,
    paidOn: (r.paid_on as string | null) ?? null, reference: (r.reference as string | null) ?? null, note: (r.note as string | null) ?? null,
    status: r.status as SubmissionRow["status"], submittedAt: r.submitted_at as string,
    reviewedAt: (r.reviewed_at as string | null) ?? null, reviewNote: (r.review_note as string | null) ?? null,
  };
}

/** Pending is a review queue: oldest first, so nothing waits forever. Every other tab: newest first.
 *  Both directions use the existing (status, submitted_at) / (submitted_at) indexes (a btree reads either way). */
export const oldestFirst = (tab: Tab) => tab === "pending";

/** One page of submissions for the tab and filters (order: see `oldestFirst`), with the filtered total. */
export async function loadSubmissions(sb: SupabaseClient, q: SubmissionsQuery): Promise<{ rows: SubmissionRow[]; total: number }> {
  let query = sb.from("remittance_submissions").select(SELECT, { count: "exact" });
  if (q.tab !== "all") query = query.eq("status", q.tab);
  if (q.inst) query = query.eq("institution_id", q.inst);
  if (q.period) query = query.eq("for_month", `${q.period}-01`);
  if (q.q) query = query.or(`ps_no.ilike.%${q.q}%,reference.ilike.%${q.q}%`);
  const from = (q.page - 1) * PAGE_SIZE;
  const asc = oldestFirst(q.tab);
  const r = await query.order("submitted_at", { ascending: asc }).order("id", { ascending: asc }).range(from, from + PAGE_SIZE - 1);
  if (r.error) throw new Error(`remittance_submissions: ${r.error.message}`);
  return { rows: (r.data ?? []).map((x) => toRow(x as Record<string, unknown>)), total: r.count ?? 0 };
}

/** Every submission matching the filters (same order as the screen) for Excel/CSV, read 1000 rows at a time, at most `max`.
 *  `truncated` says the cap was hit, so the file can say so instead of silently dropping rows. */
export async function loadSubmissionsForExport(sb: SupabaseClient, q: Omit<SubmissionsQuery, "page" | "id">, max = 5000):
  Promise<{ rows: SubmissionRow[]; truncated: boolean }> {
  const out: SubmissionRow[] = [];
  for (let from = 0; from < max; from += 1000) {
    let query = sb.from("remittance_submissions").select(SELECT);
    if (q.tab !== "all") query = query.eq("status", q.tab);
    if (q.inst) query = query.eq("institution_id", q.inst);
    if (q.period) query = query.eq("for_month", `${q.period}-01`);
    if (q.q) query = query.or(`ps_no.ilike.%${q.q}%,reference.ilike.%${q.q}%`);
    const asc = oldestFirst(q.tab);
    const r = await query.order("submitted_at", { ascending: asc }).order("id", { ascending: asc }).range(from, Math.min(from + 999, max));
    if (r.error) throw new Error(`remittance_submissions: ${r.error.message}`);
    const page = (r.data ?? []).map((x) => toRow(x as Record<string, unknown>));
    out.push(...page);
    if (page.length < 1000) return { rows: out.slice(0, max), truncated: false };
  }
  return { rows: out.slice(0, max), truncated: true }; // every chunk was full: there may be more than `max`
}

/** One submission by id (any status), or null. */
export async function loadSubmission(sb: SupabaseClient, id: string): Promise<SubmissionRow | null> {
  const r = await sb.from("remittance_submissions").select(SELECT).eq("id", id).maybeSingle();
  if (r.error) throw new Error(`remittance_submissions: ${r.error.message}`);
  return r.data ? toRow(r.data as Record<string, unknown>) : null;
}

/** Header numbers and tab counts (migrations 015, 018b), optionally for one institution. */
export async function loadRemittanceOverview(sb: SupabaseClient, inst: string | null): Promise<RemittanceOverview> {
  const r = await sb.rpc("remittance_overview", { p_institution: inst });
  if (r.error) throw new Error(`remittance_overview: ${r.error.message}`);
  const o = ((r.data ?? []) as Record<string, unknown>[])[0] ?? {};
  const n = (v: unknown) => Number(v ?? 0);
  return {
    pendingCount: n(o.pending_count), pendingTotal: money(o.pending_total),
    approvedMonthCount: n(o.approved_month_count), approvedMonthTotal: money(o.approved_month_total),
    rejectedMonthCount: n(o.rejected_month_count), rejectedMonthTotal: money(o.rejected_month_total),
    receivedTotal: money(o.received_total), reversedCount: n(o.reversed_count), reversedTotal: money(o.reversed_total),
    counts: { pending: n(o.pending_count), approved: n(o.approved_count), rejected: n(o.rejected_count), reversed: n(o.reversed_count), all: n(o.all_count) },
  };
}

/** Facts for the review panel (migration 015). */
export async function loadReviewInfo(sb: SupabaseClient, id: string): Promise<ReviewInfo | null> {
  const r = await sb.rpc("remittance_review_info", { p_id: id });
  if (r.error) throw new Error(`remittance_review_info: ${r.error.message}`);
  const o = ((r.data ?? []) as Record<string, unknown>[])[0];
  if (!o) return null;
  return { available: money(o.available), receivedTotal: money(o.received_total), referenceUses: Number(o.reference_uses ?? 0),
    submitter: (o.submitter_name as string | null) ?? null, freeAtApproval: money(o.free_at_approval),
    approvedAt: (o.approved_at as string | null) ?? null, reversedAt: (o.reversed_at as string | null) ?? null,
    reversedBy: (o.reversed_by_name as string | null) ?? null, reversalReason: (o.reversal_reason as string | null) ?? null,
    tag: o.tag_month ? (({ net, tagged, pending_tagged, remaining }: Record<string, unknown>) => ({
      net: money(net), tagged: money(tagged), pendingTagged: money(pending_tagged), remaining: money(remaining) }))(o.tag_month as Record<string, unknown>) : null };
}

/** Institutions for the filter menu (small table: read whole). */
export async function loadInstitutionOptions(sb: SupabaseClient): Promise<{ id: string; name: string; name_bn: string | null; code: string }[]> {
  const r = await sb.from("institutions").select("id, name, name_bn, code").order("code");
  if (r.error) throw new Error(`institutions: ${r.error.message}`);
  return r.data ?? [];
}
