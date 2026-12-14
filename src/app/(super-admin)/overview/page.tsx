import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { MonthlyChart } from "@/components/charts/monthly-chart";
import { BarList, Kpi } from "@/components/ui/kpi";
import { Icon } from "@/components/ui/icons";
import { compareMoney, formatBDT, formatBDTFixed, sumMoney } from "@/lib/money";
import { dhakaMonth, institutionComparison, monthlySeries } from "@/lib/reports";

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
const ago = (iso: string) => { const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000); return d <= 0 ? "আজ" : `${d} দিন আগে`; };

export default async function Overview() {
  const supabase = await createClient();
  const [stats, pend, cmp, series] = await Promise.all([
    supabase.from("v_institution_stats").select("*"),
    supabase.from("remittance_submissions").select("amount, submitted_at").eq("status", "pending").order("submitted_at"),
    institutionComparison(supabase).catch(() => null),
    monthlySeries(supabase, dhakaMonth(-5), dhakaMonth(0)).catch(() => null),
  ]);
  const st = new Map((stats.data ?? []).map((s: Record<string, unknown>) => [s.institution_id as string, s]));
  // Head-counts (students) are integers, so plain numbers are fine. Money is summed exactly (BigInt paisa), never Number().
  const num = (v: unknown) => Number(v ?? 0);
  const sumCount = (k: string) => (stats.data ?? []).reduce((a: number, r: Record<string, unknown>) => a + num(r[k]), 0);
  const sumMoneyS = (k: string) => sumMoney((stats.data ?? []).map((r: Record<string, unknown>) => r[k] as string | null));
  const dues = (id: string) => (st.get(id)?.outstanding_dues ?? null) as string | null;
  const rows = cmp ?? [];
  const sumC = (k: "collections" | "expenses" | "approved" | "pending" | "available") => sumMoney(rows.map((r) => r[k]));
  const pendRows = pend.data ?? [];
  const pendSum = sumMoney(pendRows.map((r) => r.amount as string | null));

  return (
    <>
      <div>
        <h1 className="h1">Overview</h1>
        <div className="sub">{rows.length}টি প্রতিষ্ঠান · সব সংখ্যা সরাসরি ডেটাবেস থেকে</div>
      </div>

      {pendRows.length > 0 && (
        <div className="alert">
          <span style={{ color: "var(--wn)", display: "inline-flex" }}><Icon name="clock" /></span>
          <div style={{ flex: 1, minWidth: 200 }}>
            <b>{pendRows.length}টি remittance রিভিউয়ের অপেক্ষায়</b>
            <div className="hint">মোট {formatBDT(pendSum)} · সবচেয়ে পুরনোটি {ago(pendRows[0].submitted_at)} জমা হয়েছে</div>
          </div>
          <Link href="/payments" className="bt p">রিভিউ করুন</Link>
        </div>
      )}

      <div className="row">
        <Kpi label="প্রতিষ্ঠান" value={rows.length} money={false} icon="building" sub={`${num(sumCount("students_active"))} জন সক্রিয় শিক্ষার্থী`} />
        <Kpi label="মোট শিক্ষার্থী" value={sumCount("students_total")} money={false} icon="student" />
        <Kpi label="মোট ফি আদায়" value={sumC("collections")} icon="up" tone="ok" sub={`এই মাসে ${formatBDT(sumMoneyS("month_collection"))}`} />
        <Kpi label="মোট ব্যয়" value={sumC("expenses")} icon="down" />
      </div>
      <div className="row">
        <Kpi label="বকেয়া (Outstanding)" value={sumMoneyS("outstanding_dues")} icon="clock" tone="er" sub={`${sumCount("students_owing")} জন শিক্ষার্থীর বকেয়া`} />
        <Kpi label="HQ-তে পাওয়া (অনুমোদিত)" value={sumC("approved")} icon="check" />
        <Kpi label="Pending remittance" value={sumC("pending")} icon="send" tone="wn" sub={`${pendRows.length}টি রিভিউ বাকি`} />
        <Kpi label="প্রতিষ্ঠানগুলোতে Available" value={sumC("available")} icon="wallet" tone="pr" />
      </div>

      <section className="cd">
        <div className="hd"><span className="ch1">শেষ ৬ মাস (সব প্রতিষ্ঠান)</span></div>
        <div style={{ padding: 18 }}>{series ? <MonthlyChart data={series} /> : <p className="hint bad">চার্ট লোড করা যায়নি।</p>}</div>
      </section>

      <div className="row">
        <section className="cd" style={{ flex: "1 1 360px" }}>
          <div className="hd"><span className="ch1">প্রতিষ্ঠানভিত্তিক ফি আদায়</span></div>
          <div style={{ padding: "10px 18px 16px" }}>{cmp ? <BarList color="var(--pr)" rows={rows.map((r) => ({ name: r.name, value: r.collections }))} /> : <p className="hint bad">লোড করা যায়নি।</p>}</div>
        </section>
        <section className="cd" style={{ flex: "1 1 360px" }}>
          <div className="hd"><span className="ch1">প্রতিষ্ঠানভিত্তিক বকেয়া</span></div>
          <div style={{ padding: "10px 18px 16px" }}>{cmp ? <BarList color="var(--er)" rows={rows.map((r) => ({ name: r.name, value: dues(r.id) ?? 0 }))} /> : <p className="hint bad">লোড করা যায়নি।</p>}</div>
        </section>
      </div>

      <section className="cd">
        <div className="hd" style={{ paddingBottom: 12 }}><span className="ch1">প্রতিষ্ঠান</span><Link href="/institutions" className="bt">সব দেখুন</Link></div>
        {rows.length === 0 ? <p className="empty">এখনো কোনো প্রতিষ্ঠান নেই।</p> : (
          <div className="tw"><table className="t">
            <thead><tr><th>প্রতিষ্ঠান</th><th className="r">শিক্ষার্থী</th><th className="r">ফি আদায়</th><th className="r">ব্যয়</th><th className="r">বকেয়া</th><th className="r">Remitted</th><th className="r">Available</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/institutions/${r.id}`} className="nm"><span className="av">{initials(r.name)}</span><span><b>{r.name}</b><small>{r.code}</small></span></Link></td>
                <td className="r">{num(st.get(r.id)?.students_total)}</td>
                <td className="r">{formatBDTFixed(r.collections)}</td>
                <td className="r">{formatBDTFixed(r.expenses)}</td>
                <td className="r" style={{ color: compareMoney(dues(r.id), 0) > 0 ? "var(--er)" : undefined }}>{formatBDTFixed(dues(r.id) ?? 0)}</td>
                <td className="r">{formatBDTFixed(r.approved)}{compareMoney(r.pending, 0) > 0 && <span className="pn">+ {formatBDTFixed(r.pending)} pending</span>}</td>
                <td className="r"><b>{formatBDTFixed(r.available)}</b></td>
              </tr>))}</tbody>
            <tfoot><tr><td>মোট</td><td className="r">{sumCount("students_total")}</td><td className="r">{formatBDTFixed(sumC("collections"))}</td><td className="r">{formatBDTFixed(sumC("expenses"))}</td><td className="r">{formatBDTFixed(sumMoneyS("outstanding_dues"))}</td><td className="r">{formatBDTFixed(sumC("approved"))}</td><td className="r">{formatBDTFixed(sumC("available"))}</td></tr></tfoot>
          </table></div>
        )}
      </section>
    </>
  );
}
