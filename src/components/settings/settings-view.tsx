import Link from "next/link";
import { useTranslations } from "next-intl";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { ThemeSegment } from "@/components/ui/theme-toggle";
import { EmptyState, PageHeader } from "@/components/ui/feedback";
import { DataTable, ListRow } from "@/components/ui/table";
import { SecuritySection } from "@/components/settings/security-section";
import { formatBDTFixed } from "@/lib/money";
import { formatDateTime, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export type AuditItem = {
  id: string; action: string; createdAt: string; actor: string | null;
  institution: { name: string; name_bn: string | null } | null; amount: string | number | null; ref: string | null;
};

export type SettingsData = {
  locale: Locale; name: string; email: string | null; lastChanged: string | null;
  audit: AuditItem[] | null; /** null = the log could not be loaded */
  auditHref?: string;
};

/**
 * Super Admin settings (design/SA-Settings.dc.html). Only settings that actually do something are shown:
 * account (read-only for now), language and theme, security, the fixed platform rules, and the latest audit entries.
 * Not shown until they exist: two-step verification (Phase 2b), notifications and the proof-of-payment rule (Phase 7),
 * receipts and data export (Reports, 4c), editing your name (profiles plan).
 */
export function SettingsView({ locale, name, email, lastChanged, audit, auditHref = "/audit-logs" }: SettingsData) {
  const t = useTranslations("settings");
  const ta = useTranslations("audit");
  const action = (a: string) => (ta.has(`actions.${a}` as never) ? ta(`actions.${a}` as never) : a);
  const kv = (label: string, value: React.ReactNode, hint?: string) => (
    <div className="tr"><div><b>{label}</b>{hint && <span className="hint">{hint}</span>}</div><div className="tv">{value}</div></div>
  );
  return (
    <>
      <PageHeader title={t("title")} sub={t("sub")} />
      <div className="st-grid">
        <nav className="sn" aria-label={t("sectionsAria")}>
          <a href="#account">{t("account.title")}</a>
          <a href="#security">{t("security")}</a>
          <a href="#platform">{t("platform.title")}</a>
          <a href="#audit">{t("audit.title")}</a>
        </nav>
        <div className="st-body">
          <section id="account" className="cd sec">
            <div className="sh1">{t("account.title")}</div>
            <div>
              {kv(t("account.name"), name)}
              {kv(t("account.email"), email ?? "—")}
              {kv(t("account.role"), t("account.roleValue"), t("account.roleHint"))}
              <div className="tr"><div><b>{t("account.language")}</b><span className="hint">{t("account.languageHint")}</span></div><LanguageToggle /></div>
              <div className="tr"><div><b>{t("account.theme")}</b><span className="hint">{t("account.themeHint")}</span></div><ThemeSegment /></div>
            </div>
            <p className="hint" style={{ margin: 0 }}>{t("account.nameLater")}</p>
          </section>

          <div id="security" className="st-anchor"><SecuritySection lastChanged={lastChanged} /></div>

          <section id="platform" className="cd sec">
            <div><div className="sh1">{t("platform.title")}</div><div className="hint">{t("platform.sub")}</div></div>
            <div>
              {kv(t("platform.currency"), t("platform.currencyValue"))}
              {kv(t("platform.timezone"), t("platform.timezoneValue"), t("platform.timezoneHint"))}
              {kv(t("platform.grouping"), <span className="num">{formatBDTFixed("1234567")}</span>, t("platform.groupingHint"))}
              {kv(t("platform.digits"), t("platform.digitsValue"))}
              {kv(t("platform.week"), t("platform.weekValue"))}
              {kv(t("platform.code"), t("platform.codeValue"), t("platform.codeHint"))}
              {kv(t("platform.money"), t("platform.moneyValue"), t("platform.moneyHint"))}
            </div>
          </section>

          <section id="audit" className="cd clip st-anchor">
            <div className="st-audit-hd">
              <div><div className="sh1">{t("audit.title")}</div><div className="hint">{t("audit.sub")}</div></div>
              <Link className="bt" href={auditHref}>{t("audit.open")}</Link>
            </div>
            {audit === null ? <EmptyState icon="alert" title={ta("loadError")} />
              : <DataTable caption={t("audit.title")} rows={audit} rowKey={(r) => r.id}
                state={audit.length === 0 ? { kind: "empty", icon: "shield", title: ta("empty") } : undefined}
                mobile={(r) => <ListRow title={action(r.action)} meta={<>{formatDateTime(r.createdAt, locale)} · {r.actor ?? "—"}</>}
                  end={r.amount !== null ? formatBDTFixed(r.amount) : undefined} />}
                columns={[
                  { key: "w", header: t("audit.when"), width: "20%", cell: (r) => <span className="nw">{formatDateTime(r.createdAt, locale)}</span> },
                  { key: "a", header: t("audit.who"), width: "20%", cell: (r) => r.actor ?? "—" },
                  { key: "x", header: t("audit.action"), width: "25%", cell: (r) => action(r.action) },
                  { key: "t", header: t("audit.target"), width: "35%", cell: (r) => [r.ref, r.institution ? institutionName(r.institution, locale) : null,
                    r.amount !== null ? formatBDTFixed(r.amount) : null].filter(Boolean).join(" · ") || "—" },
                ]} />}
          </section>
        </div>
      </div>
    </>
  );
}
