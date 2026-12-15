import { MonthlyChartLazy } from "@/components/charts/monthly-chart-lazy";

export const metadata = { title: "Kosh · lazy chart preview (dev)" };

// Dev-only: the Institution Admin dashboard chart (recharts, lazy-loaded) with invented figures, never in a database.
const DATA = [
  { month: "2026-07", collections: "184500.00", other_income: "2000.00", expenses: "90300.50" },
  { month: "2026-08", collections: "162000.00", other_income: "0.00", expenses: "88000.00" },
  { month: "2026-09", collections: "190750.00", other_income: "5000.00", expenses: "112400.00" },
  { month: "2026-10", collections: "145000.00", other_income: "800.00", expenses: "73000.00" },
  { month: "2026-11", collections: "178250.50", other_income: "0.00", expenses: "98750.00" },
  { month: "2026-12", collections: "92000.00", other_income: "0.00", expenses: "41500.00" },
];

export default function Page() {
  return <main style={{ padding: 24, maxWidth: 900 }}><section className="cd" style={{ padding: 18 }}><MonthlyChartLazy data={DATA} /></section></main>;
}
