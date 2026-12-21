import Link from "next/link";
import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui/feedback";
import { PhotoDialog } from "@/components/media/photo-dialog";
import { removeStudentPhoto, uploadStudentPhoto } from "@/actions/media";
import { ButtonLink, btnClass } from "@/components/ui/button";
import { Chip, type Tone } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { className, feeName } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { formatDate, formatDayMonth, formatMonth, formatMonthName } from "@/i18n/format";
import { compareMoney, formatBDTFixed, percentOf } from "@/lib/money";
import { formatStudentNo } from "@/lib/student-no";
import {
  isCurrent, isScheduled, PAYMENT_PAGE, type Assignment, type DueRow, type PaymentFor, type PaymentRow, type StudentProfile,
} from "@/lib/students-data";
import { ClassChangeButton, EditStudentButton, ProfileMoreMenu, StudentFeeButton, type Months } from "./student-dialogs";
import { WaiveButton } from "./dues-dialogs";
import { STATUS_TONE } from "./students-view";

const ym = (d: string) => d.slice(0, 7);
const LEGEND = ["paid", "part", "due", "waived", "na"] as const;
const TAKE_HEAD = "sp-take", TAKE_BLOCK = "blk", LNK = "lnk";
const MONTHS12 = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];

/** A month cell of the tuition grid. `na` = not applicable (before admission / no plan); `up` = upcoming (planned). */
type CellState = "paid" | "part" | "due" | "waived" | "na" | "up";
const CELL_CLASS: Record<CellState, string> = { paid: "ok", part: "wn", due: "er", waived: "wv", na: "na", up: "up" };
const CELL_TONE: Record<CellState, Tone> = { paid: "ok", part: "wn", due: "er", waived: "pr", na: "nt", up: "nt" };

function rowState(d: DueRow): CellState {
  if (compareMoney(d.outstanding, 0) > 0) return compareMoney(d.paid, 0) > 0 ? "part" : "due";
  return compareMoney(d.waived, 0) > 0 && compareMoney(d.paid, 0) === 0 ? "waived" : "paid";
}

/**
 * Student profile (`/students/[id]`, mockup design/5-2c): header with photo slot, due banner, 4 summary cards,
 * one-time fees, a 12-month grid per monthly fee (year in the URL), what is due (with waive), payment history,
 * details, fee plan and class history. Every number comes from SQL (student_profile / student_payments).
 */
/** The Super Admin's read-only copy (institution page → a student): `base` = /institutions/[id]. */
export type ReadOnlyProfile = { base: string; instName: string };

const initialsOf = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || "?";

