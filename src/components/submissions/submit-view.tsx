import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { PageHeader } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth } from "@/i18n/format";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { Expander, XLine } from "@/components/ui/expander";
import type { FinanceSummary } from "@/lib/finance-data";
import { SUBMISSION_PAGE, SUBMISSION_STATUSES, type MySubmission, type SubmissionParams, type SubmissionStatus } from "@/lib/submissions-data";
import type { TagRoom } from "@/lib/settlement-data";
import { SubmitForm } from "./submit-form";

// Payment to the owner (design/IA-Submit.dc.html, 5.4; simplified in 6h). Every amount, the cap and the history come from SQL
// (finance_summary, remittance_submissions); the form is the only client part.

// Not text: the operators of the balance lines and the history filter keys.
const OP = { plus: "+", minus: "\u2212", eq: "=" } as const;
const FILTERS = ["all", ...SUBMISSION_STATUSES] as const;

const TONE: Record<SubmissionStatus, "wn" | "ok" | "er" | "nt"> = { pending: "wn", approved: "ok", rejected: "er", reversed: "nt" };

export function SubmitView({ s, rows, total, p, locale, today, requestId, room }: {
  s: FinanceSummary; rows: MySubmission[]; total: number; p: SubmissionParams; locale: Locale; today: string; requestId: string;
  room: TagRoom[];
}) {
  const t = useTranslations("submissions");
  const ts = useTranslations("payments.status");
  const tm = useTranslations("collect.method");
  const base = "/submissions";
  const params = p.status === "all" ? {} : { status: p.status };
  const pageCount = Math.max(1, Math.ceil(total / SUBMISSION_PAGE));
  const status = (r: MySubmission) => <Chip tone={TONE[r.status]}>{r.status === "reversed" ? t("reversed.badge") : ts(r.status)}</Chip>;
  const detail = (r: MySubmission) => (
    <div className="sb-st">
      {status(r)}
      {r.status === "pending" && <div className="hint">{t("history.waiting")}</div>}
      {r.status === "approved" && r.reviewedAt && <div className="hint">{t("history.approvedOn", { date: formatDate(r.reviewedAt, locale) })}</div>}
      {r.status === "rejected" && r.reviewNote && <div className="hint">{t("history.reason", { reason: r.reviewNote })}</div>}
      {r.status === "reversed" && <div className="hint" role="note">
        {t("reversed.line", { ps: r.psNo ?? "—", date: r.reversal ? formatDate(r.reversal.reversedAt, locale) : "—" })}
        {r.reversal && <> {t("history.reason", { reason: r.reversal.reason })}</>} {t("reversed.effect")}</div>}
    </div>
  );
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <section className="cd sb-hero" aria-label={t("hero.aria")}>
        <div className="sb-big">
          <div><div className="hint">{t("hero.canSend")}</div><div className="num sb-amt">{formatBDTFixed(s.cap)}</div></div>
          <div className={`sb-pen ${compareMoney(s.pending, 0) > 0 ? "on" : ""}`}><span className="hint">{t("hero.pendingChip")}:</span><b className="num">{formatBDTFixed(s.pending)}</b></div>
        </div>
        <Expander summary={t("hero.show")}>
          <XLine label={t("eq.collections")} value={formatBDTFixed(s.collections)} />
          <XLine label={t("eq.otherIncome")} value={formatBDTFixed(s.otherIncome)} op={OP.plus} />
          <XLine label={t("eq.expenses")} value={formatBDTFixed(s.expenses)} op={OP.minus} />
          <XLine label={t("eq.approved")} value={formatBDTFixed(s.approved)} op={OP.minus} />
          <XLine label={t("eq.available")} value={formatBDTFixed(s.available)} op={OP.eq} total />
          <XLine label={t("eq.pending")} value={formatBDTFixed(s.pending)} op={OP.minus} />
          <XLine label={t("eq.cap")} value={formatBDTFixed(s.cap)} op={OP.eq} total />
          <p className="hint">{t("eq.note", { hq: formatBDTFixed(s.hqTotal) })}</p>
        </Expander>
      </section>

      <div className="sb-grid">
        <SubmitForm cap={s.cap} today={today} requestId={requestId} room={room} locale={locale} />
        <section className="cd clip" aria-labelledby="sb-hist">
          <div className="hd sb-hd">
            <div><h2 className="ch1" id="sb-hist">{t("history.title")}</h2><p className="hint">{t("history.sub")}</p></div>
            <nav className="seg" aria-label={t("history.statusAria")}>
              {FILTERS.map((k) => (
                <Link key={k} href={k === "all" ? base : `${base}?status=${k}`} className={p.status === k ? "on" : ""}
                  aria-current={p.status === k ? "true" : undefined}>{k === "all" ? t("history.all") : k === "reversed" ? t("reversed.short") : ts(k)}</Link>
              ))}
            </nav>
          </div>
          <DataTable caption={t("history.title")} rows={rows} rowKey={(r) => r.id}
            state={rows.length ? undefined : { kind: "empty", icon: "send", title: p.status === "all" ? t("history.empty") : t("history.noneStatus") }}
            columns={[
              { key: "s", header: t("history.colSubmission"), rowHeader: true, cell: (r) => (
                <div><b className="num">{r.psNo ?? "—"}</b><div className="hint nw">{t("history.sent", { date: formatDate(r.submittedAt, locale) })}</div></div>) },
              { key: "p", header: t("history.colPeriod"), cell: (r) => (r.period ? <span className="nw">{formatMonth(r.period.slice(0, 7), locale)}</span> : <span className="hint">—</span>) },
              { key: "m", header: t("history.colMethod"), cell: (r) => (
                <div>{r.method ? tm(r.method) : "—"}{r.reference && <div className="hint num">{r.reference}</div>}</div>) },
              { key: "a", header: t("history.colAmount"), align: "right", cell: (r) => <span className={`num nw ${r.status === "rejected" || r.status === "reversed" ? "vd" : ""}`}>{formatBDTFixed(r.amount)}</span> },
              { key: "st", header: t("history.colStatus"), cell: detail },
            ]}
            mobile={(r) => <ListRow title={<>{r.psNo ?? "—"} {status(r)}</>} meta={<>{t("history.sent", { date: formatDate(r.submittedAt, locale) })}{r.method ? ` · ${tm(r.method)}` : ""}
              {r.status === "rejected" && r.reviewNote && <div className="hint">{t("history.reason", { reason: r.reviewNote })}</div>}
              {r.status === "reversed" && r.reversal && <div className="hint">{t("history.reason", { reason: r.reversal.reason })}</div>}</>}
              end={<span className="num nw">{formatBDTFixed(r.amount)}</span>} />} />
          <Pagination page={p.page} pageCount={pageCount} total={total} basePath={base} params={params} />
        </section>
      </div>
    </>
  );
}
