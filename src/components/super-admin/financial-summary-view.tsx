import Link from "next/link";
import { useTranslations } from "next-intl";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { DataTable, ListRow } from "@/components/ui/table";
import { PeriodPicker } from "@/components/overview/period-picker";
import type { Locale } from "@/i18n/config";
import { formatMonthName, formatRange, institutionName } from "@/i18n/format";
import { barPx, chartScale } from "@/lib/chart-scale";
import { compareMoney, formatBDTFixed, formatBDTShort, moneyToChartNumber } from "@/lib/money";
import type { Period } from "@/lib/period";
import type { FinancialSummary, SummaryMonth, SummaryRow } from "@/lib/sa-data";

const H = 160;

/**
 * Financial summary (6b): every institution side by side for the chosen period. All figures from one SQL call
 * (financial_summary). Collected / expenses / head office / received follow the period; "cash still with institution" and
 * student dues are as of today. No owner's net here (it is on each institution's own page).
 */
export function FinancialSummaryView({ d, period, today, locale }: { d: FinancialSummary; period: Period; today: string; locale: Locale }) {
  const t = useTranslations("financialSummary");
  const range = formatRange(period.from, period.to, locale);
  const q = new URLSearchParams(period.key === "year" ? {} : period.key === "custom" ? { p: "custom", from: period.from, to: period.to } : { p: period.key });
  const exportHref = `/api/export/financial-summary${q.size ? `?${q}` : ""}`;
  const name = (r: SummaryRow) => institutionName(r, locale);
  const m = (v: string) => <span className="num nw">{formatBDTFixed(v)}</span>;
  const due = (v: string) => <span className={`num nw ${compareMoney(v, 0) > 0 ? "due" : ""}`}>{formatBDTFixed(v)}</span>;
  const T = d.total;

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub", { range })}
        actions={<>
          <PeriodPicker current={period.key} from={period.from} to={period.to} today={today} range={range} />
          <a className="bt" href={exportHref} download aria-label={t("exportAria", { range })}><Icon name="download" /><span>{t("export")}</span></a>
        </>} />
      {period.invalid && <Notice tone="wn">{t("invalidPeriod")}</Notice>}
      <div className="row kpis fs-kpis">
        <Kpi label={t("kpiCollected")} value={T.collections} icon="collect" tone="ok" short sub={range} />
        <Kpi label={t("kpiExpenses")} value={T.expenses} icon="down" short sub={t("kpiExpensesSub")} />
        <Kpi label={t("kpiHq")} value={T.hqExpenses} icon="building" tone="wn" short sub={t("kpiHqSub")} />
        <Kpi label={t("kpiReceived")} value={T.received} icon="bank" tone="pr" short sub={t("kpiReceivedSub")} />
        <Kpi label={t("kpiDues")} value={T.dues} icon="clock" tone="er" short sub={t("kpiDuesSub", { count: T.owing })} />
      </div>

      <section className="cd clip" aria-labelledby="fs-by">
        <div className="hd">
          <div><div className="ch1" id="fs-by">{t("byInstitution")}</div><div className="sub">{t("asOfNote")}</div></div>
          <span className="hint fs-net"><Icon name="info" />{t("ownerNetNote")}</span>
        </div>
        <DataTable caption={t("byInstitution")} rows={d.rows} rowKey={(r) => r.id}
          state={d.rows.length === 0 ? { kind: "empty", icon: "building", title: t("empty"), hint: t("emptyHint") } : undefined}
          columns={[
            { key: "n", header: t("colInstitution"), rowHeader: true, cell: (r) => (
              <div><Link href={`/institutions/${r.id}`} className="lnk"><b>{name(r)}</b></Link><div className="hint mono">{r.code}</div></div>) },
            { key: "c", header: t("colCollected"), align: "right", cell: (r) => m(r.collections) },
            { key: "e", header: t("colExpenses"), align: "right", cell: (r) => m(r.expenses) },
            { key: "h", header: t("colHq"), align: "right", cell: (r) => m(r.hqExpenses) },
            { key: "r", header: t("colReceived"), align: "right", cell: (r) => m(r.received) },
            { key: "w", header: t("colCash"), align: "right", cell: (r) => m(r.cash) },
            { key: "d", header: t("colDues"), align: "right", cell: (r) => due(r.dues) },
          ]}
          footer={[<b key="t">{t("total")}</b>, m(T.collections), m(T.expenses), m(T.hqExpenses), m(T.received), m(T.cash), due(T.dues)]}
          mobile={(r) => (
            <Link href={`/institutions/${r.id}`} className="li-link">
              <ListRow title={name(r)} meta={<>
                <span className="mono">{r.code}</span> · {t("colCollected")} {formatBDTFixed(r.collections)}
                <div className="hint">{t("colExpenses")} {formatBDTFixed(r.expenses)} · {t("colHq")} {formatBDTFixed(r.hqExpenses)}</div>
                <div className="hint">{t("colReceived")} {formatBDTFixed(r.received)} · {t("colCash")} {formatBDTFixed(r.cash)}</div></>}
                end={<div className="ta-r"><div className="hint">{t("colDues")}</div>{due(r.dues)}</div>} />
            </Link>
          )} />
        {d.rows.length > 0 && (
          <dl className="fs-mtot">
            <div><dt>{t("total")} · {t("colCollected")}</dt><dd className="num">{formatBDTFixed(T.collections)}</dd></div>
            <div><dt>{t("colCash")}</dt><dd className="num">{formatBDTFixed(T.cash)}</dd></div>
            <div><dt>{t("colDues")}</dt><dd className="num due">{formatBDTFixed(T.dues)}</dd></div>
          </dl>
        )}
      </section>

      {d.months.length > 1 && <MonthBars months={d.months} locale={locale} range={range} />}
    </>
  );
}

