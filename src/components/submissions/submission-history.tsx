import { useTranslations } from "next-intl";
import { formatDateTime } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { formatBDTFixed } from "@/lib/money";

export type HistoryRow = {
  id: string; ps_no: string | null; amount: string | number; note: string | null; status: "pending" | "approved" | "rejected" | "reversed";
  submitted_at: string; review_note: string | null;
  /** remittance_reversals (018b) embedded one-to-one: present only for a reversed submission. */
  reversal: { reason: string; reversed_at: string } | null;
};

/** Newest submissions shown (performance rule B1: no unbounded list); paging comes with the Phase 5 rebuild. */
export const HISTORY_LIMIT = 50;

const BADGE: Record<HistoryRow["status"], string> = {
  pending: "bg-amber-50 text-amber-700", approved: "bg-emerald-50 text-emerald-700", rejected: "bg-rose-50 text-rose-700",
  reversed: "bg-slate-100 text-slate-700",
};

/** Institution Admin's submission history (legacy layout until the Phase 5 rebuild). A reversed approval shows when,
 *  why, and that the money is back in Available. Pure view: the page loads the rows; the dev preview passes samples. */
export function SubmissionHistory({ rows, locale }: { rows: HistoryRow[]; locale: Locale }) {
  const t = useTranslations("submissions");
  const ts = useTranslations("payments.status");
  return (
    <section>
      <h2 className="mb-2 font-medium">{t("history.title")}</h2>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
        {rows.map((r) => (
          <li key={r.id} className="px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium num">{formatBDTFixed(r.amount)}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${BADGE[r.status]}`}>{r.status === "reversed" ? t("reversed.badge") : ts(r.status)}</span>
            </div>
            <div className="text-xs text-slate-500">{r.ps_no ? `${r.ps_no} · ` : ""}{formatDateTime(r.submitted_at, locale)}{r.note ? ` · ${r.note}` : ""}</div>
            {r.status === "rejected" && r.review_note && <div className="mt-1 text-xs text-rose-700">{t("history.reason", { reason: r.review_note })}</div>}
            {r.status === "reversed" && (
              <div className="mt-1 text-xs text-slate-700" role="note">
                {t("reversed.line", { ps: r.ps_no ?? "—", date: r.reversal ? formatDateTime(r.reversal.reversed_at, locale) : "—" })}
                {r.reversal && <div>{t("history.reason", { reason: r.reversal.reason })}</div>}
                <div className="text-slate-500">{t("reversed.effect")}</div>
              </div>
            )}
          </li>
        ))}
        {!rows.length && <li className="px-4 py-6 text-center text-slate-500">{t("history.empty")}</li>}
      </ul>
      {rows.length >= HISTORY_LIMIT && <p className="mt-2 text-xs text-slate-500">{t("history.limited", { n: String(HISTORY_LIMIT) })}</p>}
    </section>
  );
}
