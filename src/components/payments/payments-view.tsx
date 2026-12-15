import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, PageHeader } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Menu } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { Tabs } from "@/components/ui/tabs";
import { DataTable, ListRow } from "@/components/ui/table";
import { ReviewButtons } from "@/components/payments/review-buttons";
import { formatBDTFixed, formatBDTShort } from "@/lib/money";
import { PAGE_SIZE, TABS, type InstitutionOption, type PaymentsQuery, type RemRow, type RemSummary, type ReviewContext, type Tab } from "@/lib/remittance-data";
import { formatDate, formatDateTime, formatMonth, formatShortDate, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export type PaymentsData = {
  locale: Locale; query: PaymentsQuery; today: string;
  summary: RemSummary; rows: RemRow[]; total: number;
  selected: RemRow | null; context: ReviewContext | null; institutions: InstitutionOption[];
  /** Base path of links (the real page or a dev preview). */
  basePath?: string;
  /** Dev previews only: open the approve or reject dialog. */
  reviewPreview?: "approve" | "reject";
};

/** The last 18 accounting months, newest first ("2026-12" …). */
export function monthOptions(today: string, n = 18): string[] {
  let y = +today.slice(0, 4), m = +today.slice(5, 7);
  const out: string[] = [];
  for (let i = 0; i < n; i++) { out.push(`${y}-${String(m).padStart(2, "0")}`); if (--m === 0) { m = 12; y--; } }
  return out;
}

/**
 * Super Admin payment submissions (design/SA-Payments.dc.html, review modals from design/Modals.dc.html).
 * Pure view: the page loads one page of rows and every total from SQL; dev previews pass samples.
 */
export function PaymentsView({ locale, query, today, summary, rows, total, selected, context, institutions, basePath = "/payments", reviewPreview }: PaymentsData) {
  const t = useTranslations("payments");
  const instName = (i: { name: string; name_bn: string | null }) => institutionName(i, locale);
  const month = (d: string | null) => (d ? formatMonth(d.slice(0, 7), locale) : "—");
  const method = (m: RemRow["method"]) => (m ? t(`method.${m}`) : "—");
  const statusChip = (s: RemRow["status"]) => <Chip tone={s === "pending" ? "wn" : s === "approved" ? "ok" : "er"}>{t(`status.${s}`)}</Chip>;

  type P = Partial<Record<"tab" | "inst" | "period" | "q" | "page" | "id", string | null>>;
  const params = (patch: P = {}): Record<string, string | undefined> => {
    const next = { tab: query.tab, inst: query.institution, period: query.period, q: query.q, page: String(query.page), id: query.id, ...patch };
    return {
      tab: next.tab && next.tab !== "pending" ? next.tab : undefined, inst: next.inst || undefined, period: next.period || undefined,
      q: next.q || undefined, page: next.page && next.page !== "1" ? next.page : undefined, id: next.id || undefined,
    };
  };
  const href = (patch: P = {}) => {
    const s = new URLSearchParams(Object.entries(params(patch)).filter((e): e is [string, string] => !!e[1])).toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(query.institution || query.period || query.q);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (query.page - 1) * PAGE_SIZE + 1;
  const instLabel = query.institution ? (institutions.find((i) => i.id === query.institution)?.code ?? t("filters.any")) : t("filters.any");
  const periodLabel = query.period ? month(query.period) : t("filters.any");
  const exportHref = (format: "xlsx" | "csv") => {
    const p = params({ page: null, id: null });
    const all: Record<string, string | undefined> = { ...p, tab: query.tab, format };
    const s = new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => !!e[1])).toString();
    return `/api/export/payments?${s}`;
  };

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")}
        actions={summary.tabs.all + summary.pendingCount > 0 || filtered ? (
          <Menu triggerClass="bt" triggerLabel={t("export.aria")} trigger={<><Icon name="download" />{t("export.label")}</>}>
            <a role="menuitem" href={exportHref("xlsx")} download>{t("export.xlsx")}</a>
            <a role="menuitem" href={exportHref("csv")} download>{t("export.csv")}</a>
          </Menu>) : undefined} />

      <div className="row kpis ps-kpis">
        <div className={`cd ps-k ${summary.pendingCount > 0 ? "wn" : ""}`}><div className="hint">{t("kpi.pending")}</div><Amt v={summary.pendingTotal} />
          <div className="hint">{t("kpi.submissions", { n: String(summary.pendingCount), count: summary.pendingCount })}</div></div>
        <div className="cd ps-k ok"><div className="hint">{t("kpi.approvedMonth")}</div><Amt v={summary.approvedMonthTotal} />
          <div className="hint">{t("kpi.submissions", { n: String(summary.approvedMonthCount), count: summary.approvedMonthCount })}</div></div>
        <div className="cd ps-k"><div className="hint">{t("kpi.rejectedMonth")}</div><Amt v={summary.rejectedMonthTotal} />
          <div className="hint">{t("kpi.submissions", { n: String(summary.rejectedMonthCount), count: summary.rejectedMonthCount })}</div></div>
        <div className="cd ps-k"><div className="hint">{t("kpi.received")}</div><Amt v={summary.receivedTotal} />
          <div className="hint">{t("kpi.receivedSub")}</div></div>
      </div>

      <div className={`ps-grid ${query.id ? "has-sel" : ""}`}>
        <section className="cd clip ps-list">
          <Tabs label={t("tabsAria")} value={query.tab}
            items={TABS.map((x: Tab) => ({ value: x, label: t(`tabs.${x}`), count: summary.tabs[x], href: href({ tab: x, page: null, id: null }) }))} />
          <div className="ps-filters">
            <form action={basePath} method="get" role="search" style={{ display: "contents" }}>
              {query.tab !== "pending" && <input type="hidden" name="tab" value={query.tab} />}
              {query.institution && <input type="hidden" name="inst" value={query.institution} />}
              {query.period && <input type="hidden" name="period" value={query.period} />}
              <label className="srch"><Icon name="search" />
                <input name="q" defaultValue={query.q} placeholder={t("filters.search")} aria-label={t("filters.searchAria")} enterKeyHint="search" maxLength={60} />
              </label>
            </form>
            <Menu triggerClass="bt" align="left" triggerLabel={t("filters.institutionAria", { value: instLabel })}
              trigger={<>{t("filters.institution", { value: instLabel })}<Icon name="chevdown" /></>}>
              <Link role="menuitemradio" aria-checked={!query.institution} href={href({ inst: null, page: null, id: null })}>
                <span style={{ flex: 1 }}>{t("filters.any")}</span>{!query.institution && <Icon name="check" />}</Link>
              {institutions.map((i) => <Link key={i.id} role="menuitemradio" aria-checked={query.institution === i.id} href={href({ inst: i.id, page: null, id: null })}>
                <span style={{ flex: 1 }}>{instName(i)} <span className="hint">{i.code}</span></span>{query.institution === i.id && <Icon name="check" />}</Link>)}
            </Menu>
            <Menu triggerClass="bt" align="left" triggerLabel={t("filters.periodAria", { value: periodLabel })}
              trigger={<>{t("filters.period", { value: periodLabel })}<Icon name="chevdown" /></>}>
              <Link role="menuitemradio" aria-checked={!query.period} href={href({ period: null, page: null, id: null })}>
                <span style={{ flex: 1 }}>{t("filters.any")}</span>{!query.period && <Icon name="check" />}</Link>
              {monthOptions(today).map((m) => <Link key={m} role="menuitemradio" aria-checked={query.period === m} href={href({ period: m, page: null, id: null })}>
                <span style={{ flex: 1 }}>{month(m)}</span>{query.period === m && <Icon name="check" />}</Link>)}
            </Menu>
            {filtered && <Link className="bt ghost" href={href({ inst: null, period: null, q: null, page: null, id: null })}>{t("filters.clear")}</Link>}
          </div>

          <DataTable caption={t("title")} rows={rows} rowKey={(r) => r.id} rowClass={(r) => (selected?.id === r.id ? "sel" : undefined)}
            state={rows.length === 0 ? { kind: "empty", icon: filtered ? "search" : "inbox",
              title: filtered ? t("empty.noMatch") : t(`empty.${query.tab}`), hint: filtered ? undefined : t("empty.hint") } : undefined}
            columns={[
              { key: "id", header: t("col.id"), rowHeader: true, width: "12%", cell: (r) => <Link href={`${href({ id: r.id })}#review`} className="lnk nw">{r.psNo}</Link> },
              { key: "i", header: t("col.institution"), width: "26%", cell: (r) => (
                <Link href={`${href({ id: r.id })}#review`} className="nm" title={r.institution.code}><b>{instName(r.institution)}</b></Link>) },
              { key: "p", header: t("col.period"), width: "12%", cell: (r) => <span className="nw">{month(r.period)}</span> },
              { key: "m", header: t("col.method"), width: "13%", cell: (r) => method(r.method) },
              { key: "a", header: t("col.amount"), align: "right", width: "15%", cell: (r) => formatBDTFixed(r.amount) },
              { key: "s", header: t("col.sent"), width: "10%", cell: (r) => <span className="nw" title={formatDateTime(r.submittedAt, locale)}>{formatShortDate(r.submittedAt, locale, +today.slice(0, 4))}</span> },
              { key: "st", header: t("col.status"), width: "12%", cell: (r) => statusChip(r.status) },
            ]}
            mobile={(r) => <Link href={`${href({ id: r.id })}#review`}><ListRow title={instName(r.institution)}
              meta={<>{r.psNo} · {month(r.period)} · {t(`status.${r.status}`)}</>} end={formatBDTFixed(r.amount)} /></Link>} />

          <div className="ps-foot">
            <span className="hint">{total === 0 ? t("showingNone") : t("showing", { from: String(from), to: String(from + rows.length - 1), total: String(total) })}</span>
            <Pagination page={query.page} pageCount={pageCount} basePath={basePath} params={params({ page: null, id: null })} />
          </div>
        </section>

        <aside id="review" className="cd ps-panel" aria-label={t("review.aria")}>
          {selected ? <ReviewPanel row={selected} context={context} locale={locale} closeHref={href({ id: null })} preview={reviewPreview} />
            : <EmptyState icon="send" title={t("review.noneTitle")} hint={summary.pendingCount > 0 ? t("review.noneHint") : t("review.nonePending")} />}
        </aside>
      </div>
    </>
  );
}