/** Collected vs expenses (institution + head office) per month. CSS bars, no chart library; the exact amount is under each month. */
function MonthBars({ months, locale, range }: { months: SummaryMonth[]; locale: Locale; range: string }) {
  const t = useTranslations("financialSummary.chart");
  const nums = months.map((p) => ({ c: moneyToChartNumber(p.collections), e: moneyToChartNumber(p.expenses) }));
  const { top } = chartScale(Math.max(0, ...nums.flatMap((n) => [n.c, n.e])));
  const label = (ym: string) => `${formatMonthName(ym, locale)}${months[0].month.slice(0, 4) !== months.at(-1)!.month.slice(0, 4) ? ` ${ym.slice(2, 4)}` : ""}`;
  return (
    <section className="cd ch-card fs-chart">
      <div className="hd">
        <div><div className="ch1">{t("title")}</div><div className="sub">{range}</div></div>
        <div className="lg" aria-hidden><span><i style={{ background: "var(--pr)" }} />{t("collected")}</span><span><i style={{ background: "var(--mu)", opacity: 0.45 }} />{t("expenses")}</span></div>
      </div>
      <div className="fs-bars" role="img" aria-label={t("aria", { range })}>
        {months.map((p, i) => (
          <div key={p.month} className="fs-m" title={`${label(p.month)}: ${t("collected")} ${formatBDTFixed(p.collections)} · ${t("expenses")} ${formatBDTFixed(p.expenses)}`}>
            <div className="fs-grp" style={{ height: H }}>
              <i style={{ height: barPx(nums[i].c, top, H), background: "var(--pr)" }} />
              <i style={{ height: barPx(nums[i].e, top, H), background: "var(--mu)", opacity: 0.45 }} />
            </div>
            <span className="fs-x">{label(p.month)}</span>
            <span className="fs-v num" aria-hidden>{formatBDTShort(p.collections)}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{t("aria", { range })}</caption>
        <thead><tr><th scope="col">{t("month")}</th><th scope="col">{t("collected")}</th><th scope="col">{t("expenses")}</th></tr></thead>
        <tbody>{months.map((p) => <tr key={p.month}><th scope="row">{label(p.month)}</th><td>{formatBDTFixed(p.collections)}</td><td>{formatBDTFixed(p.expenses)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
