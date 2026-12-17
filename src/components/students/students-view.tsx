import Link from "next/link";
import { useTranslations } from "next-intl";
import { Avatar, PageHeader } from "@/components/ui/feedback";
import { Chip, type Tone } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { btnClass } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { className } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { formatDate, formatMonth } from "@/i18n/format";
import { STUDENT_PAGE, type ListParams, type StudentList, type StudentRow } from "@/lib/students-data";
import type { StudentStatus } from "@/lib/validators/students";
import { AddStudentButton, type Months } from "./student-dialogs";
import { ChargeClassButton, type ChargeSample } from "./charge-class-dialog";

export const STATUS_TONE: Record<StudentStatus, Tone> = { active: "ok", inactive: "nt", graduated: "pr" };

/** The Super Admin's read-only copy (institution page → Students tab): `base` = /institutions/[id], `inst` = its id. */
export type ReadOnlyList = { base: string; inst: string };

/** Students list (`/students`). Pure view: the URL is the state (GET form + link tabs), one page from SQL.
 *  With `ro` it is the Super Admin's view of one institution: no add/charge buttons, profiles open read-only, the CSV
 *  export names the institution, and the class cards live on the Classes tab instead. */
export function StudentsView({ data, p, months, locale, basePath: listPath = "/students", chargeSample, ro }: {
  data: StudentList; p: ListParams; months?: Months; locale: Locale; basePath?: string; /** dev previews only */ chargeSample?: ChargeSample;
  ro?: ReadOnlyList;
}) {
  const t = useTranslations("students");
  const ts = useTranslations("students.status");
  const classes = new Map(data.classes.map((c) => [c.id, c]));
  const cls = (r: StudentRow) => {
    const c = r.classId ? classes.get(r.classId) : undefined;
    const name = c ? className(c, locale) : r.classId ? t("archivedClass") : null;
    return [name, r.section ? t("sectionShort", { s: r.section }) : null].filter(Boolean).join(" · ") || null;
  };
  const basePath = ro ? ro.base : listPath;
  const profileHref = (id: string) => (ro ? `${ro.base}/students/${id}` : `/students/${id}`);
  const params = { tab: ro ? "students" : undefined, q: p.q ?? undefined, class: p.classId ?? undefined, section: p.section ?? undefined, status: p.status === "active" ? undefined : p.status,
    dues: p.duesOnly ? "1" : undefined };
  const classHref = (id: string | null) => {
    const q = new URLSearchParams(Object.entries({ ...params, class: id ?? undefined, page: undefined }).filter((e): e is [string, string] => !!e[1]));
    return q.size ? `${basePath}?${q}` : basePath;
  };
  const tabHref = (s: string) => {
    const q = new URLSearchParams(Object.entries({ ...params, status: s === "active" ? undefined : s }).filter((e): e is [string, string] => !!e[1]));
    return q.size ? `${basePath}?${q}` : basePath;
  };
  // CSV of every row the current filters match (server side, paged): /api/students/export with the same query.
  const exportQ = new URLSearchParams(Object.entries({ ...params, tab: undefined, status: p.status, inst: ro?.inst }).filter((e): e is [string, string] => !!e[1]));
  const exportHref = `/api/students/export?${exportQ}`;
  const all = data.counts.active + data.counts.inactive + data.counts.graduated;
  const filtered = !!(p.q || p.classId || p.section || p.duesOnly);
  const pageCount = Math.max(1, Math.ceil(data.total / STUDENT_PAGE));
  const owes = (r: StudentRow) => compareMoney(r.outstanding, 0) > 0;
  const dues = (r: StudentRow) => owes(r)
    ? <div className="ta-r"><span className="num nw due">{formatBDTFixed(r.outstanding)}</span>
        <div className="hint nw">{t("dueItems", { count: r.dueItems, month: r.oldestDue ? formatMonth(r.oldestDue.slice(0, 7), locale) : "—" })}</div></div>
    : <span className="hint ok-t nw">{t("paidUp")}</span>;

  const exportLink = <a className={btnClass({})} href={exportHref} download aria-label={t("export.aria")}><Icon name="download" /><span>{t("export.button")}</span></a>;
  const overview = t("overview", { active: data.counts.active, due: formatBDTFixed(data.totalDue), n: data.studentsWithDue });

  return (
    <>
      {ro ? <div className="ro-bar"><p className="hint">{overview}</p>{exportLink}</div>
        : <PageHeader title={t("title")} sub={overview} actions={<>
        {exportLink}
        <Link className={btnClass({})} href="/students/import"><Icon name="upload" /><span>{t("importLink")}</span></Link>
        <ChargeClassButton classes={data.classes} feeTypes={data.feeTypes} sections={data.sections} months={months!} defaultClass={p.classId ?? undefined} sample={chargeSample} />
        <AddStudentButton classes={data.classes} feeTypes={data.feeTypes} months={months!} defaultClass={p.classId ?? undefined} />
      </>} />}
      {!ro && data.classCards.length > 0 && (
        <nav className="st-classes" aria-label={t("byClass")}>
          <div className="lb">{t("byClass")}</div>
          <div className="st-cards">
            {data.classCards.map((c) => (
              <Link key={c.id} href={classHref(p.classId === c.id ? null : c.id)} className={`cd st-card ${p.classId === c.id ? "on" : ""}`} aria-current={p.classId === c.id ? "true" : undefined}>
                <b>{className(c, locale)}</b>
                <span className="hint num">{t("cardStudents", { n: c.active })}</span>
                <span className={`num nw ${compareMoney(c.due, 0) > 0 ? "due" : "ok-t"}`}>{compareMoney(c.due, 0) > 0 ? t("cardDue", { amount: formatBDTFixed(c.due) }) : t("paidUp")}</span>
              </Link>
            ))}
          </div>
        </nav>
      )}
      <Tabs label={t("statusTabs")} value={p.status} variant={ro ? "seg" : "tabs"} items={[
        { value: "active", label: ts("active"), count: data.counts.active, href: tabHref("active") },
        { value: "inactive", label: ts("inactive"), count: data.counts.inactive, href: tabHref("inactive") },
        { value: "graduated", label: ts("graduated"), count: data.counts.graduated, href: tabHref("graduated") },
        { value: "all", label: t("all"), count: all, href: tabHref("all") },
      ]} />
      <form method="get" action={basePath} className="cd rp-form st-filter" role="search" aria-label={t("filtersAria")}>
        {ro && <input type="hidden" name="tab" value="students" />}
        {p.status !== "active" && <input type="hidden" name="status" value={p.status} />}
        <label className="fl st-q"><span className="flb">{t("search")}</span>
          <input className="in" type="search" name="q" defaultValue={p.q ?? ""} placeholder={t("searchPh")} maxLength={60} autoComplete="off" />
        </label>
        <label className="fl"><span className="flb">{t("class")}</span>
          <select className="in" name="class" defaultValue={p.classId ?? ""}>
            <option value="">{t("allClasses")}</option>
            {data.classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
          </select>
        </label>
        <label className="fl"><span className="flb">{t("section")}</span>
          <select className="in" name="section" defaultValue={p.section ?? ""}>
            <option value="">{t("allSections")}</option>
            {data.sections.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="st-dues"><input type="checkbox" name="dues" value="1" defaultChecked={p.duesOnly} /><span>{t("duesOnly")}</span></label>
        <div className="st-go">
          <button type="submit" className="bt p"><Icon name="search" />{t("apply")}</button>
          {filtered && <Link className="bt g" href={tabHref(p.status)}>{t("clear")}</Link>}
        </div>
      </form>

      <section className="cd clip" aria-label={t("title")}>
        <DataTable caption={t("title")} rows={data.rows} rowKey={(r) => r.id}
          state={data.rows.length === 0 ? (all === 0
            ? { kind: "empty", icon: "student", title: t("empty"), hint: t("emptyHint") }
            : { kind: "empty", icon: "search", title: t("noMatch"), hint: t("noMatchHint") }) : undefined}
          columns={[
            { key: "n", header: t("colStudent"), rowHeader: true, cell: (r) => (
              <div className="st-who"><Avatar name={r.name} src={r.photo} /><div><Link href={profileHref(r.id)} className="lnk"><b>{r.name}</b></Link><div className="hint num">{r.code}</div></div></div>) },
            { key: "c", header: t("colClass"), cell: (r) => cls(r) ?? <span className="hint">—</span> },
            { key: "r", header: t("colRoll"), align: "right", cell: (r) => (r.roll ? <span className="num">{r.roll}</span> : <span className="hint">—</span>) },
            { key: "g", header: t("colGuardian"), cell: (r) => (r.guardianName || r.guardianPhone
              ? <div>{r.guardianName}{r.guardianPhone && <div className="hint num">{r.guardianPhone}</div>}</div> : <span className="hint">—</span>) },
            { key: "l", header: t("colLastPayment"), cell: (r) => (r.lastPaidAt ? <span className="nw">{formatDate(r.lastPaidAt, locale)}</span> : <span className="hint">{t("never")}</span>) },
            { key: "d", header: t("colDues"), align: "right", cell: dues },
            ...(p.status === "all" ? [{ key: "s", header: t("colStatus"), cell: (r: StudentRow) => <Chip tone={STATUS_TONE[r.status]}>{ts(r.status)}</Chip> }] : []),
          ]}
          mobile={(r) => (
            <Link href={profileHref(r.id)} className="li-link">
              <ListRow lead={<Avatar name={r.name} size="lg" src={r.photo} />} title={r.name} meta={[cls(r), r.roll ? t("rollShort", { r: r.roll }) : null].filter(Boolean).join(" · ") || r.code}
                end={<>{owes(r) ? <span className="num nw due">{formatBDTFixed(r.outstanding)}</span> : <span className="hint ok-t nw">{t("paidUp")}</span>}
                  {p.status === "all" && <div><Chip tone={STATUS_TONE[r.status]}>{ts(r.status)}</Chip></div>}</>} />
            </Link>
          )} />
        <Pagination page={p.page} pageCount={pageCount} total={data.total} basePath={basePath} params={params} />
      </section>
      <p className="hint rp-note">{t("note")}</p>
    </>
  );
}
