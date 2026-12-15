import { getLocale } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { ActionForm, Field } from "@/components/shared/action-form";
import { BalanceCards } from "@/components/shared/balance-cards";
import { submitRemittance } from "@/actions/finance";
import { formatBDT } from "@/lib/money";
import { SubmissionHistory, type HistoryRow, HISTORY_LIMIT } from "@/components/submissions/submission-history";

export default async function Submissions() {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const [{ data: fin }, { data: rows }] = await Promise.all([
    supabase.from("v_institution_financials").select("*").eq("institution_id", me.institutionId!).single(),
    // remittance_reversals (018b, RLS: own institution) is one-to-one with a reversed submission: who/why is embedded.
    supabase.from("remittance_submissions").select("id, ps_no, amount, note, status, submitted_at, review_note, remittance_reversals(reason, reversed_at)").order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(HISTORY_LIMIT),
  ]);
  const locale = await getLocale();
  const history: HistoryRow[] = (rows ?? []).map(({ remittance_reversals: rv, ...r }) => ({
    ...r, status: r.status as HistoryRow["status"], reversal: ([] as { reason: string; reversed_at: string }[]).concat(rv ?? [])[0] ?? null,
  }));
  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold text-slate-900">Super Admin-এর কাছে টাকা জমা</h1>
      {fin && <BalanceCards f={fin} />}
      <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-1 font-medium">নতুন আবেদন</h2>
          <p className="mb-3 text-xs text-slate-500">সর্বোচ্চ {formatBDT(fin?.available_to_remit ?? 0)}। অনুমোদনের আগে এই টাকা আলাদা করে রাখা হয়।</p>
          <ActionForm action={submitRemittance} submitLabel="আবেদন জমা দিন">
            <input type="hidden" name="requestId" value={randomUUID()} />
            <Field label="পরিমাণ (৳)" name="amount" type="number" />
            <Field label="নোট (ঐচ্ছিক)" name="note" />
          </ActionForm>
        </section>
        <SubmissionHistory rows={history} locale={locale as Locale} />
      </div>
    </div>
  );
}
