import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { EmptyState, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { Pagination } from "@/components/ui/pagination";
import { DataTable, ListRow } from "@/components/ui/table";
import { Expander } from "@/components/ui/expander";
import { Tabs } from "@/components/ui/tabs";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth } from "@/i18n/format";
import { formatBDTFixed, sumMoney } from "@/lib/money";
import { CHARGE_PAGE, feesQuery, type FeeClass, type FeesData, type FeesParams, type ChargeRow } from "@/lib/fees-data";
import type { FeeTypeRow } from "@/lib/school-data";
import type { FeeOption } from "@/lib/students-data";
import { className, feeName, feeOtherName } from "@/components/school/class-name";
import { ClassFeesButton, FeeTemplateButton, FeeTypeButton } from "@/components/school/school-dialogs";
import { ChargeClassButton } from "@/components/students/charge-class-dialog";
import type { Months } from "@/components/students/use-save";

const BASE = "/fees";

/**
 * Institution Admin → Fee management (6c). Three tabs: fees by class (default), fee categories (+ templates and the
 * rules), one-time charge (+ recent charges). Pure view: numbers come from SQL (fee_overview, class_charge_history).
 * Every button opens an existing dialog that calls an existing audited function; nothing here computes money except
 * summing a class's monthly default amounts for display (exact, paisa, via sumMoney).
 */
export function FeesView({ data, p, locale, months }: { data: FeesData; p: FeesParams; locale: Locale; months: Months }) {
  const t = useTranslations("feeMgmt");
  const href = (over: Partial<FeesParams>) => `${BASE}${feesQuery(p, { page: 1, ...over })}`;
  const activeTypes = data.feeTypes.filter((f) => f.active);
  const chargeFees: FeeOption[] = activeTypes.map((f) => ({ id: f.id, name: f.name, nameBn: f.nameBn, frequency: f.frequency, amount: f.amount, admissionOnly: f.admissionOnly }));
  const chargeButton = <ChargeClassButton classes={data.classes} feeTypes={chargeFees} months={months} />;

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <div className="row kpis sa-kpis3">
        <Kpi label={t("kpiCategories")} value={data.kpi.monthlyCategories + data.kpi.oneTimeCategories} money={false} icon="layers"
          sub={t("kpiCategoriesSub", { m: data.kpi.monthlyCategories, o: data.kpi.oneTimeCategories })} />
        <Kpi label={t("kpiMonthly")} value={data.kpi.monthlyTotal} icon="receipt" tone="pr" short
          sub={t("kpiMonthlySub", { month: formatMonth(data.month, locale) })} />
        <Kpi label={t("kpiDifferent")} value={data.kpi.different} money={false} icon="users" tone={data.kpi.different > 0 ? "wn" : undefined}
          sub={t("kpiDifferentSub")} />
      </div>
      <section className="cd clip fm-card">
        <div className="hd fe-hd">
          <Tabs label={t("tabsLabel")} value={p.tab} items={[
            { value: "classes", label: t("tab.classes"), count: data.classes.length, href: href({ tab: "classes" }) },
            { value: "categories", label: t("tab.categories"), count: data.feeTypes.length, href: href({ tab: "categories" }) },
            { value: "charges", label: t("tab.charges"), href: href({ tab: "charges" }) },
          ]} />
        </div>
        {p.tab === "classes" && <ClassesTab data={data} p={p} locale={locale} />}
        {p.tab === "categories" && <CategoriesTab data={data} p={p} locale={locale} />}
        {p.tab === "charges" && <ChargesTab data={data} p={p} locale={locale} button={chargeButton} />}
      </section>
    </>
  );
}

/** The archived-categories switch (6i): a plain link that flips `?arch=1`, so it works without JS. Off by default. */
function ArchivedSwitch({ p, on }: { p: FeesParams; on: boolean }) {
  const t = useTranslations("feeMgmt");
  return (
    <Link href={`${BASE}${feesQuery(p, { page: 1, archived: !on })}`} className={`fm-sw ${on ? "on" : ""}`} role="switch" aria-checked={on} scroll={false}>
      <span className="fm-sw-t" aria-hidden><span /></span>{t("showArchived")}
    </Link>
  );
}

