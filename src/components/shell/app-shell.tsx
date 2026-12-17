import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";
import { MenuButton, MobileNav, PageTitle, SidebarNav } from "./nav";
import type { NavGroup, NavItem } from "./types";
import { UserMenu } from "./user-menu";

type Common = { groups: NavGroup[]; tabs: NavItem[]; user: { name: string; role: string; email?: string; /** signed thumbnail URL */ avatar?: string | null }; children: ReactNode;
  /** CMS logo (033, platform_settings), signed URL; null = the "C" mark */ cmsLogo?: string | null };

/** The CMS mark: the uploaded logo, or the letter "C" when there is none. Decorative (the name is next to it). */
function CmsMark({ src, small }: { src?: string | null; small?: boolean }) {
  if (!src) return small ? null : <div className="lo" aria-hidden>C</div>;
  return <img className={small ? "lo-sm" : "lo lo-img"} src={src} alt="" width={small ? 16 : 36} height={small ? 16 : 36} decoding="async" />;
}

/**
 * Super Admin shell: light sidebar (dark surface in dark theme), CMS brand, institution context, money-rule note.
 * ≥1200px full sidebar · 760–1199 icon rail · <760 top bar + bottom tabs.
 */
export async function SuperAdminShell({ groups, tabs, user, institutionCount, children, cmsLogo }: Common & { institutionCount: number }) {
  const t = await getTranslations("shell");
  const tc = await getTranslations("common");
  return (
    <ToastProvider>
      <div className="app sa">
        <aside className="sb">
          <div className="brand"><CmsMark src={cmsLogo} /><div className="tt"><b>{tc("appName")}</b><span className="full">{tc("appFull")}</span></div></div>
          <div className="ctx"><Icon name="building" /><span>{t("allInstitutions")}</span><span className="num">{institutionCount}</span></div>
          <SidebarNav groups={groups} />
          <div style={{ flex: 1 }} />
          <div className="note">
            <b><Icon name="lock" />{t("moneyRuleTitle")}</b>
            <span>{t("moneyRuleBody")}</span>
          </div>
        </aside>
        <div className="mn">
          <header className="tb">
            <div className="mob"><MenuButton /><PageTitle groups={groups} className="mob-t" /></div>
            <div className="ttl desk"><PageTitle groups={groups} /></div>
            <div className="sp" />
            <span className="desk"><LanguageToggle /></span>
            <span className="desk"><ThemeToggle /></span>
            <span className="desk"><UserMenu {...user} /></span>
          </header>
          <main className="pg" id="main">{children}</main>
        </div>
        <MobileNav groups={groups} tabs={tabs} />
      </div>
    </ToastProvider>
  );
}

/** Institution Admin shell: light sidebar, "Collect fee" first, "Your data only" note. */
export async function InstitutionShell({ groups, tabs, user, institution, cta, children, cmsLogo }: Common & {
  institution: { name: string; code: string; /** signed logo URL */ logo?: string | null }; cta: NavItem;
}) {
  const t = await getTranslations("shell");
  const tc = await getTranslations("common");
  return (
    <ToastProvider>
      <div className="app ia">
        <aside className="sb">
          <div className="brand"><Avatar name={institution.name} size="lg" src={institution.logo} logo /><div className="tt"><b>{institution.name}</b><span>{t("adminConsole", { code: institution.code })}</span></div></div>
          <SidebarNav groups={groups} cta={cta} />
          <div style={{ flex: 1 }} />
          <div className="note">
            <b><Icon name="shield" />{t("yourDataTitle")}</b>
            <span>{t("yourDataBody", { name: institution.name })}</span>
          </div>
          <div className="sb-prod"><CmsMark src={cmsLogo} small /><span><b>{tc("appName")}</b> · {tc("appFull")}</span></div>
        </aside>
        <div className="mn">
          <header className="tb">
            <div className="mob"><Avatar name={institution.name} src={institution.logo} logo /><div className="inst"><b>{institution.name}</b><span>{t("admin")}</span></div></div>
            <div className="ttl desk"><PageTitle groups={groups} extra={[cta]} /></div>
            <div className="sp" />
            <span className="desk"><LanguageToggle /></span>
            <span className="desk"><ThemeToggle /></span>
            <span className="desk"><UserMenu {...user} /></span>
          </header>
          <main className="pg" id="main">{children}</main>
        </div>
        <MobileNav groups={groups} tabs={tabs} cta={cta} />
      </div>
    </ToastProvider>
  );
}
