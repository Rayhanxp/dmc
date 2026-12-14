import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/shared/app-shell";
import type { NavGroup } from "@/components/shared/sidebar-nav";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const { data: inst } = await supabase.from("institutions").select("name").eq("id", me.institutionId!).single();
  const groups: NavGroup[] = [
    { items: [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
      { href: "/students", label: "Students", icon: "student" },
      { href: "/fees", label: "Fees", icon: "receipt" },
    ] },
    { label: "Money", items: [
      { href: "/income-expense", label: "Income & Expense", icon: "swap" },
      { href: "/submissions", label: "Submit to HQ", icon: "send" },
      { href: "/statements", label: "Reports", icon: "report" },
    ] },
    { label: "Account", items: [
      { href: "/audit", label: "Audit log", icon: "shield" },
      { href: "/settings", label: "Settings", icon: "settings", ready: false },
    ] },
  ];
  return (
    <AppShell variant="institution" title={inst?.name ?? "Institution"} subtitle="Institution Admin" user={me.fullName} roleLabel="Institution Admin" groups={groups}
      cta={{ href: "/collect", label: "ফি আদায়" }}
      note={{ title: "Your data only", text: "আপনি শুধু নিজের প্রতিষ্ঠানের তথ্য দেখছেন।", icon: "shield" }}>
      {children}
    </AppShell>
  );
}
