import { useTranslations } from "next-intl";
import { axisLabel, barPx, chartScale } from "@/lib/chart-scale";
import { formatBDTFixed, moneyToChartNumber } from "@/lib/money";
import type { MonthPoint } from "@/lib/institution-data";

const H = 200;

/** Header row of a chart card: title, subtitle, legend. */
function Head({ title, sub, legend }: { title: string; sub: string; legend: { label: string; color: string; dim?: boolean }[] }) {
  return (
    <div className="hd">
      <div><div className="ch1">{title}</div><div className="sub">{sub}</div></div>
      <div className="lg" aria-hidden>{legend.map((l) => <span key={l.label}><i style={{ background: l.color, opacity: l.dim ? 0.45 : 1 }} />{l.label}</span>)}</div>
    </div>
  );
}

/**
 * Student collections vs expenses, Jan–Dec of `year`. Bars are CSS (no chart library); geometry uses display-only
 * numbers, every amount shown or read out is the exact NUMERIC string. The current month is marked month-to-date.
 */
/** `sub` replaces the default "All institutions · year" subtitle (e.g. on one institution's page). */
export function CollectionExpenseChart({ points, year, today, sub }: { points: MonthPoint[]; year: number; today: string; sub?: string }) {
  const t = useTranslations("overview.chart");
  const tm = useTranslations("months");
  const cur = today.slice(0, 7), isCurYear = +today.slice(0, 4) === year;
  const nums = points.map((p) => ({ c: moneyToChartNumber(p.collections), e: moneyToChartNumber(p.expenses) }));
  const { top, ticks } = chartScale(Math.max(0, ...nums.flatMap((n) => [n.c, n.e])));
  const empty = !nums.some((n) => n.c || n.e);
  const mtdDays = +today.slice(8, 10);
  return (
    <section className="cd ch-card">
      <Head title={t("colExp")} sub={sub ?? t("colExpSub", { year: String(year) })}
        legend={[{ label: t("collection"), color: "var(--pr)" }, { label: t("expense"), color: "var(--mu)", dim: true }]} />
      {empty ? <p className="empty">{t("empty", { year: String(year) })}</p> : (
        <>
          <div className="colc" role="img" aria-label={t("colExpAria", { year: String(year) })}>
            <div className="ax" aria-hidden>{ticks.map((v) => <span key={v}>{axisLabel(v)}</span>)}</div>
            <div className="pl">
              <div className="bars">
                {points.map((p, i) => {
                  const mtd = isCurYear && p.month === cur;
                  const tip = `${tm(`short${i + 1}` as "short1")}: ${t("collection")} ${formatBDTFixed(p.collections)} · ${t("expense")} ${formatBDTFixed(p.expenses)}`;
                  return (
                    <div key={p.month} className="grp" title={tip}>
                      <i style={{ height: barPx(nums[i].c, top, H), background: "var(--pr)", opacity: mtd ? 0.55 : 1 }} />
                      <i style={{ height: barPx(nums[i].e, top, H), background: "var(--mu)", opacity: 0.45 }} />
                    </div>
                  );
                })}
              </div>
              <div className="xl" aria-hidden>{points.map((p, i) => <span key={p.month}>{tm(`short${i + 1}` as "short1")}{isCurYear && p.month === cur ? "*" : ""}</span>)}</div>
            </div>
          </div>
          <table className="sr-only">
            <caption>{t("colExpAria", { year: String(year) })}</caption>
            <thead><tr><th scope="col">{t("month")}</th><th scope="col">{t("collection")}</th><th scope="col">{t("expense")}</th></tr></thead>
            <tbody>{points.map((p, i) => <tr key={p.month}><th scope="row">{tm(`long${i + 1}` as "long1")}</th><td>{formatBDTFixed(p.collections)}</td><td>{formatBDTFixed(p.expenses)}</td></tr>)}</tbody>
          </table>
          {isCurYear && <div className="ch-note">{t("mtd", { month: tm(`long${+cur.slice(5, 7)}` as "long1"), days: String(mtdDays) })}</div>}
        </>
      )}
    </section>
  );
}

/** Approved remittance per month (by approval date); pending submissions stack on the current month and never count in totals. */
export function RemittanceChart({ points, year, today, pending }: { points: MonthPoint[]; year: number; today: string; pending: string }) {
  const t = useTranslations("overview.chart");
  const tm = useTranslations("months");
  const cur = today.slice(0, 7), isCurYear = +today.slice(0, 4) === year;
  const pend = isCurYear ? moneyToChartNumber(pending) : 0;
  const nums = points.map((p) => moneyToChartNumber(p.approved) + (p.month === cur ? pend : 0));
  const max = Math.max(0, ...nums);
  const { top } = chartScale(max);
  const empty = max === 0;
  return (
    <section className="cd ch-card n">
      <Head title={t("remit")} sub={t("remitSub")}
        legend={[{ label: t("approved"), color: "var(--pr)" }, { label: t("pending"), color: "var(--wn)" }]} />
      {empty ? <p className="empty">{t("remitEmpty", { year: String(year) })}</p> : (
        <>
          <div className="colc stack" role="img" aria-label={t("remitAria", { year: String(year) })}>
            <div className="pl">
              <div className="bars">
                {points.map((p, i) => {
                  const a = moneyToChartNumber(p.approved), pn = p.month === cur ? pend : 0;
                  const tip = `${tm(`short${i + 1}` as "short1")}: ${t("approved")} ${formatBDTFixed(p.approved)}${pn ? ` · ${t("pending")} ${formatBDTFixed(pending)}` : ""}`;
                  return (
                    <div key={p.month} className="grp" title={tip}>
                      {pn > 0 && <i style={{ height: barPx(pn, top, H), background: "var(--wn)" }} />}
                      <i style={{ height: barPx(a, top, H), background: "var(--pr)" }} />
                    </div>
                  );
                })}
              </div>
              <div className="xl" aria-hidden>{points.map((p, i) => <span key={p.month}>{tm(`short${i + 1}` as "short1")}</span>)}</div>
            </div>
          </div>
          <table className="sr-only">
            <caption>{t("remitAria", { year: String(year) })}</caption>
            <thead><tr><th scope="col">{t("month")}</th><th scope="col">{t("approved")}</th></tr></thead>
            <tbody>{points.map((p, i) => <tr key={p.month}><th scope="row">{tm(`long${i + 1}` as "long1")}</th><td>{formatBDTFixed(p.approved)}</td></tr>)}</tbody>
          </table>
          <div className="ch-note">{t("remitNote", { max: `৳ ${axisLabel(max)}` })}</div>
        </>
      )}
    </section>
  );
}