export function StudentProfileView({ data, months, locale, page, year, ro, photo }: {
  data: StudentProfile; months: Months; locale: Locale; page: number; year?: number;
  /** Signed URL of the 512 px photo (15 min), or null: initials. */
  photo?: string | null;
  /** Read-only (Super Admin): every write action is left out, receipts open as PDF, links stay inside the institution page. */
  ro?: ReadOnlyProfile;
}) {
  const t = useTranslations("students.profile");
  const ts = useTranslations("students.status");
  const tf = useTranslations("school.fees");
  const tm = useTranslations("payments.method");
  const tpx = useTranslations("media");
  const s = data.student;
  const clsName = s.className ? className({ name: s.className, name_bn: s.classNameBn }, locale) : null;
  const who = { id: s.id, name: s.name, studentNo: s.studentNo, status: s.status, classId: s.classId, className: clsName,
    admittedThisMonth: s.admittedThisMonth, admittedOn: s.admittedOn, admissionMonth: s.admissionMonth };
  const active = s.status === "active";
  const owes = compareMoney(data.totals.outstanding, 0) > 0;
  const thisYm = ym(data.thisMonth);
  const month = (d: string) => formatMonth(ym(d), locale);
  const range = (a: string, b: string) => (ym(a) === ym(b) ? month(a) : t("fromTo", { from: month(a), to: month(b) }));
  const tel = (p: string | null) => (p ? <a href={`tel:${p}`} className="lnk">{p}</a> : "—");
  const day = (d: string) => formatDate(`${d}T12:00:00+06:00`, locale);
  const method = (m: string) => (tm.has(m as "cash") ? tm(m as "cash") : m);

  // ── fees and grid ──
  const plan = data.assignments.filter((a) => a.frequency !== "opening_balance");
  const current = plan.filter((a) => isCurrent(a, data.thisMonth));
  const scheduled = plan.filter((a) => isScheduled(a, data.thisMonth));
  const past = plan.filter((a) => !isCurrent(a, data.thisMonth) && !isScheduled(a, data.thisMonth));
  const byKey = new Map(data.dues.map((d) => [`${d.feeTypeId}|${ym(d.period)}`, d]));
  const monthlyIds = [...new Set([...data.dues.filter((d) => d.frequency === "monthly").map((d) => d.feeTypeId),
    ...plan.filter((a) => a.frequency === "monthly" && a.active).map((a) => a.feeTypeId)])];
  const firstYear = Number((data.totals.first && data.totals.first < s.admissionMonth ? data.totals.first : s.admissionMonth).slice(0, 4));
  const thisYear = Number(thisYm.slice(0, 4));
  const fromYear = Math.min(firstYear, thisYear);
  const shownYear = year && year >= fromYear && year <= thisYear ? year : thisYear;
  const years = Array.from({ length: thisYear - fromYear + 1 }, (_, i) => fromYear + i);
  const planFor = (fee: string, m: string) => plan.find((a) => a.feeTypeId === fee && a.active && ym(a.start) <= m && (!a.end || ym(a.end) >= m));
  const grids = monthlyIds.map((fee) => {
    const any = data.dues.find((d) => d.feeTypeId === fee) ?? plan.find((a) => a.feeTypeId === fee)!;
    const now = current.find((a) => a.feeTypeId === fee) ?? scheduled.find((a) => a.feeTypeId === fee);
    const cells = MONTHS12.map((mm) => {
      const m = `${shownYear}-${mm}`;
      const d = byKey.get(`${fee}|${m}`);
      if (d) return { m, d, state: rowState(d), amount: d.due as string | null };
      const p = planFor(fee, m);
      if (p && m > thisYm) return { m, d: null, state: "up" as CellState, amount: p.amount as string | null };
      return { m, d: null, state: "na" as CellState, amount: null as string | null };
    });
    return { fee, name: feeName(any, locale), amount: now?.amount ?? null, cells };
  });
  type Cell = (typeof grids)[number]["cells"][number];
  const cellSub = (c: Cell) => {
    if (c.state === "paid") return c.d?.paidAt ? t("paidOn", { date: formatDayMonth(c.d.paidAt, locale) }) : t("paidFull");
    if (c.state === "part") return t("partOf", { paid: formatBDTFixed(c.d!.paid), due: formatBDTFixed(c.d!.due) });
    if (c.state === "due") return c.m === thisYm ? t("thisMonth") : t("overdue");
    if (c.state === "waived") return t("waivedAmount", { amount: formatBDTFixed(c.d!.waived) });
    if (c.state === "up") return t("upcoming");
    return c.m < ym(s.admissionMonth) ? t("beforeAdmission") : t("notApplicable");
  };

  // One-time fees (and a previous balance): every one charged, plus the ones planned for a later month.
  const oneTime = data.dues.filter((d) => d.frequency !== "monthly").sort((a, b) => a.period.localeCompare(b.period));
  const plannedOneTime = plan.filter((a) => a.frequency === "one_time" && a.active && ym(a.start) > thisYm);
  type OneRow = { d: DueRow | null; a: Assignment | null };
  const oneRows: OneRow[] = [...oneTime.map((d) => ({ d, a: null })), ...plannedOneTime.map((a) => ({ d: null, a }))];
  const oneName = (r: OneRow) => feeName((r.d ?? r.a)!, locale);
  const oneMonth = (r: OneRow) => month(r.d?.period ?? r.a!.start);
  const oneAmount = (r: OneRow) => formatBDTFixed(r.d?.due ?? r.a!.amount);

  // ── due banner ──
  const lead = data.dueSummary.find((g) => g.frequency === "monthly");
  const others = data.dueSummary.filter((g) => g !== lead);
  const label = (g: { name: string; nameBn: string | null }) => feeName(g, locale);

  const forText = (items: PaymentFor[]) => {
    const parts = items.map((i) => (i.frequency === "monthly" ? `${range(i.first, i.last)} · ${label(i)}` : label(i)));
    return parts.length > 2 ? `${parts.slice(0, 2).join(", ")} ${t("andMore", { n: parts.length - 2 })}` : parts.join(", ");
  };
  const feeRow = (a: Assignment, editable: boolean) => (
    <div key={a.id} className="kv2">
      <span>{feeName(a, locale)}<small className="hint">{a.frequency === "monthly" ? tf("monthly") : tf("oneTime")} · {a.frequency === "one_time" ? month(a.start)
        : a.end ? range(a.start, a.end) : t("fromOn", { from: month(a.start) })}{a.endedReason ? ` · ${t(`ended.${a.endedReason}`)}` : !a.active ? ` · ${t("ended.off")}` : ""}</small></span>
      <span className="kv-end"><b className="num nw">{a.frequency === "monthly" ? t("perMonth", { amount: formatBDTFixed(a.amount) }) : formatBDTFixed(a.amount)}</b>
        {editable && <StudentFeeButton student={who} feeTypes={data.feeTypes} months={months} row={a} />}</span>
    </div>
  );
  const take = (amount: string | null, cls = "") => (
    <ButtonLink variant="primary" icon="collect" href={`/collect?student=${s.id}`} className={cls}>{amount ? t("takePayment", { amount: formatBDTFixed(amount) }) : t("take")}</ButtonLink>
  );
  const self = ro ? `${ro.base}/students/${s.id}` : `/students/${s.id}`;
  const yearHref = (y: number) => `${self}?year=${y}`;
  // The receipt page (/collect/[id]) has the void button: the Super Admin opens the PDF instead (read only).
  const receiptLink = (id: string, receipt: string, cls: string) => ro
    ? <a href={`/api/receipts/${id}/pdf`} target="_blank" rel="noopener" className={cls} aria-label={t("openReceiptAria", { receipt })}>{receipt}</a>
    : <Link href={`/collect/${id}`} className={cls}>{receipt}</Link>;
  const pct = percentOf(data.totals.paid, data.totals.due);

  return (
    <>
      <p className="crumb">{ro ? <Link href={`${ro.base}?tab=students`} className="lnk">{t("backTo", { name: ro.instName })}</Link>
        : <Link href="/students" className="lnk">{t("back")}</Link>}</p>

      <section className="cd sp-head" aria-label={s.name}>
        {ro
          // Super Admin: view only. No change / remove / download control (a browser can still save any picture it shows).
          ? <div className="sp-photo">{photo ? <img src={photo} alt={tpx("alt.student", { name: s.name })} width={92} height={92} decoding="async" />
              : <span aria-hidden>{initialsOf(s.name)}</span>}</div>
          : <PhotoDialog kind="student" name={s.name} src={photo} id={s.id} look="photo"
              upload={uploadStudentPhoto} remove={removeStudentPhoto.bind(null, s.id)} />}
        <div className="sp-id">
          <div className="sp-name"><h1>{s.name}</h1><Chip tone={STATUS_TONE[s.status]}>{ts(s.status)}</Chip></div>
          <div className="hint sp-code num">{t("idLine", { id: formatStudentNo(s.studentNo) })}{s.code ? ` · ${t("oldNoLine", { n: s.code })}` : ""}</div>
          <div className="sp-meta">
            {clsName && <span>{clsName}</span>}
            {s.fatherName && <span>{t("fatherLine", { name: s.fatherName })}</span>}
            {s.motherName && <span>{t("motherLine", { name: s.motherName })}</span>}
            {s.studentPhone && <span className="num">{t("phoneLine", { phone: s.studentPhone })}</span>}
            {(s.guardianName || s.guardianPhone) && <span className="num">{s.guardianName
              ? t("guardianLine", { name: s.guardianName, phone: s.guardianPhone ?? "" }) : t("guardianPhoneLine", { phone: s.guardianPhone ?? "" })}</span>}
            <span>{t("admittedOn", { date: day(s.admittedOn) })}</span>
          </div>
        </div>
        {ro ? <div className="hd-actions sp-actions"><Chip tone="wn"><Icon name="lock" aria-hidden /> {t("viewOnly")}</Chip></div> : <div className="hd-actions sp-actions">
          {owes && take(data.totals.outstanding, TAKE_HEAD)}
          <EditStudentButton student={{ ...who, code: s.code ?? "", fatherName: s.fatherName ?? "", motherName: s.motherName ?? "", studentPhone: s.studentPhone ?? "",
            guardianPhone: s.guardianPhone ?? "", address: s.address ?? "", admittedOn: s.admittedOn }} />
          {active && <ClassChangeButton student={who} classes={data.classes} feeTypes={data.feeTypes} months={months} />}
          <ProfileMoreMenu student={who} feeTypes={data.feeTypes} months={months} outstanding={data.totals.outstanding} />
        </div>}
      </section>

      {ro && <Notice tone="wn">{t("viewOnlyNote")}</Notice>}

      {!active && (
        <Notice tone="wn">{t(s.status === "graduated" ? "graduatedNotice" : "inactiveNotice", { date: s.statusChangedAt ? formatDate(s.statusChangedAt, locale) : "—" })}
          {s.statusReason && <> {t("reasonIs", { reason: s.statusReason })}</>}{owes && <> {t("inactiveOwes")}</>}</Notice>
      )}

      {owes && (
        <section className="cd sp-banner" role="status">
          <Icon name="alert" />
          <div className="sp-bt">
            <b>{lead ? t("bannerMonths", { count: lead.count, fee: label(lead), range: range(lead.first, lead.last), amount: formatBDTFixed(lead.total) })
              : t("bannerTotal", { amount: formatBDTFixed(data.totals.outstanding) })}</b>
            <div>{others.length > 0 && <>{t("plus", { list: others.map((g) => `${label(g)} ${formatBDTFixed(g.total)}`).join(", ") })} · </>}
              {t("bannerTotalShort", { amount: formatBDTFixed(data.totals.outstanding) })} {t("oldestFirst")}</div>
          </div>
          {!ro && take(data.totals.outstanding)}
        </section>
      )}

      <div className="row kpis sp-kpis">
        <Kpi label={t("kCharged")} value={data.totals.due} sub={data.totals.first ? t("since", { month: month(data.totals.first) }) : t("noDues")} />
        <Kpi label={t("kPaid")} value={data.totals.paid} tone="ok" sub={<>{pct !== null && t("pctOf", { pct: Math.round(Number(pct)) })}
          {compareMoney(data.totals.waived, 0) > 0 && <> · {t("waivedTotal", { amount: formatBDTFixed(data.totals.waived) })}</>}</>} />
        <Kpi label={t("kDue")} value={data.totals.outstanding} tone={owes ? "er" : undefined}
          sub={owes ? t("dueSub", { count: data.totals.items, month: data.totals.oldest ? month(data.totals.oldest) : "—" }) : t("allPaid")} />
        {data.lastPayment ? <Kpi label={t("kLast")} value={data.lastPayment.amount} sub={<span className="num sp-last"><span className="nw">{formatDate(data.lastPayment.paidAt, locale)}</span>{receiptLink(data.lastPayment.id, data.lastPayment.receipt, LNK)}</span>} />
          : <Kpi label={t("kLast")} value="—" money={false} sub={t("noPayments")} />}
      </div>

      <div className="sp-grid">
        <div className="stack16 sp-main">
          <section className="cd clip" aria-labelledby="sp-one">
            <div className="hd"><h2 className="ch1" id="sp-one">{t("oneTime")}</h2><span className="hint">{t("oneTimeSub")}</span></div>
            <DataTable caption={t("oneTime")} rows={oneRows} rowKey={(r) => r.d?.id ?? r.a!.id}
              state={oneRows.length === 0 ? { kind: "empty", icon: "receipt", title: t("noOneTime") } : undefined}
              columns={[
                { key: "f", header: t("colFee"), rowHeader: true, cell: (r) => (
                  <div>{oneName(r)}<small className="hint num">{!r.d ? t("notChargedYet")
                    : r.d.receipt && r.d.paidAt ? t("paidReceipt", { date: formatDate(r.d.paidAt, locale), receipt: r.d.receipt })
                    : rowState(r.d) === "waived" ? t("waivedNote") : t("notPaidYet")}</small></div>) },
                { key: "m", header: t("colCharged"), cell: (r) => <span className="nw">{oneMonth(r)}</span> },
                { key: "a", header: t("colAmount"), align: "right", cell: (r) => <span className="num nw">{oneAmount(r)}</span> },
                { key: "s", header: t("colStatus"), cell: (r) => r.d ? <Chip tone={CELL_TONE[rowState(r.d)]}>{t(`st.${rowState(r.d)}`)}</Chip> : <Chip tone="nt">{t("st.planned")}</Chip> },
              ]}
              mobile={(r) => <ListRow title={oneName(r)} meta={oneMonth(r)}
                end={r.d ? <Chip tone={CELL_TONE[rowState(r.d)]}>{rowState(r.d) === "due" || rowState(r.d) === "part"
                  ? t("dueAmount", { amount: formatBDTFixed(r.d.outstanding) }) : t(`st.${rowState(r.d)}`)}</Chip> : <Chip tone="nt">{t("st.planned")}</Chip>} />} />
          </section>

          {grids.map((g) => (
            <section key={g.fee} className="cd" aria-labelledby={`sp-g-${g.fee}`}>
              <div className="hd">
                <h2 className="ch1" id={`sp-g-${g.fee}`}>{t("gridTitle", { fee: g.name, year: String(shownYear) })}</h2>
                <span className="hint num">{g.amount ? t("gridSub", { amount: formatBDTFixed(g.amount) }) : t("gridNoPlan")}</span>
              </div>
              {years.length > 1 && (
                <nav className="sp-years" aria-label={t("yearsAria")}>
                  {years.map((y) => <Link key={y} href={yearHref(y)} className={`chip ${y === shownYear ? "pr" : "nt"} num`} aria-current={y === shownYear ? "page" : undefined}>{y}</Link>)}
                </nav>
              )}
              <ol className="plain mg">
                {g.cells.map((c) => (
                  <li key={c.m} className={`mo ${CELL_CLASS[c.state]} ${c.m === thisYm ? "cur" : ""}`} aria-current={c.m === thisYm ? "date" : undefined}>
                    <div className="mh"><b>{formatMonthName(c.m, locale)}</b><span>{t(`st.${c.state}`)}</span></div>
                    <div className="ma num">{c.amount ? formatBDTFixed(c.amount) : "—"}</div>
                    <div className="ms">{cellSub(c)}</div>
                  </li>
                ))}
              </ol>
              <div className="sp-legend hint">
                {LEGEND.map((k) => <span key={k}><i className={`lg ${CELL_CLASS[k]}`} />{t(`st.${k}`)}</span>)}
                <span><i className="lg cur" />{t("currentOutlined")}</span>
              </div>
            </section>
          ))}

          <section className="cd clip" aria-labelledby="sp-pay">
            <div className="hd"><h2 className="ch1" id="sp-pay">{t("payments")}</h2>
              <a className={btnClass({ size: "sm" })} href={`/api/students/${s.id}/statement`} target="_blank" rel="noopener" aria-label={t("statementAria")}><Icon name="print" /><span>{t("statement")}</span></a></div>
            <DataTable caption={t("payments")} rows={data.payments} rowKey={(r) => r.id}
              state={data.payments.length === 0 ? { kind: "empty", icon: "receipt", title: t("noPayments") } : undefined}
              columns={[
                // Receipt and date share one cell so the table fits the main column at 1440 without sideways scrolling (5.4 #7).
                { key: "r", header: t("colReceiptDate"), rowHeader: true, cell: (r: PaymentRow) => <div><span className="nw">{receiptLink(r.id, r.receipt, `lnk num ${r.status === "voided" ? "strike" : ""}`)}
                  {ro && <a className="ic-link" href={`/api/receipts/${r.id}/pdf?download=1`} download aria-label={t("downloadReceiptAria", { receipt: r.receipt })}><Icon name="download" /></a>}</span>
                  <small className="hint nw">{formatDate(r.paidAt, locale)}</small></div> },
                { key: "m", header: t("colMethod"), cell: (r) => <span className={r.status === "voided" ? "hint" : ""}>{method(r.method)}</span> },
                { key: "f", header: t("colFor"), cell: (r) => <span className={`for-c ${r.status === "voided" ? "hint" : ""}`}>{r.status === "voided" ? r.voidReason ?? "—" : forText(r.items) || "—"}</span> },
                { key: "a", header: t("colAmount"), align: "right", cell: (r) => <span className={`num nw ${r.status === "voided" ? "strike hint" : ""}`}>{formatBDTFixed(r.amount)}</span> },
                { key: "s", header: t("colStatus"), cell: (r) => r.status === "voided" ? <Chip tone="nt">{t("voided")}</Chip> : <Chip tone="ok">{t("confirmed")}</Chip> },
              ]}
              mobile={(r) => <a href={ro ? `/api/receipts/${r.id}/pdf` : `/collect/${r.id}`} {...(ro ? { target: "_blank", rel: "noopener" } : {})} className="li-link"><ListRow title={<span className={r.status === "voided" ? "strike hint num" : "num"}>{formatBDTFixed(r.amount)}</span>}
                meta={[formatDayMonth(r.paidAt, locale), method(r.method), r.status === "voided" ? r.voidReason : forText(r.items)].filter(Boolean).join(" · ")}
                end={r.status === "voided" ? <Chip tone="nt">{t("voided")}</Chip> : <span className="lnk">{t("receipt")}</span>} /></a>} />
            <Pagination page={page} pageCount={Math.max(1, Math.ceil(data.paymentCount / PAYMENT_PAGE))} total={data.paymentCount} basePath={self}
              params={year ? { year: String(year) } : undefined} />
          </section>
        </div>

        <div className="stack16 sp-side">
          {owes && (
            <section className="cd sp-due" aria-labelledby="sp-due">
              <div className="hd"><h2 className="ch1" id="sp-due">{t("whatIsDue")}</h2><Chip tone="er">{formatBDTFixed(data.totals.outstanding)}</Chip></div>
              <div className="mt8">
                {data.dueItems.map((d) => {
                  const name = d.frequency === "monthly" ? t("itemMonthly", { month: month(d.period), fee: feeName(d, locale) }) : feeName(d, locale);
                  return (
                    <div key={d.id} className="kv2">
                      <span>{name}{d.part && <small className="hint">{t("balance")}</small>}</span>
                      <span className="kv-end"><b className="num nw">{formatBDTFixed(d.outstanding)}</b>
                        {!ro && <WaiveButton studentId={s.id} item={{ id: d.id, label: name, outstanding: d.outstanding }} />}</span>
                    </div>
                  );
                })}
                {data.totals.items > data.dueItems.length && <div className="kv2"><span className="hint">{t("moreItems", { n: data.totals.items - data.dueItems.length })}</span></div>}
              </div>
              {!ro && <><div className="pad">{take(data.totals.outstanding, TAKE_BLOCK)}</div>
              <p className="hint sp-note">{t("waiveNote")}</p></>}
            </section>
          )}

          <section className="cd" aria-labelledby="sp-info">
            <div className="hd"><h2 className="ch1" id="sp-info">{t("details")}</h2></div>
            <div className="mt8">
              <div className="kv2"><span>{t("studentNo")}</span><span className="num">{formatStudentNo(s.studentNo)}</span></div>
              {s.code && <div className="kv2"><span>{t("oldNo")}</span><span className="num">{s.code}</span></div>}
              <div className="kv2"><span>{t("father")}</span><span>{s.fatherName ?? "—"}</span></div>
              <div className="kv2"><span>{t("mother")}</span><span>{s.motherName ?? "—"}</span></div>
              <div className="kv2"><span>{t("studentPhone")}</span><span className="num">{tel(s.studentPhone)}</span></div>
              {s.guardianName && <div className="kv2"><span>{t("guardian")}</span><span>{s.guardianName}</span></div>}
              <div className="kv2"><span>{t("phone")}</span><span className="num">{tel(s.guardianPhone)}</span></div>
              <div className="kv2"><span>{t("address")}</span><span className="ta-r">{s.address ?? "—"}</span></div>
              <div className="kv2"><span>{t("admitted")}</span><span>{day(s.admittedOn)}</span></div>
            </div>
          </section>

          <section className="cd" aria-labelledby="sp-plan">
            <div className="hd"><h2 className="ch1" id="sp-plan">{t("fees")}</h2>{active && !ro && <StudentFeeButton student={who} feeTypes={data.feeTypes} months={months} />}</div>
            <div className="mt8">
              {current.length === 0 && scheduled.length === 0 && <p className="hint sp-note">{active ? t("noFees") : t("feesStopped")}</p>}
              {current.map((a) => feeRow(a, !ro && active && (a.frequency === "monthly" || a.start >= data.thisMonth)))}
              {scheduled.length > 0 && <div className="kv2"><span className="lb">{t("scheduled")}</span></div>}
              {scheduled.map((a) => feeRow(a, !ro && active))}
              {past.length > 0 && <details className="sec-more"><summary>{t("pastFees", { n: past.length })}</summary>{past.map((a) => feeRow(a, false))}</details>}
              <div className="kv2"><span>{t("pastMonths")}</span><span className="hint">{t("neverChange")}</span></div>
            </div>
          </section>

          <section className="cd" aria-labelledby="sp-hist">
            <div className="hd"><h2 className="ch1" id="sp-hist">{t("history")}</h2></div>
            <div className="mt8">
              {data.history.length === 0 ? <p className="hint sp-note">{t("noHistory")}</p> : data.history.map((h, i) => {
                const to = h.to ? className({ name: h.to, name_bn: h.toBn }, locale) : t("noClass");
                const from = h.from ? className({ name: h.from, name_bn: h.fromBn }, locale) : t("noClass");
                return (
                  <div key={i} className="kv2">
                    <span>{h.kind === "admission" ? t("hAdmission", { to }) : h.kind === "promotion" ? t("hPromotion", { from, to }) : t("hChange", { from, to })}
                      {h.reason && <small className="hint">{h.reason}</small>}</span>
                    <span className="nw">{t("hFrom", { month: month(h.month) })}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
