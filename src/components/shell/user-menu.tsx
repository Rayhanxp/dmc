"use client";
import { logout } from "@/actions/auth";
import { Avatar } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Menu } from "@/components/ui/menu";
import { ThemeChoices } from "@/components/ui/theme-toggle";

export function UserMenu({ name, role, email }: { name: string; role: string; email?: string }) {
  return (
    <Menu triggerClass="um" triggerLabel={`অ্যাকাউন্ট মেনু: ${name}`} header={email}
      trigger={<><Avatar name={name} /><span className="who"><b>{name}</b><span>{role}</span></span><Icon name="chevdown" /></>}>
      <div className="mi-h" style={{ paddingTop: 2 }}>থিম</div>
      <ThemeChoices />
      <hr />
      <form action={logout}><button type="submit" role="menuitem" className="danger"><Icon name="logout" />লগআউট</button></form>
    </Menu>
  );
}
