import Link from "next/link";
import { useTranslations } from "next-intl";
import { Avatar, PageHeader } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { btnClass } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { className } from "@/components/school/class-name";
import { STATUS_TONE } from "@/components/students/students-view";
import type { Locale } from "@/i18n/config";
import { formatDate, institutionName } from "@/i18n/format";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import type { SaStudentRow, SaStudents } from "@/lib/sa-data";
import { SA_STUDENT_PAGE, saStudentQuery, type SaStudentParams } from "@/lib/sa-params";

const BASE = "/students-all";

/**
 * Students across every institution (6b). Read only: the URL is the state (GET form + link tabs), one page from SQL
 * (sa_student_list: dues per row in SQL). Guardian phone is never shown (search by phone still works). "View" opens the
 * same read-only profile as the institution page.
 */
export function SaStudentsView({ data, p, locale }: { data: SaStudents; p: SaStudentParams; locale: Locale }) {
  const t = useTranslations("saStudents");
  const ts = useTranslations("students.status");
  const href = (over: Parameters<typeof saStudentQuery>[1]) => {
    const q = new URLSearchParams(saStudentQuery(p, { page: undefined, ...over }));
    return q.size ? `${BASE}?${q}` : BASE;
  };
  const all = data.counts.active + data.counts.inactive + data.counts.graduated;
  const filtered = !!(p.q || p.inst || p.classId || p.duesOnly);
  const pageCount = Math.max(1, Math.ceil(data.total / SA_STUDENT_PAGE));
  const from = data.total ? (p.page - 1) * SA_STUDENT_PAGE + 1 : 0, to = Math.min(data.total, p.page * SA_STUDENT_PAGE);
  const profile = (r: SaStudentRow) => `/institutions/${r.institutionId}/students/${r.id}`;
  const cls = (r: SaStudentRow) => [r.className ? className({ name: r.className, name_bn: r.classNameBn }, locale) : null,
    r.section ? t("section", { s: r.section }) : null].filter(Boolean).join(" · ") || null;
  const owes = (r: SaStudentRow) => compareMoney(r.outstanding, 0) > 0;
  const due = (r: SaStudentRow) => (owes(r) ? <span className="num nw due">{formatBDTFixed(r.outstanding)}</span> : <span className="hint ok-t nw">{t("paidUp")}</span>);
  const exportQ = new URLSearchParams(saStudentQuery(p, { page: undefined, status: p.status }));
  const instName = (i: { name: string; name_bn: string | null }) => institutionName(i, locale);

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")}
        actions={<a className={btnClass({})} href={`/api/export/sa-students?${exportQ}`} download aria-label={t("exportAria")}><Icon name="download" /><span>{t("export")}</span></a>} />
      <div className="row kpis sa-kpis3">
        <Kpi label={t("kpiActive")} value={data.counts.active} money={false} icon="student" sub={t("kpiActiveSub", { count: data.institutionsActive })} />
        <Kpi label={t("kpiDue")} value={data.totalDue} icon="clock" tone="er" short sub={t("kpiDueSub", { count: data.studentsWithDue })} />
        <Kpi label={t("kpiOther")} value={`${data.counts.inactive} / ${data.counts.graduated}`} money={false} icon="users" sub={t("kpiOtherSub")} />
      </div>
      <Tabs label={t("statusTabs")} value={p.status} items={[
        { value: "active", label: ts("active"), count: data.counts.active, href: href({ status: undefined }), tone: "ok" },
        { value: "inactive", label: ts("inactive"), count: data.counts.inactive, href: href({ status: "inactive" }), tone: "mu" },
        { value: "graduated", label: ts("graduated"), count: data.counts.graduated, href: href({ status: "graduated" }), tone: "pr" },
        { value: "all", label: t("all"), count: all, href: href({ status: "all" }) },
      ]} />
      <form method="get" action={BASE} className="cd rp-form st-filter sa-filter" role="search" aria-label={t("filtersAria")}>
        {p.status !== "active" && <input type="hidden" name="status" value={p.status} />}
        <label className="fl st-q"><span className="flb">{t("search")}</span>
          <input className="in" type="search" name="q" defaultValue={p.q ?? ""} placeholder={t("searchPh")} maxLength={60} autoComplete="off" />
        </label>
        <label className="fl"><span className="flb">{t("institution")}</span>
          <select className="in" name="inst" defaultValue={p.inst ?? ""}>
            <option value="">{t("allInstitutions")}</option>
            {data.institutions.map((i) => <option key={i.id} value={i.id}>{instName(i)} ({i.code})</option>)}
          </select>
        </label>
        <label className="fl"><span className="flb">{t("class")}</span>
          <select className="in" name="class" defaultValue={p.classId ?? ""} disabled={!p.inst} title={p.inst ? undefined : t("classHint")}>
            <option value="">{p.inst ? t("allClasses") : t("classHint")}</option>
            {data.classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
          </select>
        </label>
        <label className="st-dues"><input type="checkbox" name="dues" value="1" defaultChecked={p.duesOnly} /><span>{t("duesOnly")}</span></label>
        <div className="st-go">
          <button type="submit" className="bt p"><Icon name="search" />{t("apply")}</button>
          {filtered && <Link className="bt g" href={href({ q: undefined, inst: undefined, class: undefined, dues: undefined })}>{t("clear")}</Link>}
        </div>
      </form>

      <section className="cd clip" aria-label={t("title")}>
        <DataTable caption={t("title")} rows={data.rows} rowKey={(r) => r.id}
          state={data.rows.length === 0 ? (p.page > 1
            ? { kind: "empty", icon: "search", title: t("pastEnd"), action: <Link className="bt" href={href({})}>{t("firstPage")}</Link> }
            : filtered ? { kind: "empty", icon: "search", title: t("noMatch"), hint: t("noMatchHint") }
            : { kind: "empty", icon: "student", title: t("empty"), hint: t("emptyHint") }) : undefined}
          columns={[
            { key: "n", header: t("colStudent"), rowHeader: true, cell: (r) => (
              <div className="st-who"><Avatar name={r.name} src={r.photo} /><div><b>{r.name}</b><div className="hint num">{r.code}</div></div></div>) },
            { key: "i", header: t("colInstitution"), cell: (r) => <div>{instName(r.institution)}<div className="hint mono">{r.institution.code}</div></div> },
            { key: "c", header: t("colClass"), cell: (r) => cls(r) ?? <span className="hint">—</span> },
            { key: "l", header: t("colLastPayment"), cell: (r) => (r.lastPaidAt ? <span className="nw">{formatDate(r.lastPaidAt, locale)}</span> : <span className="hint">{t("never")}</span>) },
            { key: "d", header: t("colDue"), align: "right", cell: due },
            ...(p.status === "all" ? [{ key: "s", header: t("colStatus"), cell: (r: SaStudentRow) => <Chip tone={STATUS_TONE[r.status]}>{ts(r.status)}</Chip> }] : []),
            { key: "v", header: <span className="sr-only">{t("colView")}</span>, align: "right", cell: (r) => (
              <Link href={profile(r)} className="lnk nw" aria-label={t("viewAria", { name: r.name })}>{t("view")}</Link>) },
          ]}
          mobile={(r) => (
            <Link href={profile(r)} className="li-link" aria-label={t("viewAria", { name: r.name })}>
              <ListRow lead={<Avatar name={r.name} size="lg" src={r.photo} />} title={r.name}
                meta={<>{r.institution.code} · {cls(r) ?? r.code}{p.status === "all" && <> · {ts(r.status)}</>}</>} end={due(r)} />
            </Link>
          )} />
        <div className="fe-foot">
          <span className="hint">{data.total ? t("showing", { from, to, total: data.total, size: SA_STUDENT_PAGE }) : null}</span>
          <Pagination page={p.page} pageCount={pageCount} total={data.total} basePath={BASE} params={saStudentQuery(p)} />
        </div>
      </section>
      <p className="hint rp-note">{t("note")}</p>
    </>
  );
}
