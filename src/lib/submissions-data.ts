import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import type { PaymentMethod } from "@/lib/payment-methods";

// The Institution Admin's payments to the owner (`/submissions`, 5.4): one page of the history with the count, filtered
// by status, in one request (RLS: own institution; the id is passed too). A reversed submission carries its reversal.

export const SUBMISSION_PAGE = 20;
export const SUBMISSION_STATUSES = ["pending", "approved", "rejected", "reversed"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

const schema = z.object({
  status: z.enum([...SUBMISSION_STATUSES, "all"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
});
export type SubmissionParams = { status: SubmissionStatus | "all"; page: number };
export const readSubmissionParams = (raw: Record<string, string | undefined>): SubmissionParams => {
  const p = schema.parse(raw);
  return { status: p.status ?? "all", page: p.page };
};

export type MySubmission = {
  id: string; psNo: string | null; amount: string; note: string | null; status: SubmissionStatus; submittedAt: string;
  period: string | null; method: PaymentMethod | null; paidOn: string | null; reference: string | null;
  reviewedAt: string | null; reviewNote: string | null; reversal: { reason: string; reversedAt: string } | null;
};

export async function loadMySubmissions(sb: SupabaseClient, inst: string, p: SubmissionParams): Promise<{ rows: MySubmission[]; total: number }> {
  let q = sb.from("remittance_submissions")
    .select("id, ps_no, amount, note, status, submitted_at, period:for_month, method, paid_on, reference, reviewed_at, review_note, remittance_reversals(reason, reversed_at)", { count: "exact" })
    .eq("institution_id", inst);
  if (p.status !== "all") q = q.eq("status", p.status);
  const from = (p.page - 1) * SUBMISSION_PAGE;
  const { data, error, count } = await q.order("submitted_at", { ascending: false }).order("id", { ascending: false }).range(from, from + SUBMISSION_PAGE - 1);
  if (error) throw new Error(`remittance_submissions: ${error.message}`);
  const rows = (data ?? []).map((r) => {
    const rv = ([] as { reason: string; reversed_at: string }[]).concat((r.remittance_reversals as never) ?? [])[0];
    return {
      id: r.id as string, psNo: r.ps_no as string | null, amount: sumMoney([r.amount as string]), note: r.note as string | null,
      status: r.status as SubmissionStatus, submittedAt: r.submitted_at as string, period: r.period as string | null,
      method: r.method as PaymentMethod | null, paidOn: r.paid_on as string | null, reference: r.reference as string | null,
      reviewedAt: r.reviewed_at as string | null, reviewNote: r.review_note as string | null,
      reversal: rv ? { reason: rv.reason, reversedAt: rv.reversed_at } : null,
    } satisfies MySubmission;
  });
  return { rows, total: count ?? 0 };
}
