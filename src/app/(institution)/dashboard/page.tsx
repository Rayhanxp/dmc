import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { MonthlyChartLazy as MonthlyChart } from "@/components/charts/monthly-chart-lazy";
import { Kpi } from "@/components/ui/kpi";
import { Icon } from "@/components/ui/icons";
import { formatBDT } from "@/lib/money";
import { addMonths, dhakaMonth, monthly } from "@/lib/reports";

export default async function Dashboard() {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const id = me.institutionId!;
  const [{ data: fin }, { data: st }] = await Promise.all([
    supabase.from("v_institution_financials").select("*").eq("institution_id", id).single(),
    supabase.from("v_institution_stats").select("*").eq("institution_id", id).single(),
  ]);
  const series = await monthly(supabase, addMonths(dhakaMonth(0), -5), dhakaMonth(0), id).then((m) => m.months).catch(() => null);
  const n = (v: unknown) => Number(v ?? 0);

  return (
    <>
      <div><h1 className="h1">Dashboard</h1><div className="sub">আপনার প্রতিষ্ঠানের আজকের অবস্থা</div></div>
      <div className="row">
        <Link href="/students" className="qa"><span className="i"><Icon name="adduser" /></span>শিক্ষার্থী যোগ</Link>
        <Link href="/collect" className="qa"><span className="i"><Icon name="receipt" /></span>ফি আদায়</Link>
        <Link href="/income-expense" className="qa"><span className="i"><Icon name="swap" /></span>আয়/ব্যয় এন্ট্রি</Link>
        <Link href="/submissions" className="qa"><span className="i"><Icon name="send" /></span>HQ-তে জমা</Link>
      </div>
      {!fin || !st ? <p className="msg er">ডেটা লোড করা যায়নি।</p> : (
        <>
          <div className="row">
            <Kpi label="মোট শিক্ষার্থী" value={n(st.students_total)} money={false} icon="student" sub={`${n(st.students_active)} জন সক্রিয়`} />
            <Kpi label="আজকের আদায়" value={n(st.today_collection)} icon="up" tone="ok" sub={`${n(st.today_payments)}টি পেমেন্ট`} />
            <Kpi label="এই মাসের আদায়" value={n(st.month_collection)} icon="receipt" sub={`এই মাসে ধার্য ${formatBDT(n(st.billed_this_month))}`} />
            <Kpi label="বকেয়া" value={n(st.outstanding_dues)} icon="clock" tone="er" sub={`${n(st.students_owing)} জন শিক্ষার্থীর বকেয়া`} />
          </div>
          <div className="row">
            <Kpi label="মোট ফি আদায়" value={n(fin.collections)} icon="up" />
            <Kpi label="মোট ব্যয়" value={n(fin.expenses)} icon="down" />
            <Kpi label="HQ-তে পাঠানো" value={n(fin.approved_remittance)} icon="send" sub={n(fin.pending_remittance) > 0 ? `+ ${formatBDT(n(fin.pending_remittance))} pending` : "অনুমোদিত"} tone={n(fin.pending_remittance) > 0 ? "wn" : undefined} />
            <Kpi label="Available balance" value={n(fin.available)} icon="wallet" tone="pr" sub={`Remit করা যাবে ${formatBDT(n(fin.available_to_remit))}`} />
          </div>
        </>
      )}
      <section className="cd">
        <div className="hd"><span className="ch1">শেষ ৬ মাস</span><Link href="/statements" className="bt">সব রিপোর্ট</Link></div>
        <div style={{ padding: 18 }}>{series ? <MonthlyChart data={series} /> : <p className="hint bad">চার্ট লোড করা যায়নি।</p>}</div>
      </section>
    </>
  );
}
