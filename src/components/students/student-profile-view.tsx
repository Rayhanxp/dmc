import Link from "next/link";
import { useTranslations } from "next-intl";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Kpi } from "@/components/ui/kpi";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { className, feeName } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { formatDate, formatDateTime, formatMonth } from "@/i18n/format";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { isCurrent, isScheduled, PAYMENT_PAGE, type Assignment, type DueRow, type PaymentRow, type StudentProfile } from "@/lib/students-data";
import { ClassChangeButton, EditStudentButton, StatusButton, StudentFeeButton, type Months } from "./student-dialogs";
import { STATUS_TONE } from "./students-view";

const ym = (d: string) => d.slice(0, 7);

/** Student profile (`/students/[id]`): details, dues by month, fees, class history, payments. Every change is a dialog. */
export function StudentProfileView({ data, months, locale, page, readOnly }: { data: StudentProfile; months: Months; locale: Locale; page: number; readOnly?: boolean }) {
  const t = useTranslations("students.profile");
  const ts = useTranslations("students.status");
  const tf = useTranslations("school.fees");
  const tm = useTranslations("payments.method");
  const s = data.student;
  const clsName = s.className ? className({ name: s.className, name_bn: s.classNameBn }, locale) : null;
  const who = { id: s.id, name: s.name, code: s.code, status: s.status, classId: s.classId, className: clsName, admittedThisMonth: s.admittedThisMonth };
  const active = s.status === "active";
  const owes = compareMoney(data.totals.outstanding, 0) > 0;
  const current = data.assignments.filter((a) => isCurrent(a, data.thisMonth));
  const scheduled = data.assignments.filter((a) => isScheduled(a, data.thisMonth));
  const past = data.assignments.filter((a) => !isCurrent(a, data.thisMonth) && !isScheduled(a, data.thisMonth));
  const unpaid = data.dues.filter((d) => compareMoney(d.outstanding, 0) > 0);
  const paid = data.dues.filter((d) => compareMoney(d.outstanding, 0) <= 0);
  const freq = (a: Assignment) => (a.frequency === "monthly" ? tf("monthly") : tf("oneTime"));
  const span = (a: Assignment) => a.frequency === "one_time" ? formatMonth(ym(a.start), locale)
    : a.end ? t("fromTo", { from: formatMonth(ym(a.start), locale), to: formatMonth(ym(a.end), locale) }) : t("fromOn", { from: formatMonth(ym(a.start), locale) });
  const ended = (a: Assignment) => (a.endedReason ? t(`ended.${a.endedReason}`) : !a.active ? t("ended.off") : null);
  const sub = [s.code, clsName, s.section ? t("section", { s: s.section }) : null, s.roll ? t("roll", { r: s.roll }) : null].filter(Boolean).join(" · ");

  const dueTable = (rows: DueRow[], caption: string) => (
    <DataTable caption={caption} rows={rows} rowKey={(d) => d.period + d.name}
      columns={[
        { key: "m", header: t("colMonth"), rowHeader: true, cell: (d) => <span className="nw">{formatMonth(ym(d.period), locale)}</span> },
        { key: "f", header: t("colFee"), cell: (d) => feeName(d, locale) },
        { key: "d", header: t("colDue"), align: "right", cell: (d) => <span className="num nw">{formatBDTFixed(d.due)}</span> },
        { key: "p", header: t("colPaid"), align: "right", cell: (d) => <span className="num nw">{formatBDTFixed(d.paid)}</span> },
        { key: "o", header: t("colOutstanding"), align: "right", cell: (d) => <span className={`num nw ${compareMoney(d.outstanding, 0) > 0 ? "due" : "hint"}`}>{formatBDTFixed(d.outstanding)}</span> },
      ]}
      mobile={(d) => <ListRow title={`${formatMonth(ym(d.period), locale)} · ${feeName(d, locale)}`} meta={t("dueMeta", { due: formatBDTFixed(d.due), paid: formatBDTFixed(d.paid) })}
        end={<span className={compareMoney(d.outstanding, 0) > 0 ? "due" : "hint"}>{formatBDTFixed(d.outstanding)}</span>} />} />
  );

  const feeRow = (a: Assignment, editable: boolean) => (
    <li key={a.id} className="fee-li">
      <div className="m"><b>{feeName(a, locale)}</b><span className="hint">{freq(a)} · {span(a)}{ended(a) ? ` · ${ended(a)}` : ""}</span></div>
      <span className="num nw">{formatBDTFixed(a.amount)}</span>
      {editable && !readOnly && <StudentFeeButton student={who} feeTypes={data.feeTypes} months={months} row={a} />}
    </li>
  );

  return (
    <>
      <p className="crumb"><Link href="/students" className="lnk">{t("back")}</Link></p>
      <PageHeader keepTitle title={<span className="st-title">{s.name} <Chip tone={STATUS_TONE[s.status]}>{ts(s.status)}</Chip></span>} sub={sub}
        actions={readOnly ? undefined : <div className="hd-actions">
          {active && owes && <ButtonLink variant="primary" icon="collect" href={`/collect?student=${s.id}`}>{t("collect")}</ButtonLink>}
          <EditStudentButton student={{ ...who, section: s.section ?? "", roll: s.roll ? String(s.roll) : "", guardianName: s.guardianName ?? "",
            guardianPhone: s.guardianPhone ?? "", address: s.address ?? "", admittedOn: s.admittedOn }} />
          {active && <ClassChangeButton student={who} classes={data.classes} feeTypes={data.feeTypes} months={months} />}
          {active ? <>
            <StatusButton student={who} to="inactive" outstanding={data.totals.outstanding} months={months} />
            <StatusButton student={who} to="graduated" outstanding={data.totals.outstanding} months={months} />
          </> : <StatusButton student={who} to="active" outstanding={data.totals.outstanding} months={months} />}
        </div>} />

      {!active && (
        <Notice tone="wn">{t(s.status === "graduated" ? "graduatedNotice" : "inactiveNotice", { date: s.statusChangedAt ? formatDate(s.statusChangedAt, locale) : "—" })}
          {s.statusReason && <> {t("reasonIs", { reason: s.statusReason })}</>}</Notice>
      )}

      <div className="row kpis k3">
        <Kpi label={t("kCharged")} value={data.totals.due} icon="receipt" />
        <Kpi label={t("kPaid")} value={data.totals.paid} icon="ok" tone="ok" />
        <Kpi label={t("kOutstanding")} value={data.totals.outstanding} icon="alert" tone={owes ? "er" : undefined} />
      </div>

      <div className="stu-grid">
        <div className="stack16">
          <section className="cd clip" aria-labelledby="st-dues">
            <div className="hd"><div><h2 className="ch1" id="st-dues">{t("dues")}</h2><p className="sub">{t("duesSub")}</p></div></div>
            {data.dues.length === 0 ? <p className="hint sec-note">{t("noDues")}</p> : <>
              {unpaid.length > 0 ? dueTable(unpaid, t("dues")) : <p className="hint sec-note">{t("allPaid")}</p>}
              {paid.length > 0 && (
                <details className="sec-more"><summary>{t("paidMonths", { n: paid.length })}</summary>{dueTable(paid, t("paidMonths", { n: paid.length }))}</details>
              )}
            </>}
          </section>

          <section className="cd clip" aria-labelledby="st-pay">
            <div className="hd"><div><h2 className="ch1" id="st-pay">{t("payments")}</h2></div></div>
            <DataTable caption={t("payments")} rows={data.payments} rowKey={(r) => r.id}
              state={data.payments.length === 0 ? { kind: "empty", icon: "receipt", title: t("noPayments") } : undefined}
              columns={[
                { key: "r", header: t("colReceipt"), rowHeader: true, cell: (r: PaymentRow) => <Link href={`/collect/${r.id}`} className="lnk num">{r.receipt}</Link> },
                { key: "d", header: t("colDate"), cell: (r) => <span className="nw">{formatDateTime(r.paidAt, locale)}</span> },
                { key: "m", header: t("colMethod"), cell: (r) => (tm.has(r.method as "cash") ? tm(r.method as "cash") : r.method) },
                { key: "a", header: t("colAmount"), align: "right", cell: (r) => <span className={`num nw ${r.status === "voided" ? "strike" : ""}`}>{formatBDTFixed(r.amount)}</span> },
                { key: "s", header: t("colStatus"), cell: (r) => r.status === "voided" ? <Chip tone="er">{t("voided")}</Chip> : <Chip tone="ok">{t("confirmed")}</Chip> },
              ]}
              mobile={(r) => <Link href={`/collect/${r.id}`} className="li-link"><ListRow title={r.receipt} meta={formatDateTime(r.paidAt, locale)}
                end={<><span className={r.status === "voided" ? "strike" : ""}>{formatBDTFixed(r.amount)}</span>{r.status === "voided" && <div><Chip tone="er">{t("voided")}</Chip></div>}</>} /></Link>} />
            <Pagination page={page} pageCount={Math.max(1, Math.ceil(data.paymentCount / PAYMENT_PAGE))} total={data.paymentCount} basePath={`/students/${s.id}`} />
          </section>
        </div>

        <div className="stack16">
          <section className="cd pad" aria-labelledby="st-fees">
            <div className="row-between"><h2 className="ch1" id="st-fees">{t("fees")}</h2>
              {!readOnly && <StudentFeeButton student={who} feeTypes={data.feeTypes} months={months} />}</div>
            {current.length === 0 && scheduled.length === 0 ? <p className="hint">{active ? t("noFees") : t("feesStopped")}</p> : (
              <ul className="plain fee-list">{current.map((a) => feeRow(a, active && (a.frequency === "monthly" || a.start >= data.thisMonth)))}</ul>
            )}
            {scheduled.length > 0 && <>
              <div className="lb mt12">{t("scheduled")}</div>
              <ul className="plain fee-list">{scheduled.map((a) => feeRow(a, active))}</ul>
            </>}
            {past.length > 0 && (
              <details className="sec-more"><summary>{t("pastFees", { n: past.length })}</summary><ul className="plain fee-list">{past.map((a) => feeRow(a, false))}</ul></details>
            )}
            <p className="hint mt12">{t("feesNote")}</p>
          </section>

          <section className="cd pad" aria-labelledby="st-info">
            <h2 className="ch1" id="st-info">{t("details")}</h2>
            <dl className="dl">
              <dt>{t("guardian")}</dt><dd>{s.guardianName ?? "—"}{s.guardianPhone && <div className="num"><a href={`tel:${s.guardianPhone}`} className="lnk">{s.guardianPhone}</a></div>}</dd>
              <dt>{t("address")}</dt><dd>{s.address ?? "—"}</dd>
              <dt>{t("admitted")}</dt><dd>{formatDate(s.admittedOn, locale)}</dd>
            </dl>
          </section>

          <section className="cd pad" aria-labelledby="st-hist">
            <h2 className="ch1" id="st-hist">{t("history")}</h2>
            {data.history.length === 0 ? <p className="hint">{t("noHistory")}</p> : (
              <ol className="plain hist">
                {data.history.map((h, i) => {
                  const to = h.to ? className({ name: h.to, name_bn: h.toBn }, locale) : t("noClass");
                  const from = h.from ? className({ name: h.from, name_bn: h.fromBn }, locale) : t("noClass");
                  return (
                    <li key={i}>
                      <b>{h.kind === "admission" ? t("hAdmission", { to }) : h.kind === "promotion" ? t("hPromotion", { from, to }) : t("hChange", { from, to })}</b>
                      <span className="hint">{t("hFrom", { month: formatMonth(ym(h.month), locale) })} · {formatDate(h.at, locale)}{h.reason ? ` · ${h.reason}` : ""}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
