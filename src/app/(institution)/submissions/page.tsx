import { getLocale } from "next-intl/server";
import { formatDateTime } from "@/i18n/format";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { ActionForm, Field } from "@/components/shared/action-form";
import { BalanceCards } from "@/components/shared/balance-cards";
import { submitRemittance } from "@/actions/finance";
import { formatBDT, formatBDTFixed } from "@/lib/money";

const BADGE: Record<string, string> = { pending: "bg-amber-50 text-amber-700", approved: "bg-emerald-50 text-emerald-700", rejected: "bg-rose-50 text-rose-700" };
const LABEL: Record<string, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected" };

export default async function Submissions() {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const [{ data: fin }, { data: rows }] = await Promise.all([
    supabase.from("v_institution_financials").select("*").eq("institution_id", me.institutionId!).single(),
    supabase.from("remittance_submissions").select("id, amount, note, status, submitted_at, review_note").order("submitted_at", { ascending: false }),
  ]);
  const locale = await getLocale();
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
        <section>
          <h2 className="mb-2 font-medium">আবেদনের ইতিহাস</h2>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {rows?.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <div className="flex items-center justify-between"><span className="font-medium">{formatBDTFixed(r.amount)}</span><span className={`rounded-full px-2 py-0.5 text-xs ${BADGE[r.status]}`}>{LABEL[r.status]}</span></div>
                <div className="text-xs text-slate-500">{formatDateTime(r.submitted_at, locale)}{r.note ? ` · ${r.note}` : ""}</div>
                {r.status === "rejected" && r.review_note && <div className="mt-1 text-xs text-rose-700">কারণ: {r.review_note}</div>}
              </li>
            ))}
            {!rows?.length && <li className="px-4 py-6 text-center text-slate-500">এখনো কোনো আবেদন নেই</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
