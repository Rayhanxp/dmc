import { createClient } from "@/lib/supabase/server";
import { REPORTS, paramsSchema, runReport, type ReportId, type ReportResult } from "@/lib/reports";
import { MonthlyChart } from "@/components/charts/monthly-chart";
import { formatBDTFixed } from "@/lib/money";

const NAMES: Record<ReportId, string> = { monthly: "মাসিক আয়-ব্যয়", payments: "আদায়", dues: "বকেয়া", institutions: "প্রতিষ্ঠান তুলনা" };

export async function ReportsView({ basePath, isSuper, raw }: { basePath: string; isSuper: boolean; raw: Record<string, string | undefined> }) {
  const parsed = paramsSchema.safeParse(raw);
  const p = parsed.success ? parsed.data : paramsSchema.parse({});
  if (p.report === "institutions" && !isSuper) p.report = "monthly";
  const sb = await createClient();
  let result: (ReportResult & { range: { from: string; to: string } }) | undefined, failed = false;
  try { result = await runReport(sb, p, isSuper); } catch { failed = true; }
  const insts = isSuper ? (await sb.from("institutions").select("id, name").order("name")).data ?? [] : [];
  const qs = (extra: Record<string, string>) => new URLSearchParams(Object.entries({ report: p.report, from: result?.range.from ?? "", to: result?.range.to ?? "", inst: p.inst ?? "", ...extra }).filter(([, v]) => v)).toString();
  const tabs = REPORTS.filter((r) => isSuper || r !== "institutions");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-slate-900">রিপোর্ট</h1>
      <nav className="flex flex-wrap gap-2 text-sm">
        {tabs.map((r) => (
          <a key={r} href={`${basePath}?${qs({ report: r })}`} className={`rounded-full px-3 py-1.5 ${p.report === r ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white"}`}>{NAMES[r]}</a>
        ))}
      </nav>
      <form method="get" action={basePath} className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="report" value={p.report} />
        <label>শুরু<input type="month" name="from" defaultValue={result?.range.from} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label>শেষ<input type="month" name="to" defaultValue={result?.range.to} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2" /></label>
        {isSuper && p.report !== "institutions" && (
          <label>প্রতিষ্ঠান
            <select name="inst" defaultValue={p.inst ?? ""} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="">সব</option>{insts.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </label>
        )}
        <button className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">দেখান</button>
        {result && <>
          <a href={`/api/export?${qs({ format: "csv" })}`} className="rounded-lg border border-slate-300 bg-white px-4 py-2">CSV</a>
          <a href={`/api/export?${qs({ format: "xlsx" })}`} className="rounded-lg border border-slate-300 bg-white px-4 py-2">Excel</a>
        </>}
      </form>
      {failed && <p className="text-sm text-rose-700">রিপোর্ট লোড করা যায়নি।</p>}
      {result && (
        <>
          {p.report === "monthly" && <div className="rounded-xl border border-slate-200 bg-white p-4"><MonthlyChart data={result.rows as never} /></div>}
          {result.note && <p className="text-xs text-slate-500">{result.note}</p>}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500"><tr>{result.columns.map((c) => <th key={c.key} className={`px-4 py-3 ${c.type === "money" ? "text-right" : ""}`}>{c.label}</th>)}</tr></thead>
              <tbody>
                {result.rows.slice(0, 500).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    {result.columns.map((c) => <td key={c.key} className={`px-4 py-2.5 ${c.type === "money" ? "text-right tabular-nums" : ""}`}>{c.type === "money" ? formatBDTFixed(r[c.key] ?? 0) : (r[c.key] ?? "")}</td>)}
                  </tr>
                ))}
                {!result.rows.length && <tr><td colSpan={result.columns.length} className="px-4 py-10 text-center text-slate-500">কোনো তথ্য নেই</td></tr>}
              </tbody>
            </table>
          </div>
          {result.rows.length > 500 && <p className="text-xs text-slate-500">স্ক্রিনে প্রথম ৫০০টি দেখানো হচ্ছে। সবগুলো পেতে CSV বা Excel নিন।</p>}
        </>
      )}
    </div>
  );
}
