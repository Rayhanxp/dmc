import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AdminsPanel, type AdminRow } from "@/components/admins/admins-panel";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Notice, PageHeader } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Kpi } from "@/components/ui/kpi";
import { CollectionExpenseChart, RemittanceChart } from "@/components/overview/month-charts";
import { StatusControl } from "@/components/institutions/status-control";
import type { InstitutionProfile, InstitutionRow, MonthPoint } from "@/lib/institution-data";
import { formatDate, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export type InstitutionDetailData = {
  inst: InstitutionProfile; row: InstitutionRow; available: string; months: MonthPoint[];
  admins: AdminRow[]; emailMode: "link" | "smtp"; locale: Locale; year: number; today: string; created?: boolean;
};

/** Super Admin → one institution: status, money (this year + all-time dues), monthly charts, profile, admins.
 *  Pure view: the page loads the data; the dev preview passes samples. Read-only except status and admins. */
export function InstitutionDetailView({ inst, row, available, months, admins, emailMode, locale, year, today, created }: InstitutionDetailData) {
  const t = useTranslations("institution");
  const name = institutionName(inst, locale);
  const active = inst.status === "active";
  const none = <span className="muted">{t("notSet")}</span>;
  const item = (label: string, value: ReactNode, hint?: ReactNode) => (
    <div className="tr"><div><b>{label}</b>{hint && <span className="hint">{hint}</span>}</div><div className="tv">{value}</div></div>
  );

  return (
    <>
      <div><ButtonLink href="/institutions" variant="ghost" size="sm" icon="chevleft">{t("back")}</ButtonLink></div>
      <PageHeader title={name} keepTitle
        sub={<>{inst.code} · {active ? <Chip tone="ok">{t("active")}</Chip> : <Chip tone="nt">{t("inactive")}</Chip>}</>}
        actions={<StatusControl id={inst.id} name={name} status={inst.status} />} />

      {created && (
        <Notice tone="ok" action={<ButtonLink href="#admins" size="sm">{t("createdAction")}</ButtonLink>}>{t("created", { name })}</Notice>
      )}
      {!active && (
        <Notice tone="wn">{t("inactiveNote")}{inst.status_reason ? <> {t("reasonWas", { reason: inst.status_reason })}</> : null}</Notice>
      )}

      <div className="row kpis">
        <Kpi label={t("kpi.collections", { year: String(year) })} value={row.collections} icon="up" short
          sub={t("kpi.payments", { n: row.paymentsCount.toLocaleString("en-IN"), count: row.paymentsCount })} />
        <Kpi label={t("kpi.expenses", { year: String(year) })} value={row.expenses} icon="down" short />
        <Kpi label={t("kpi.received", { year: String(year) })} value={row.approved} icon="check" tone="ok" short sub={t("kpi.receivedSub")} />
        <Kpi label={t("kpi.pending")} value={row.pending} icon="clock" tone="wn" short
          sub={t("kpi.pendingSub", { n: String(row.pendingCount), count: row.pendingCount })} />
        <Kpi label={t("kpi.dues")} value={row.outstanding} icon="clock" tone="er" short
          sub={t("kpi.duesSub", { n: row.owing.toLocaleString("en-IN"), count: row.owing })} />
        <Kpi label={t("kpi.available")} value={available} icon="wallet" short sub={t("kpi.availableSub")} />
        <Kpi label={t("kpi.students")} value={row.studentsTotal.toLocaleString("en-IN")} money={false} icon="users"
          sub={t("kpi.studentsSub", { n: row.studentsActive.toLocaleString("en-IN") })} />
      </div>

      <div className="row" style={{ alignItems: "stretch" }}>
        <CollectionExpenseChart points={months} year={year} today={today} sub={t("chartSub", { year: String(year) })} />
        <RemittanceChart points={months} year={year} today={today} pending={row.pending} />
      </div>

      <div className="row det-grid">
        <section className="cd sec" aria-labelledby="inst-profile">
          <div className="sh1" id="inst-profile">{t("profile")}</div>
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
        </section>
        <div id="admins" className="det-admins">
          <AdminsPanel institutionId={inst.id} institutionName={name} admins={admins} emailMode={emailMode} />
        </div>
      </div>
    </>
  );
}
