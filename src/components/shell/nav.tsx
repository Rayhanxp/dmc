"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { logout } from "@/actions/auth";
import { Icon } from "@/components/ui/icons";
import { LanguageChoices } from "@/components/ui/language-toggle";
import { ThemeChoices } from "@/components/ui/theme-toggle";
import { isActive, type NavGroup, type NavItem } from "./types";

/** Dev previews (/dev/ui/*) render a real page under another URL; this tells the nav which page it stands for. Never set in production. */
const NavPath = createContext<string | null>(null);
export function NavPathOverride({ path, children }: { path: string; children: ReactNode }) {
  return <NavPath.Provider value={path}>{children}</NavPath.Provider>;
}
function useNavPath(): string {
  const override = useContext(NavPath);
  const path = usePathname();
  return override ?? path;
}

/** Sidebar links. On tablets only the icons show, so each link carries its label as title + aria-label. */
export function SidebarNav({ groups, cta }: { groups: NavGroup[]; cta?: NavItem }) {
  const path = useNavPath();
  const t = useTranslations("shell");
  const soon = useTranslations("common")("soon");
  return (
    <nav aria-label={t("mainMenu")} style={{ display: "contents" }}>
      {cta && (
        <Link href={cta.href} className={`ni cta ${isActive(path, cta.href) ? "on" : ""}`} title={cta.label} aria-label={cta.label}>
          <Icon name={cta.icon} /><span className="lbl">{cta.label}</span>
        </Link>
      )}
      {groups.map((g, i) => (
        <div key={i} style={{ display: "contents" }}>
          {g.label && <div className="sl">{g.label}</div>}
          {g.label && <div className="sl-gap" aria-hidden />}
          {g.items.map((n) => n.ready === false ? (
            <span key={n.href} className="ni soon" aria-disabled="true" title={t("soonTitle", { label: n.label })}>
              <Icon name={n.icon} /><span className="lbl">{n.label}</span><span className="soon-t">{soon}</span>
            </span>
          ) : (
            <Link key={n.href} href={n.href} className={`ni ${isActive(path, n.href) ? "on" : ""}`} title={n.label}
              aria-label={n.badge ? t("pendingBadge", { label: n.label, count: n.badge }) : n.label} aria-current={isActive(path, n.href) ? "page" : undefined}>
              <Icon name={n.icon} /><span className="lbl">{n.label}</span>
              {!!n.badge && <><span className="nb">{n.badge}</span><span className="nb-dot" aria-hidden /></>}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Name of the current page, from the nav config. */
export function PageTitle({ groups, extra = [], className }: { groups: NavGroup[]; extra?: NavItem[]; className?: string }) {
  const path = useNavPath();
  const hit = [...extra, ...groups.flatMap((g) => g.items)].find((n) => isActive(path, n.href));
  return <span className={className}>{hit?.label ?? ""}</span>;
}

/**
 * Phone navigation: fixed bottom tab bar (3 tabs + More). "More" opens a bottom sheet with every other
 * page, the theme choice and sign-out. `menuButton` renders the topbar hamburger that opens the same sheet.
 */
export function MobileNav({ groups, tabs, cta }: { groups: NavGroup[]; tabs: NavItem[]; cta?: NavItem }) {
  const path = useNavPath();
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const h = () => { opener.current = document.activeElement as HTMLElement; setOpen(true); };
    window.addEventListener("kosh:open-menu", h);
    return () => window.removeEventListener("kosh:open-menu", h);
  }, []);
  useEffect(() => {
    if (!open) return;
    sheet.current?.querySelector<HTMLElement>("a,button")?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; opener.current?.focus?.(); };
  }, [open]);

  const tabHrefs = new Set(tabs.map((t) => t.href));
  const rest = [...(cta && !tabHrefs.has(cta.href) ? [cta] : []), ...groups.flatMap((g) => g.items).filter((n) => !tabHrefs.has(n.href))];
  const moreOn = !tabs.some((t) => isActive(path, t.href)) && rest.some((n) => isActive(path, n.href));

  return (
    <>
      <nav className="tabbar" aria-label={t("shell.mobileMenu")}>
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} className={`tab ${isActive(path, t.href) ? "on" : ""}`} aria-current={isActive(path, t.href) ? "page" : undefined}>
            <Icon name={t.icon} /><span>{t.label}</span>
          </Link>
        ))}
        <button type="button" className={`tab ${moreOn || open ? "on" : ""}`} aria-haspopup="dialog" aria-expanded={open}
          onClick={(e) => { opener.current = e.currentTarget; setOpen(true); }}>
          <Icon name="menu" /><span>{t("shell.more")}</span>
        </button>
      </nav>
      {open && (
        <>
          <div className="sheet-scrim" onClick={() => setOpen(false)} />
          <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label={t("shell.moreMenu")}>
            <div className="grip" aria-hidden />
            {rest.map((n) => n.ready === false ? (
              <span key={n.href} className="li soon" aria-disabled="true"><Icon name={n.icon} />{n.label}<small>{t("common.soon")}</small></span>
            ) : (
              <Link key={n.href} href={n.href} className={isActive(path, n.href) ? "on" : ""} aria-current={isActive(path, n.href) ? "page" : undefined}>
                <Icon name={n.icon} />{n.label}{!!n.badge && <span className="nb" style={{ marginLeft: "auto" }}>{n.badge}</span>}
              </Link>
            ))}
            <hr />
            <div role="radiogroup" aria-label={t("theme.label")}><ThemeChoices itemRole="radio" className="li" /></div>
            <hr />
            <div role="radiogroup" aria-label={t("language.label")}><LanguageChoices itemRole="radio" className="li" /></div>
            <hr />
            <form action={logout}><button type="submit" className="li" style={{ color: "var(--er)" }}><Icon name="logout" />{t("shell.logout")}</button></form>
          </div>
        </>
      )}
    </>
  );
}

/** Topbar hamburger (phone, Super Admin): opens the same "More" sheet. */
export function MenuButton() {
  const t = useTranslations("shell");
  return (
    <button type="button" className="ib" aria-label={t("openMenu")} onClick={() => window.dispatchEvent(new Event("kosh:open-menu"))}>
      <Icon name="menu" />
    </button>
  );
}
