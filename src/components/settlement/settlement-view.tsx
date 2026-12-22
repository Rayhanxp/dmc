import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { EmptyState, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Expander, XLine } from "@/components/ui/expander";
import { Menu } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { formatDate, formatMonth, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import {
  HISTORY_PAGE, HISTORY_STATUSES, historyQuery, monthHasActivity, type History, type HistoryParams, type HistoryRow, type SettlementMonth, type SettlementPageData, type Statement,
} from "@/lib/settlement-data";

// Owner's monthly settlement (6f). Pure view, shared by the Super Admin (institution tab) and the Institution Admin
// (/settlement, read only): the same SQL function, the same table. Every amount and total comes from SQL.

const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};
const neg = (v: string) => compareMoney(v, 0) < 0;
/** Not text: the leading operators of the detail lines. */
const OP = { plus: "+", minus: "\u2212", eq: "=" } as const;
const amt = (v: string, cls = "") => <span className={`num nw ${neg(v) ? "er-t" : ""} ${cls}`}>{formatBDTFixed(v)}</span>;

/** "Later corrected" mark: something changed this month after it ended (void, reversal, a remittance for it approved later). */
export function CorrectedMark({ voids, reversals, laterTagged }: { voids: number; reversals: number; laterTagged: number }) {
  const t = useTranslations("settlement");
  if (voids + reversals + laterTagged === 0) return null;
  const why = t("correctedTitle", { voids, reversals, tagged: laterTagged });
  return <span className="st-mark" title={why}><Chip tone="wn">{t("corrected")}</Chip><span className="sr-only">{why}</span></span>;
}

/** 6h: the cash view of one month (opening + income − expenses − sent that month = closing), behind "বিস্তারিত". */
export function MonthCashDetails({ r, pending }: { r: { opening: string; income: string; expenses: string; sent: string; closing: string }; pending?: string }) {
  const t = useTranslations("settlement");
  return (
    <Expander summary={t("col.details")} className="xp-mini">
      <p className="hint">{t("cashView")}</p>
      <XLine label={t("col.opening")} value={formatBDTFixed(r.opening)} />
      <XLine label={t("col.income")} value={formatBDTFixed(r.income)} op={OP.plus} />
      <XLine label={t("col.expenses")} value={formatBDTFixed(r.expenses)} op={OP.minus} />
      <XLine label={t("col.sent")} value={formatBDTFixed(r.sent)} op={OP.minus} />
      <XLine label={t("col.closing")} value={formatBDTFixed(r.closing)} op={OP.eq} total />
      {pending !== undefined && <XLine label={t("kPending")} value={formatBDTFixed(pending)} />}
    </Expander>
  );
}

/** Orange "awaiting approval" chip, only when the amount is above zero. */
export function PendingChip({ amount }: { amount: string }) {
  const t = useTranslations("settlement");
  if (compareMoney(amount, 0) <= 0) return null;
  return <Chip tone="wn">{t("pendingChip", { amount: formatBDTFixed(amount) })}</Chip>;
}

/** 6i: ‹ month › with a dropdown of the 36 months the statement covers (links, no JS). */
export function MonthPicker({ month, window, href, locale }: { month: string; window: string[]; href: (m: string) => string; locale: Locale }) {
  const t = useTranslations("settlement");
  const i = window.indexOf(month);
  const prev = window[i + 1], next = i > 0 ? window[i - 1] : undefined;
  const step = (m: string | undefined, label: string, dir: number) => { const icon = dir < 0 ? "chevleft" as const : "chevright" as const; return m
    ? <Link className="bt sm ic" href={href(m)} aria-label={`${label}: ${formatMonth(m, locale)}`} scroll={false}><Icon name={icon} /></Link>
    : <span className="bt sm ic" aria-disabled="true" aria-label={label}><Icon name={icon} /></span>; };
  return (
    <div className="stm-pick" role="group" aria-label={t("pickAria")}>
      {step(prev, t("prevMonth"), -1)}
      <Menu triggerClass="bt sm stm-cur" align="left" triggerLabel={t("pickAria")}
        trigger={<><Icon name="calendar" /><b>{formatMonth(month, locale)}</b><Icon name="chevdown" /></>}>
        <div className="stm-menu">
          {window.map((m) => <Link key={m} role="menuitemradio" aria-checked={m === month} href={href(m)} scroll={false}>
            <span style={{ flex: 1 }}>{formatMonth(m, locale)}</span>{m === month && <Icon name="check" />}</Link>)}
        </div>
      </Menu>
      {step(next, t("nextMonth"), 1)}
    </div>
  );
}

