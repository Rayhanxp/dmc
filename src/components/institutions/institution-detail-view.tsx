import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AdminsPanel, type AdminRow } from "@/components/admins/admins-panel";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Notice } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Expander, XLine } from "@/components/ui/expander";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { CollectionExpenseChart, RemittanceChart } from "@/components/overview/month-charts";
import { StatusControl } from "@/components/institutions/status-control";
import { className } from "@/components/school/class-name";
import { StudentsView } from "@/components/students/students-view";
import {
  INST_PAYMENT_PAGE, type InstitutionView, type InstPayment, type InstPaymentStatus,
} from "@/lib/institution-data";
import type { ClassCard, ListParams, StudentList } from "@/lib/students-data";
import { financeQuery, type FinanceCategory, type FinanceList as FinanceListData, type FinanceParams, type FinanceSummary } from "@/lib/finance-data";
import { FinanceCards, FinanceList, OwnerNetCard } from "@/components/finance/finance-view";
import { AddEntryButton, CategoriesButton } from "@/components/finance/entry-dialogs";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { formatDate, formatMonthName, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { PhotoDialog } from "@/components/media/photo-dialog";
import { EditInstitution } from "./edit-institution";
import { HistorySection, StatementSection } from "@/components/settlement/settlement-view";
import { historyQuery, type SettlementPageData } from "@/lib/settlement-data";
import { removeInstitutionLogo, uploadInstitutionLogo } from "@/actions/media";

export const INST_TABS = ["summary", "classes", "students", "payments", "expenses", "settlement"] as const;
export type InstTab = (typeof INST_TABS)[number];

/** What the chosen tab shows (each tab loads only its own data: rule 12). */
export type InstTabData =
  | { tab: "summary"; admins: AdminRow[]; emailMode: "link" | "smtp" }
  | { tab: "classes"; classes: ClassCard[]; totalDue: string; studentsWithDue: number; active: number }
  | { tab: "students"; data: StudentList; p: ListParams }
  | { tab: "payments"; rows: InstPayment[]; total: number; status: InstPaymentStatus; page: number }
  | ({ tab: "settlement" } & SettlementPageData)
  | { tab: "expenses"; list: FinanceListData; summary: FinanceSummary; categories: FinanceCategory[]; p: FinanceParams; months: string[]; today: string };

export type InstitutionDetailData = { view: InstitutionView; body: InstTabData; locale: Locale; created?: boolean;
  /** signed logo URL (media PR) */ logo?: string | null; /** dev previews only: open the Edit info drawer */ editOpen?: boolean };

/**
 * Super Admin → one institution (mockup "Super Admin · institution view (read only)"): header card, 4 KPIs, and tabs
 * Summary | Classes | Students | Payments. Read only for the institution's students and money: nothing here collects,
 * waives or edits (the database refuses it too). The Super Admin's own jobs stay: activate/deactivate, admins, logo,
 * and (6d) the institution's info (name, address, identifiers; never the code).
 */
export function InstitutionDetailView({ view, body, locale, created, logo = null, editOpen }: InstitutionDetailData) {
  const t = useTranslations("institution");
  const tv = useTranslations("institution.view");
  const inst = view.profile;
  const name = institutionName(inst, locale);
  const active = inst.status === "active";
  const base = `/institutions/${inst.id}`;
  const year = view.today.slice(0, 4);
  const owes = compareMoney(view.outstanding, 0) > 0;
  const tabHref = (tab: InstTab) => (tab === "summary" ? base : `${base}?tab=${tab}`);

  return (
    <>
      <div><ButtonLink href="/institutions" variant="ghost" size="sm" icon="chevleft">{tv("back")}</ButtonLink></div>

      <section className="cd ih-card" aria-labelledby="ih-name">
        {/* The logo is the Super Admin's to set (030 decision, like status and admins), unlike student photos (view only). */}
        <PhotoDialog kind="logo" look="logo" name={name} src={logo} id={inst.id} mark={inst.code.slice(0, 3)}
          upload={uploadInstitutionLogo} remove={removeInstitutionLogo.bind(null, inst.id)} />
        <div className="ih-id">
          <div className="ih-title"><h1 id="ih-name">{name}</h1>{active ? <Chip tone="ok">{t("active")}</Chip> : <Chip tone="nt">{t("inactive")}</Chip>}</div>
          <div className="hint ih-meta">
            <span className="num">{inst.code}</span>
            {inst.address && <span>{inst.address}</span>}
            <span>{view.admins.length ? tv("admins", { names: view.admins.join(", "), count: view.admins.length }) : tv("noAdmin")}</span>
          </div>
        </div>
        <span className="chip wn ih-ro"><Icon name="lock" aria-hidden /> {tv("viewOnly")}</span>
        <StatusControl id={inst.id} name={name} status={inst.status} />
      </section>

      {created && (
        <Notice tone="ok" action={<ButtonLink href="#admins" size="sm">{t("createdAction")}</ButtonLink>}>{t("created", { name })}</Notice>
      )}
      {!active && (
        <Notice tone="wn">{t("inactiveNote")}{inst.status_reason ? <> {t("reasonWas", { reason: inst.status_reason })}</> : null}</Notice>
      )}

      {/* 6h: three key numbers; students and classes counts ride on the tabs, the rest is under "বিস্তারিত" on Summary. */}
      <div className="row kpis">
        <Kpi label={tv("kCollected", { year })} value={view.collections} icon="up" tone="ok" short
          sub={tv("kMonth", { month: formatMonthName(view.today.slice(0, 7), locale), amount: formatBDTFixed(view.monthCollection) })} />
        <Kpi label={tv("kDues")} value={view.outstanding} icon="clock" tone={owes ? "er" : undefined} short
          sub={tv("kOwing", { n: view.owing.toLocaleString("en-IN"), count: view.owing })} />
        <Kpi label={t("kpi.available")} value={view.available} icon="wallet" tone="pr" short sub={t("kpi.availableSub")} />
      </div>

      {/* 6a: shared page tabs; counts only where the page already has them (no extra query): classes, active students */}
      <Tabs label={tv("tabsAria")} value={body.tab} items={INST_TABS.map((k) => ({ value: k, label: tv(`tab.${k}`), href: tabHref(k),
        count: k === "classes" ? view.classes : k === "students" ? view.studentsActive.toLocaleString("en-IN") : undefined }))} />

      {body.tab === "summary" && <Summary view={view} admins={body.admins} emailMode={body.emailMode} locale={locale} name={name} editOpen={editOpen} />}
      {body.tab === "classes" && <Classes body={body} base={base} locale={locale} />}
      {body.tab === "students" && <StudentsView data={body.data} p={body.p} locale={locale} ro={{ base, inst: inst.id }} />}
      {body.tab === "payments" && <Payments body={body} base={base} locale={locale} />}
      {body.tab === "expenses" && <Expenses body={body} base={base} inst={inst.id} locale={locale} />}
      {body.tab === "settlement" && <Settlement body={body} base={base} inst={inst.id} locale={locale} />}
    </>
  );
}

function Summary({ view, admins, emailMode, locale, name, editOpen }: { view: InstitutionView; admins: AdminRow[]; emailMode: "link" | "smtp"; locale: Locale; name: string; editOpen?: boolean }) {
  const t = useTranslations("institution");
  const inst = view.profile;
  const year = Number(view.today.slice(0, 4));
  const none = <span className="muted">{t("notSet")}</span>;
  const item = (label: string, value: ReactNode, hint?: ReactNode) => (
    <div className="tr"><div><b>{label}</b>{hint && <span className="hint">{hint}</span>}</div><div className="tv">{value}</div></div>
  );
  const tm = useTranslations("institution.more");
  return (
    <>
      <div className="row det-grid">
        <div className="ins-sum">
          <OwnerNetCard s={{ approved: view.received, hqTotal: view.hqTotal, ownerNet: view.ownerNet }} />
          {compareMoney(view.pending, 0) > 0 && (
            <Link href={`/payments?inst=${inst.id}`} className="chip wn ins-pen">
              <Icon name="clock" aria-hidden /> {tm("pendingChip", { amount: formatBDTFixed(view.pending), count: view.pendingCount, n: String(view.pendingCount) })}
            </Link>)}
          <Expander summary={tm("details")}>
            <XLine label={tm("activeStudents")} value={view.studentsActive.toLocaleString("en-IN")} />
            <XLine label={tm("classes")} value={view.classes.toLocaleString("en-IN")} />
            <XLine label={t("kpi.received", { year: String(year) })} value={formatBDTFixed(view.approved)} />
            <XLine label={t("kpi.pending")} value={formatBDTFixed(view.pending)} />
            <XLine label={tm("expensesYear", { year: String(year) })} value={formatBDTFixed(view.expenses)} />
          </Expander>
          <Expander summary={tm("charts")}>
            <div className="ins-charts">
              <CollectionExpenseChart points={view.months} year={year} today={view.today} sub={t("chartSub", { year: String(year) })} />
              <RemittanceChart points={view.months} year={year} today={view.today} pending={view.pending} />
            </div>
          </Expander>
          <Expander summary={t("profile")} className="ins-prof">
          <div className="sh1-act ins-edit"><EditInstitution inst={inst} name={name} previewOpen={editOpen} /></div>
          <div>
            {item(t("nameEn"), inst.name)}
            {item(t("nameBn"), inst.name_bn ? <span lang="bn">{inst.name_bn}</span> : none, inst.name_bn ? undefined : t("nameBnFallback"))}
            {item(t("code"), <span className="num">{inst.code}</span>, <><Icon name="lock" aria-hidden /> {t("codeLocked")}</>)}
            {item(t("address"), inst.address ?? none)}
            {item(t("phone"), inst.phone ? <span className="num">{inst.phone}</span> : none)}
            {item(t("eiin"), inst.eiin ? <span className="num">{inst.eiin}</span> : none)}
            {item(t("boardCode"), inst.board_college_code ? <span className="num">{inst.board_college_code}</span> : none)}
            {item(t("established"), inst.established_year ? <span className="num">{inst.established_year}</span> : none)}
            {item(t("createdOn"), formatDate(inst.created_at, locale))}
          </div>
          </Expander>
        </div>
        <div id="admins" className="det-admins">
          <AdminsPanel institutionId={inst.id} institutionName={name} admins={admins} emailMode={emailMode} />
        </div>
      </div>
    </>
  );
}

/** Expenses (5.4): every expense and other income of the institution, both sides, with who paid and who recorded it.
 *  The Super Admin adds expenses paid by head office here, voids any expense, and manages the categories. */
function Expenses({ body, base, inst, locale }: { body: Extract<InstTabData, { tab: "expenses" }>; base: string; inst: string; locale: Locale }) {
  const tv = useTranslations("institution.view");
  const q = new URLSearchParams({ inst, ...financeQuery(body.p, { month: body.p.month }) });
  return (
    <>
      <div className="fe-sa-hd">
        <p className="hint">{tv("expensesNote")}</p>
        <div className="fe-sa-act">
          <CategoriesButton categories={body.categories} inst={inst} />
          <AddEntryButton kind="expense" side="sa" inst={inst} categories={body.categories} today={body.today} primary />
        </div>
      </div>
      <FinanceCards side="sa" s={body.summary} locale={locale} />
      <FinanceList side="sa" list={body.list} s={body.summary} p={body.p} categories={body.categories} locale={locale} basePath={base}
        baseParams={{ tab: "expenses" }} meId="" inst={inst} exportHref={`/api/finance/export?${q}`} months={body.months} />
    </>
  );
}

/** Monthly settlement (6f): the same statement and history the Institution Admin sees, read only. */
function Settlement({ body, base, inst, locale }: { body: Extract<InstTabData, { tab: "settlement" }>; base: string; inst: string; locale: Locale }) {
  const hq = new URLSearchParams({ kind: "history", inst, format: "csv" });
  for (const [k, v] of Object.entries(historyQuery(body.hp, { page: 1 }))) if (v) hq.set(k, v);
  return (
    <>
      <StatementSection st={body.st} month={body.month} thisMonth={body.thisMonth} window={body.window} basePath={base}
        baseParams={{ tab: "settlement" }} exportHref={`/api/export/settlement?kind=statement&inst=${inst}&year=${body.month.slice(0, 4)}&format=csv`} locale={locale} />
      <HistorySection h={body.h} p={body.hp} basePath={base} baseParams={{ tab: "settlement", month: body.month === body.thisMonth ? undefined : body.month }} months={body.months}
        exportHref={`/api/export/settlement?${hq}`} locale={locale} />
    </>
  );
}

function Classes({ body, base, locale }: { body: Extract<InstTabData, { tab: "classes" }>; base: string; locale: Locale }) {
  const tv = useTranslations("institution.view");
  const ts = useTranslations("students");
  const href = (id: string) => `${base}?tab=students&class=${id}`;
  const due = (c: ClassCard) => compareMoney(c.due, 0) > 0
    ? <span className="num nw due">{formatBDTFixed(c.due)}</span> : <span className="hint ok-t nw">{ts("paidUp")}</span>;
  return (
    <section className="cd clip" aria-label={tv("tab.classes")}>
      <div className="hd"><h2 className="ch1">{tv("classesTitle")}</h2>
        <span className="hint">{tv("classesSub", { active: body.active, n: body.studentsWithDue, due: formatBDTFixed(body.totalDue) })}</span></div>
      <DataTable caption={tv("classesTitle")} rows={body.classes} rowKey={(c) => c.id}
        state={body.classes.length === 0 ? { kind: "empty", icon: "student", title: tv("noClasses") } : undefined}
        columns={[
          { key: "c", header: ts("colClass"), rowHeader: true, cell: (c) => <Link href={href(c.id)} className="lnk"><b>{className(c, locale)}</b></Link> },
          { key: "a", header: tv("colActive"), align: "right", cell: (c) => <span className="num">{c.active.toLocaleString("en-IN")}</span> },
          { key: "d", header: ts("colDues"), align: "right", cell: due },
          { key: "v", header: <span className="sr-only">{tv("colOpen")}</span>, align: "right", cell: (c) => <Link href={href(c.id)} className="lnk nw">{tv("seeStudents")}</Link> },
        ]}
        mobile={(c) => <Link href={href(c.id)} className="li-link"><ListRow title={className(c, locale)}
          meta={ts("cardStudents", { n: c.active })} end={due(c)} /></Link>} />
      <p className="hint ih-note">{tv("classesNote")}</p>
    </section>
  );
}

function Payments({ body, base, locale }: { body: Extract<InstTabData, { tab: "payments" }>; base: string; locale: Locale }) {
  const tv = useTranslations("institution.view");
  const tp = useTranslations("students.profile");
  const tm = useTranslations("payments.method");
  const method = (m: string) => (tm.has(m as "cash") ? tm(m as "cash") : m);
  const statusHref = (s: InstPaymentStatus) => `${base}?tab=payments${s === "all" ? "" : `&status=${s}`}`;
  const pdf = (p: InstPayment) => (
    <a href={`/api/receipts/${p.id}/pdf`} target="_blank" rel="noopener" className={`lnk num ${p.status === "voided" ? "strike" : ""}`}
      aria-label={tp("openReceiptAria", { receipt: p.receipt })}>{p.receipt}</a>
  );
  const download = (p: InstPayment) => (
    <a className="ic-link" href={`/api/receipts/${p.id}/pdf?download=1`} download aria-label={tp("downloadReceiptAria", { receipt: p.receipt })}><Icon name="download" /></a>
  );
  const student = (p: InstPayment) => <Link href={`${base}/students/${p.studentId}`} className="lnk">{p.studentName}</Link>;
  return (
    <>
      <Tabs label={tv("payStatusAria")} value={body.status} variant="seg" items={(["all", "confirmed", "voided"] as const).map((s) => (
        { value: s, label: tv(`pay.${s}`), href: statusHref(s) }))} />
      <section className="cd clip" aria-label={tv("tab.payments")}>
        <DataTable caption={tv("tab.payments")} rows={body.rows} rowKey={(p) => p.id}
          state={body.rows.length === 0 ? { kind: "empty", icon: "receipt", title: tv("noPayments") } : undefined}
          columns={[
            { key: "r", header: tp("colReceipt"), rowHeader: true, cell: (p) => <span className="nw">{pdf(p)}{download(p)}</span> },
            { key: "d", header: tp("colDate"), cell: (p) => <span className="nw">{formatDate(p.paidAt, locale)}</span> },
            { key: "s", header: tv("colStudent"), cell: (p) => <div>{student(p)}<div className="hint num">{p.studentCode}</div></div> },
            { key: "m", header: tp("colMethod"), cell: (p) => method(p.method) },
            { key: "a", header: tp("colAmount"), align: "right", cell: (p) => <span className={`num nw ${p.status === "voided" ? "strike hint" : ""}`}>{formatBDTFixed(p.amount)}</span> },
            { key: "t", header: tp("colStatus"), cell: (p) => p.status === "voided"
              ? <span title={p.voidReason ?? undefined}><Chip tone="nt">{tp("voided")}</Chip></span> : <Chip tone="ok">{tp("confirmed")}</Chip> },
          ]}
          mobile={(p) => <ListRow title={<span className={p.status === "voided" ? "strike hint num" : "num"}>{formatBDTFixed(p.amount)}</span>}
            meta={<>{student(p)} · {formatDate(p.paidAt, locale)} · {method(p.method)}</>}
            end={<>{p.status === "voided" ? <Chip tone="nt">{tp("voided")}</Chip>
              : <a href={`/api/receipts/${p.id}/pdf`} target="_blank" rel="noopener" className="lnk" aria-label={tp("openReceiptAria", { receipt: p.receipt })}>{tp("receipt")}</a>}</>} />} />
        <Pagination page={body.page} pageCount={Math.max(1, Math.ceil(body.total / INST_PAYMENT_PAGE))} total={body.total} basePath={base}
          params={{ tab: "payments", status: body.status === "all" ? undefined : body.status }} />
      </section>
      <p className="hint rp-note">{tv("paymentsNote")}</p>
    </>
  );
}
