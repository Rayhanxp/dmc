import { formatBDT } from "@/lib/money";

export type Fin = {
  collections: number | string; other_income: number | string; expenses: number | string;
  approved_remittance: number | string; pending_remittance: number | string; available: number | string; available_to_remit: number | string;
};

export function BalanceCards({ f }: { f: Fin }) {
  const cards: [string, number | string, string?][] = [
    ["Available balance", f.available, "text-indigo-700"],
    ["Pending remittance", f.pending_remittance],
    ["Remit করা যাবে (Pending বাদে)", f.available_to_remit, "text-emerald-700"],
    ["ফি আদায় (মোট)", f.collections],
    ["অন্যান্য আয়", f.other_income],
    ["মোট ব্যয়", f.expenses],
    ["অনুমোদিত remittance", f.approved_remittance],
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
