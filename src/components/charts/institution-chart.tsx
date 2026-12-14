"use client";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type P = { name: string; collections: number; expenses: number; approved: number };
const lakh = (n: number) => (n >= 100000 ? `${(n / 100000).toFixed(1)}L` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function InstitutionChart({ data }: { data: P[] }) {
  if (!data.some((d) => d.collections || d.expenses || d.approved)) return <p className="grid h-48 place-items-center text-sm text-slate-500">এখনো কোনো লেনদেন নেই</p>;
  return (
    <div role="img" aria-label="প্রতিষ্ঠানভিত্তিক আদায়, ব্যয় ও remittance তুলনা">
      <ResponsiveContainer width="100%" height={Math.max(260, data.length * 56)}>
        <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
          <XAxis type="number" tick={{ fontSize: 12 }} tickFormatter={lakh} />
          <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 12 }} />
          <Tooltip formatter={(v) => `৳ ${new Intl.NumberFormat("en-IN").format(Number(v))}`} />
          <Legend />
          <Bar dataKey="collections" name="ফি আদায়" fill="#4f46e5" radius={[0, 4, 4, 0]} />
          <Bar dataKey="expenses" name="ব্যয়" fill="#f59e0b" radius={[0, 4, 4, 0]} />
          <Bar dataKey="approved" name="অনুমোদিত remittance" fill="#10b981" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