/**
 * Fees by class (6i): one tidy row per class instead of a category matrix: class name (other language small), active
 * students, the monthly fee per student, a chip for each fee the class actually has, the "different amount" badge
 * (→ students list, as before) and the same edit dialog. Archived categories are hidden unless the switch is on.
 * Classes with no students and no fees are folded into one muted group at the end.
 */
function ClassesTab({ data, p, locale }: { data: FeesData; p: FeesParams; locale: Locale }) {
  const t = useTranslations("feeMgmt");
  const tf = useTranslations("school.fees");
  const byId = new Map(data.feeTypes.map((f) => [f.id, f]));
  const hasArchived = data.classes.some((c) => c.fees.some((x) => byId.get(x.feeTypeId)?.active === false));
  const visible = (c: FeeClass) => {
    const rows = c.fees.map((x) => ({ ...x, type: byId.get(x.feeTypeId) })).filter((x) => x.type && (p.archived || x.type.active));
    return [...rows.filter((x) => x.type!.frequency === "monthly"), ...rows.filter((x) => x.type!.frequency !== "monthly")];
  };
  const perStudent = (c: FeeClass) => sumMoney(c.fees.filter((x) => byId.get(x.feeTypeId)?.frequency === "monthly").map((x) => x.amount));
  const empty = (c: FeeClass) => c.activeStudents === 0 && c.fees.length === 0;
  const main = data.classes.filter((c) => !empty(c));
  const idle = data.classes.filter(empty);

  const row = (c: FeeClass) => {
    const other = c.name_bn?.trim() && c.name_bn.trim() !== c.name ? (locale === "bn" ? c.name : c.name_bn.trim()) : null;
    const fees = visible(c);
    return (
      <li key={c.id} className={`fmc ${empty(c) ? "idle" : ""}`}>
        <div className="fmc-n">
          <b>{className(c, locale)}</b>
          {other && <span className="hint" lang={locale === "bn" ? "en" : "bn"}>{other}</span>}
        </div>
        <div className="fmc-k"><span className="fmc-l">{t("col.students")}</span><span className="num">{c.activeStudents}</span></div>
        <div className="fmc-k"><span className="fmc-l">{t("col.perStudent")}</span><span className="num nw"><b>{formatBDTFixed(perStudent(c))}</b></span></div>
        <div className="fmc-f">
          {fees.length === 0 ? <span className="hint">{t("noFees")}</span> : fees.map((x) => (
            <span key={x.feeTypeId} className={`chip ${x.type!.frequency === "monthly" ? "pr" : "nt"} fmc-chip ${x.type!.active ? "" : "arch"}`}>
              {feeName(x.type!, locale)} <span className="num nw">{formatBDTFixed(x.amount)}</span>
              {x.type!.frequency !== "monthly" && <span className="sr-only"> ({tf("oneTime")})</span>}
              {!x.type!.active && <span className="fmc-arch"> · {tf("archived")}</span>}
            </span>))}
        </div>
        <div className="fmc-a">
          {c.different > 0 && (
            <Link href={`/students?class=${c.id}`} className="fm-diff" aria-label={t("differentAria", { count: c.different, name: className(c, locale) })}>
              <Chip tone="wn">{t("differentBadge", { count: c.different, n: String(c.different) })}</Chip></Link>)}
          <ClassFeesButton row={c} feeTypes={data.feeTypes} />
        </div>
      </li>
    );
  };

  return (
    <>
      <div className="fm-top">
        <div className="infob fm-rule" role="note"><Icon name="info" /><span>{t("classRule")}</span></div>
        {(hasArchived || p.archived) && <ArchivedSwitch p={p} on={p.archived} />}
      </div>
      {data.classes.length === 0 ? (
        <EmptyState icon="student" title={t("noClasses")} hint={t("noClassesHint")} />
      ) : (
        <>
          <div className="fmc-head" aria-hidden>
            <span>{t("col.class")}</span><span>{t("col.students")}</span><span>{t("col.perStudent")}</span><span>{t("col.fees")}</span><span />
          </div>
          <ul className="fmc-list" aria-label={t("tab.classes")}>{main.map(row)}</ul>
          {idle.length > 0 && (
            <Expander className="fmc-idle" summary={t("idleClasses", { count: idle.length, n: String(idle.length) })}>
              <ul className="fmc-list">{idle.map(row)}</ul>
            </Expander>
          )}
        </>
      )}
    </>
  );
}

