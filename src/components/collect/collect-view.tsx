import Link from "next/link";
import { useTranslations } from "next-intl";
import { Avatar, EmptyState, Notice, PageHeader } from "@/components/ui/feedback";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { className } from "@/components/school/class-name";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth, institutionName } from "@/i18n/format";
import { compareMoney, formatBDTFixed } from "@/lib/money";
import { COLLECT_PAGE, type CollectOptions, type CollectParams, type SearchRow } from "@/lib/collect-data";
import { STUDENT_STATUSES } from "@/lib/validators/students";
import { STATUS_TONE } from "@/components/students/students-view";
import { CollectForm } from "./collect-form";

// Collect fee (`/collect`, design/IA-Collect.dc.html). The URL is the state: no student → a server-side search of
// students who owe (one page from SQL; active by default, any status with the filter); ?student= → the student's open
// months/fees and the payment form, whatever the student's status (paying never reactivates).

type Cls = { id: string; name: string; name_bn: string | null };
type Inst = { name: string; name_bn: string | null; address: string | null; phone: string | null };
export type CollectMode =
  | { kind: "student"; data: CollectOptions; inst: Inst }
  | { kind: "search"; rows: SearchRow[]; total: number; classes: Cls[]; /** ?student= was not a student of this institution */ missing: boolean };

export function CollectView({ mode, p, today, locale }: { mode: CollectMode; p: CollectParams; /** YYYY-MM-DD, Dhaka */ today: string; locale: Locale }) {
  const t = useTranslations("collect");
  const day = formatDate(`${today}T12:00:00+06:00`, locale);
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      {mode.kind === "student" ? <StudentMode data={mode.data} inst={mode.inst} day={day} locale={locale} p={p} /> : <SearchMode {...mode} p={p} locale={locale} />}
    </>
  );
}

function StudentMode({ data, inst, day, locale, p }: { data: CollectOptions; inst: Inst; day: string; locale: Locale; p: CollectParams }) {
  const t = useTranslations("collect");
  const ts = useTranslations("students.status");
  const s = data.student;
  const cls = [s.className ? className({ name: s.className, name_bn: s.classNameBn }, locale) : null, s.section ? t("section", { s: s.section }) : null,
    s.roll ? t("roll", { r: s.roll }) : null].filter(Boolean).join(" · ");
  const backQ = new URLSearchParams(Object.entries({ q: p.q ?? undefined, status: p.status === "active" ? undefined : p.status })
    .filter((e): e is [string, string] => !!e[1]));
  const back = backQ.size ? `/collect?${backQ}` : "/collect";
  const month = formatMonth(data.thisMonth.month.slice(0, 7), locale);
  const tone = { none: "", paid: "ok-t", part: "wn-t", due: "due" }[data.thisMonth.state];
  const owes = compareMoney(data.totals.outstanding, 0) > 0;

  const lead = (
    <>
      <div className="co-step">
        <div className="co-hd"><h2 className="co-t">{t("step1")}</h2></div>
        <div className="co-who">
          <Avatar name={s.name} src={data.photo} />
          <div className="co-who-t"><Link href={`/students/${s.id}`} className="lnk"><b>{s.name}</b></Link>
            <div className="hint num">{[s.code, cls].filter(Boolean).join(" · ")}</div></div>
          {s.status !== "active" ? <Chip tone={STATUS_TONE[s.status]}>{ts(s.status)}</Chip> : <span className="chip nt">{t("selected")}</span>}
          <Link href={back} className="bt g sm">{t("change")}</Link>
        </div>
        {s.status !== "active" && <Notice tone="wn">{t(s.status === "graduated" ? "graduatedNote" : "inactiveNote")}</Notice>}
      </div>
      <div className="co-minis">
        <div className="co-mini"><div>{t("kAssigned")}</div><b className="num nw">{formatBDTFixed(data.totals.due)}</b></div>
        <div className="co-mini"><div>{t("kPaid")}</div><b className="num nw ok-t">{formatBDTFixed(data.totals.paid)}</b>
          {compareMoney(data.totals.waived, 0) > 0 && <small className="hint num">{t("kWaived", { amount: formatBDTFixed(data.totals.waived) })}</small>}</div>
        <div className="co-mini"><div>{t("kOutstanding")}</div><b className={`num nw ${owes ? "due" : "ok-t"}`}>{formatBDTFixed(data.totals.outstanding)}</b></div>
        <div className="co-mini"><div>{t("kMonth", { month })}</div><b className={tone}>{t(`monthState.${data.thisMonth.state}`)}</b></div>
      </div>
    </>
  );

  if (!owes || data.items.length === 0) {
    return (
      <section className="cd co-main co-solo">
        {lead}
        <EmptyState icon="ok" title={t("nothingDue")} hint={t("nothingDueHint")}
          action={<Link href={`/students/${s.id}`} className="bt">{t("openProfile")}</Link>} />
      </section>
    );
  }
  return <CollectForm data={data} today={day} lead={lead}
    inst={{ name: institutionName(inst, locale), address: inst.address, phone: inst.phone }} />;
}

