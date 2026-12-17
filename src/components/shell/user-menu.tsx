"use client";
import { useTranslations } from "next-intl";
import { logout } from "@/actions/auth";
import { Avatar } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icons";
import { Menu } from "@/components/ui/menu";
import { LanguageChoices } from "@/components/ui/language-toggle";
import { ThemeChoices } from "@/components/ui/theme-toggle";

export function UserMenu({ name, role, email, avatar }: { name: string; role: string; email?: string; avatar?: string | null }) {
  const t = useTranslations();
  return (
    <Menu triggerClass="um" triggerLabel={t("shell.accountMenu", { name })} header={email}
      trigger={<><Avatar name={name} src={avatar} /><span className="who"><b>{name}</b><span>{role}</span></span><Icon name="chevdown" /></>}>
      <div className="mi-h" style={{ paddingTop: 2 }}>{t("theme.label")}</div>
      <ThemeChoices />
      <hr />
      <div className="mi-h">{t("language.label")}</div>
      <LanguageChoices />
      <hr />
      <form action={logout}><button type="submit" role="menuitem" className="danger"><Icon name="logout" />{t("shell.logout")}</button></form>
    </Menu>
  );
}