/**
 * 6i: ONE month at a time (default: this month). Three cards for that month (income after expenses, sent for it, still
 * due; net − sent = still due, remaining = net − tagged in SQL), one card with the cash flow of the month (opening +
 * income − expenses − sent = closing), then only the months that had any activity (last 6, the rest under "আরও
 * দেখুন"). No year tabs and no zero rows. Every number is from settlement_statement; the CSV keeps every month and column.
 */
export function StatementSection({ st, month, thisMonth, window, basePath, baseParams, exportHref, locale }: {
  st: Statement; month: string; thisMonth: string; window: string[]; basePath: string; baseParams: Record<string, string | undefined>;
  exportHref: string; locale: Locale;
}) {
  const t = useTranslations("settlement");
  const m = (ym: string) => formatMonth(ym, locale);
  const href = (ym: string) => `${basePath}${qs({ ...baseParams, month: ym === thisMonth ? undefined : ym })}`;
  const ym = (r: SettlementMonth) => r.month.slice(0, 7);
  const row = st.months.find((r) => ym(r) === month);
  const active = st.months.filter(monthHasActivity).reverse();
  const recent = active.slice(0, 6), older = active.slice(6);
  const zero = "0.00";
  const sel = row ?? { opening: zero, income: zero, expenses: zero, sent: zero, closing: zero, net: zero, tagged: zero, remaining: zero, pendingTagged: zero,
    voids: 0, reversals: 0, laterTagged: 0 };
  const list = (rows: SettlementMonth[], caption: string) => (
    <DataTable<SettlementMonth> caption={caption} rows={rows} rowKey={(r) => r.month}
      rowClass={(r) => (ym(r) === month ? "st-now" : undefined)}
      columns={[
        { key: "m", header: t("col.month"), rowHeader: true, cell: (r) => <div><Link href={href(ym(r))} scroll={false} className="stm-mlink"
          aria-current={ym(r) === month ? "true" : undefined}><b className="nw">{m(ym(r))}</b></Link>
          <CorrectedMark voids={r.voids} reversals={r.reversals} laterTagged={r.laterTagged} /></div> },
        { key: "n", header: t("col.netPlain"), align: "right", cell: (r) => amt(r.net) },
        { key: "t", header: t("col.sentFor"), align: "right", cell: (r) => <div>{amt(r.tagged)}{compareMoney(r.pendingTagged, 0) > 0 &&
          <div className="st-chip"><PendingChip amount={r.pendingTagged} /></div>}</div> },
        { key: "r", header: t("col.remaining"), align: "right", cell: (r) => <b>{amt(r.remaining)}</b> },
      ]}
      mobile={(r) => <Link href={href(ym(r))} scroll={false} className={`stm-mcard ${ym(r) === month ? "on" : ""}`}>
        <ListRow title={<span className="nw">{m(ym(r))} <CorrectedMark voids={r.voids} reversals={r.reversals} laterTagged={r.laterTagged} /></span>}
          meta={<>{t("mNet")} {formatBDTFixed(r.net)} · {t("mSent")} {formatBDTFixed(r.tagged)} <PendingChip amount={r.pendingTagged} /></>}
          end={<div className="r"><div className="hint">{t("mRemaining")}</div><b className={`num ${neg(r.remaining) ? "er-t" : ""}`}>{formatBDTFixed(r.remaining)}</b></div>} />
      </Link>} />
  );
  return (
    <>
      <div className="stm-bar">
        <MonthPicker month={month} window={window} href={href} locale={locale} />
        <a className="bt sm" href={exportHref} download><Icon name="download" />{t("exportYear", { year: month.slice(0, 4) })}</a>
      </div>
      <div className="row kpis">
        <Kpi label={t("k3Net", { period: m(month) })} value={sel.net} icon="up" short sub={t("k3NetSub")} />
        <Kpi label={t("k3Sent")} value={sel.tagged} icon="check" tone="ok" short sub={t("k3SentSub")} />
        <Kpi label={t("k3Due")} value={sel.remaining} icon="clock" tone={neg(sel.remaining) ? undefined : "pr"} short sub={t("sumLine")} />
      </div>
      {compareMoney(sel.pendingTagged, 0) > 0 && <div className="st-pen"><PendingChip amount={sel.pendingTagged} /></div>}

      <div className="stm-grid">
      <section className="cd stm-flow" aria-labelledby="stm-flow-h">
        <div className="hd"><h2 className="ch1" id="stm-flow-h">{t("flowTitle", { month: m(month) })}</h2>
          <CorrectedMark voids={sel.voids} reversals={sel.reversals} laterTagged={sel.laterTagged} /></div>
        <div className="stm-lines">
          <XLine label={t("col.opening")} value={formatBDTFixed(sel.opening)} />
          <XLine label={t("col.income")} value={formatBDTFixed(sel.income)} op={OP.plus} />
          <XLine label={t("col.expenses")} value={formatBDTFixed(sel.expenses)} op={OP.minus} />
          <XLine label={t("flowSent")} value={formatBDTFixed(sel.sent)} op={OP.minus} />
          <XLine label={t("col.closing")} value={formatBDTFixed(sel.closing)} op={OP.eq} total />
        </div>
        {!row || !monthHasActivity(row) ? <p className="hint stm-note">{t("noActivityMonth")}</p> : null}
      </section>
      <section className="cd stm-flow" aria-labelledby="stm-now-h">
        <div className="hd"><h2 className="ch1" id="stm-now-h">{t("nowTitle")}</h2></div>
        <div className="stm-lines">
          <XLine label={t("kAvailable")} value={formatBDTFixed(st.available)} />
          <XLine label={t("kPending")} value={formatBDTFixed(st.pending)} op={OP.minus} />
          <XLine label={t("kCanRemit")} value={formatBDTFixed(st.canRemit)} op={OP.eq} total />
        </div>
        <p className="hint stm-note">{t("nowNote")}</p>
      </section>
      </div>

      <section className="cd clip st-tbl" aria-labelledby="st-title">
        <div className="hd st-hd">
          <div><h2 className="ch1" id="st-title">{t("activeTitle")}</h2><p className="hint">{t("activeSub", { n: String(window.length) })}</p></div>
        </div>
        {active.length === 0
          ? <EmptyState icon="calendar" title={t("noActivity", { n: String(window.length) })} />
          : list(recent, t("activeTitle"))}
        {older.length > 0 && <div className="st-more"><Expander summary={t("showMore", { n: String(older.length), count: older.length })}>
          {list(older, t("activeTitle"))}</Expander></div>}
        <div className="st-notes">
          <Expander summary={t("howTitle")}>
            <p className="st-rec"><Icon name="check" aria-hidden /> {t("reconcile", { before: formatBDTFixed(st.remainingBefore),
              rem: formatBDTFixed(st.totals.remaining), avail: formatBDTFixed(st.available), from: m(st.from.slice(0, 7)) })}</p>
            <p className="hint">{t("cashView")}</p>
            <p className="hint">{t("lensNote")}</p>
            <p className="hint">{t("negativeHint")}</p>
          </Expander>
        </div>
      </section>
    </>
  );
}

