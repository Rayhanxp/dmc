import Link from "next/link";
import { logout } from "@/actions/auth";
import { MobileNav, PageTitle, SidebarNav, type NavGroup } from "@/components/shared/sidebar-nav";
import { Icon } from "@/components/ui/icons";
import type { ReactNode } from "react";

export type { NavItem } from "@/components/shared/sidebar-nav";

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

export function AppShell({ variant, title, subtitle, user, roleLabel, groups, cta, note, children }: {
  variant: "super" | "institution"; title: string; subtitle: string; user: string; roleLabel: string;
  groups: NavGroup[]; cta?: { href: string; label: string }; note: { title: string; text: string; icon: "lock" | "shield" }; children: ReactNode;
}) {
  const light = variant === "institution";
  return (
    <div className="app">
      <aside className={`sb ${light ? "light" : ""}`}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 8px 14px" }}>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: "linear-gradient(135deg,#6366F1,#3B2FC9)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 600 }}>K</div>
          <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.2, minWidth: 0 }}>
            <b style={{ fontSize: 15, color: light ? "var(--tx)" : "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</b>
            <span style={{ fontSize: 11.5, color: light ? "var(--mu)" : "#7F8AB3" }}>{subtitle}</span>
          </div>
        </div>
        {cta && <Link href={cta.href} className="bt p" style={{ margin: "2px 0 8px" }}><Icon name="receipt" />{cta.label}</Link>}
        <SidebarNav groups={groups} />
        <div style={{ flex: 1 }} />
        <div style={{ border: `1px solid ${light ? "var(--bd)" : "rgba(255,255,255,.1)"}`, borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: light ? "var(--tx)" : "#fff" }}>
            <span style={{ color: light ? "var(--ok)" : "#86EFAC", display: "inline-flex" }}><Icon name={note.icon} /></span><b>{note.title}</b>
          </div>
          <span style={{ color: light ? "var(--mu)" : "#B8C1E3", fontSize: 12 }}>{note.text}</span>
        </div>
      </aside>
      <div className="mn">
        <header className="tb">
          <PageTitle groups={groups} />
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span className="av">{initials(user)}</span>
            <div className="who" style={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
              <b style={{ fontSize: 13 }}>{user}</b><span className="hint">{roleLabel}</span>
            </div>
          </div>
          <form action={logout}><button className="bt">লগআউট</button></form>
        </header>
        <MobileNav groups={groups} />
        <main className="pg">{children}</main>
      </div>
    </div>
  );
}
