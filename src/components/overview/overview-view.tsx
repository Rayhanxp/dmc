import { useTranslations } from "next-intl";
import { Banner, EmptyState, Notice, PageHeader } from "@/components/ui/feedback";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icons";
import { BarList, Kpi } from "@/components/ui/kpi";
import { Menu } from "@/components/ui/menu";
import { PeriodPicker } from "@/components/overview/period-picker";
import { CollectionExpenseChart, RemittanceChart } from "@/components/overview/month-charts";
import { InstitutionOverviewTable } from "@/components/overview/institution-overview-table";
import type { InstitutionRow, MonthPoint, OwnerNet, PendingSummary } from "@/lib/institution-data";
import { OwnerNetOverview } from "@/components/finance/owner-net-overview";
import { compareMoney, formatBDTFixed, percentChange, percentOf, sumMoney } from "@/lib/money";
import { daysInclusive, dhakaToday, type Period } from "@/lib/period";
import { formatRange, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export type OverviewData = {
  period: Period; today: string; locale: Locale;
  rows: InstitutionRow[]; prevCollections: string; pending: PendingSummary; months: MonthPoint[];
  /** Owner's net (5.4); absent in older dev previews. */
  ownerNet?: OwnerNet;
};

/** Super Admin overview (design/SA-Overview.dc.html). Pure view: the page loads the data; dev previews pass samples. */
export function OverviewView({ period, today, locale, rows, prevCollections, pending, months, ownerNet }: OverviewData) {
  const t = useTranslations("overview");
  const range = formatRange(period.from, period.to, locale);
  const name = (r: { name: string; name_bn: string | null }) => institutionName(r, locale);
  const sum = (k: "collections" | "expenses" | "outstanding" | "approved" | "billedTotal") => sumMoney(rows.map((r) => r[k]));
  const total = { collections: sum("collections"), expenses: sum("expenses"), outstanding: sum("outstanding"), approved: sum("approved"), billed: sum("billedTotal") };
  const students = rows.reduce((a, r) => a + r.studentsTotal, 0);
  const newStudents = rows.reduce((a, r) => a + r.newStudents, 0);
  const owing = rows.reduce((a, r) => a + r.owing, 0);
  const active = rows.filter((r) => r.status === "active").length;
  const change = percentChange(total.collections, prevCollections);
  const expShare = percentOf(total.expenses, total.collections);
  const dueShare = percentOf(total.outstanding, total.billed);

  const header = (
    <PageHeader title={t("title")} sub={t("sub", { n: String(rows.length), count: rows.length, range })}
      actions={<>
        <PeriodPicker current={period.key} from={period.from} to={period.to} today={today} />
        <Menu triggerClass="bt" triggerLabel={t("export.aria", { range })} trigger={<><Icon name="download" />{t("export.label")}</>}>
          <a role="menuitem" href={`/api/export/overview?from=${period.from}&to=${period.to}&format=xlsx`} download>{t("export.xlsx")}</a>
          <a role="menuitem" href={`/api/export/overview?from=${period.from}&to=${period.to}&format=csv`} download>{t("export.csv")}</a>
        </Menu>
      </>} />
  );

  if (rows.length === 0) {
    return <>{header}<div className="cd"><EmptyState icon="building" title={t("empty.title")} hint={t("empty.hint")}
      action={<ButtonLink href="/institutions?add=1" variant="primary" icon="plus">{t("empty.action")}</ButtonLink>} /></div></>;
  }

  // Pending banner: names of the institutions waiting, oldest submission's age in Dhaka days.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pendingNames = pending.institutionIds.map((id) => byId.get(id)).filter((r) => r !== undefined).map(name);
  const listFmt = new Intl.ListFormat(locale === "bn" ? "bn" : "en", { type: "conjunction" });
  const shownNames = pendingNames.length > 4 ? [...pendingNames.slice(0, 3), t("pending.more", { n: String(pendingNames.length - 3) })] : pendingNames;
  const age = pending.oldest ? daysInclusive(dhakaToday(new Date(pending.oldest).getTime()), today) - 1 : 0;

  const top6 = (k: "collections" | "outstanding") => [...rows].sort((a, b) => compareMoney(b[k], a[k])).slice(0, 6).map((r) => ({ name: name(r), value: r[k] }));

  return (
    <>
      {header}
      {period.invalid && <Notice tone="wn">{t("period.invalid")}</Notice>}

      {pending.count > 0 && (
        <Banner icon="send" title={t("pending.title", { n: String(pending.count), count: pending.count })}
          shortTitle={t("pending.titleShort", { n: String(pending.count), count: pending.count })}
          short={t("pending.bodyShort", { amount: formatBDTFixed(pending.total) })}
          action={<ButtonLink href="/payments" variant="primary"><span className="b-full">{t("pending.review")}</span><span className="b-short">{t("pending.reviewShort")}</span><Icon name="arrowright" /></ButtonLink>}>
          {t("pending.body", { amount: formatBDTFixed(pending.total), names: listFmt.format(shownNames),
            age: age <= 0 ? t("pending.ageToday") : t("pending.ageDays", { n: String(age), count: age }) })}
        </Banner>
      )}

      <div className="row kpis">
        <Kpi label={t("kpi.institutions")} value={String(rows.length)} money={false} icon="building"
          sub={t("kpi.institutionsSub", { active: String(active), inactive: String(rows.length - active) })} />
        <Kpi label={t("kpi.students")} value={students.toLocaleString("en-IN")} money={false} icon="users"
          sub={t("kpi.studentsSub", { n: newStudents.toLocaleString("en-IN") })} />
        <Kpi label={t("kpi.collections")} value={total.collections} icon="up" short
          sub={change === null ? t("kpi.noLastYear") : <><Chip tone={change.startsWith("-") ? "er" : "ok"}>{t("kpi.pct", { pct: change })}</Chip> {t("kpi.vsLastYear")}</>} />
        <Kpi label={t("kpi.expenses")} value={total.expenses} icon="down" short
          sub={expShare !== null ? t("kpi.expensesSub", { pct: expShare }) : compareMoney(total.expenses, 0) > 0 ? t("kpi.expensesNoCollections") : t("kpi.noExpenses")} />
        <Kpi label={t("kpi.dues")} value={total.outstanding} icon="clock" tone="er" short
          sub={dueShare === null ? t("kpi.duesNoBill") : t("kpi.duesSub", { pct: dueShare, n: owing.toLocaleString("en-IN") })} />
        <Kpi label={t("kpi.received")} value={total.approved} icon="check" tone="ok" short sub={t("kpi.receivedSub")} />
        <Kpi label={t("kpi.pending")} value={pending.total} icon="clock" tone="wn" short
          sub={t("kpi.pendingSub", { n: String(pending.count), count: pending.count })} />
      </div>

      {ownerNet && <OwnerNetOverview total={ownerNet.total}
        rows={rows.map((r) => ({ id: r.id, name: name(r), code: r.code, ...(ownerNet.byInst.get(r.id) ?? { received: "0.00", hq: "0.00", net: "0.00" }) }))} />}

      <div className="row" style={{ alignItems: "stretch" }}>
        <CollectionExpenseChart points={months} year={period.year} today={today} />
        <RemittanceChart points={months} year={period.year} today={today} pending={pending.total} />
      </div>

      <div className="row" style={{ alignItems: "stretch" }}>
        <section className="cd bl-card">
          <div className="hd"><div><div className="ch1">{t("byInst.col")}</div><div className="sub">{t("byInst.colSub", { range })}</div></div>
            <ButtonLink href="/institutions?sort=collections">{t("byInst.viewAll")}</ButtonLink></div>
          <div className="bl"><BarList color="var(--pr)" rows={top6("collections")} empty={t("byInst.colEmpty")} /></div>
        </section>
        <section className="cd bl-card">
          <div className="hd"><div><div className="ch1">{t("byInst.dues")}</div><div className="sub">{t("byInst.duesSub")}</div></div>
            <ButtonLink href="/institutions?sort=dues">{t("byInst.viewAll")}</ButtonLink></div>
          <div className="bl"><BarList color="var(--wn)" rows={top6("outstanding")} empty={t("byInst.duesEmpty")} /></div>
        </section>
      </div>

      <InstitutionOverviewTable rangeText={range}
        rows={rows.map((r) => ({ id: r.id, name: name(r), nameEn: r.name, code: r.code, active: r.status === "active", students: r.studentsTotal,
          collections: r.collections, expenses: r.expenses, outstanding: r.outstanding, approved: r.approved, pending: r.pending }))}
        totals={{ students, collections: total.collections, expenses: total.expenses, outstanding: total.outstanding, approved: total.approved }} />
    </>
  );
}
