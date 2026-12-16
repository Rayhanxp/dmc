import Link from "next/link";
import { useTranslations } from "next-intl";
import { Avatar, PageHeader } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { btnClass } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { className } from "@/components/school/class-name";
import { STATUS_TONE } from "@/components/students/students-view";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth } from "@/i18n/format";
import { formatBDTFixed } from "@/lib/money";
import { DUES_PAGE, duesQuery, type DuesList, type DuesParams, type DuesRow } from "@/lib/dues-data";
import { STUDENT_STATUSES } from "@/lib/validators/students";
import { ClassWaiverButton, type WaiverFee, type WaiverSample } from "./class-waiver-dialog";

// Student dues (`/dues`). Pure view: the URL is the state (GET form), one page from SQL with the totals of the whole
// filter. Actions: collect (per row), CSV export of every matching row, a class-wide waiver, many previous balances.

type Cls = { id: string; name: string; name_bn: string | null };
export type DuesOptions = { classes: Cls[]; sections: string[]; feeTypes: WaiverFee[]; /** "YYYY-MM", newest first */ months: string[]; thisMonth: string };

export function DuesView({ data, p, opts, locale, basePath = "/dues", waiverSample }: {
  data: DuesList; p: DuesParams; opts: DuesOptions; locale: Locale; basePath?: string; /** dev previews only */ waiverSample?: WaiverSample;
}) {
  const t = useTranslations("dues");
  const ts = useTranslations("students.status");
  const byId = new Map(opts.classes.map((c) => [c.id, c]));
  const cls = (r: DuesRow) => {
    const c = r.classId ? byId.get(r.classId) : undefined;
    return [c ? className(c, locale) : r.classId ? t("archivedClass") : null, r.section ? t("section", { s: r.section }) : null,
      r.roll ? t("roll", { r: r.roll }) : null].filter(Boolean).join(" · ") || null;
  };
  const month = (d: string | null) => (d ? formatMonth(d.slice(0, 7), locale) : "—");
  const params = duesQuery(p);
  const exportHref = `/api/dues/export${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`;
  const filtered = Object.keys(params).some((k) => k !== "sort");
  const pageCount = Math.max(1, Math.ceil(data.total / DUES_PAGE));
  const sortHref = (s: "amount" | "oldest") => {
    const q = new URLSearchParams(duesQuery(p, { sort: s === "amount" ? undefined : s, page: undefined }));
    return q.size ? `${basePath}?${q}` : basePath;
  };
  const collect = (r: DuesRow) => `/collect?student=${r.id}`;
  const chip = (r: DuesRow) => (r.status !== "active" ? <Chip tone={STATUS_TONE[r.status]}>{ts(r.status)}</Chip> : null);

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} actions={<>
        <a className={btnClass({})} href={exportHref} download aria-label={t("export.aria")}><Icon name="download" /><span>{t("export.button")}</span></a>
        <Link className={btnClass({})} href="/dues/opening"><Icon name="plus" /><span>{t("openingLink")}</span></Link>
        <ClassWaiverButton classes={opts.classes} sections={opts.sections} feeTypes={opts.feeTypes} months={opts.months}
          defaultClass={p.classId ?? undefined} sample={waiverSample} />
      </>} />

      <div className="row kpis du-kpis">
        <Kpi label={p.month ? t("kDueMonth", { month: month(`${p.month}-01`) }) : t("kDue")} value={data.totalDue} tone={data.total ? "er" : undefined} short
          sub={filtered ? t("filteredSub") : t("allSub")} />
        <Kpi label={t("kStudents")} value={String(data.total)} money={false} sub={t("studentsSub")} />
        <Kpi label={t("kOldest")} value={month(data.oldest)} money={false} sub={data.oldest ? t("oldestSub") : t("none")} />
      </div>

      <form method="get" action={basePath} className="cd rp-form st-filter" role="search" aria-label={t("filtersAria")}>
        {p.sort !== "amount" && <input type="hidden" name="sort" value={p.sort} />}
        <label className="fl"><span className="flb">{t("class")}</span>
          <select className="in" name="class" defaultValue={p.classId ?? ""}>
            <option value="">{t("allClasses")}</option>
            {opts.classes.map((c) => <option key={c.id} value={c.id}>{className(c, locale)}</option>)}
          </select>
        </label>
        <label className="fl"><span className="flb">{t("sectionLabel")}</span>
          <select className="in" name="section" defaultValue={p.section ?? ""}>
            <option value="">{t("allSections")}</option>
            {opts.sections.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="fl"><span className="flb">{t("status")}</span>
          <select className="in" name="status" defaultValue={p.status}>
            <option value="all">{t("anyStatus")}</option>
            {STUDENT_STATUSES.map((s) => <option key={s} value={s}>{ts(s)}</option>)}
          </select>
        </label>
        <label className="fl"><span className="flb">{t("month")}</span>
          <select className="in" name="month" defaultValue={p.month ?? ""}>
            <option value="">{t("anyMonth")}</option>
            {opts.months.map((m) => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
          </select>
        </label>
        <div className="st-go">
          <button type="submit" className="bt p"><Icon name="search" />{t("apply")}</button>
          {filtered && <Link className="bt g" href={p.sort === "amount" ? basePath : `${basePath}?sort=${p.sort}`}>{t("clear")}</Link>}
        </div>
      </form>

      <section className="cd clip" aria-label={t("listTitle")}>
        <div className="hd du-hd">
          <h2 className="ch1">{t("listTitle")}</h2>
          <nav className="seg" aria-label={t("sortAria")}>
            <Link href={sortHref("amount")} className={p.sort === "amount" ? "on" : ""} aria-current={p.sort === "amount" ? "true" : undefined}>{t("sortAmount")}</Link>
            <Link href={sortHref("oldest")} className={p.sort === "oldest" ? "on" : ""} aria-current={p.sort === "oldest" ? "true" : undefined}>{t("sortOldest")}</Link>
          </nav>
        </div>
        <DataTable caption={t("listTitle")} rows={data.rows} rowKey={(r) => r.id}
          state={data.rows.length === 0 ? (p.page > 1 && !filtered
            ? { kind: "empty", icon: "search", title: t("pastEnd"), action: <Link className="bt" href={basePath}>{t("firstPage")}</Link> }
            : filtered ? { kind: "empty", icon: "search", title: t("noMatch"), hint: t("noMatchHint") }
            : { kind: "empty", icon: "ok", title: t("empty"), hint: t("emptyHint") }) : undefined}
          columns={[
            { key: "n", header: t("colStudent"), rowHeader: true, cell: (r) => (
              <div className="st-who"><Avatar name={r.name} /><div><Link href={`/students/${r.id}`} className="lnk"><b>{r.name}</b></Link> {chip(r)}
                <div className="hint num">{r.code}</div></div></div>) },
            { key: "c", header: t("colClass"), cell: (r) => cls(r) ?? <span className="hint">—</span> },
            { key: "g", header: t("colGuardian"), cell: (r) => (r.guardianName || r.guardianPhone
              ? <div>{r.guardianName}{r.guardianPhone && <div className="hint num">{r.guardianPhone}</div>}</div> : <span className="hint">—</span>) },
            { key: "o", header: t("colOldest"), cell: (r) => <div><span className="nw">{month(r.oldestDue)}</span><div className="hint nw">{t("items", { count: r.dueItems })}</div></div> },
            { key: "l", header: t("colLastPayment"), cell: (r) => (r.lastPaidAt ? <span className="nw">{formatDate(r.lastPaidAt, locale)}</span> : <span className="hint">{t("never")}</span>) },
            { key: "d", header: p.month ? t("colDueMonth") : t("colDue"), align: "right", cell: (r) => <span className="num nw due">{formatBDTFixed(r.outstanding)}</span> },
            { key: "a", header: <span className="sr-only">{t("colAction")}</span>, align: "right", cell: (r) => (
              <Link href={collect(r)} className="bt p sm" aria-label={t("collectFrom", { name: r.name })}><Icon name="collect" />{t("collect")}</Link>) },
          ]}
          mobile={(r) => (
            <Link href={collect(r)} className="li-link" aria-label={t("collectFrom", { name: r.name })}>
              <ListRow lead={<Avatar name={r.name} size="lg" />} title={<>{r.name} {chip(r)}</>} meta={cls(r) ?? r.code}
                end={<><span className="num nw due">{formatBDTFixed(r.outstanding)}</span><div className="hint nw">{t("oldestShort", { month: month(r.oldestDue) })}</div></>} />
            </Link>
          )} />
        <Pagination page={p.page} pageCount={pageCount} total={data.total} basePath={basePath} params={params} />
      </section>
      <p className="hint rp-note">{t("note")}</p>
    </>
  );
}
