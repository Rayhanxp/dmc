import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { AuthCard } from "@/components/auth/auth-card";
import { SubmitButton } from "@/components/auth/submit-button";
import { NewPasswordForm } from "@/components/auth/password-form";
import { PageHeader } from "@/components/ui/feedback";
import { AdminsPreview, SecurityPreview } from "./previews";

export const metadata = { title: "Kosh · auth previews (dev)" };

// Dev only: Phase 2 screens with sample props. ?v=confirm|error|set|forgot|admins|link|security
export default async function Page({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v = "confirm" } = await searchParams;
  const [tl, tp, tf] = await Promise.all([getTranslations("links"), getTranslations("password"), getTranslations("forgot")]);
  const noop = async () => { "use server"; return {}; };
  if (v === "confirm") return (
    <AuthCard title={tl("confirmTitle")} subtitle={tl("confirmInvite")}>
      <form><SubmitButton label={tl("continue")} pendingLabel={tl("continuing")} /></form>
    </AuthCard>);
  if (v === "error") return (
    <AuthCard title={tl("errorTitle")}>
      <p role="alert" className="auth-err" style={{ marginBottom: 12 }}>{tl("errors.expired")}</p>
      <p className="auth-p">{tl("askSuperAdmin")}</p>
      <p className="auth-alt"><Link href="/login">{tl("backToLogin")}</Link></p>
    </AuthCard>);
  if (v === "set") return (
    <AuthCard title={tp("setTitle")} subtitle={tp("setSubtitle", { email: "nasrin@example.com" })}>
      <NewPasswordForm action={noop} submitLabel={tp("setSubmit")} />
    </AuthCard>);
  if (v === "forgot") return (
    <AuthCard title={tf("title")}>
      <p className="auth-p">{tf("linkModeBody")}</p><p className="auth-p">{tf("linkModeSuperAdmin")}</p>
      <p className="auth-alt"><Link href="/login">{tf("backToLogin")}</Link></p>
    </AuthCard>);
  const ts = await getTranslations("security");
  return (
    <SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0, "/dev/ui/auth")} institutionCount={5}
      user={{ name: "Super Admin", role: "Super Admin", email: "owner@example.com" }}>
      {v === "security"
        ? <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 760 }}><PageHeader title={ts("pageTitle")} sub={ts("pageSub", { email: "owner@example.com" })} /><SecurityPreview /></div>
        : <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 860 }}>
            <PageHeader title="Dhaka Management College" sub="DMC-001 · Motijheel, Dhaka" />
            <AdminsPreview showLink={v === "link"} />
          </div>}
    </SuperAdminShell>);
}
