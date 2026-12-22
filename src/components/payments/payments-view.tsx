import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ReverseButton } from "@/components/payments/reverse-button";
import { ReviewButtons } from "@/components/payments/review-buttons";
import { Chip } from "@/components/ui/chip";
import { PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Menu } from "@/components/ui/menu";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { PAGE_SIZE, TABS, type RemittanceOverview, type ReviewInfo, type SubmissionRow, type SubmissionsQuery } from "@/lib/remittance-data";
import { compareMoney, formatBDTFixed, subMoney, sumMoney } from "@/lib/money";
import { formatDate, formatDayMonth, formatMonth, institutionName } from "@/i18n/format";
import { daysSince } from "@/lib/period";
import type { Locale } from "@/i18n/config";
import type { FinanceSummary } from "@/lib/finance-data";

export type PaymentsData = {
  query: SubmissionsQuery; locale: Locale; today: string;
  overview: RemittanceOverview; rows: SubmissionRow[]; total: number;
  institutions: { id: string; name: string; name_bn: string | null; code: string }[];
  selected: SubmissionRow | null; info: ReviewInfo | null;
  /** The selected submission's institution: money summary incl. head-office expenses and owner's net (5.4, finance_summary). */
  money?: FinanceSummary | null;
  /** One fresh id per render for a reversal (idempotent retry, migration 018b). */
  requestId: string;
};

/**
 * Payment submissions (design/SA-Payments.dc.html). The list is paginated in the database; header numbers and the
 * review checks come from SQL (migration 015). Pure view: the page loads the data; the dev preview passes samples.
 */
