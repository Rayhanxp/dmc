import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth, institutionName } from "@/i18n/format";
import { axisLabel, barPx, chartScale } from "@/lib/chart-scale";
import { formatBDTFixed, moneyToChartNumber } from "@/lib/money";
import { dhakaMonth, REPORT_PAGE, REPORTS, type ReportData, type ReportParams } from "@/lib/reports";
import { presetOf, presetRange, REPORT_PRESETS } from "@/lib/report-math";
import { PeriodControl } from "@/components/ui/period-control";
import { ButtonLink } from "@/components/ui/button";
import { Chip, Kpi } from "@/components/ui/kpi";
import { EmptyState, Notice, PageHeader } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow, type Column } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { Icon } from "@/components/ui/icons";
import { MonthField } from "@/components/ui/month-field";

type Inst = { id: string; name: string; name_bn: string | null };
export type ReportsViewProps = {
  basePath: string; isSuper: boolean; p: ReportParams; data: ReportData | null; failed: boolean;
  institutions: Inst[]; locale: Locale; minYear: number; maxYear: number;
};

const Money = ({ v }: { v: string }) => <span className="num">{formatBDTFixed(v)}</span>;

/** Income (collections) vs expenses per month, CSS bars (no chart library). Exact figures in the tooltip and the table. */
function MonthlyBars({ months, locale }: { months: { month: string; collections: string; expenses: string }[]; locale: Locale }) {
  const t = useTranslations("reports");
  const nums = months.map((m) => ({ c: moneyToChartNumber(m.collections), e: moneyToChartNumber(m.expenses) }));
  const { top, ticks } = chartScale(Math.max(0, ...nums.flatMap((n) => [n.c, n.e])));
  const every = Math.ceil(months.length / 12);
  if (!nums.some((n) => n.c || n.e)) return <p className="empty">{t("chartEmpty")}</p>;
  return (
    <>
      <div className="colc" role="img" aria-label={t("chartAria")}>
        <div className="ax" aria-hidden>{ticks.map((v) => <span key={v}>{axisLabel(v)}</span>)}</div>
        <div className="pl">
          <div className="bars">
            {months.map((m, i) => (
              <div key={m.month} className="grp" title={`${formatMonth(m.month, locale)}: ${t("col.collections")} ${formatBDTFixed(m.collections)} · ${t("col.expenses")} ${formatBDTFixed(m.expenses)}`}>
                <i style={{ height: barPx(nums[i].c, top, 200), background: "var(--pr)" }} />
                <i style={{ height: barPx(nums[i].e, top, 200), background: "var(--mu)", opacity: 0.45 }} />
              </div>
            ))}
          </div>
          <div className="xl" aria-hidden>{months.map((m, i) => <span key={m.month}>{i % every === 0 ? formatMonth(m.month, locale).replace(/\s\d{4}$/, "") : ""}</span>)}</div>
        </div>
      </div>
      <div className="lg rp-lg" aria-hidden><span><i style={{ background: "var(--pr)" }} />{t("col.collections")}</span><span><i style={{ background: "var(--mu)", opacity: 0.45 }} />{t("col.expenses")}</span></div>
    </>
  );
}

/**
 * Reports (Super Admin `/reports`, Institution Admin `/statements`). Pure view: the page loads `data` (one page + SQL
 * totals). Filters are a GET form, so the URL is the state and export links reuse it.
 */
