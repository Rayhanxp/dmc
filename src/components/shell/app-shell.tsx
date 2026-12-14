import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";
import { MenuButton, MobileNav, PageTitle, SidebarNav } from "./nav";
import type { NavGroup, NavItem } from "./types";
import { UserMenu } from "./user-menu";

type Common = { groups: NavGroup[]; tabs: NavItem[]; user: { name: string; role: string; email?: string }; children: ReactNode };

/**
 * Super Admin shell: dark navy sidebar, "Owner console", institution context, money-rule note.
 * ≥1200px full sidebar · 760–1199 icon rail · <760 top bar + bottom tabs.
 */
export function SuperAdminShell({ groups, tabs, user, institutionCount, children }: Common & { institutionCount: number }) {
  return (
    <ToastProvider>
      <div className="app sa">
        <aside className="sb">
          <div className="brand"><div className="lo" aria-hidden>K</div><div className="tt"><b>Kosh</b><span>Owner console</span></div></div>
          <div className="ctx"><Icon name="building" /><span>All institutions</span><span className="num">{institutionCount}</span></div>
          <SidebarNav groups={groups} />
          <div style={{ flex: 1 }} />
          <div className="note">
            <b><Icon name="lock" />Money rule</b>
            <span>শুধু approved remittance-ই প্রাপ্ত হিসেবে গোনা হয়। আপনার কাছে পাঠানো টাকা কখনো সম্মিলিত আয়ে যোগ হয় না।</span>
          </div>
        </aside>
        <div className="mn">
          <header className="tb">
            <div className="mob"><MenuButton /><PageTitle groups={groups} className="mob-t" /></div>
            <div className="ttl desk"><PageTitle groups={groups} /></div>
            <div className="sp" />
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
export function InstitutionShell({ groups, tabs, user, institution, cta, children }: Common & {
  institution: { name: string; code: string }; cta: NavItem;
}) {
  return (
    <ToastProvider>
      <div className="app ia">
        <aside className="sb">
          <div className="brand"><Avatar name={institution.name} size="lg" /><div className="tt"><b>{institution.name}</b><span>{institution.code} · Admin console</span></div></div>
          <SidebarNav groups={groups} cta={cta} />
          <div style={{ flex: 1 }} />
          <div className="note">
            <b><Icon name="shield" />Your data only</b>
            <span>আপনি শুধু {institution.name}-এর তথ্য দেখতে ও বদলাতে পারেন। অন্য প্রতিষ্ঠান আপনার কাছে অদৃশ্য।</span>
          </div>
        </aside>
        <div className="mn">
          <header className="tb">
            <div className="mob"><Avatar name={institution.name} /><div className="inst"><b>{institution.name}</b><span>Admin</span></div></div>
            <div className="ttl desk"><PageTitle groups={groups} extra={[cta]} /></div>
            <div className="sp" />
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
