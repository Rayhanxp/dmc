import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CopyButton } from "@/components/ui/copy-button";
import { Chip } from "@/components/ui/chip";
import { PageHeader } from "@/components/ui/feedback";
import { DataTable, ListRow } from "@/components/ui/table";
import { formatBDTFixed, sumMoney } from "@/lib/money";
import type { Locale } from "@/i18n/config";
import type { ClassRow, SchoolSettings } from "@/lib/school-data";
import { className } from "./class-name";
import { MediaCard } from "@/components/media/media-card";
import { ClassButton, TemplateButton } from "./school-dialogs";
import { btnClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { NameButton } from "@/components/profile/name-button";
import type { InstitutionShell } from "@/lib/media/shell";

/**
 * Institution Admin → Settings (design/IA-Settings.dc.html): classes (create, rename, archive). Fee categories and each
 * class's default fees moved to Fee management (/fees, 6c); a small card and the class rows link there. Expense
 * categories live on Income & Expenses (a link card, 6d). My profile (6d): own name (editable), email read-only, picture.
 * The institution's info is read-only here (only the owner edits it). Receipts are still listed as "soon", not clickable.
 * Security links to the existing page. Pure view: every number comes from the loader (counts and dues from SQL).
 */
export function SchoolSettingsView({ data, locale, media, me, info }: { data: SchoolSettings; locale: Locale;
  /** Logo and own profile picture (media PR): signed URLs from the layout's cached call, so no extra query here. */
  media?: { instName: string; logo: string | null; userName: string; avatar: string | null };
  /** 6d: own name; 6g: admin ID + contact email (from the cached session). */ me?: { name: string; email: string | null; loginId: string | null };
  /** 6d: the institution's info, read-only (the layout's cached row). */ info?: InstitutionShell | null }) {
  const t = useTranslations("school.settings");
  const tm = useTranslations("media");
  const tf = useTranslations("school.fees");
  const tk = useTranslations("school.classes");
  const tp = useTranslations("profile");
  const ti = useTranslations("institution");
  const none = <span className="muted">{ti("notSet")}</span>;
  const item = (label: string, value: ReactNode) => <div className="tr"><div><b>{label}</b></div><div className="tv">{value}</div></div>;
  const feeById = new Map(data.feeTypes.map((f) => [f.id, f]));
  const classes = [...data.classes].sort((a, b) => Number(a.archived) - Number(b.archived));
  const status = (on: boolean) => (on ? <Chip tone="ok">{tf("active")}</Chip> : <Chip tone="nt">{tf("archived")}</Chip>);
  /** "2 fees · ৳ 3,500.00 monthly" — the monthly sum is exact (paisa), one-time fees are only counted. */
  const feeSummary = (c: ClassRow) => {
    if (c.fees.length === 0) return <span className="hint">{tk("noFees")}</span>;
    const monthly = c.fees.filter((x) => feeById.get(x.feeTypeId)?.frequency === "monthly").map((x) => x.amount);
    return <span>{tk("feeCount", { n: c.fees.length })}{monthly.length > 0 && <> · <span className="num nw">{formatBDTFixed(sumMoney(monthly))}</span> {tk("perMonth")}</>}</span>;
  };
  /** The class's default fees are edited on /fees (6c); the same dialog opens there. */
  const feesLink = (r: ClassRow) => (r.archived ? null
    : <Link href="/fees" className={btnClass({ size: "sm" })} aria-label={tk("feesAria", { name: className(r, locale) })}>{tk("fees")}</Link>);
  const soon = (label: string) => <span className="set-soon" aria-disabled="true">{label} <Chip tone="nt">{t("soon")}</Chip></span>;

  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <div className="set-grid">
        <nav className="set-nav" aria-label={t("sections")}>
          <Link href="/fees?tab=categories">{t("feeCategories")}</Link>
          <Link href="#classes">{t("classes")}</Link>
          <Link href="#expenses">{t("expenseCategories")}</Link>
          {soon(t("receipts"))}
          {info && <Link href="#institution">{t("institutionInfo")}</Link>}
          {media && <Link href="#logo">{tm("logoSection.title")}</Link>}
          {me && <Link href="#profile">{t("myProfile")}</Link>}
          {media && <Link href="#avatar">{tm("avatarSection.title")}</Link>}
          <Link href="/account/security">{t("security")}</Link>
        </nav>
        <div className="set-body">
          <section className="cd fm-moved" id="fees" aria-labelledby="set-fees">
            <div className="fm-moved-in">
              <Icon name="receipt" />
              <div><div className="ch1" id="set-fees">{tf("title")}</div><div className="sub">{t("feesMoved")}</div></div>
            </div>
            <Link href="/fees?tab=categories" className={btnClass({})}>{t("feesOpen")}<Icon name="arrowright" /></Link>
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
                  cell: (r) => <div className="row-actions">{feesLink(r)}<ClassButton row={r} /></div> },
              ]}
              mobile={(r) => <ListRow title={className(r, locale)}
                meta={<>{tk("studentsTitle", { a: r.activeStudents, n: r.totalStudents })} · <span className="num nw">{formatBDTFixed(r.outstanding)}</span> {tk("due")}
                  <br />{feeSummary(r)}{r.archived ? <> · {tf("archived")}</> : null}</>}
                end={<div className="row-actions">{feesLink(r)}<ClassButton row={r} /></div>} />} />
            <p className="hint sec-note">{tk("note")}</p>
          </section>
          <section className="cd fm-moved" id="expenses" aria-labelledby="set-expenses">
            <div className="fm-moved-in">
              <Icon name="down" />
              <div><div className="ch1" id="set-expenses">{t("expenseCategories")}</div><div className="sub">{t("expensesMoved")}</div></div>
            </div>
            <Link href="/income-expenses" className={btnClass({})}>{t("expensesOpen")}<Icon name="arrowright" /></Link>
          </section>

          {info && (
            <section className="cd sec" id="institution" aria-labelledby="set-institution">
              <div className="sh1" id="set-institution">{t("institutionInfo")}</div>
              <div>
                {item(ti("nameEn"), info.name)}
                {item(ti("nameBn"), info.name_bn ? <span lang="bn">{info.name_bn}</span> : none)}
                {item(ti("code"), <span className="num">{info.code}</span>)}
                {item(ti("address"), info.address ?? none)}
                {item(ti("phone"), info.phone ? <span className="num">{info.phone}</span> : none)}
                {item(ti("eiin"), info.eiin ? <span className="num">{info.eiin}</span> : none)}
                {item(ti("boardCode"), info.board_college_code ? <span className="num">{info.board_college_code}</span> : none)}
                {item(ti("established"), info.established_year ? <span className="num">{info.established_year}</span> : none)}
              </div>
              <div className="infob" role="note"><Icon name="lock" /><span>{t("infoAsk")}</span></div>
            </section>
          )}
          {media && <MediaCard kind="logo" name={media.instName} src={media.logo} />}
          {me && (
            <section className="cd sec" id="profile" aria-labelledby="set-profile">
              <div className="sh1" id="set-profile">{t("myProfile")}</div>
              <p className="hint">{t("myProfileSub")}</p>
              <div className="fgrid">
                <div className="fl"><span className="flb">{tp("fullName")}</span>
                  <div className="in ro">{me.name}</div><div className="ro-edit"><NameButton name={me.name} /></div></div>
                <div className="fl"><span className="flb">{tp("loginId")}</span>
                <div className="ro-id"><div className="in ro mono am-id">{me.loginId ?? "—"}</div>
                  {me.loginId && <CopyButton value={me.loginId} label={tp("copyId")} ariaLabel={tp("copyIdAria")} />}</div>
                <span className="hint">{tp("loginIdHint")}</span></div>
              <div className="fl"><span className="flb">{tp("email")}</span><div className="in ro">{me.email ?? "—"}</div>
                  <span className="hint">{tp("emailHint")}</span></div>
              </div>
            </section>
          )}
          {media && <MediaCard kind="avatar" name={media.userName} src={media.avatar} />}
        </div>
      </div>
    </>
  );
}
