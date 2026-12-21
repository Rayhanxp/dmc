import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Menu } from "@/components/ui/menu";
import { DataTable, ListRow } from "@/components/ui/table";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { formatMonth, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { MonthInstRow, MonthView } from "@/lib/settlement-data";

// Super Admin → every institution for one month (6f). Income, sent, what stays with each institution; never the owner's
// net or head-office expenses (developer decision). Each row opens that institution's settlement tab.

export function SettlementMonthView({ d, months, locale }: { d: MonthView; months: string[]; locale: Locale }) {
  const t = useTranslations("settlement.month");
  const ts = useTranslations("settlement");
  const neg = (v: string) => compareMoney(v, 0) < 0;
  const amt = (v: string) => <span className={`num nw ${neg(v) ? "er-t" : ""}`}>{formatBDTFixed(v)}</span>;
  const open = (r: MonthInstRow) => `/institutions/${r.id}?tab=settlement&year=${d.month.slice(0, 4)}`;
  const name = (r: MonthInstRow) => institutionName({ name: r.name, name_bn: r.nameBn }, locale);
  const mark = (r: MonthInstRow) => r.corrections > 0
    ? <span title={t("correctedTitle", { n: r.corrections })}><Chip tone="wn">{ts("corrected")}</Chip></span> : null;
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

      <div className="row kpis">
        <Kpi label={t("kIncome", { month: formatMonth(d.month, locale) })} value={d.total.income} icon="up" short sub={t("kIncomeSub", { net: formatBDTFixed(d.total.net) })} />
        <Kpi label={t("kSent")} value={d.total.sent} icon="check" tone="ok" short sub={t("kSentSub", { tagged: formatBDTFixed(d.total.tagged) })} />
        <Kpi label={t("kRemaining")} value={d.total.remaining} icon="clock" short sub={t("kRemainingSub")} />
        <Kpi label={t("kClosing")} value={d.total.closing} icon="wallet" short sub={t("kClosingSub", { pending: formatBDTFixed(d.total.pending) })} />
      </div>

      <section className="cd clip st-tbl" aria-labelledby="sm-title">
        <div className="hd"><h2 className="ch1" id="sm-title">{t("tableTitle", { month: formatMonth(d.month, locale) })}</h2></div>
        <DataTable<MonthInstRow> caption={t("tableTitle", { month: formatMonth(d.month, locale) })} rows={d.rows} rowKey={(r) => r.id}
          state={d.rows.length === 0 ? { kind: "empty", icon: "building", title: t("empty") } : undefined}
          columns={[
            { key: "n", header: t("col.inst"), rowHeader: true, cell: (r) => <div><Link href={open(r)} className="lnk"><b>{name(r)}</b></Link>
              <div className="hint num nw">{r.code} {mark(r)}</div></div> },
            { key: "o", header: ts("col.opening"), align: "right", cell: (r) => amt(r.opening) },
            { key: "i", header: ts("col.income"), align: "right", cell: (r) => amt(r.income) },
            { key: "e", header: ts("col.expenses"), align: "right", cell: (r) => amt(r.expenses) },
            { key: "s", header: ts("col.sent"), align: "right", cell: (r) => amt(r.sent) },
            { key: "c", header: ts("col.closing"), align: "right", cell: (r) => <b>{amt(r.closing)}</b> },
            { key: "t", header: ts("col.tagged"), align: "right", cell: (r) => amt(r.tagged) },
            { key: "r", header: ts("col.remaining"), align: "right", cell: (r) => <b>{amt(r.remaining)}</b> },
            { key: "p", header: t("col.pending"), align: "right", cell: (r) => amt(r.pending) },
          ]}
          footer={[t("total"), formatBDTFixed(d.total.opening), formatBDTFixed(d.total.income), formatBDTFixed(d.total.expenses),
            formatBDTFixed(d.total.sent), formatBDTFixed(d.total.closing), formatBDTFixed(d.total.tagged), formatBDTFixed(d.total.remaining),
            formatBDTFixed(d.total.pending)]}
          mobile={(r) => <Link href={open(r)} className="li-link"><ListRow title={<>{name(r)} {mark(r)}</>}
            meta={<>{ts("mIncome")} {formatBDTFixed(r.income)} · {ts("mSent")} {formatBDTFixed(r.sent)} · {ts("mRemaining")} {formatBDTFixed(r.remaining)}</>}
            end={<div className="r"><div className="hint">{ts("mClosing")}</div><b className="num">{formatBDTFixed(r.closing)}</b></div>} /></Link>} />
        <p className="hint st-foot">{t("note")}</p>
      </section>
    </>
  );
}
