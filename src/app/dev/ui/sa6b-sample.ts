// SAMPLE DATA FOR DEV PREVIEWS ONLY (/dev is a 404 in production). Never written to any database.
// Invented figures for the 6b Super Admin pages, so the screens can be compared with the approved mockups.
import type { AdminList, FinancialSummary, SaFinance, SaStudents } from "@/lib/sa-data";
import { SAMPLE_ROWS } from "./sa-sample";

const I = SAMPLE_ROWS;
const opt = I.map((r) => ({ id: r.id, name: r.name, name_bn: r.name_bn, code: r.code }));
const NAMES = ["Rahim Uddin", "Fatema Akter", "Sabbir Hossain", "Nusrat Jahan", "Mehedi Hasan", "Tania Sultana", "Arif Chowdhury", "Shirin Begum"];
const CLASSES: [string, string][] = [["HSC BMT 11", "এইচএসসি বিএমটি ১১"], ["SSC Voc 9", "এসএসসি ভোক ৯"], ["BA 1st year", "বিএ ১ম বর্ষ"], ["Diploma 2nd", "ডিপ্লোমা ২য়"]];

export function sampleStudents(empty = false): SaStudents {
  const rows = empty ? [] : NAMES.map((n, i) => ({
    id: `s${i}`, institutionId: I[i % 5].id, institution: { name: I[i % 5].name, name_bn: I[i % 5].name_bn, code: I[i % 5].code },
    code: `${String((i % 5) + 1).padStart(2, "0")}-26-${String(140 + i * 7).padStart(4, "0")}`, name: n, className: CLASSES[i % 4][0], classNameBn: CLASSES[i % 4][1],
    status: "active" as const,
    outstanding: ["4500.00", "0.00", "12000.00", "0.00", "2500.50", "18000.00", "0.00", "750.00"][i],
    lastPaidAt: i === 5 ? null : `2026-12-${String(15 - i).padStart(2, "0")}T05:00:00Z`, photo: null,
  }));
  return { rows, total: empty ? 0 : 1842, counts: empty ? { active: 0, inactive: 0, graduated: 0 } : { active: 1842, inactive: 96, graduated: 120 },
    totalDue: empty ? "0.00" : "1149500.00", studentsWithDue: empty ? 0 : 412, institutionsActive: empty ? 0 : 5, institutions: opt, classes: [] };
}

export function sampleSummary(empty = false): FinancialSummary {
  const rows = I.map((r, i) => ({ id: r.id, name: r.name, name_bn: r.name_bn, code: r.code, status: "active" as const,
    collections: empty ? "0.00" : r.collections, expenses: empty ? "0.00" : r.expenses, hqExpenses: empty ? "0.00" : ["120000.00", "45000.00", "80000.00", "0.00", "30000.00"][i],
    received: empty ? "0.00" : r.approved, cash: empty ? "0.00" : ["267500.00", "112500.00", "184500.50", "114000.00", "101800.50"][i],
    dues: empty ? "0.00" : r.outstanding, owing: empty ? 0 : r.owing }));
  const months = empty ? [] : ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((m, i) => ({
    month: m, collections: `${[512000, 498500, 601200, 544000, 590300, 478000, 652100, 620000, 701500, 588800, 675200, 402000][i]}.00`,
    expenses: `${[198000, 205500, 221000, 190300, 240800, 188000, 260500, 231000, 275000, 222400, 248900, 160200][i]}.00`,
  }));
  return { rows, months, total: empty ? { collections: "0.00", expenses: "0.00", hqExpenses: "0.00", received: "0.00", cash: "0.00", dues: "0.00", owing: 0 }
    : { collections: "6463500.50", expenses: "2408700.00", hqExpenses: "275000.00", received: "3340000.00", cash: "780301.00", dues: "1149500.00", owing: 323 } };
}

export function sampleFinance(empty = false): SaFinance {
  const E: [number, "expense" | "income", string, string | null, "institution" | "headquarters", string, boolean][] = [
    [0, "expense", "salary", "December salary, teaching staff", "institution", "182000.00", false],
    [2, "expense", "rent", "Campus rent, December", "headquarters", "45000.00", false],
    [1, "income", "donation", "Alumni association", "institution", "25000.00", false],
    [3, "expense", "utilities", "Electricity bill", "institution", "8450.50", false],
    [4, "expense", "maintenance", "Wrong amount", "institution", "12000.00", true],
    [0, "expense", "supplies", "Lab chemicals", "headquarters", "18500.00", false],
  ];
  const rows = empty ? [] : E.map(([n, kind, code, note, by, amount, voided], i) => ({ kind, id: `f${i}`, institutionId: I[n].id, institutionCode: I[n].code,
    date: `2026-12-${String(16 - i * 2).padStart(2, "0")}`, categoryCode: code, categoryName: null, note, paidBy: by, amount,
    status: voided ? "voided" as const : "confirmed" as const, recorder: by === "headquarters" ? "Super Admin" : NAMES[i] }));
  return { rows, total: empty ? 0 : 82, institutions: opt, categories: [],
    totals: empty ? { institution: "0.00", institutionCount: 0, hq: "0.00", hqCount: 0, income: "0.00", incomeCount: 0, totalExpenses: "0.00", counts: { all: 0, expense: 0, income: 0 } }
      : { institution: "1184500.00", institutionCount: 64, hq: "212000.00", hqCount: 6, income: "73500.00", incomeCount: 11, totalExpenses: "1396500.00", counts: { all: 82, expense: 71, income: 11 } } };
}

export const ME = "a0000000-0000-4000-8000-000000000001";
export function sampleAdmins(): AdminList {
  const inst = (n: number) => ({ id: I[n].id, code: I[n].code, name: I[n].name, name_bn: I[n].name_bn });
  const rows: AdminList["rows"] = [
    { id: ME, name: "Rayhan Owner", loginId: "S01", role: "super_admin", email: "owner@example.com", status: "active", reason: null, institution: null, lastSignInAt: "2026-12-17T08:20:00Z", avatar: null },
    { id: "a2", name: "Second Owner", loginId: "S02", role: "super_admin", email: "partner@example.com", status: "active", reason: null, institution: null, lastSignInAt: "2026-12-16T10:00:00Z", avatar: null },
    { id: "a3", name: "Kamal Hossain", loginId: "A00101", role: "institution_admin", email: "kamal@example.com", status: "active", reason: null, institution: inst(0), lastSignInAt: "2026-12-17T03:05:00Z", avatar: null },
    { id: "a4", name: "Nasima Begum", loginId: "A00201", role: "institution_admin", email: "nasima@example.com", status: "active", reason: null, institution: inst(1), lastSignInAt: "2026-12-12T06:00:00Z", avatar: null },
    { id: "a5", name: "Jahid Hasan", loginId: "A00301", role: "institution_admin", email: null, status: "invited", reason: null, institution: inst(2), lastSignInAt: null, avatar: null },
    { id: "a6", name: "Ruma Akter", loginId: "A00401", role: "institution_admin", email: "ruma@example.com", status: "active", reason: null, institution: inst(3), lastSignInAt: "2026-12-10T09:30:00Z", avatar: null },
    { id: "a7", name: "Old Accountant", loginId: "A00501", role: "institution_admin", email: "old@example.com", status: "inactive", reason: "Left the institution in November", institution: inst(4), lastSignInAt: "2026-11-02T09:30:00Z", avatar: null },
  ];
  return { rows, total: rows.length, counts: { all: 7, institution: 4, super: 2, inactive: 1 }, institutions: opt };
}