function CategoriesTab({ data, p, locale }: { data: FeesData; p: FeesParams; locale: Locale }) {
  const t = useTranslations("feeMgmt");
  const tf = useTranslations("school.fees");
  const billing = (f: FeeTypeRow) => (f.frequency === "monthly" ? tf("monthly") : tf("oneTime"));
  const status = (on: boolean) => (on ? <Chip tone="ok">{tf("active")}</Chip> : <Chip tone="nt">{tf("archived")}</Chip>);
  const classesUsing = (id: string) => data.classes.filter((c) => c.fees.some((x) => x.feeTypeId === id)).length;
  const assigned = (id: string) => (data.stats[id]?.students ?? 0) > 0;
  const students = (id: string) => data.stats[id]?.activeStudents ?? 0;
  const templates = data.feeTemplates ?? [];
  const added = (key: string) => data.feeTypes.some((f) => f.templateKey === key);
  const archivedCount = data.feeTypes.filter((f) => !f.active).length;
  const rows = p.archived ? data.feeTypes : data.feeTypes.filter((f) => f.active);
  return (
    <>
      <div className="hd wrap fm-sub">
        <div><div className="ch1">{tf("title")}</div><div className="sub">{tf("sub")}</div></div>
        <div className="hd-actions">{archivedCount > 0 && <ArchivedSwitch p={p} on={p.archived} />}<FeeTemplateButton templates={templates} existing={data.feeTypes} /><FeeTypeButton /></div>
      </div>
      <DataTable caption={tf("title")} rows={rows} rowKey={(r) => r.id}
        state={data.feeTypes.length === 0 ? { kind: "empty", icon: "receipt", title: tf("empty"), hint: tf("emptyHint") } : undefined}
        columns={[
          { key: "n", header: tf("colName"), rowHeader: true, cell: (r) => {
            const other = feeOtherName(r, locale);
            return <div><b>{feeName(r, locale)}</b>{other && <div className="hint" lang={locale === "bn" ? "en" : "bn"}>{other}</div>}</div>;
          } },
          { key: "b", header: tf("colBilling"), cell: (r) => <>{billing(r)}{r.admissionOnly && <div><Chip tone="pr">{tf("admissionOnly")}</Chip></div>}</> },
          { key: "d", header: tf("colDefault"), align: "right", cell: (r) => <span className="num nw">{formatBDTFixed(r.amount)}</span> },
          { key: "c", header: t("col.classesUsing"), align: "right", cell: (r) => <span className="num">{classesUsing(r.id)}</span> },
          { key: "s", header: t("col.activeStudents"), align: "right", cell: (r) => <span className="num" title={t("studentsTitle", { a: students(r.id), n: data.stats[r.id]?.students ?? 0 })}>{students(r.id)}</span> },
          { key: "st", header: tf("colStatus"), cell: (r) => status(r.active) },
          { key: "a", header: <span className="sr-only">{tf("edit")}</span>, align: "right", width: "90px", cell: (r) => <FeeTypeButton row={r} assigned={assigned(r.id)} /> },
        ]}
        mobile={(r) => <ListRow title={feeName(r, locale)}
          meta={<>{billing(r)}{r.admissionOnly ? <> · {tf("admissionOnly")}</> : null} · <span className="num nw">{formatBDTFixed(r.amount)}</span> · {r.active ? tf("active") : tf("archived")}
            <br />{t("mobileUse", { count: classesUsing(r.id), s: students(r.id) })}</>}
          end={<FeeTypeButton row={r} assigned={assigned(r.id)} />} />} />

      <div className="fm-below">
        <div className="fm-tpl">
          <div className="ch1 fm-h2">{t("templatesTitle")}</div>
          <p className="hint">{t("templatesSub")}</p>
          <ul className="fm-tlist">
            {templates.map((x) => (
              <li key={x.key}>
                <span><b>{locale === "bn" ? x.name_bn : x.name}</b>
                  <span className="hint"> · {x.frequency === "monthly" ? tf("monthly") : tf("oneTime")}{x.admission_only ? ` · ${tf("admissionOnly")}` : ""}</span></span>
                {added(x.key) ? <Chip tone="ok">{t("templateAdded")}</Chip> : <Chip tone="nt">{t("templateNotAdded")}</Chip>}
              </li>))}
          </ul>
        </div>
        <div className="fm-rules" role="note" aria-labelledby="fm-rules-h">
          <div className="ch1 fm-h2" id="fm-rules-h"><Icon name="shield" /> {t("rulesTitle")}</div>
          <ul>
            <li>{t("rules.classDefault")}</li>
            <li>{t("rules.student")}</li>
            <li>{t("rules.admission")}</li>
            <li>{t("rules.oneTime")}</li>
            <li>{t("rules.billing")}</li>
            <li>{t("rules.archive")}</li>
          </ul>
        </div>
      </div>
    </>
  );
}