export function ReportsView({ basePath, isSuper, p, data, failed, institutions, locale, minYear, maxYear }: ReportsViewProps) {
  const t = useTranslations("reports");
  const tc = useTranslations("shell");
  const tm = useTranslations("payments.method");
  const instById = new Map(institutions.map((i) => [i.id, i]));
  const qs = (extra: Record<string, string | null>) => {
    const all: Record<string, string | null> = { report: p.report, from: p.from, to: p.to, inst: p.inst, ...extra };
    return new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => !!e[1])).toString();
  };
  const tabs = REPORTS.filter((r) => isSuper || r !== "institutions");
  const showInst = isSuper && p.report !== "institutions";
  const instCol = isSuper && !p.inst;
  const range = t("rangeNote", { from: formatMonth(p.from, locale), to: formatMonth(p.to, locale) });
  const exportHref = (format: "xlsx" | "csv") => `/api/export?${qs({ format })}`;
  const scope = p.inst ? institutionName(instById.get(p.inst) ?? { name: "—" }, locale) : isSuper ? tc("allInstitutions") : null;

  let kpis: ReactNode = null, body: ReactNode = null, note = "";
  if (data?.kind === "monthly") {
    note = `${range} ${t("notes.monthly")}`;
    kpis = (
      <div className="row kpis">
        <Kpi label={t("col.collections")} value={data.total.collections} tone="pr" short />
        <Kpi label={t("col.otherIncome")} value={data.total.other_income} short />
        <Kpi label={t("col.expenses")} value={data.total.expenses} short />
        <Kpi label={t("col.hqExpenses")} value={data.total.hq_expenses} short />
        <Kpi label={t("col.net")} value={data.total.net} tone={data.total.net.startsWith("-") ? "er" : "ok"} short />
      </div>
    );
    const cols: Column<(typeof data.months)[number]>[] = [
      { key: "m", header: t("col.month"), cell: (r) => formatMonth(r.month, locale), rowHeader: true },
      { key: "c", header: t("col.collections"), cell: (r) => <Money v={r.collections} />, align: "right" },
      { key: "i", header: t("col.otherIncome"), cell: (r) => <Money v={r.other_income} />, align: "right" },
      { key: "e", header: t("col.expenses"), cell: (r) => <Money v={r.expenses} />, align: "right" },
      { key: "h", header: t("col.hqExpenses"), cell: (r) => <Money v={r.hq_expenses} />, align: "right" },
      { key: "n", header: t("col.net"), cell: (r) => <Money v={r.net} />, align: "right" },
    ];
    body = (
      <>
        <section className="cd rp-chart">
          <div className="hd"><div><div className="ch1">{t("chartTitle")}</div><div className="sub">{t("range", { from: formatMonth(p.from, locale), to: formatMonth(p.to, locale) })}{scope ? ` · ${scope}` : ""}</div></div></div>
          <MonthlyBars months={data.months} locale={locale} />
        </section>
        <section className="cd clip">
          <DataTable caption={t("names.monthly")} columns={cols} rows={data.months} rowKey={(r) => r.month}
            footer={[t("total"), <Money key="c" v={data.total.collections} />, <Money key="i" v={data.total.other_income} />, <Money key="e" v={data.total.expenses} />, <Money key="h" v={data.total.hq_expenses} />, <Money key="n" v={data.total.net} />]}
            mobile={(r) => <ListRow title={formatMonth(r.month, locale)}
              meta={<>{t("col.collections")} <Money v={r.collections} /> · {t("col.expenses")} <Money v={r.expenses} /></>}
              end={<Money v={r.net} />} />} />
          <div className="rp-total-m"><span>{t("total")}</span><Money v={data.total.net} /></div>
        </section>
      </>
    );
  } else if (data?.kind === "payments") {
    note = `${range} ${t("notes.payments")}`;
    kpis = (
      <div className="row kpis">
        <Kpi label={t("kpi.collected")} value={data.summary.confirmedTotal} tone="pr" short />
        <Kpi label={t("kpi.receipts")} value={String(data.summary.confirmedCount)} money={false} />
        <Kpi label={t("kpi.voided")} value={String(data.summary.voidedCount)} money={false} />
      </div>
    );
    const cols: Column<(typeof data.rows)[number]>[] = [
      { key: "r", header: t("col.receipt"), cell: (r) => <span className="num">{r.receiptNo}</span>, rowHeader: true },
      { key: "d", header: t("col.date"), cell: (r) => <span className="nw">{formatDate(r.paidAt, locale)}</span> },
      ...(instCol ? [{ key: "in", header: t("col.institution"), cell: (r: (typeof data.rows)[number]) => institutionName(r.inst, locale) }] : []),
      { key: "s", header: t("col.student"), cell: (r) => <>{r.student} <span className="hint num">{r.studentCode}</span></> },
      { key: "me", header: t("col.method"), cell: (r) => (tm.has(r.method as never) ? tm(r.method as never) : r.method) },
      { key: "a", header: t("col.amount"), cell: (r) => <Money v={r.amount} />, align: "right" },
      { key: "st", header: t("col.status"), cell: (r) => <Chip tone={r.status === "voided" ? "er" : "ok"}>{t(`status.${r.status}`)}</Chip> },
    ];
    body = (
      <section className="cd clip">
        <DataTable caption={t("names.payments")} columns={cols} rows={data.rows} rowKey={(r) => r.id}
          state={data.rows.length ? undefined : { kind: "empty", icon: "inbox", title: t("emptyPayments") }}
          mobile={(r) => <ListRow title={r.student} meta={<><span className="num">{r.receiptNo}</span> · {formatDate(r.paidAt, locale)}{instCol ? ` · ${institutionName(r.inst, locale)}` : ""}</>}
            end={<span className={r.status === "voided" ? "rp-void" : undefined}><Money v={r.amount} /></span>} />} />
        <div className="pay-foot"><Pagination page={p.page} pageCount={Math.ceil(data.count / REPORT_PAGE)} total={data.count} basePath={basePath}
          params={{ report: p.report, from: p.from, to: p.to, inst: p.inst ?? undefined }} /></div>
      </section>
    );
  } else if (data?.kind === "dues") {
    note = t("notes.dues");
    kpis = (
      <div className="row kpis">
        <Kpi label={t("kpi.outstanding")} value={data.summary.outstanding} tone="er" short />
        <Kpi label={t("kpi.owing")} value={String(data.summary.owing)} money={false} />
      </div>
    );
    const cols: Column<(typeof data.rows)[number]>[] = [
      { key: "s", header: t("col.student"), cell: (r) => <>{r.student} <span className="hint num">{r.studentCode}</span></>, rowHeader: true },
      ...(instCol ? [{ key: "in", header: t("col.institution"), cell: (r: (typeof data.rows)[number]) => institutionName(r.inst, locale) }] : []),
      { key: "c", header: t("col.class"), cell: (r) => r.className ?? "—" },
      { key: "d", header: t("col.totalDue"), cell: (r) => <Money v={r.totalDue} />, align: "right" },
      { key: "p", header: t("col.paid"), cell: (r) => <Money v={r.totalPaid} />, align: "right" },
      { key: "o", header: t("col.outstanding"), cell: (r) => <b><Money v={r.outstanding} /></b>, align: "right" },
      { key: "m", header: t("col.oldest"), cell: (r) => (r.oldest ? <span className="nw">{formatMonth(r.oldest, locale)}</span> : "—") },
    ];
    body = (
      <section className="cd clip">
        <DataTable caption={t("names.dues")} columns={cols} rows={data.rows} rowKey={(r) => r.id}
          state={data.rows.length ? undefined : { kind: "empty", icon: "check", title: t("emptyDues") }}
          mobile={(r) => <ListRow title={r.student} meta={<><span className="num">{r.studentCode}</span>{r.className ? ` · ${r.className}` : ""}{instCol ? ` · ${institutionName(r.inst, locale)}` : ""}</>}
            end={<Money v={r.outstanding} />} />} />
        <div className="pay-foot"><Pagination page={p.page} pageCount={Math.ceil(data.count / REPORT_PAGE)} total={data.count} basePath={basePath}
          params={{ report: p.report, from: p.from, to: p.to, inst: p.inst ?? undefined }} /></div>
      </section>
    );
  } else if (data?.kind === "institutions") {
    note = t("notes.institutions");
    const cols: Column<(typeof data.rows)[number]>[] = [
      { key: "n", header: t("col.institution"), cell: (r) => <>{institutionName(r, locale)} <span className="hint num">{r.code}</span></>, rowHeader: true },
      { key: "c", header: t("col.collections"), cell: (r) => <Money v={r.collections} />, align: "right" },
      { key: "i", header: t("col.otherIncome"), cell: (r) => <Money v={r.other_income} />, align: "right" },
      { key: "e", header: t("col.expenses"), cell: (r) => <Money v={r.expenses} />, align: "right" },
      { key: "h", header: t("col.hqExpenses"), cell: (r) => <Money v={r.hq_expenses} />, align: "right" },
      { key: "a", header: t("col.approved"), cell: (r) => <Money v={r.approved} />, align: "right" },
      { key: "p", header: t("col.pending"), cell: (r) => <Money v={r.pending} />, align: "right" },
      { key: "v", header: t("col.available"), cell: (r) => <b><Money v={r.available} /></b>, align: "right" },
      { key: "o", header: t("col.ownerNet"), cell: (r) => <Money v={r.owner_net} />, align: "right" },
    ];
    body = (
      <section className="cd clip">
        <DataTable caption={t("names.institutions")} columns={cols} rows={data.rows} rowKey={(r) => r.id}
          mobile={(r) => <ListRow title={institutionName(r, locale)} meta={<>{t("col.collections")} <Money v={r.collections} /></>}
            end={<span className="rp-end"><span className="hint">{t("col.available")}</span><Money v={r.available} /></span>} />} />
      </section>
    );
  }

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")}
        actions={data && <>
          <ButtonLink href={exportHref("xlsx")} icon="download" prefetch={false}>{t("excel")}</ButtonLink>
          <ButtonLink href={exportHref("csv")} icon="download" prefetch={false}>{t("csv")}</ButtonLink>
        </>} />
      <Tabs label={t("typesAria")} value={p.report}
        items={tabs.map((r) => ({ value: r, label: t(`names.${r}`), href: `${basePath}?${qs({ report: r, page: null })}` }))} />

      {p.report !== "dues" && p.report !== "institutions" && (
        <div className="rp-period">
          <PeriodControl label={t("period.aria")} value={presetOf(p.from, p.to, dhakaMonth())} rangeLabel={t("period.showing")}
            range={p.from === p.to ? formatMonth(p.from, locale) : t("range", { from: formatMonth(p.from, locale), to: formatMonth(p.to, locale) })}
            options={[
              ...REPORT_PRESETS.map((k) => ({ value: k, label: t(`period.${k}`), href: `${basePath}?${qs({ ...presetRange(k, dhakaMonth()), page: null })}` })),
              { value: "custom", label: t("period.custom"), href: "#rp-filters" },
            ]} />
        </div>
      )}

      <form method="get" action={basePath} className="cd rp-form" id="rp-filters" aria-label={t("filtersAria")}>
        <input type="hidden" name="report" value={p.report} />
        {p.report !== "dues" && p.report !== "institutions" && <>
          <MonthField label={t("from")} prefix="f" value={p.from} minYear={minYear} maxYear={maxYear} />
          <MonthField label={t("to")} prefix="t" value={p.to} minYear={minYear} maxYear={maxYear} />
        </>}
        {showInst && (
          <label className="fl rp-inst"><span className="flb">{t("institution")}</span>
            <select className="in" name="inst" defaultValue={p.inst ?? ""}>
              <option value="">{tc("allInstitutions")}</option>
              {institutions.map((i) => <option key={i.id} value={i.id}>{institutionName(i, locale)}</option>)}
            </select>
          </label>
        )}
        {(p.report !== "institutions") && (
          <button type="submit" className="bt p rp-go"><Icon name="search" />{t("apply")}</button>
        )}
        {p.report === "institutions" && <p className="hint">{t("institutionsNoFilter")}</p>}
      </form>

      {p.clamped && <Notice tone="wn">{t("clamped", { n: "36" })}</Notice>}
      {failed && <Notice tone="er">{t("loadError")}</Notice>}
      {!failed && !data && <EmptyState title={t("empty")} />}
      {kpis}
      {body}
      {note && <p className="hint rp-note">{note}</p>}
    </>
  );
}
