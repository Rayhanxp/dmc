import Link from "next/link";
import { useTranslations } from "next-intl";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { btnClass } from "@/components/ui/button";
import { feeName } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { formatDateTime, formatMonth, institutionName } from "@/i18n/format";
import { formatBDTFixed } from "@/lib/money";
import type { ReceiptRow } from "@/lib/receipts";
import { VoidButton } from "./void-dialog";
import { STATUS_TONE } from "@/components/students/students-view";

/**
 * One payment (`/collect/[id]`): the receipt on screen, Download PDF / Print (the A4 voucher, Student + Office copy),
 * collect again, and Void with a reason. Every figure comes from receipt_data (023).
 */
export function ReceiptView({ r, justSaved, locale }: { r: ReceiptRow; justSaved: boolean; locale: Locale }) {
  const t = useTranslations("collect.receipt");
  const tc = useTranslations("collect");
  const tm = useTranslations("collect.method");
  const ts = useTranslations("students.status");
  const voided = r.status === "voided";
  const s = r.student;
  const pdf = `/api/receipts/${r.id}/pdf`;
  const method = (m: string) => (["cash", "bkash", "nagad", "bank", "other"].includes(m) ? tm(m as "cash") : m);
  const period = (l: ReceiptRow["lines"][number]) => (l.frequency === "opening_balance" ? tc("previousBalance") : formatMonth(l.period.slice(0, 7), locale));
  return (
    <>
      <p className="crumb"><Link href={`/students/${s.id}`} className="lnk">{t("back", { name: s.name })}</Link></p>
      <PageHeader title={<span className="num">{r.receipt_no}</span>} sub={t("sub", { date: formatDateTime(r.paid_at, locale) })} actions={<>
        <a className={btnClass({})} href={`${pdf}?download=1`} download><Icon name="download" /><span>{t("download")}</span></a>
        <a className={btnClass({})} href={pdf} target="_blank" rel="noopener" aria-label={t("printAria")}><Icon name="print" /><span>{t("print")}</span></a>
        {!voided && <VoidButton payment={{ id: r.id, receiptNo: r.receipt_no, amount: r.amount }} />}
      </>} />

      {justSaved && !voided && <Notice tone="ok">{t("saved", { amount: formatBDTFixed(r.amount), receipt: r.receipt_no })}</Notice>}
      {voided && (
        <Notice tone="er">{t("voidedNotice", { date: r.voided_at ? formatDateTime(r.voided_at, locale) : "—", by: r.voided_by ?? "—" })}
          {" "}{t("reasonIs", { reason: r.void_reason ?? "—" })}</Notice>
      )}
      {s.status !== "active" && <Notice tone="wn">{t("statusNotice", { status: ts(s.status) })}
        {s.status_now !== s.status && <> {t("statusNow", { status: ts(s.status_now) })}</>}</Notice>}

      <div className="co-grid">
        <section className={`cd co-rcpt co-big ${voided ? "is-void" : ""}`} aria-label={t("title")}>
          {voided && <div className="co-void" aria-hidden>{t("voidMark")}</div>}
          <div className="co-rh">
            <div><b>{institutionName(r.institution, locale)}</b>{r.institution.address && <div className="hint">{r.institution.address}</div>}
              {r.institution.phone && <div className="hint num">{r.institution.phone}</div>}</div>
            <div className="ta-r"><div className="lb">{tc("feeReceipt")}</div><b className="num">{r.receipt_no}</b>
              <div className="hint num">{formatDateTime(r.paid_at, locale)}</div></div>
          </div>
          <div className="co-rh">
            <div><div className="hint">{tc("receivedFrom")}</div><b>{s.name}</b>
              {s.status !== "active" && <> <Chip tone={STATUS_TONE[s.status]}>{ts(s.status)}</Chip></>}
              <div className="hint num">{[s.code, s.class_name, s.section ? tc("section", { s: s.section }) : null, s.roll ? tc("roll", { r: s.roll }) : null].filter(Boolean).join(" · ")}</div></div>
            <div className="ta-r"><div className="hint">{tc("methodLabel")}</div><b>{method(r.method)}</b>{r.reference && <div className="hint num">{r.reference}</div>}</div>
          </div>
          <table className="t co-rtbl">
            <caption className="sr-only">{t("linesCaption")}</caption>
            <thead><tr><th scope="col">{t("colFee")}</th><th scope="col">{t("colPeriod")}</th><th scope="col" className="ta-r">{t("colAmount")}</th></tr></thead>
            <tbody>
              {r.lines.map((l, i) => (
                <tr key={i}><td>{feeName({ name: l.name, nameBn: l.name_bn }, locale)}{!l.settled && <span className="hint"> ({tc("part")})</span>}</td>
                  <td className="nw">{period(l)}</td><td className="ta-r num nw">{formatBDTFixed(l.amount)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2}>{tc("totalPaid")}</td><td className="ta-r num nw">{formatBDTFixed(r.amount)}</td></tr></tfoot>
          </table>
          {r.dues_before !== null && r.dues_after !== null ? <>
            <div className="kv2"><span className="hint">{tc("previousDues")}</span><span className="num nw">{formatBDTFixed(r.dues_before)}</span></div>
            <div className="kv2"><span className="hint">{t("thisPayment")}</span><span className="num nw">{formatBDTFixed(r.amount)}</span></div>
            <div className="kv2"><span className="hint">{tc("currentDues")}</span><b className="num nw due">{formatBDTFixed(r.dues_after)}</b></div>
          </> : <p className="hint">{t("noSnapshot")}</p>}
          {r.note && <div className="kv2"><span className="hint">{tc("note")}</span><span>{r.note}</span></div>}
          {r.received_by && <div className="kv2"><span className="hint">{t("receivedBy")}</span><span>{r.received_by}</span></div>}
          <div className="kv2"><span className="hint">{t("status")}</span>{voided ? <Chip tone="er">{t("statusVoided")}</Chip> : <Chip tone="ok">{t("statusConfirmed")}</Chip>}</div>
        </section>
        <aside className="co-side">
          <div className="cd co-next">
            <b>{t("nextTitle")}</b>
            <p className="hint">{t("nextHint")}</p>
            <div className="co-next-a">
              <Link className={btnClass({ variant: "primary", block: true })} href={`/collect?student=${s.id}`}><Icon name="collect" />{t("again", { name: s.name })}</Link>
              <Link className={btnClass({ block: true })} href="/collect"><Icon name="search" />{t("another")}</Link>
              <Link className={btnClass({ block: true })} href={`/students/${s.id}`}><Icon name="student" />{t("profile")}</Link>
            </div>
          </div>
          <p className="hint">{t("voidRule")}</p>
        </aside>
      </div>
    </>
  );
}
