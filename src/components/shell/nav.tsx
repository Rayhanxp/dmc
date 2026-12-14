"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logout } from "@/actions/auth";
import { Icon } from "@/components/ui/icons";
import { ThemeChoices } from "@/components/ui/theme-toggle";
import { isActive, type NavGroup, type NavItem } from "./types";

/** Sidebar links. On tablets only the icons show, so each link carries its label as title + aria-label. */
export function SidebarNav({ groups, cta }: { groups: NavGroup[]; cta?: NavItem }) {
  const path = usePathname();
  return (
    <nav aria-label="প্রধান মেনু" style={{ display: "contents" }}>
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
            <span key={n.href} className="ni soon" aria-disabled="true" title={`${n.label} — শীঘ্রই`}>
              <Icon name={n.icon} /><span className="lbl">{n.label}</span><span className="soon-t">শীঘ্রই</span>
            </span>
          ) : (
            <Link key={n.href} href={n.href} className={`ni ${isActive(path, n.href) ? "on" : ""}`} title={n.label}
              aria-label={n.badge ? `${n.label} (${n.badge} অপেক্ষমাণ)` : n.label} aria-current={isActive(path, n.href) ? "page" : undefined}>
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
  const path = usePathname();
  const hit = [...extra, ...groups.flatMap((g) => g.items)].find((n) => isActive(path, n.href));
  return <span className={className}>{hit?.label ?? ""}</span>;
}

/**
 * Phone navigation: fixed bottom tab bar (3 tabs + More). "More" opens a bottom sheet with every other
 * page, the theme choice and sign-out. `menuButton` renders the topbar hamburger that opens the same sheet.
 */
export function MobileNav({ groups, tabs, cta }: { groups: NavGroup[]; tabs: NavItem[]; cta?: NavItem }) {
  const path = usePathname();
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
      <nav className="tabbar" aria-label="মোবাইল মেনু">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} className={`tab ${isActive(path, t.href) ? "on" : ""}`} aria-current={isActive(path, t.href) ? "page" : undefined}>
            <Icon name={t.icon} /><span>{t.label}</span>
          </Link>
        ))}
        <button type="button" className={`tab ${moreOn || open ? "on" : ""}`} aria-haspopup="dialog" aria-expanded={open}
          onClick={(e) => { opener.current = e.currentTarget; setOpen(true); }}>
          <Icon name="menu" /><span>More</span>
        </button>
      </nav>
      {open && (
        <>
          <div className="sheet-scrim" onClick={() => setOpen(false)} />
          <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label="আরও মেনু">
            <div className="grip" aria-hidden />
            {rest.map((n) => n.ready === false ? (
              <span key={n.href} className="li soon" aria-disabled="true"><Icon name={n.icon} />{n.label}<small>শীঘ্রই</small></span>
            ) : (
              <Link key={n.href} href={n.href} className={isActive(path, n.href) ? "on" : ""} aria-current={isActive(path, n.href) ? "page" : undefined}>
                <Icon name={n.icon} />{n.label}{!!n.badge && <span className="nb" style={{ marginLeft: "auto" }}>{n.badge}</span>}
              </Link>
            ))}
            <hr />
            <div role="radiogroup" aria-label="থিম"><ThemeChoices itemRole="radio" className="li" /></div>
            <hr />
            <form action={logout}><button type="submit" className="li" style={{ color: "var(--er)" }}><Icon name="logout" />লগআউট</button></form>
          </div>
        </>
      )}
    </>
  );
}

/** Topbar hamburger (phone, Super Admin): opens the same "More" sheet. */
export function MenuButton() {
  return (
    <button type="button" className="ib" aria-label="মেনু খুলুন" onClick={() => window.dispatchEvent(new Event("kosh:open-menu"))}>
      <Icon name="menu" />
    </button>
  );
}
