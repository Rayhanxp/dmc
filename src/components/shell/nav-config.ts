import type messages from "@/i18n/messages/bn.json";
import type { NavGroup, NavItem } from "./types";

/** The "nav" translator from getTranslations("nav") (server) — labels are resolved before they reach the client. */
export type NavT = (key: keyof (typeof messages)["nav"]) => string;

// One place for both navs (layouts + dev previews). `ready: false` = shown as "coming soon", not clickable.

export function superAdminNav(t: NavT, pending: number, home = "/overview"): { groups: NavGroup[]; tabs: NavItem[] } {
  return {
    groups: [
      { items: [
        { href: home, label: t("overview"), icon: "dashboard" },
        { href: "/institutions", label: t("institutions"), icon: "building" },
        { href: "/students-all", label: t("students"), icon: "student", ready: false },
        { href: "/financial-overview", label: t("financialOverview"), icon: "chart", ready: false },
        { href: "/payments", label: t("paymentSubmissions"), icon: "send", badge: pending },
        { href: "/income-expenses", label: t("incomeExpenses"), icon: "swap", ready: false },
        { href: "/reports", label: t("reports"), icon: "report" },
      ] },
      { label: t("manage"), items: [
        { href: "/admins", label: t("adminManagement"), icon: "users", ready: false },
        { href: "/audit-logs", label: t("auditLog"), icon: "shield" },
        { href: "/settings", label: t("settings"), icon: "settings", ready: false },
      ] },
    ],
    tabs: [
      { href: home, label: t("overview"), icon: "dashboard" },
      { href: "/institutions", label: t("institutions"), icon: "building" },
      { href: "/payments", label: t("payments"), icon: "send" },
    ],
  };
}

export function institutionNav(t: NavT, home = "/dashboard"): { groups: NavGroup[]; tabs: NavItem[]; cta: NavItem } {
  return {
    cta: { href: "/collect", label: t("collectFee"), icon: "collect" },
    groups: [
      { items: [
        { href: home, label: t("dashboard"), icon: "dashboard" },
        { href: "/students", label: t("students"), icon: "student" },
        { href: "/fees", label: t("feeManagement"), icon: "receipt" },
        { href: "/dues", label: t("studentDues"), icon: "clock", ready: false },
      ] },
      { label: t("money"), items: [
        { href: "/income-expense", label: t("incomeExpenses"), icon: "swap" },
        { href: "/submissions", label: t("submitPayment"), icon: "send" },
        { href: "/statements", label: t("reports"), icon: "report" },
      ] },
      { label: t("account"), items: [
        { href: "/audit", label: t("auditLog"), icon: "shield" },
        { href: "/settings", label: t("settings"), icon: "settings", ready: false },
      ] },
    ],
    tabs: [
      { href: home, label: t("home"), icon: "home" },
      { href: "/students", label: t("students"), icon: "student" },
      { href: "/collect", label: t("collect"), icon: "collect" },
    ],
  };
}