export function PaymentsView({ query, locale, today, overview, rows, total, institutions, selected, info, requestId, money }: PaymentsData) {
  const t = useTranslations("payments");
  const tm = useTranslations("months");
  const instLabel = (r: { name: string; name_bn: string | null }) => institutionName(r, locale);
  const rowInst = (r: SubmissionRow) => instLabel({ name: r.instName, name_bn: r.instNameBn });
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(query.page, pageCount);
  const shortMonth = (d: string | null) => d ? `${tm(`short${+d.slice(5, 7)}` as "short1")} ${d.slice(0, 4)}` : "—";
  const methodLabel = (m: SubmissionRow["method"]) => m ? t(`method.${m}`) : "—";
  const chip = (s: SubmissionRow["status"]) => s === "pending" ? <Chip tone="wn">{t("status.pending")}</Chip>
    : s === "approved" ? <Chip tone="ok">{t("status.approved")}</Chip>
    : s === "reversed" ? <Chip tone="nt">{t("status.reversed")}</Chip> : <Chip tone="er">{t("status.rejected")}</Chip>;

  type P = Partial<Record<keyof SubmissionsQuery, string | number | null>>;
  const href = (patch: P) => {
    const n = { ...query, ...patch } as Record<string, string | number | null>;
    const p = new URLSearchParams();
    if (n.tab && n.tab !== "pending") p.set("tab", String(n.tab));
    if (n.q) p.set("q", String(n.q));
    if (n.inst) p.set("inst", String(n.inst));
    if (n.period) p.set("period", String(n.period));
    if (n.page && Number(n.page) > 1) p.set("page", String(n.page));
    if (n.id) p.set("id", String(n.id));
    const s = p.toString();
    return s ? `/payments?${s}` : "/payments";
  };
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  const instSel = institutions.find((i) => i.id === query.inst);
  const TAB_TONE = { pending: "wn", approved: "ok", rejected: "er", reversed: "mu", all: undefined } as const;
  const TAB_ICON = { pending: "clock", approved: "check", rejected: "fail", reversed: "undo", all: "inbox" } as const;
  const tabLabel = { pending: t("tabs.pending"), approved: t("tabs.approved"), rejected: t("tabs.rejected"), reversed: t("tabs.reversed"), all: t("tabs.all") };
  const exportHref = (f: "xlsx" | "csv") => `/api/export/payments?${new URLSearchParams({
    tab: query.tab, format: f, ...(query.inst ? { inst: query.inst } : {}), ...(query.period ? { period: query.period } : {}), ...(query.q ? { q: query.q } : {}) })}`;

  const header = (
    <PageHeader title={t("title")} sub={t("sub")}
      actions={<Menu triggerClass="bt" triggerLabel={t("export.aria")} trigger={<><Icon name="download" />{t("export.label")}</>}>
        <a role="menuitem" href={exportHref("xlsx")} download>{t("export.xlsx")}</a>
        <a role="menuitem" href={exportHref("csv")} download>{t("export.csv")}</a>
      </Menu>} />
  );
  const kpis = (
    <div className="row kpis">
      <Kpi label={t("kpi.pending")} value={overview.pendingTotal} tone="wn" short
        sub={t("kpi.submissions", { n: String(overview.pendingCount), count: overview.pendingCount })} />
      <Kpi label={t("kpi.approvedMonth")} value={overview.approvedMonthTotal} tone="ok" short
        sub={t("kpi.submissions", { n: String(overview.approvedMonthCount), count: overview.approvedMonthCount })} />
      <Kpi label={t("kpi.rejectedMonth")} value={overview.rejectedMonthTotal} short
        sub={t("kpi.submissions", { n: String(overview.rejectedMonthCount), count: overview.rejectedMonthCount })} />
      <Kpi label={t("kpi.received")} value={overview.receivedTotal} short sub={t("kpi.receivedSub")} />
    </div>
  );

  const explicit = !!query.id;
  const filtered = !!(query.q || query.inst || query.period);
  const list = (
    <section className="cd clip pay-list">
      <Tabs label={t("tabs.label")} value={query.tab}
        items={TABS.map((k) => ({ value: k, label: tabLabel[k], count: overview.counts[k], tone: TAB_TONE[k], href: href({ tab: k, page: 1, id: null }) }))} />
      <div className="pay-tools">
        <form action="/payments" method="get" role="search" style={{ display: "contents" }}>
          {query.tab !== "pending" && <input type="hidden" name="tab" value={query.tab} />}
          {query.inst && <input type="hidden" name="inst" value={query.inst} />}
          {query.period && <input type="hidden" name="period" value={query.period} />}
          <label className="srch"><Icon name="search" />
            <input name="q" defaultValue={query.q} placeholder={t("search")} aria-label={t("searchAria")} enterKeyHint="search" maxLength={40} />
          </label>
        </form>
        <Menu triggerClass="bt" align="left" triggerLabel={t("instAria")}
          trigger={<>{t("instBtn", { name: instSel ? instSel.code : t("all") })}<Icon name="chevdown" /></>}>
          <Link role="menuitemradio" aria-checked={!query.inst} href={href({ inst: null, page: 1, id: null })}>
            <span style={{ flex: 1 }}>{t("all")}</span>{!query.inst && <Icon name="check" />}</Link>
          {institutions.map((i) => <Link key={i.id} role="menuitemradio" aria-checked={query.inst === i.id} href={href({ inst: i.id, page: 1, id: null })}>
            <span style={{ flex: 1 }}>{i.code} · {instLabel(i)}</span>{query.inst === i.id && <Icon name="check" />}</Link>)}
        </Menu>
        <Menu triggerClass="bt" align="left" triggerLabel={t("periodAria")}
          trigger={<>{t("periodBtn", { period: query.period ? shortMonth(`${query.period}-01`) : t("any") })}<Icon name="chevdown" /></>}>
          <Link role="menuitemradio" aria-checked={!query.period} href={href({ period: null, page: 1, id: null })}>
            <span style={{ flex: 1 }}>{t("any")}</span>{!query.period && <Icon name="check" />}</Link>
          {months.map((m) => <Link key={m} role="menuitemradio" aria-checked={query.period === m} href={href({ period: m, page: 1, id: null })}>
            <span style={{ flex: 1 }}>{formatMonth(m, locale)}</span>{query.period === m && <Icon name="check" />}</Link>)}
        </Menu>
      </div>
      <DataTable caption={t("title")} rows={rows} rowKey={(r) => r.id} rowClass={(r) => (selected?.id === r.id ? "sel" : undefined)}
        state={rows.length === 0 ? { kind: "empty", icon: filtered ? "search" : TAB_ICON[query.tab], title: filtered ? t("noMatch") : t(`empty.${query.tab}`),
          hint: filtered ? t("noMatchHint") : t(`emptyHint.${query.tab}`),
          action: filtered ? <Link className="bt" href={href({ q: null, inst: null, period: null, page: 1, id: null })}>{t("clearFilters")}</Link> : undefined } : undefined}
        columns={[
          { key: "id", header: t("col.id"), width: "10%", cell: (r) => <Link className="num nw" href={`${href({ id: r.id })}#review`} aria-current={selected?.id === r.id ? "true" : undefined}>{r.psNo ?? "—"}</Link> },
          { key: "i", header: t("col.institution"), rowHeader: true, width: "26%", cell: (r) => <Link href={`${href({ id: r.id })}#review`}><b>{rowInst(r)}</b></Link> },
          { key: "p", header: t("col.period"), width: "11%", cell: (r) => <span className="nw">{shortMonth(r.period)}</span> },
          { key: "m", header: t("col.method"), width: "12%", cell: (r) => methodLabel(r.method) },
          { key: "a", header: t("col.amount"), align: "right", width: "15%", cell: (r) => formatBDTFixed(r.amount) },
          { key: "s", header: t("col.sent"), width: "9%", cell: (r) => <span className="nw" title={formatDate(r.submittedAt, locale)}>
            {r.submittedAt.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(r.submittedAt, locale) : formatDate(r.submittedAt, locale)}</span> },
          { key: "st", header: t("col.status"), width: "16%", cell: (r) => chip(r.status) },
        ]}
        mobile={(r) => <Link href={`${href({ id: r.id })}#review`}><ListRow title={rowInst(r)}
          meta={<>{r.psNo ?? "—"} · {shortMonth(r.period)} · {chip(r.status)}</>} end={formatBDTFixed(r.amount)} /></Link>} />
      <div className="pay-foot">
        <span className="hint">{total === 0 ? t("showingNone")
          : t("showing", { from: String((page - 1) * PAGE_SIZE + 1), to: String((page - 1) * PAGE_SIZE + rows.length), total: String(total) })}</span>
        <Pagination page={page} pageCount={pageCount} basePath="/payments"
          params={{ tab: query.tab === "pending" ? undefined : query.tab, q: query.q || undefined, inst: query.inst ?? undefined, period: query.period ?? undefined }} />
      </div>
    </section>
  );

  return (
    <div className={explicit ? "pay-explicit" : undefined} style={{ display: "contents" }}>
      {header}
      {kpis}
      {/* 6i: the list full width, the selected deposit in a full-width panel BELOW it (a bottom sheet on the phone). */}
      <div className={`pay-stack ${explicit ? "explicit" : ""}`}>
        {list}
        {selected
          ? <ReviewPanel s={selected} info={info} money={money ?? null} locale={locale} today={today} requestId={requestId} instName={rowInst(selected)} backHref={href({ id: null })}
              methodLabel={methodLabel(selected.method)} statusChip={chip(selected.status)} />
          : rows.length > 0 && <p className="hint pay-pick"><Icon name="info" aria-hidden /> {t("review.noneHint2")}</p>}
      </div>
    </div>
  );
}

