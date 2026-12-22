import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth, institutionName } from "@/i18n/format";
import { formatBDTFixed } from "@/lib/money";
import type { SaCategory, SaFinance, SaFinanceRow } from "@/lib/sa-data";
import { BUILTIN_CATEGORIES, SA_FINANCE_PAGE, saFinanceQuery, type SaFinanceParams } from "@/lib/sa-params";

const BASE = "/income-expenses";
// Not text: list keys and the typographic minus (U+2212) before amounts.
const KINDS = ["expense", "income"] as const;
const MINUS = "\u2212", PLUS = "+";

/**
 * Income & expenses of every institution for one month (6b). Read only: no add or void here (head-office expenses are
 * still added from inside an institution). The URL is the state; rows, cards and tab counts come from SQL
 * (sa_finance_entries / sa_finance_totals) with the same filters. Voided entries stay listed, struck through, and never count.
 */
export function SaFinanceView({ d, p, today, months, locale }: { d: SaFinance; p: SaFinanceParams; today: string; months: string[]; locale: Locale }) {
  const t = useTranslations("saFinance");
  const tl = useTranslations("finance.list");
  const tk = useTranslations("finance.kind");
  const tc = useTranslations("finance.cat");
  const monthLabel = formatMonth(p.month, locale);
  const href = (over: Parameters<typeof saFinanceQuery>[2]) => {
    const q = new URLSearchParams(saFinanceQuery(p, today, { page: undefined, ...over }));
    return q.size ? `${BASE}?${q}` : BASE;
  };
  const params = saFinanceQuery(p, today);
  const exportQ = new URLSearchParams(saFinanceQuery(p, today, { page: undefined }));
  const cat = (r: { kind: SaFinanceRow["kind"]; categoryCode: string | null; categoryName: string | null }) =>
    r.categoryCode ? tc(`${r.kind}.${r.categoryCode}` as never) : r.categoryName ?? "—";
  const catLabel = (c: SaCategory) => (c.code ? tc(`${c.kind}.${c.code}` as never) : c.name ?? "");
  const filtered = !!(p.inst || p.cat || p.code || p.by);
  const pageCount = Math.max(1, Math.ceil(d.total / SA_FINANCE_PAGE));
  const from = d.total ? (p.page - 1) * SA_FINANCE_PAGE + 1 : 0, to = Math.min(d.total, p.page * SA_FINANCE_PAGE);
  const T = d.totals;
  const vd = (r: SaFinanceRow) => (r.status === "voided" ? "vd" : "");
  const paidBy = (r: SaFinanceRow) => (r.kind === "income" ? <span className="hint">—</span>
    : <span className={`fe-tag ${r.paidBy === "headquarters" ? "hq" : "own"}`}>{r.paidBy === "headquarters" ? tl("byHqSa") : tl("byInst")}</span>);
  const amount = (r: SaFinanceRow) => (
    <span className={`num nw fe-amt ${r.kind === "income" ? "plus" : "minus"} ${vd(r)}`}>{r.kind === "income" ? PLUS : MINUS}{formatBDTFixed(r.amount)}</span>);
  // Switching the type tab keeps the category only where it still applies (a built-in code of that kind; the own-category
  // ids are per kind, so they are dropped).
  const keepCat = (k: "all" | "expense" | "income") => (p.code && (k === "all" || (BUILTIN_CATEGORIES[k] as readonly string[]).includes(p.code)) ? p.code
    : k === "all" ? p.cat ?? undefined : undefined);
  const kinds = KINDS.filter((k) => p.type === "all" || p.type === k);

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")}
        actions={<a className="bt" href={`/api/export/sa-finance${exportQ.size ? `?${exportQ}` : ""}`} download aria-label={t("exportAria", { month: monthLabel })}>
          <Icon name="download" /><span>{t("export")}</span></a>} />
      <div className="row kpis fe-kpis">
        <Kpi label={t("kpiInst")} value={T.institution} icon="down" short sub={t("entries", { count: T.institutionCount, month: monthLabel })} />
        <Kpi label={t("kpiHq")} value={T.hq} icon="building" tone="wn" short sub={t("kpiHqSub", { count: T.hqCount })} />
        <Kpi label={t("kpiIncome")} value={T.income} icon="up" tone="ok" short sub={t("entries", { count: T.incomeCount, month: monthLabel })} />
        <Kpi label={t("kpiTotal")} value={T.totalExpenses} icon="swap" short sub={t("kpiTotalSub")} />
      </div>

      <section className="cd clip fe-list" aria-label={t("title")}>
        <div className="hd fe-hd">
          <Tabs label={tl("typeAria")} value={p.type} items={[
            { value: "all", label: tl("type.all"), count: T.counts.all, href: href({ type: undefined, cat: keepCat("all") }) },
            { value: "expense", label: tl("type.expense"), count: T.counts.expense, href: href({ type: "expense", cat: keepCat("expense") }), tone: "er" },
            { value: "income", label: tl("type.income"), count: T.counts.income, href: href({ type: "income", by: undefined, cat: keepCat("income") }), tone: "ok" },
          ]} />
        </div>

        <form method="get" action={BASE} className="fe-filter sa-filter" role="search" aria-label={tl("filtersAria")}>
          {p.type !== "all" && <input type="hidden" name="type" value={p.type} />}
          <label className="fl"><span className="flb">{t("institution")}</span>
            <select className="in" name="inst" defaultValue={p.inst ?? ""}>
              <option value="">{t("allInstitutions")}</option>
              {d.institutions.map((i) => <option key={i.id} value={i.id}>{institutionName(i, locale)} ({i.code})</option>)}
            </select>
          </label>
          <label className="fl"><span className="flb">{tl("month")}</span>
            <select className="in" name="month" defaultValue={p.month}>
              {months.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
            </select>
          </label>
          <label className="fl"><span className="flb">{tl("category")}</span>
            <select className="in" name="cat" defaultValue={p.cat ?? p.code ?? ""}>
              <option value="">{tl("allCategories")}</option>
              {kinds.map((k) => (
                <optgroup key={k} label={tk(k)}>
                  {p.inst
                    ? d.categories.filter((c) => c.kind === k).map((c) => (
                      <option key={c.id} value={c.id}>{catLabel(c)}{c.active ? "" : ` (${tl("inactive")})`}</option>))
                    : BUILTIN_CATEGORIES[k].map((code) => <option key={`${k}-${code}`} value={code}>{tc(`${k}.${code}` as never)}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {p.type !== "income" && (
            <label className="fl"><span className="flb">{tl("paidBy")}</span>
              <select className="in" name="by" defaultValue={p.by ?? ""}>
                <option value="">{tl("anyone")}</option>
                <option value="institution">{tl("byInst")}</option>
                <option value="headquarters">{tl("byHqSa")}</option>
              </select>
            </label>
          )}
          <div className="st-go">
            <button type="submit" className="bt p"><Icon name="search" />{tl("apply")}</button>
            {filtered && <Link className="bt g" href={href({ inst: undefined, cat: undefined, by: undefined })}>{tl("clear")}</Link>}
          </div>
        </form>

        <DataTable caption={tl("caption", { month: monthLabel })} rows={d.rows} rowKey={(r) => `${r.kind}-${r.id}`}
          rowClass={(r) => (r.status === "voided" ? "fe-voided" : "")}
          state={d.rows.length === 0 ? (p.page > 1
            ? { kind: "empty", icon: "search", title: tl("pastEnd"), action: <Link className="bt" href={href({})}>{tl("firstPage")}</Link> }
            : filtered ? { kind: "empty", icon: "search", title: tl("noMatch"), hint: t("noMatchHint") }
            : { kind: "empty", icon: "inbox", title: tl("empty", { month: monthLabel }), hint: t("emptyHint") }) : undefined}
          columns={[
            { key: "d", header: tl("colDate"), cell: (r) => <span className="nw">{formatDate(r.date, locale)}</span> },
            { key: "i", header: t("colInstitution"), cell: (r) => <span className="mono nw">{r.institutionCode}</span> },
            { key: "t", header: tl("colType"), cell: (r) => <Chip tone={r.kind === "income" ? "ok" : "er"}>{tk(r.kind)}</Chip> },
            { key: "c", header: tl("colCategory"), rowHeader: true, cell: (r) => <span className={vd(r)}>{cat(r)}</span> },
            { key: "n", header: tl("colNote"), cell: (r) => (<div className="fe-note">
              {r.note ? <span className={vd(r)}>{r.note}</span> : <span className="hint">—</span>}
              {r.status === "voided" && <div><Chip tone="nt">{tl("voided")}</Chip></div>}</div>) },
            { key: "b", header: tl("colPaidBy"), cell: paidBy },
            { key: "r", header: t("colRecordedBy"), cell: (r) => <span className="hint">{r.recorder ?? "—"}</span> },
            { key: "a", header: tl("colAmount"), align: "right", cell: amount },
          ]}
          mobile={(r) => (
            <div className={r.status === "voided" ? "fe-voided" : ""}>
              <ListRow lead={<span className={`fe-ic ${r.kind}`}><Icon name={r.kind === "income" ? "up" : "down"} /></span>}
                title={<>{cat(r)} {r.status === "voided" && <Chip tone="nt">{tl("voided")}</Chip>}</>}
                meta={<>{formatDate(r.date, locale)} · <span className="mono">{r.institutionCode}</span> · {r.kind === "income" ? tk("income") : r.paidBy === "headquarters" ? tl("byHqSa") : tl("byInst")} · {r.recorder ?? "—"}
                  {r.note && <div className="hint">{r.note}</div>}</>}
                end={amount(r)} />
            </div>
          )} />
        <div className="fe-foot">
          <span className="hint">{d.total ? tl("showing", { from, to, total: d.total }) : null} {tl("voidNote")}</span>
          <Pagination page={p.page} pageCount={pageCount} total={d.total} basePath={BASE} params={params} />
        </div>
      </section>
    </>
  );
}
