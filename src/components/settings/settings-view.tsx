import Link from "next/link";
import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { PageHeader } from "@/components/ui/feedback";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { DataTable, ListRow } from "@/components/ui/table";
import { SecuritySection } from "@/components/settings/security-section";
import { MediaCard } from "@/components/media/media-card";
import { NameButton } from "@/components/profile/name-button";
import { formatDateTime, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export type AuditPreviewRow = {
  id: string; at: string; who: string | null; action: string;
  inst: { name: string; name_bn: string | null } | null; ref: string | null;
};

/**
 * Super Admin → Settings (design/SA-Settings.dc.html), only what works today: account (own name editable since 6d;
 * email read-only; language), own picture, the CMS logo (6d),
 * security (password, sessions; two-step verification shown as "Soon"), the fixed platform defaults, and the newest
 * audit entries. Receipts, notifications and the remittance-document rule wait for Phase 7. Pure view.
 */
export function SettingsView({ name, email, loginId, lastChanged, audit, locale, avatar = null, platformLogo = null }: {
  name: string; email: string | null; loginId: string | null; lastChanged: string | null; audit: AuditPreviewRow[]; locale: Locale;
  /** own profile picture (signed thumbnail URL, from the layout's cached call) */ avatar?: string | null;
  /** 033: the CMS logo (signed URL, same cached call) */ platformLogo?: string | null;
}) {
  const t = useTranslations("settings");
  const tm = useTranslations("media");
  const tp = useTranslations("profile");
  const ta = useTranslations("audit");
  const action = (a: string) => (ta.has(`actions.${a}` as never) ? ta(`actions.${a}` as never) : a);
  const ro = (label: string, value: string, hint?: string) => (
    <div className="fl"><span className="flb">{label}</span><div className="in ro">{value}</div>{hint && <span className="hint">{hint}</span>}</div>
  );
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <div className="set-grid">
        <nav className="set-nav" aria-label={t("sections")}>
          <Link href="#account">{t("account")}</Link>
          <Link href="#avatar">{tm("avatarSection.title")}</Link>
          <Link href="#platform-logo">{tm("platformSection.title")}</Link>
          <Link href="#security">{t("security")}</Link>
          <Link href="#platform">{t("platform")}</Link>
          <Link href="#audit">{t("audit")}</Link>
        </nav>
        <div className="set-body">
          <section className="cd sec" id="account" aria-labelledby="set-account">
            <div className="sh1" id="set-account">{t("account")}</div>
            <div className="fgrid">
              <div className="fl"><span className="flb">{t("fullName")}</span>
                <div className="in ro">{name}</div><div className="ro-edit"><NameButton name={name} /></div></div>
<div className="fl"><span className="flb">{tp("loginId")}</span>
                <div className="ro-id"><div className="in ro mono am-id">{loginId ?? "—"}</div>
                  {loginId && <CopyButton value={loginId} label={tp("copyId")} ariaLabel={tp("copyIdAria")} />}</div>
                <span className="hint">{tp("loginIdHint")}</span></div>
              {ro(t("email"), email ?? "—", tp("emailHint"))}
              {ro(t("role"), t("roleValue"), t("roleHint"))}
              <div className="fl"><span className="flb">{t("language")}</span><div><LanguageToggle /></div><span className="hint">{t("languageHint")}</span></div>
            </div>
          </section>

          <MediaCard kind="avatar" name={name} src={avatar} />
          <MediaCard kind="platform" name="CMS" src={platformLogo} />

          <div id="security"><SecuritySection lastChanged={lastChanged} /></div>

          <section className="cd sec" id="platform" aria-labelledby="set-platform">
            <div className="sh1" id="set-platform">{t("platform")}</div>
            <div className="fgrid">
              {ro(t("currency"), `${t("currencyValue")} (৳)`)}
              {ro(t("timezone"), t("timezoneValue"))}
              {ro(t("grouping"), t("groupingValue"))}
            </div>
            <p className="hint">{t("platformFixed")}</p>
          </section>

          <section className="cd clip" id="audit" aria-labelledby="set-audit">
            <div className="hd">
              <div><div className="ch1" id="set-audit">{t("audit")}</div><div className="sub">{t("auditSub")}</div></div>
              <ButtonLink href="/audit-logs">{t("openLog")}</ButtonLink>
            </div>
            <DataTable caption={t("audit")} rows={audit} rowKey={(r) => r.id}
              state={audit.length === 0 ? { kind: "empty", icon: "shield", title: ta("empty") } : undefined}
              columns={[
                { key: "w", header: t("colWhen"), width: "22%", cell: (r) => <span className="nw">{formatDateTime(r.at, locale)}</span> },
                { key: "u", header: t("colWho"), width: "22%", cell: (r) => r.who ?? "—" },
                { key: "a", header: t("colAction"), width: "24%", cell: (r) => action(r.action) },
                { key: "t", header: t("colTarget"), width: "32%", cell: (r) => [r.ref, r.inst ? institutionName(r.inst, locale) : null].filter(Boolean).join(" · ") || "—" },
              ]}
              mobile={(r) => <ListRow title={action(r.action)} meta={<>{[r.who, r.ref, r.inst ? institutionName(r.inst, locale) : null].filter(Boolean).join(" · ")}
                <br />{formatDateTime(r.at, locale)}</>} />} />
          </section>
        </div>
      </div>
    </>
  );
}