/** KPI money: full figure; lakh shorthand on phones (the full one stays for screen readers), never cut off. */
function Amt({ v }: { v: string }) {
  return <div className="v num has-short"><span className="full">{formatBDTFixed(v)}</span><span className="short" aria-hidden>{formatBDTShort(v)}</span></div>;
}

function ReviewPanel({ row, context, locale, closeHref, preview }: { row: RemRow; context: ReviewContext | null; locale: Locale; closeHref: string; preview?: "approve" | "reject" }) {
  const t = useTranslations("payments");
  const name = institutionName(row.institution, locale);
  const pending = row.status === "pending";
  const period = row.period ? formatMonth(row.period.slice(0, 7), locale) : "—";
  const kv = (label: string, value: React.ReactNode) => <div className="kvr"><span>{label}</span><b>{value}</b></div>;
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div><div className="lb">{pending ? t("review.title") : t("review.titleDone")}</div><div className="ps-no">{row.psNo}</div></div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <Chip tone={pending ? "wn" : row.status === "approved" ? "ok" : "er"}>{t(`status.${row.status}`)}</Chip>
          <Link href={closeHref} className="ib s ps-close" aria-label={t("review.close")}><Icon name="x" /></Link>
        </div>
      </div>
      <div><div className="hint">{pending ? t("review.amountToApprove") : t("review.amount")}</div><div className="ps-amt num">{formatBDTFixed(row.amount)}</div></div>
      <div>
        {kv(t("review.institution"), <>{name} <span className="hint">{row.institution.code}</span></>)}
        {kv(t("review.period"), period)}
        {kv(t("review.paidOn"), row.paidOn ? formatDate(`${row.paidOn}T12:00:00+06:00`, locale) : "—")}
        {kv(t("review.method"), row.method ? t(`method.${row.method}`) : "—")}
        {kv(t("review.reference"), row.reference ?? "—")}
        {kv(t("review.submittedBy"), context?.submittedBy ?? "—")}
        {kv(t("review.submittedAt"), formatDateTime(row.submittedAt, locale))}
        {row.note && kv(t("review.note"), row.note)}
        {!pending && row.reviewedAt && kv(t("review.reviewedAt"), formatDateTime(row.reviewedAt, locale))}
        {!pending && row.reviewNote && kv(row.status === "rejected" ? t("review.rejectReason") : t("review.reviewNote"), row.reviewNote)}
      </div>

      {pending && context && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="lb">{t("checks.title")}</div>
            <div className={`ck ${context.withinBalance ? "" : "wn"}`}><Icon name={context.withinBalance ? "check" : "warn"} />
              <span>{context.withinBalance ? t("checks.balanceOk") : t("checks.balanceLow", { available: formatBDTFixed(context.available) })}</span></div>
            <div className={`ck ${row.reference && context.referenceReuseCount > 0 ? "wn" : ""}`}>
              <Icon name={!row.reference ? "info" : context.referenceReuseCount > 0 ? "warn" : "check"} />
              <span>{!row.reference ? t("checks.noReference")
                : context.referenceReuseCount > 0 ? t("checks.referenceUsed", { n: String(context.referenceReuseCount), count: context.referenceReuseCount })
                : t("checks.referenceNew")}</span></div>
            <div className="ck"><Icon name="check" /><span>{t("checks.notReviewed")}</span></div>
          </div>
          <div className="ps-if">
            <div className="lb">{t("ifApproved.title")}</div>
            <div className="ps-ifr"><span>{t("ifApproved.available", { name })}</span><b className="nw">{formatBDTFixed(context.available)} → {formatBDTFixed(context.availableAfter)}</b></div>
            <div className="ps-ifr"><span>{t("ifApproved.received")}</span><b className="nw">{formatBDTFixed(context.receivedTotal)} → {formatBDTFixed(context.receivedAfter)}</b></div>
          </div>
          <ReviewButtons id={row.id} psNo={row.psNo} amount={formatBDTFixed(row.amount)} subtitle={`${row.psNo} · ${name} · ${period}`}
            rejectSubtitle={`${formatBDTFixed(row.amount)} · ${name} · ${period}`} reference={row.reference}
            available={`${formatBDTFixed(context.available)} → ${formatBDTFixed(context.availableAfter)}`}
            received={`${formatBDTFixed(context.receivedTotal)} → ${formatBDTFixed(context.receivedAfter)}`} institution={name} previewMode={preview} />
          <div className="hint">{t("review.finalNote")}</div>
        </>
      )}
      {!pending && <div className="hint">{row.status === "approved" ? t("review.approvedNote") : t("review.rejectedNote")}</div>}
    </>
  );
}