/**
 * 6i: the selected deposit, full width under the list. Header (ID, institution, status, big amount), one row of
 * details, three mini figures of the institution's money, the automatic checks as one summary line (warnings stay
 * visible), one "if approved" line and the actions bottom-right. Same data, same actions and confirmations as before.
 */
function ReviewPanel({ s, info, money, locale, today, requestId, instName, backHref, methodLabel, statusChip }: {
  s: SubmissionRow; info: ReviewInfo | null; money: FinanceSummary | null; locale: Locale; today: string; requestId: string; instName: string; backHref: string;
  methodLabel: string; statusChip: ReactNode;
}) {
  const tr = useTranslations("payments.reverse");
  const tmn = useTranslations("finance.money");
  const ageDays = daysSince(info?.approvedAt ?? s.reviewedAt, today);
  const t = useTranslations("payments.review");
  const ps = s.psNo ?? "—";
  const pending = s.status === "pending";
  const item = (label: string, value: ReactNode) => <div className="rv2-i"><span className="rv2-l">{label}</span><span className="rv2-v">{value}</span></div>;
  const within = info ? compareMoney(s.amount, info.freeAtApproval) <= 0 : true;
  // 6f month tag (not binding): what is still unsent for that month if this one is approved. Others awaiting for the
  // same month are left out, as in the overall check.
  const tag = info?.tag ?? null;
  const tagRoom = tag ? subMoney(tag.remaining, pending ? subMoney(tag.pendingTagged, s.amount) : tag.pendingTagged) : null;
  const tagOk = tagRoom === null || compareMoney(s.amount, tagRoom) <= 0;
  const forM = s.period ? formatMonth(s.period.slice(0, 7), locale) : "—";
  const checks: { ok: boolean; text: string }[] = pending && info ? [
    { ok: within, text: within ? t("checkBalanceOk") : t("checkBalanceOver", { available: formatBDTFixed(info.freeAtApproval) }) },
    ...(tag && tagRoom !== null ? [{ ok: tagOk, text: tagOk ? t("checkMonthOk", { month: forM, room: formatBDTFixed(tagRoom) })
      : t("checkMonthOver", { month: forM, room: formatBDTFixed(tagRoom) }) }] : []),
    { ok: !!s.reference && info.referenceUses === 0, text: !s.reference ? t("checkNoReference")
      : info.referenceUses === 0 ? t("checkReferenceNew") : t("checkReferenceUsed", { n: String(info.referenceUses), count: info.referenceUses }) },
    { ok: true, text: t("checkPending") },
  ] : [];
  const okN = checks.filter((c) => c.ok).length, wnN = checks.length - okN;
  const li = (c: { ok: boolean; text: string }, i: number) => (
    <li key={i} className={c.ok ? "ok" : "wn"}><Icon name={c.ok ? "check" : "warn"} aria-hidden /><span>{c.text}</span></li>
  );
  return (
    <section className="cd rv2" id="review" aria-labelledby="rv-ps" tabIndex={-1}>
      <div className="rv2-hd">
        <div className="rv2-id">
          <div className="rv-k">{t("title")}</div>
          <div className="rv2-t"><span className="rv-ps num" id="rv-ps">{ps}</span>{statusChip}</div>
          <div className="rv2-inst"><b>{instName}</b></div>
        </div>
        <div className="rv2-amt">
          <div className="hint">{pending ? t("amountToApprove") : t("amount")}</div>
          <div className="rv-amt num">{formatBDTFixed(s.amount)}</div>
        </div>
        <Link href={backHref} className="bt g sm ic rv2-x" aria-label={t("close")} scroll={false}><Icon name="x" /></Link>
      </div>

      <div className="rv2-row">
        {item(t("forMonth"), forM)}
        {item(t("paidOn"), s.paidOn ? formatDate(s.paidOn, locale) : "—")}
        {item(t("method"), methodLabel)}
        {item(t("reference"), s.reference ? <span className="num">{s.reference}</span> : <span className="hint">—</span>)}
        {item(t("submittedBy"), <>{info?.submitter ?? "—"}<span className="hint"> · {formatDate(s.submittedAt, locale)}</span></>)}
        {!pending && s.reviewedAt && item(s.status === "rejected" ? t("rejectedOn") : t("approvedOn"), formatDate(s.reviewedAt, locale))}
      </div>
      {(s.note || (!pending && s.reviewNote)) && (
        <div className="rv2-notes">
          {s.note && item(t("note"), s.note)}
          {!pending && s.reviewNote && item(t("reviewNote"), s.reviewNote)}
        </div>
      )}

      {money && (
        <div className="rv2-mini" role="group" aria-label={tmn("aria", { name: instName })}>
          <div><span className="rv2-l">{tmn("available")}</span><b className="num">{formatBDTFixed(money.available)}</b></div>
          <div><span className="rv2-l">{tmn("pending")}</span><b className="num">{formatBDTFixed(money.pending)}</b></div>
          <div><span className="rv2-l">{tmn("cap")}</span><b className="num">{formatBDTFixed(money.cap)}</b></div>
          <p className="hint rv2-mnote">{tmn("note")}</p>
        </div>
      )}

      {s.status === "reversed" && info && (
        <div className="rv2-row rv2-rev" role="note">
          {item(tr("reversedOn"), info.reversedAt ? formatDate(info.reversedAt, locale) : "—")}
          {item(tr("reversedBy"), info.reversedBy ?? "—")}
          {item(tr("reason"), info.reversalReason ?? "—")}
          <p className="hint rv2-full">{tr("reversedNote")}</p>
        </div>
      )}

      {pending && info && (
        <>
          <details className="rv2-ck">
            <summary>
              <Icon name={wnN > 0 ? "warn" : "check"} aria-hidden />
              <span>{t("checks")}: {wnN > 0 ? t("checksSummary", { ok: String(okN), wn: String(wnN), w: wnN }) : t("checksAllOk", { ok: String(okN) })}</span>
              <Icon name="chevdown" />
            </summary>
            <ul className="rv-checks">{checks.map(li)}</ul>
          </details>
          {wnN > 0 && <ul className="rv-checks rv2-warn">{checks.map((c, i) => (c.ok ? null : li(c, i)))}</ul>}
          <p className="rv2-if">
            <b>{t("ifApproved")}:</b>{" "}
            {t("ifLineInst", { name: instName, from: formatBDTFixed(info.available), to: formatBDTFixed(subMoney(info.available, s.amount)) })}
            {" · "}
            {t("ifLineYou", { from: formatBDTFixed(info.receivedTotal), to: formatBDTFixed(sumMoney([info.receivedTotal, s.amount])) })}
          </p>
          <div className="rv2-foot">
            <p className="hint">{t("final")}</p>
            <ReviewButtons id={s.id} psNo={ps} amountText={formatBDTFixed(s.amount)} instName={instName} />
          </div>
        </>
      )}

      {s.status === "approved" && info && (
        <div className="rv2-foot">
          <div>
            {ageDays !== null && ageDays > 30 && (
              <div className="msg wn" role="note"><Icon name="warn" /><div className="grow">{tr("oldWarning", { days: String(ageDays) })}</div></div>
            )}
            <p className="hint">{tr("hint")}</p>
          </div>
          <ReverseButton id={s.id} psNo={ps} amountText={formatBDTFixed(s.amount)} instName={instName}
            availableNow={formatBDTFixed(info.available)} availableAfter={formatBDTFixed(sumMoney([info.available, s.amount]))}
            oldDays={ageDays} requestId={requestId} />
        </div>
      )}
    </section>
  );
}
