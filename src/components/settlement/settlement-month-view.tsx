import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { EmptyState, PageHeader } from "@/components/ui/feedback";
import { XLine } from "@/components/ui/expander";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Menu } from "@/components/ui/menu";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { formatMonth, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { MonthInstRow, MonthView } from "@/lib/settlement-data";
import { PendingChip } from "./settlement-view";

// Super Admin → every institution for one month (6f). Income, sent, what stays with each institution; never the owner's
// net or head-office expenses (developer decision). Each row opens that institution's settlement tab.

export function SettlementMonthView({ d, months, locale }: { d: MonthView; months: string[]; locale: Locale }) {
  const t = useTranslations("settlement.month");
  const ts = useTranslations("settlement");
  const neg = (v: string) => compareMoney(v, 0) < 0;
  const amt = (v: string) => <span className={`num nw ${neg(v) ? "er-t" : ""}`}>{formatBDTFixed(v)}</span>;
  const open = (r: MonthInstRow) => `/institutions/${r.id}?tab=settlement&month=${d.month}`;
  const name = (r: MonthInstRow) => institutionName({ name: r.name, name_bn: r.nameBn }, locale);
  const has = (v: string) => compareMoney(v, 0) !== 0;
  // A row "has activity" when anything moved in the month (display filter only; the total and the CSV keep every institution).
  const busy = (r: MonthInstRow) => has(r.income) || has(r.expenses) || has(r.sent) || has(r.tagged) || has(r.pending) || r.corrections > 0;
  const active = d.rows.filter(busy), idle = d.rows.filter((r) => !busy(r));
  const mark = (r: MonthInstRow) => r.corrections > 0
    ? <span title={t("correctedTitle", { n: r.corrections })}><Chip tone="wn">{ts("corrected")}</Chip></span> : null;
  /** One institution: the 4 numbers in the summary; "বিস্তারিত" opens a full-width panel BELOW the row (two columns). */
  const row = (r: MonthInstRow) => (
    <details key={r.id} className="smt-r">
      <summary className="smt-row">
        <span className="smt-n"><b>{name(r)}</b><span className="smt-meta"><span className="hint mono">{r.code}</span>{mark(r)}<PendingChip amount={r.pending} /></span></span>
        <span className="smt-v"><span className="smt-l">{ts("col.netPlain")}</span>{amt(r.net)}</span>
        <span className="smt-v"><span className="smt-l">{ts("col.sentFor")}</span>{amt(r.tagged)}</span>
        <span className="smt-v"><span className="smt-l">{ts("col.remaining")}</span><b>{amt(r.remaining)}</b></span>
        <span className="smt-x">{ts("col.details")}<Icon name="chevdown" /></span>
      </summary>
      <div className="smt-panel">
        <div>
          <div className="smt-ph">{ts("cashView")}</div>
          <XLine label={ts("col.opening")} value={formatBDTFixed(r.opening)} />
          <XLine label={ts("col.income")} value={formatBDTFixed(r.income)} op="+" />
          <XLine label={ts("col.expenses")} value={formatBDTFixed(r.expenses)} op={"\u2212"} />
          <XLine label={ts("flowSent")} value={formatBDTFixed(r.sent)} op={"\u2212"} />
          <XLine label={ts("col.closing")} value={formatBDTFixed(r.closing)} op="=" total />
        </div>
        <div>
          <div className="smt-ph">{t("panelMonth")}</div>
          <XLine label={ts("col.netPlain")} value={formatBDTFixed(r.net)} />
          <XLine label={ts("col.sentFor")} value={formatBDTFixed(r.tagged)} op={"\u2212"} />
          <XLine label={ts("col.remaining")} value={formatBDTFixed(r.remaining)} op="=" total />
          <XLine label={ts("kPending")} value={formatBDTFixed(r.pending)} />
          {r.corrections > 0 && <p className="hint">{t("correctedTitle", { n: r.corrections })}</p>}
          <Link href={open(r)} className="bt sm smt-open">{t("openInst")}<Icon name="arrowright" /></Link>
        </div>
      </div>
    </details>
  );
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} actions={<>
        <Menu triggerClass="bt" align="right" triggerLabel={t("monthAria")}
          trigger={<><Icon name="calendar" />{formatMonth(d.month, locale)}<Icon name="chevdown" /></>}>
          {months.map((m) => <Link key={m} role="menuitemradio" aria-checked={d.month === m} href={`/settlements?month=${m}`}>
            <span style={{ flex: 1 }}>{formatMonth(m, locale)}</span>{d.month === m && <Icon name="check" />}</Link>)}
        </Menu>
        <a className="bt" href={`/api/export/settlement?kind=month&month=${d.month}&format=csv`} download><Icon name="download" />{ts("export")}</a>
      </>} />

      {/* 6h: three cards; net − sent = still due adds up (remaining = net − tagged in SQL). Everything else per row under "বিস্তারিত". */}
      <div className="row kpis">
        <Kpi label={t("kNet", { month: formatMonth(d.month, locale) })} value={d.total.net} icon="up" short sub={ts("k3NetSub")} />
        <Kpi label={ts("k3Sent")} value={d.total.tagged} icon="check" tone="ok" short sub={ts("k3SentSub")} />
        <Kpi label={ts("k3Due")} value={d.total.remaining} icon="clock" tone={neg(d.total.remaining) ? undefined : "pr"} short sub={ts("sumLine")} />
      </div>
      {compareMoney(d.total.pending, 0) > 0 && <div className="st-pen"><PendingChip amount={d.total.pending} /></div>}

      <section className="cd clip st-tbl" aria-labelledby="sm-title">
        <div className="hd"><div><h2 className="ch1" id="sm-title">{t("tableTitle", { month: formatMonth(d.month, locale) })}</h2><p className="hint">{ts("sumLine")}</p></div></div>
        {d.rows.length === 0 ? <EmptyState icon="building" title={t("empty")} /> : (
          <>
            <div className="smt-head" aria-hidden>
              <span>{t("col.inst")}</span><span>{ts("col.netPlain")}</span><span>{ts("col.sentFor")}</span><span>{ts("col.remaining")}</span><span />
            </div>
            {active.length === 0 && <p className="hint smt-none">{t("noneActive")}</p>}
            <div className="smt-list">{active.map(row)}</div>
            {idle.length > 0 && (
              <details className="smt-idle">
                <summary><Icon name="chevright" /><span>{t("idle", { n: String(idle.length), count: idle.length })}</span></summary>
                <div className="smt-list">{idle.map(row)}</div>
              </details>
            )}
            <div className="smt-row smt-total">
              <span><b>{t("total")}</b></span>
              <span className="smt-v"><span className="smt-l">{ts("col.netPlain")}</span><b>{formatBDTFixed(d.total.net)}</b></span>
              <span className="smt-v"><span className="smt-l">{ts("col.sentFor")}</span><b>{formatBDTFixed(d.total.tagged)}</b></span>
              <span className="smt-v"><span className="smt-l">{ts("col.remaining")}</span><b>{formatBDTFixed(d.total.remaining)}</b></span>
              <span />
            </div>
          </>
        )}
        <p className="hint st-foot">{t("note")}</p>
      </section>
    </>
  );
}
