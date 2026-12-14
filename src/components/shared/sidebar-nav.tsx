"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/icons";

export type NavItem = { href: string; label: string; icon: IconName; ready?: boolean; badge?: number };
export type NavGroup = { label?: string; items: NavItem[] };

const active = (path: string, href: string) => path === href || path.startsWith(href + "/");

export function SidebarNav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  return (
    <>
      {groups.map((g, i) => (
        <div key={i} style={{ display: "contents" }}>
          {g.label && <div className="sl">{g.label}</div>}
          {g.items.map((n) => n.ready === false ? (
            <span key={n.href} className="ni soon" aria-disabled="true"><Icon name={n.icon} /><span>{n.label}</span><small>শীঘ্রই</small></span>
          ) : (
            <Link key={n.href} href={n.href} className={`ni ${active(path, n.href) ? "on" : ""}`}>
              <Icon name={n.icon} /><span>{n.label}</span>{!!n.badge && <span className="nb">{n.badge}</span>}
            </Link>
          ))}
        </div>
      ))}
    </>
  );
}

export function MobileNav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const items = groups.flatMap((g) => g.items).filter((n) => n.ready !== false);
  return <nav className="mnav" aria-label="Menu">{items.map((n) => <Link key={n.href} href={n.href} className={active(path, n.href) ? "on" : ""}>{n.label}</Link>)}</nav>;
}

export function PageTitle({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const hit = groups.flatMap((g) => g.items).find((n) => active(path, n.href));
  return <div style={{ fontWeight: 600, fontSize: 14 }}>{hit?.label ?? ""}</div>;
}
