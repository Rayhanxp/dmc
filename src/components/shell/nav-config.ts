import type { NavGroup, NavItem } from "./types";

// One place for both navs (layouts + dev previews). `ready: false` = shown as "শীঘ্রই", not clickable.

export function superAdminNav(pending: number, home = "/overview"): { groups: NavGroup[]; tabs: NavItem[] } {
  return {
    groups: [
      { items: [
        { href: home, label: "Overview", icon: "dashboard" },
        { href: "/institutions", label: "Institutions", icon: "building" },
        { href: "/students-all", label: "Students", icon: "student", ready: false },
        { href: "/financial-overview", label: "Financial Overview", icon: "chart", ready: false },
        { href: "/payments", label: "Payment Submissions", icon: "send", badge: pending },
        { href: "/income-expenses", label: "Income & Expenses", icon: "swap", ready: false },
        { href: "/reports", label: "Reports", icon: "report" },
      ] },
      { label: "Manage", items: [
        { href: "/admins", label: "Admin Management", icon: "users", ready: false },
        { href: "/audit-logs", label: "Audit log", icon: "shield" },
        { href: "/settings", label: "Settings", icon: "settings", ready: false },
      ] },
    ],
    tabs: [
      { href: home, label: "Overview", icon: "dashboard" },
      { href: "/institutions", label: "Institutions", icon: "building" },
      { href: "/payments", label: "Payments", icon: "send" },
    ],
  };
}

export function institutionNav(home = "/dashboard"): { groups: NavGroup[]; tabs: NavItem[]; cta: NavItem } {
  return {
    cta: { href: "/collect", label: "Collect fee", icon: "collect" },
    groups: [
      { items: [
        { href: home, label: "Dashboard", icon: "dashboard" },
        { href: "/students", label: "Students", icon: "student" },
        { href: "/fees", label: "Fee Management", icon: "receipt" },
        { href: "/dues", label: "Student Dues", icon: "clock", ready: false },
      ] },
      { label: "Money", items: [
        { href: "/income-expense", label: "Income & Expense", icon: "swap" },
        { href: "/submissions", label: "Submit Payment", icon: "send" },
        { href: "/statements", label: "Reports", icon: "report" },
      ] },
      { label: "Account", items: [
        { href: "/audit", label: "Audit log", icon: "shield" },
        { href: "/settings", label: "Settings", icon: "settings", ready: false },
      ] },
    ],
    tabs: [
      { href: home, label: "Home", icon: "home" },
      { href: "/students", label: "Students", icon: "student" },
      { href: "/collect", label: "Collect", icon: "collect" },
    ],
  };
}