export function HistorySection({ h, p, basePath, baseParams, exportHref, locale, showInst, months }: {
  h: History; p: HistoryParams; basePath: string; baseParams: Record<string, string | undefined>; exportHref: string;
  locale: Locale; showInst?: boolean; months: string[];
}) {
  const t = useTranslations("settlement.history");
  const tp = useTranslations("payments");
  const href = (over: Partial<HistoryParams>) => `${basePath}${qs({ ...baseParams, ...historyQuery(p, { page: 1, ...over }) })}#history`;
  const chip = (r: HistoryRow) => {
    const tone = r.status === "approved" ? "ok" : r.status === "pending" ? "wn" : r.status === "rejected" ? "er" : "nt";
    return <Chip tone={tone}>{tp(`status.${r.status}`)}</Chip>;
  };
  const forMonth = (r: HistoryRow) => <span className="nw" title={r.tagged ? undefined : t("untaggedTitle")}>
    {formatMonth(r.forMonth, locale)}{!r.tagged && <span className="hint"> *</span>}</span>;
  const counted = (r: HistoryRow) => r.status === "approved";
  return (
    <section className="cd clip" id="history" aria-labelledby="sh-title">
      <div className="hd st-hd">
        <div><h2 className="ch1" id="sh-title">{t("title")}</h2>
          <p className="hint">{t("totalLine", { count: h.count, amount: formatBDTFixed(h.totalAmount) })}</p></div>
        <div className="st-act">
          <Tabs label={t("byAria")} value={p.by} variant="seg" items={(["for", "approved"] as const).map((b) => ({ value: b, label: t(`by.${b}`), href: href({ by: b }) }))} />
          <Menu triggerClass="bt sm" align="right" triggerLabel={t("monthAria")}
            trigger={<>{p.month ? formatMonth(p.month, locale) : t("anyMonth")}<Icon name="chevdown" /></>}>
            <Link role="menuitemradio" aria-checked={!p.month} href={href({ month: null })}>
              <span style={{ flex: 1 }}>{t("anyMonth")}</span>{!p.month && <Icon name="check" />}</Link>
            {months.map((m) => <Link key={m} role="menuitemradio" aria-checked={p.month === m} href={href({ month: m })}>
              <span style={{ flex: 1 }}>{formatMonth(m, locale)}</span>{p.month === m && <Icon name="check" />}</Link>)}
          </Menu>
          <a className="bt sm" href={exportHref} download><Icon name="download" />{t("export")}</a>
        </div>
      </div>
      <div className="st-status">
        <Tabs label={t("statusAria")} value={p.status} variant="seg"
          items={HISTORY_STATUSES.map((s) => ({ value: s, label: s === "all" ? t("all") : tp(`status.${s}`), href: href({ status: s }) }))} />
      </div>
      <DataTable<HistoryRow> caption={t("title")} rows={h.rows} rowKey={(r) => r.id}
        state={h.rows.length === 0 ? { kind: "empty", icon: "send", title: p.month || p.status !== "all" ? t("emptyFiltered") : t("empty") } : undefined}
        columns={[
          { key: "ps", header: t("col.ps"), rowHeader: true, cell: (r) => <span className="num nw">{r.psNo ?? "—"}</span> },
          ...(showInst ? [{ key: "in", header: t("col.inst"), cell: (r: HistoryRow) => <span>{institutionName({ name: r.instName, name_bn: r.instNameBn }, locale)}
            <span className="hint num"> {r.instCode}</span></span> }] : []),
          { key: "f", header: t("col.for"), cell: forMonth },
          { key: "d", header: t("col.paidOn"), cell: (r) => <span className="nw">{r.paidOn ? formatDate(r.paidOn, locale) : "—"}</span> },
          { key: "me", header: t("col.method"), cell: (r) => <div>{r.method ? tp(`method.${r.method}`) : "—"}
            {r.reference && <div className="hint num">{r.reference}</div>}</div> },
          { key: "a", header: t("col.amount"), align: "right", cell: (r) => <span className={`num nw ${counted(r) ? "" : "hint"} ${r.status === "reversed" ? "strike" : ""}`}>{formatBDTFixed(r.amount)}</span> },
          { key: "s", header: t("col.status"), cell: (r) => <div>{chip(r)}
            {r.reversedAt && <div className="hint">{t("reversedOn", { date: formatDate(r.reversedAt, locale), reason: r.reversalReason ?? "" })}</div>}
            {r.status === "rejected" && r.reviewNote && <div className="hint">{r.reviewNote}</div>}</div> },
          { key: "ap", header: t("col.approved"), cell: (r) => <span className="nw">{r.approvedAt ? formatDate(r.approvedAt, locale) : "—"}</span> },
        ]}
        mobile={(r) => <ListRow title={<span className={`num ${r.status === "reversed" ? "strike" : ""}`}>{formatBDTFixed(r.amount)}</span>}
          meta={<>{r.psNo ?? "—"}{showInst ? ` · ${r.instCode}` : ""} · {t("forShort")} {forMonth(r)}
            {r.approvedAt ? <> · {t("approvedShort")} {formatDate(r.approvedAt, locale)}</> : null}
            {r.reversedAt ? <><br />{t("reversedOn", { date: formatDate(r.reversedAt, locale), reason: r.reversalReason ?? "" })}</> : null}</>}
          end={chip(r)} />} />
      <Pagination page={p.page} pageCount={Math.max(1, Math.ceil(h.count / HISTORY_PAGE))} total={h.count} basePath={basePath}
        params={{ ...baseParams, ...historyQuery(p, { page: 1 }), hp: undefined }} pageParam="hp" />
      <p className="hint st-foot">{t("note")}</p>
    </section>
  );
}

/** The Institution Admin's own page (/settlement): statement + history, read only. Exports are forced to its own
 *  institution by the route, so no institution id travels in the links. */
export function InstitutionSettlementView({ d, basePath = "/settlement", locale }: { d: SettlementPageData; basePath?: string; locale: Locale }) {
  const t = useTranslations("settlement");
  const keep = { month: d.month === d.thisMonth ? undefined : d.month };
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <StatementSection st={d.st} month={d.month} thisMonth={d.thisMonth} window={d.window} basePath={basePath} baseParams={{}}
        exportHref={`/api/export/settlement?kind=statement&year=${d.month.slice(0, 4)}&format=csv`} locale={locale} />
      <HistorySection h={d.h} p={d.hp} basePath={basePath} baseParams={keep} months={d.months}
        exportHref={`/api/export/settlement${qs({ kind: "history", ...historyQuery(d.hp, { page: 1 }), format: "csv" })}`} locale={locale} />
    </>
  );
}
