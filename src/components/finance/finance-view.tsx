import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth } from "@/i18n/format";
import { formatBDTFixed } from "@/lib/money";
import { FINANCE_PAGE, financeQuery, type FinanceList, type FinanceParams, type FinanceRow, type FinanceSummary } from "@/lib/finance-data";
import { VoidEntryButton, type CategoryOption } from "./entry-dialogs";

// Income & expenses list (5.4), shared by the Institution Admin's page and the Super Admin's Expenses tab. Pure view:
// the URL is the state (GET form + links), one page and the summary come from SQL (finance_entries / finance_summary),
// so both sides see the same rows and the same numbers. Only the "paid by" wording and who may void differ.

export type FinanceSide = "ia" | "sa";

// Not text: list keys and the typographic minus (U+2212) before amounts.
const TYPES = ["all", "expense", "income"] as const;
const KINDS = ["expense", "income"] as const;
const MINUS = "\u2212", PLUS = "+";

export function FinanceCards({ side, s, locale }: { side: FinanceSide; s: FinanceSummary; locale: Locale }) {
  const t = useTranslations("finance.cards");
  const month = formatMonth(s.month, locale);
  if (side === "ia") return (
    <div className="row kpis fe-kpis">
      <Kpi label={t("cash")} value={s.available} icon="wallet" tone="pr" short sub={t("cashSub")} />
      <Kpi label={t("spentYou")} value={s.monthInstitution} icon="down" short sub={t("entries", { count: s.monthInstitutionCount, month })} />
      <Kpi label={t("paidHq")} value={s.monthHq} icon="building" tone="wn" short sub={t("paidHqSub")} />
      <Kpi label={t("waiting")} value={s.pending} icon="clock" short sub={t("waitingSub", { cap: formatBDTFixed(s.cap) })} />
    </div>
  );
  return (
    <div className="row kpis fe-kpis">
      <Kpi label={t("spentInst")} value={s.monthInstitution} icon="down" short sub={t("entries", { count: s.monthInstitutionCount, month })} />
      <Kpi label={t("paidHqSa")} value={s.monthHq} icon="building" tone="wn" short sub={t("entries", { count: s.monthHqCount, month })} />
      <Kpi label={t("cashInst")} value={s.available} icon="wallet" short sub={t("cashInstSub")} />
    </div>
  );
}

/** Owner's net for one institution (all time), from finance_summary / institution_view (SQL): received (approved
 *  transfers) − expenses paid by the owner. 6h: three plain lines and one small note. Shown ONLY on the institution page. */
export function OwnerNetCard({ s }: { s: Pick<FinanceSummary, "approved" | "hqTotal" | "ownerNet"> }) {
  const t = useTranslations("finance.owner");
  return (
    <section className="cd fe-net" aria-labelledby="fe-net-t">
      <h2 className="ch1" id="fe-net-t">{t("title")}</h2>
      <dl className="fe-lines">
        <div><dt>{t("received")}</dt><dd className="num">{formatBDTFixed(s.approved)}</dd></div>
        <div><dt>{t("hq")}</dt><dd className="num">{MINUS} {formatBDTFixed(s.hqTotal)}</dd></div>
        <div className="tot"><dt>{t("net")}</dt><dd className={`num ${s.ownerNet.startsWith("-") ? "neg" : ""}`}>{formatBDTFixed(s.ownerNet)}</dd></div>
      </dl>
      <p className="hint">{t("sub")}</p>
    </section>
  );
}