function SearchMode({ rows, total, classes, missing, p, locale }: Extract<CollectMode, { kind: "search" }> & { p: CollectParams; locale: Locale }) {
  const t = useTranslations("collect");
  const ts = useTranslations("students.status");
  const byId = new Map(classes.map((c) => [c.id, c]));
  const cls = (r: SearchRow) => {
    const c = r.classId ? byId.get(r.classId) : undefined;
    return [c ? className(c, locale) : null, r.section ? t("section", { s: r.section }) : null, r.roll ? t("roll", { r: r.roll }) : null].filter(Boolean).join(" · ");
  };
  const keep = { q: p.q ?? undefined, status: p.status === "active" ? undefined : p.status };
  const keepQ = new URLSearchParams(Object.entries(keep).filter((e): e is [string, string] => !!e[1]));
  const href = (r: SearchRow) => `/collect?student=${r.id}${keepQ.size ? `&${keepQ}` : ""}`;
  const chip = (r: SearchRow) => r.status !== "active" ? <Chip tone={STATUS_TONE[r.status]}>{ts(r.status)}</Chip> : null;
  const pageCount = Math.max(1, Math.ceil(total / COLLECT_PAGE));
  const oldest = (r: SearchRow) => t("dueItems", { count: r.dueItems, month: r.oldestDue ? formatMonth(r.oldestDue.slice(0, 7), locale) : "—" });
  return (
    <>
      {missing && <Notice tone="wn">{t("studentMissing")}</Notice>}
      <form method="get" action="/collect" className="cd co-find" role="search" aria-label={t("searchAria")}>
        <label className="fl"><span className="flb">{t("step1")}</span>
          <span className="srch co-srch"><Icon name="search" />
            <input type="search" name="q" defaultValue={p.q ?? ""} placeholder={t("searchPh")} maxLength={60} autoComplete="off" aria-label={t("searchAria")} /></span>
        </label>
        <label className="fl co-status"><span className="flb">{t("statusLabel")}</span>
          <select className="in" name="status" defaultValue={p.status}>
            {STUDENT_STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}
            <option value="all">{t("statusAll")}</option>
          </select>
        </label>
        <button type="submit" className="bt p"><Icon name="search" />{t("find")}</button>
        {(p.q || p.status !== "active") && <Link className="bt g" href="/collect">{t("clear")}</Link>}
      </form>
      <section className="cd clip" aria-label={t("listTitle")}>
        <div className="hd co-lh"><h2 className="ch1">{t("listTitle")}</h2><span className="hint">{t(`listHint.${p.status}`)}</span></div>
        <DataTable caption={t("listTitle")} rows={rows} rowKey={(r) => r.id}
          state={rows.length === 0 ? (p.q
            ? { kind: "empty", icon: "search", title: t("noMatch"), hint: t("noMatchHint") }
            : { kind: "empty", icon: "ok", title: t(`noneDue.${p.status}`), hint: t("noneDueHint") }) : undefined}
          columns={[
            { key: "n", header: t("colStudent"), rowHeader: true, cell: (r) => (
              <div className="st-who"><Avatar name={r.name} src={r.photo} /><div><b>{r.name}</b> {chip(r)}<div className="hint num">{r.code}</div></div></div>) },
            { key: "c", header: t("colClass"), cell: (r) => cls(r) || <span className="hint">—</span> },
            { key: "d", header: t("colDue"), align: "right", cell: (r) => (
              <div className="ta-r"><span className="num nw due">{formatBDTFixed(r.outstanding)}</span><div className="hint nw">{oldest(r)}</div></div>) },
            { key: "a", header: <span className="sr-only">{t("colAction")}</span>, align: "right", cell: (r) => (
              <Link href={href(r)} className="bt p sm" aria-label={t("collectFrom", { name: r.name })}><Icon name="collect" />{t("collectBtn")}</Link>) },
          ]}
          mobile={(r) => (
            <Link href={href(r)} className="li-link">
              <ListRow lead={<Avatar name={r.name} size="lg" src={r.photo} />} title={<>{r.name} {chip(r)}</>} meta={cls(r) || r.code}
                end={<><span className="num nw due">{formatBDTFixed(r.outstanding)}</span><div className="hint nw">{oldest(r)}</div></>} />
            </Link>
          )} />
        <Pagination page={p.page} pageCount={pageCount} total={total} basePath="/collect" params={keep} />
      </section>
    </>
  );
}