function ChargesTab({ data, p, locale, button }: { data: FeesData; p: FeesParams; locale: Locale; button: ReactNode }) {
  const t = useTranslations("feeMgmt");
  const c = data.charges ?? { rows: [], total: 0 };
  const cls = (r: ChargeRow) => `${locale === "bn" && r.classNameBn ? r.classNameBn : r.className}${r.section ? ` · ${t("section", { s: r.section })}` : ""}`;
  const pages = Math.max(1, Math.ceil(c.total / CHARGE_PAGE));
  return (
    <>
      <div className="hd wrap fm-sub">
        <div><div className="ch1">{t("chargeTitle")}</div><div className="sub">{t("chargeSub")}</div></div>
        <div className="hd-actions">{button}</div>
      </div>
      <div className="fm-sub2"><div className="ch1 fm-h2">{t("recentTitle")}</div><div className="hint">{t("recentSub")}</div></div>
      <DataTable caption={t("recentTitle")} rows={c.rows} rowKey={(r) => r.id}
        state={c.rows.length === 0 ? { kind: "empty", icon: "receipt", title: t("noCharges"), hint: t("noChargesHint") } : undefined}
        columns={[
          { key: "d", header: t("col.date"), cell: (r) => <span className="nw">{formatDate(r.at, locale)}</span> },
          { key: "c", header: t("col.class"), rowHeader: true, cell: (r) => <b>{cls(r)}</b> },
          { key: "f", header: t("col.category"), cell: (r) => r.fee },
          { key: "m", header: t("col.month"), cell: (r) => <span className="nw">{formatMonth(r.month, locale)}</span> },
          { key: "s", header: t("col.students"), align: "right", cell: (r) => <span className="num">{r.students}</span> },
          { key: "a", header: t("col.each"), align: "right", cell: (r) => <span className="num nw">{formatBDTFixed(r.amount)}</span> },
          { key: "t", header: t("col.total"), align: "right", cell: (r) => <span className="num nw"><b>{formatBDTFixed(r.total)}</b></span> },
          { key: "b", header: t("col.by"), cell: (r) => <span className="hint">{r.by ?? "—"}</span> },
        ]}
        mobile={(r) => <ListRow title={cls(r)}
          meta={<>{r.fee} · {formatMonth(r.month, locale)}<br />{formatDate(r.at, locale)} · {t("mobileStudents", { count: r.students })} × <span className="num nw">{formatBDTFixed(r.amount)}</span>{r.by ? <> · {r.by}</> : null}</>}
          end={<span className="num nw"><b>{formatBDTFixed(r.total)}</b></span>} />} />
      {c.total > 0 && <div className="fm-foot">
        <span className="hint">{t("showing", { from: c.total ? (p.page - 1) * CHARGE_PAGE + 1 : 0, to: Math.min(p.page * CHARGE_PAGE, c.total), total: c.total })}</span>
        <Pagination page={p.page} pageCount={pages} total={c.total} basePath={BASE} params={{ tab: "charges" }} />
      </div>}
    </>
  );
}