export function FinanceList({ side, list, s, p, categories, locale, basePath, baseParams = {}, meId, inst, exportHref, months }: {
  side: FinanceSide; list: FinanceList; s: FinanceSummary; p: FinanceParams; categories: CategoryOption[]; locale: Locale;
  /** Where the filter form and links go; `baseParams` are kept (the Super Admin's `tab=expenses`). */
  basePath: string; baseParams?: Record<string, string>; meId: string; inst?: string; exportHref: string; months: string[];
}) {
  const t = useTranslations("finance.list");
  const tk = useTranslations("finance.kind");
  const tc = useTranslations("finance.cat");
  const tm = useTranslations("collect.method");
  const cat = (r: { kind: FinanceRow["kind"]; categoryCode: string | null; categoryName: string | null }) =>
    r.categoryCode ? tc(`${r.kind}.${r.categoryCode}` as never) : r.categoryName ?? "—";
  const catLabel = (c: CategoryOption) => (c.code ? tc(`${c.kind}.${c.code}` as never) : c.name ?? "");
  const params = { ...baseParams, ...financeQuery(p) };
  const href = (over: Parameters<typeof financeQuery>[1]) => {
    const q = new URLSearchParams({ ...baseParams, ...financeQuery(p, { page: undefined, ...over }) });
    return q.size ? `${basePath}?${q}` : basePath;
  };
  const filtered = !!(p.cat || p.by);
  const pageCount = Math.max(1, Math.ceil(list.total / FINANCE_PAGE));
  const from = list.total ? (p.page - 1) * FINANCE_PAGE + 1 : 0, to = Math.min(list.total, p.page * FINANCE_PAGE);
  const canVoid = (r: FinanceRow) => r.status === "confirmed" && (side === "sa" ? r.kind === "expense" : r.createdBy === meId);
  const paidBy = (r: FinanceRow) => {
    const hq = r.paidBy === "headquarters";
    const tag = r.kind === "income" ? null
      : <span className={`fe-tag ${hq ? "hq" : "own"}`}>{hq ? t(side === "sa" ? "byHqSa" : "byHq") : side === "ia" ? t("byYou") : t("byInst")}</span>;
    return <div className="fe-by">{tag}<span className="hint">{r.recorder ?? "—"}</span></div>;
  };
  const amount = (r: FinanceRow) => (
    <span className={`num nw fe-amt ${r.kind === "income" ? "plus" : "minus"} ${r.status === "voided" ? "vd" : ""}`}>
      {r.kind === "income" ? PLUS : MINUS}{formatBDTFixed(r.amount)}
    </span>
  );
  const note = (r: FinanceRow) => (
    <div className="fe-note">
      {r.note ? <span className={r.status === "voided" ? "vd" : ""}>{r.note}</span> : <span className="hint">—</span>}
      {r.method && <div className="hint">{tm(r.method)}</div>}
      {r.status === "voided" && <div className="hint fe-vr">{t("voidedBy", { name: r.voidedBy ?? "—", reason: r.voidReason ?? "" })}</div>}
    </div>
  );
  const action = (r: FinanceRow) => (canVoid(r)
    ? <VoidEntryButton entry={{ id: r.id, kind: r.kind, amount: r.amount, category: cat(r) }} inst={inst} />
    : r.status === "voided" ? <Chip tone="nt">{t("voided")}</Chip> : <span className="hint" aria-label={t("noAction")}>—</span>);
  const type = (r: FinanceRow) => <Chip tone={r.kind === "income" ? "ok" : "er"}>{tk(r.kind)}</Chip>;
  const monthLabel = formatMonth(p.month, locale);

  return (
    <section className="cd clip fe-list" aria-label={t("title")}>
      <div className="hd fe-hd">
        <nav className="seg" aria-label={t("typeAria")}>
          {TYPES.map((k) => (
            <Link key={k} href={href({ type: k === "all" ? undefined : k, by: k === "income" ? undefined : p.by ?? undefined })}
              className={p.type === k ? "on" : ""} aria-current={p.type === k ? "true" : undefined}>{t(`type.${k}`)}</Link>
          ))}
        </nav>
        <a className="bt sm" href={exportHref} download aria-label={t("exportAria", { month: monthLabel })}><Icon name="download" /><span>{t("export")}</span></a>
      </div>

      <form method="get" action={basePath} className="fe-filter" role="search" aria-label={t("filtersAria")}>
        {Object.entries(baseParams).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {p.type !== "all" && <input type="hidden" name="type" value={p.type} />}
        <label className="fl"><span className="flb">{t("month")}</span>
          <select className="in" name="month" defaultValue={p.month}>
            {months.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
          </select>
        </label>
        <label className="fl"><span className="flb">{t("category")}</span>
          <select className="in" name="cat" defaultValue={p.cat ?? ""}>
            <option value="">{t("allCategories")}</option>
            {KINDS.filter((k) => p.type === "all" || p.type === k).map((k) => (
              <optgroup key={k} label={tk(k)}>
                {categories.filter((c) => c.kind === k).map((c) => (
                  <option key={c.id} value={c.id}>{catLabel(c)}{c.active ? "" : ` (${t("inactive")})`}</option>))}
              </optgroup>
            ))}
          </select>
        </label>
        {p.type !== "income" && (
          <label className="fl"><span className="flb">{t("paidBy")}</span>
            <select className="in" name="by" defaultValue={p.by ?? ""}>
              <option value="">{t("anyone")}</option>
              <option value="institution">{side === "ia" ? t("byYou") : t("byInst")}</option>
              <option value="headquarters">{t(side === "sa" ? "byHqSa" : "byHq")}</option>
            </select>
          </label>
        )}
        <div className="st-go">
          <button type="submit" className="bt p"><Icon name="search" />{t("apply")}</button>
          {filtered && <Link className="bt g" href={href({ cat: undefined, by: undefined })}>{t("clear")}</Link>}
        </div>
      </form>

      <MonthSummary s={s} side={side} locale={locale} />

      <DataTable caption={t("caption", { month: monthLabel })} rows={list.rows} rowKey={(r) => `${r.kind}-${r.id}`}
        rowClass={(r) => (r.status === "voided" ? "fe-voided" : "")}
        state={list.rows.length === 0 ? (p.page > 1
          ? { kind: "empty", icon: "search", title: t("pastEnd"), action: <Link className="bt" href={href({})}>{t("firstPage")}</Link> }
          : filtered ? { kind: "empty", icon: "search", title: t("noMatch"), hint: t("noMatchHint") }
          : { kind: "empty", icon: "inbox", title: t("empty", { month: monthLabel }), hint: t(side === "ia" ? "emptyHint" : "emptyHintSa") }) : undefined}
        columns={[
          { key: "d", header: t("colDate"), cell: (r) => <span className="nw">{formatDate(r.date, locale)}</span> },
          { key: "t", header: t("colType"), cell: type },
          { key: "c", header: t("colCategory"), rowHeader: true, cell: (r) => <span className={r.status === "voided" ? "vd" : ""}>{cat(r)}</span> },
          { key: "n", header: t("colNote"), cell: note },
          { key: "b", header: t("colPaidBy"), cell: paidBy },
          { key: "a", header: t("colAmount"), align: "right", cell: amount },
          { key: "x", header: <span className="sr-only">{t("colAction")}</span>, align: "right", cell: action },
        ]}
        mobile={(r) => (
          <div className={r.status === "voided" ? "fe-voided" : ""}>
            <ListRow lead={<span className={`fe-ic ${r.kind}`}><Icon name={r.kind === "income" ? "up" : "down"} /></span>}
              title={<>{cat(r)} {r.status === "voided" && <Chip tone="nt">{t("voided")}</Chip>}</>}
              meta={<>{formatDate(r.date, locale)} · {r.kind === "income" ? tk("income") : r.paidBy === "headquarters" ? t(side === "sa" ? "byHqSa" : "byHq") : side === "ia" ? t("byYou") : t("byInst")} · {r.recorder ?? "—"}
                {r.note && <div className="hint">{r.note}</div>}
                {r.status === "voided" && <div className="hint fe-vr">{t("voidedBy", { name: r.voidedBy ?? "—", reason: r.voidReason ?? "" })}</div>}</>}
              end={<>{amount(r)}{canVoid(r) && <div>{action(r)}</div>}</>} />
          </div>
        )} />
      <div className="fe-foot">
        <span className="hint">{list.total ? t("showing", { from, to, total: list.total }) : null} {t("voidNote")}</span>
        <Pagination page={p.page} pageCount={pageCount} total={list.total} basePath={basePath} params={params} />
      </div>
    </section>
  );
}

/** The month in three lines: spent by the institution, paid by head office, total. Same function, same numbers on both sides. */
export function MonthSummary({ s, side, locale }: { s: FinanceSummary; side: FinanceSide; locale: Locale }) {
  const t = useTranslations("finance.summary");
  return (
    <dl className="fe-sum" aria-label={t("aria", { month: formatMonth(s.month, locale) })}>
      <div><dt>{side === "ia" ? t("you") : t("inst")}</dt><dd className="num">{formatBDTFixed(s.monthInstitution)}</dd></div>
      <div><dt>{t(side === "sa" ? "hqSa" : "hq")}</dt><dd className="num">{formatBDTFixed(s.monthHq)}</dd></div>
      <div className="tot"><dt>{t("total", { month: formatMonth(s.month, locale) })}</dt><dd className="num">{formatBDTFixed(s.monthTotal)}</dd></div>
      <div className="inc"><dt>{t("income")}</dt><dd className="num">{formatBDTFixed(s.monthIncome)}</dd></div>
    </dl>
  );
}

export type FinanceHeaderActions = ReactNode;
