import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/shared/app-shell";
import type { NavGroup } from "@/components/shared/sidebar-nav";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("super_admin");
  const supabase = await createClient();
  const { count } = await supabase.from("remittance_submissions").select("*", { count: "exact", head: true }).eq("status", "pending");
  const groups: NavGroup[] = [
    { items: [
      { href: "/overview", label: "Overview", icon: "dashboard" },
      { href: "/institutions", label: "Institutions", icon: "building" },
      { href: "/payments", label: "Payment Submissions", icon: "send", badge: count ?? 0 },
      { href: "/reports", label: "Reports", icon: "report" },
    ] },
    { label: "Manage", items: [
      { href: "/audit-logs", label: "Audit log", icon: "shield" },
      { href: "/settings", label: "Settings", icon: "settings", ready: false },
    ] },
  ];
  return (
    <AppShell variant="super" title="Kosh" subtitle="Owner console" user={me.fullName} roleLabel="Super Admin" groups={groups}
      note={{ title: "Money rule", text: "Remittance হলো অভ্যন্তরীণ স্থানান্তর — আয় নয়। Confirmed লেনদেন মোছা যায় না, শুধু void হয়।", icon: "lock" }}>
      {children}
    </AppShell>
  );
}
