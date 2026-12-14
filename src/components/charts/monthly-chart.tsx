"use client";
import { useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBDT, moneyToChartNumber, sumMoney } from "@/lib/money";

// Money arrives as exact NUMERIC strings. Numbers are made only for bar geometry, after exact addition.
type M = string | number | null;
type P = { month: string; collections: M; other_income: M; expenses: M };
const lakh = (n: number) => (n >= 100000 ? `${(n / 100000).toFixed(1)}L` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function MonthlyChart({ data }: { data: P[] }) {
  const t = useTranslations("charts");
  const rows = data.map((d) => ({ month: d.month, income: moneyToChartNumber(sumMoney([d.collections, d.other_income])), expenses: moneyToChartNumber(d.expenses) }));
  if (!rows.some((r) => r.income || r.expenses)) return <p className="grid h-48 place-items-center text-sm text-slate-500">{t("noTransactions")}</p>;
  return (
    <div role="img" aria-label={t("monthlyAria")}>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="month" tick={{ fontSize: 12 }} />
          <YAxis tick={{ fontSize: 12 }} tickFormatter={lakh} width={44} />
          <Tooltip formatter={(v) => formatBDT(v as number)} />
          <Legend />
          <Bar dataKey="income" name={t("income")} fill="#4f46e5" radius={[4, 4, 0, 0]} />
          <Bar dataKey="expenses" name={t("expenses")} fill="#f59e0b" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
