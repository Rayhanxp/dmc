import Link from "next/link";
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import { PageHeader } from "@/components/ui/feedback";
import { DataTable, ListRow } from "@/components/ui/table";
import { formatBDTFixed, sumMoney } from "@/lib/money";
import type { Locale } from "@/i18n/config";
import type { ClassRow, FeeTypeRow, SchoolSettings } from "@/lib/school-data";
import { className, feeName, feeOtherName } from "./class-name";
import { MediaCard } from "@/components/media/media-card";
import { ClassButton, ClassFeesButton, FeeTemplateButton, FeeTypeButton, TemplateButton } from "./school-dialogs";

/**
 * Institution Admin → Settings (design/IA-Settings.dc.html): fee categories and classes, the two parts that work in
 * PR 5.1. Expense categories (PR 5.4), receipt (PR 5.3) and My profile (Phase 6) are listed as "soon", not clickable.
 * Security links to the existing page. Pure view: every number comes from the loader (counts and dues from SQL).
 */
export function SchoolSettingsView({ data, locale, media }: { data: SchoolSettings; locale: Locale;
  /** Logo and own profile picture (media PR): signed URLs from the layout's cached call, so no extra query here. */
  media?: { instName: string; logo: string | null; userName: string; avatar: string | null } }) {
  const t = useTranslations("school.settings");
  const tm = useTranslations("media");
  const tf = useTranslations("school.fees");
  const tk = useTranslations("school.classes");
  const assigned = new Set(data.assignedFeeTypes);
  const feeById = new Map(data.feeTypes.map((f) => [f.id, f]));
  const classes = [...data.classes].sort((a, b) => Number(a.archived) - Number(b.archived));
  const billing = (f: FeeTypeRow) => (f.frequency === "monthly" ? tf("monthly") : tf("oneTime"));
  const status = (on: boolean) => (on ? <Chip tone="ok">{tf("active")}</Chip> : <Chip tone="nt">{tf("archived")}</Chip>);
  /** "2 fees · ৳ 3,500.00 monthly" — the monthly sum is exact (paisa), one-time fees are only counted. */
  const feeSummary = (c: ClassRow) => {
    if (c.fees.length === 0) return <span className="hint">{tk("noFees")}</span>;
    const monthly = c.fees.filter((x) => feeById.get(x.feeTypeId)?.frequency === "monthly").map((x) => x.amount);
    return <span>{tk("feeCount", { n: c.fees.length })}{monthly.length > 0 && <> · <span className="num nw">{formatBDTFixed(sumMoney(monthly))}</span> {tk("perMonth")}</>}</span>;
  };
  const soon = (label: string) => <span className="set-soon" aria-disabled="true">{label} <Chip tone="nt">{t("soon")}</Chip></span>;

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <div className="set-grid">
        <nav className="set-nav" aria-label={t("sections")}>
          <Link href="#fees">{t("feeCategories")}</Link>
          <Link href="#classes">{t("classes")}</Link>
          {soon(t("expenseCategories"))}
          {soon(t("receipts"))}
          {media && <Link href="#logo">{tm("logoSection.title")}</Link>}
          {media && <Link href="#avatar">{tm("avatarSection.title")}</Link>}
          {soon(t("myProfile"))}
          <Link href="/account/security">{t("security")}</Link>
        </nav>
        <div className="set-body">
          <section className="cd clip" id="fees" aria-labelledby="set-fees">
            <div className="hd wrap">
              <div><div className="ch1" id="set-fees">{tf("title")}</div><div className="sub">{tf("sub")}</div></div>
              <div className="hd-actions"><FeeTemplateButton templates={data.feeTemplates} existing={data.feeTypes} /><FeeTypeButton /></div>
            </div>
            <DataTable caption={tf("title")} rows={data.feeTypes} rowKey={(r) => r.id}
              state={data.feeTypes.length === 0 ? { kind: "empty", icon: "receipt", title: tf("empty"), hint: tf("emptyHint") } : undefined}
              columns={[
                { key: "n", header: tf("colName"), rowHeader: true, cell: (r) => {
                  const other = feeOtherName(r, locale);
                  return <div><b>{feeName(r, locale)}</b>{other && <div className="hint" lang={locale === "bn" ? "en" : "bn"}>{other}</div>}</div>;
                } },
                { key: "b", header: tf("colBilling"), cell: (r) => <>{billing(r)}{r.admissionOnly && <div><Chip tone="pr">{tf("admissionOnly")}</Chip></div>}</> },
                { key: "d", header: tf("colDefault"), align: "right", cell: (r) => <span className="num nw">{formatBDTFixed(r.amount)}</span> },
                { key: "s", header: tf("colStatus"), cell: (r) => status(r.active) },
                { key: "a", header: <span className="sr-only">{tf("edit")}</span>, align: "right", width: "90px", cell: (r) => <FeeTypeButton row={r} assigned={assigned.has(r.id)} /> },
              ]}
              mobile={(r) => <ListRow title={feeName(r, locale)} meta={<>{billing(r)}{r.admissionOnly ? <> · {tf("admissionOnly")}</> : null} · <span className="num nw">{formatBDTFixed(r.amount)}</span> · {r.active ? tf("active") : tf("archived")}</>}
                end={<FeeTypeButton row={r} assigned={assigned.has(r.id)} />} />} />
          </section>

          <section className="cd clip" id="classes" aria-labelledby="set-classes">
            <div className="hd wrap">
              <div><div className="ch1" id="set-classes">{tk("title")}</div><div className="sub">{tk("sub")}</div></div>
              <div className="hd-actions"><TemplateButton templates={data.templates} existing={data.classes.map((c) => c.name)} /><ClassButton /></div>
            </div>
            <DataTable caption={tk("title")} rows={classes} rowKey={(r) => r.id}
              rowClass={(r) => (r.archived ? "muted-row" : "")}
              state={classes.length === 0 ? { kind: "empty", icon: "student", title: tk("empty"), hint: tk("emptyHint") } : undefined}
              columns={[
                { key: "n", header: tk("colName"), rowHeader: true, cell: (r) => {
                  const other = locale === "bn" ? (r.name_bn ? r.name : null) : r.name_bn;
                  return <div><b>{className(r, locale)}</b>{other && <div className="hint" lang={locale === "bn" ? "en" : "bn"}>{other}</div>}</div>;
                } },
                { key: "l", header: tk("colLevel"), cell: (r) => (r.level ? tk(`levels.${r.level}` as "levels.ssc_voc") : <span className="hint">—</span>) },
                { key: "s", header: tk("colStudents"), align: "right", cell: (r) => <span className="num" title={tk("studentsTitle", { a: r.activeStudents, n: r.totalStudents })}>{r.activeStudents}<span className="hint"> / {r.totalStudents}</span></span> },
                { key: "d", header: tk("colDues"), align: "right", cell: (r) => <span className="num nw">{formatBDTFixed(r.outstanding)}</span> },
                { key: "f", header: tk("colFees"), cell: feeSummary },
                { key: "st", header: tf("colStatus"), cell: (r) => status(!r.archived) },
                { key: "a", header: <span className="sr-only">{tk("edit")}</span>, align: "right", width: "150px",
                  cell: (r) => <div className="row-actions"><ClassFeesButton row={r} feeTypes={data.feeTypes} /><ClassButton row={r} /></div> },
              ]}
              mobile={(r) => <ListRow title={className(r, locale)}
                meta={<>{tk("studentsTitle", { a: r.activeStudents, n: r.totalStudents })} · <span className="num nw">{formatBDTFixed(r.outstanding)}</span> {tk("due")}
                  <br />{feeSummary(r)}{r.archived ? <> · {tf("archived")}</> : null}</>}
                end={<div className="row-actions"><ClassFeesButton row={r} feeTypes={data.feeTypes} /><ClassButton row={r} /></div>} />} />
            <p className="hint sec-note">{tk("note")}</p>
          </section>
          {media && <MediaCard kind="logo" name={media.instName} src={media.logo} />}
          {media && <MediaCard kind="avatar" name={media.userName} src={media.avatar} />}
        </div>
      </div>
    </>
  );
}
