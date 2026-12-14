import { useTranslations } from "next-intl";
import { formatBDT } from "@/lib/money";

export type Fin = {
  collections: number | string; other_income: number | string; expenses: number | string;
  approved_remittance: number | string; pending_remittance: number | string; available: number | string; available_to_remit: number | string;
};

export function BalanceCards({ f }: { f: Fin }) {
  const t = useTranslations("balance");
  const cards: [string, number | string, string?][] = [
    [t("available"), f.available, "text-indigo-700"],
    [t("pendingRemittance"), f.pending_remittance],
    [t("remittable"), f.available_to_remit, "text-emerald-700"],
    [t("collections"), f.collections],
    [t("otherIncome"), f.other_income],
    [t("expenses"), f.expenses],
    [t("approvedRemittance"), f.approved_remittance],
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map(([label, v, tone]) => (
        <div key={label} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm text-slate-500">{label}</div>
          <div className={`mt-1 text-2xl font-semibold ${tone ?? "text-slate-900"}`}>{formatBDT(v)}</div>
        </div>
      ))}
    </div>
  );
}
