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
import { MonthCashDetails, PendingChip } from "./settlement-view";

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

      {/* 6h: three cards; net − sent = still due adds up (remaining = net − tagged in SQL). Everything else per row under "বিস্তারিত". */}
      <div className="row kpis">
        <Kpi label={t("kNet", { month: formatMonth(d.month, locale) })} value={d.total.net} icon="up" short sub={ts("k3NetSub")} />
        <Kpi label={ts("k3Sent")} value={d.total.tagged} icon="check" tone="ok" short sub={ts("k3SentSub")} />
        <Kpi label={ts("k3Due")} value={d.total.remaining} icon="clock" tone={neg(d.total.remaining) ? undefined : "pr"} short sub={ts("sumLine")} />
      </div>
      {compareMoney(d.total.pending, 0) > 0 && <div className="st-pen"><PendingChip amount={d.total.pending} /></div>}

      <section className="cd clip st-tbl" aria-labelledby="sm-title">
        <div className="hd"><div><h2 className="ch1" id="sm-title">{t("tableTitle", { month: formatMonth(d.month, locale) })}</h2><p className="hint">{ts("sumLine")}</p></div></div>
        <DataTable<MonthInstRow> caption={t("tableTitle", { month: formatMonth(d.month, locale) })} rows={d.rows} rowKey={(r) => r.id}
          state={d.rows.length === 0 ? { kind: "empty", icon: "building", title: t("empty") } : undefined}
          columns={[
            { key: "n", header: t("col.inst"), rowHeader: true, cell: (r) => <div><Link href={open(r)} className="lnk"><b>{name(r)}</b></Link>
              <div className="hint num nw">{r.code} {mark(r)}</div></div> },
            { key: "i", header: ts("col.netPlain"), align: "right", cell: (r) => amt(r.net) },
            { key: "s", header: ts("col.sentFor"), align: "right", cell: (r) => <div>{amt(r.tagged)}{compareMoney(r.pending, 0) > 0 &&
              <div className="st-chip"><PendingChip amount={r.pending} /></div>}</div> },
            { key: "r", header: ts("col.remaining"), align: "right", cell: (r) => <b>{amt(r.remaining)}</b> },
            { key: "d", header: <span className="sr-only">{ts("col.details")}</span>, cell: (r) => <MonthCashDetails r={r} /> },
          ]}
          footer={[t("total"), formatBDTFixed(d.total.net), formatBDTFixed(d.total.tagged), formatBDTFixed(d.total.remaining), ""]}
          mobile={(r) => <div className="st-mrow"><Link href={open(r)} className="li-link"><ListRow title={<>{name(r)} {mark(r)}</>}
            meta={<>{ts("mNet")} {formatBDTFixed(r.net)} · {ts("mSent")} {formatBDTFixed(r.tagged)} <PendingChip amount={r.pending} /></>}
            end={<div className="r"><div className="hint">{ts("mRemaining")}</div><b className={`num ${neg(r.remaining) ? "er-t" : ""}`}>{formatBDTFixed(r.remaining)}</b></div>} /></Link>
            <MonthCashDetails r={r} /></div>} />
        <p className="hint st-foot">{t("note")}</p>
      </section>
    </>
  );
}
