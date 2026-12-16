import type { FinanceCategory, FinanceList, FinanceParams, FinanceRow, FinanceSummary } from "@/lib/finance-data";
import type { MySubmission } from "@/lib/submissions-data";

// Invented figures for the dev-only previews of Income & expenses, the SA Expenses tab and the remittance page
// (5.4). Never written to any database. The numbers add up: available = 412,000 + 15,000 − 86,500 − 260,000.

export const ME = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const SA = "00000000-0000-4000-8000-0000000000ff";

const id = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;
const CODES: [FinanceCategory["kind"], string][] = [
  ["expense", "salary"], ["expense", "rent"], ["expense", "utilities"], ["expense", "supplies"], ["expense", "maintenance"],
  ["expense", "transport"], ["expense", "events"], ["expense", "other"], ["income", "donation"], ["income", "rent_income"], ["income", "other"],
];
export const CATEGORIES: FinanceCategory[] = [
  ...CODES.map(([kind, code], i) => ({ id: id(i + 1), kind, code, name: null, active: true })),
  { id: id(20), kind: "expense", code: null, name: "Exam fees (board)", active: true },
  { id: id(21), kind: "expense", code: null, name: "পুরনো ক্যাটাগরি", active: false },
];

export const SUMMARY: FinanceSummary = {
  month: "2026-12", collections: "412000.00", otherIncome: "15000.00", expenses: "86500.00", approved: "260000.00",
  available: "80500.00", pending: "30000.00", cap: "50500.00", hqTotal: "45000.00", ownerNet: "215000.00",
  monthInstitution: "38500.00", monthInstitutionCount: 3, monthHq: "30000.00", monthHqCount: 1, monthTotal: "68500.00",
  monthIncome: "15000.00", monthIncomeCount: 1,
};
export const EMPTY_SUMMARY: FinanceSummary = {
  month: "2026-12", collections: "0.00", otherIncome: "0.00", expenses: "0.00", approved: "0.00", available: "0.00", pending: "0.00",
  cap: "0.00", hqTotal: "0.00", ownerNet: "0.00", monthInstitution: "0.00", monthInstitutionCount: 0, monthHq: "0.00", monthHqCount: 0,
  monthTotal: "0.00", monthIncome: "0.00", monthIncomeCount: 0,
};

const row = (n: number, r: Partial<FinanceRow> & Pick<FinanceRow, "kind" | "date" | "amount">): FinanceRow => ({
  id: id(40 + n), categoryCode: null, categoryName: null, note: null, paidBy: "institution", method: "cash", status: "confirmed",
  createdBy: ME, recorder: "Kamal Hossain", createdAt: `${r.date}T05:00:00Z`, voidedAt: null, voidedBy: null, voidReason: null, ...r,
});
export const ROWS: FinanceRow[] = [
  row(1, { kind: "expense", date: "2026-12-14", categoryCode: "salary", note: "Teacher salary – December (part)", amount: "25000.00" }),
  row(2, { kind: "expense", date: "2026-12-12", categoryCode: "rent", note: "Building rent, paid from head office", amount: "30000.00",
    paidBy: "headquarters", method: "bank", createdBy: SA, recorder: "Super Admin" }),
  row(3, { kind: "income", date: "2026-12-10", categoryCode: "donation", note: "প্রাক্তন শিক্ষার্থীদের অনুদান", amount: "15000.00", method: null }),
  row(4, { kind: "expense", date: "2026-12-08", categoryCode: "utilities", note: "Electricity bill (November)", amount: "8500.00",
    method: "bkash", createdBy: OTHER, recorder: "Farhana Akter" }),
  row(5, { kind: "expense", date: "2026-12-05", categoryCode: "supplies", note: "Printer paper and toner", amount: "5000.00", status: "voided",
    voidedAt: "2026-12-05T09:00:00Z", voidedBy: "Kamal Hossain", voidReason: "Duplicate entry, recorded twice" }),
  row(6, { kind: "expense", date: "2026-12-03", categoryName: "Exam fees (board)", note: "Board registration for 42 students", amount: "5000.00" }),
];
export const LIST: FinanceList = { rows: ROWS, total: ROWS.length };

export function params(sp: Record<string, string | undefined>): FinanceParams {
  const type = sp.type === "expense" || sp.type === "income" ? sp.type : "all";
  return { type, month: "2026-12", cat: null, by: null, page: 1 };
}
export function filtered(p: FinanceParams): FinanceList {
  const rows = ROWS.filter((r) => p.type === "all" || r.kind === p.type);
  return { rows, total: p.type === "all" ? LIST.total : rows.length };
}
export const MONTHS = Array.from({ length: 12 }, (_, i) => `2026-${String(12 - i).padStart(2, "0")}`);

const sub = (n: number, s: Partial<MySubmission> & Pick<MySubmission, "amount" | "status" | "submittedAt">): MySubmission => ({
  id: id(70 + n), psNo: `PS-0${150 - n}`, note: null, period: null, method: "bank", paidOn: s.submittedAt.slice(0, 10), reference: null,
  reviewedAt: null, reviewNote: null, reversal: null, ...s,
});
export const SUBMISSIONS: MySubmission[] = [
  sub(1, { amount: "30000.00", status: "pending", submittedAt: "2026-12-14T05:10:00Z", method: "bkash", reference: "8BX2KQ7TRE" }),
  sub(2, { amount: "90000.00", status: "approved", submittedAt: "2026-12-01T06:30:00Z", reference: "DBBL-55102", reviewedAt: "2026-12-02T04:00:00Z" }),
  sub(3, { amount: "50000.00", status: "rejected", submittedAt: "2026-11-20T09:45:00Z", reviewNote: "Reference does not match the bank statement" }),
  sub(4, { amount: "40000.00", status: "reversed", submittedAt: "2026-11-05T10:00:00Z", note: "নভেম্বরের প্রথম কিস্তি",
    reversal: { reason: "The money never reached our account; it was approved by mistake.", reversedAt: "2026-11-12T05:40:00Z" } }),
  sub(5, { amount: "170000.00", status: "approved", submittedAt: "2026-10-30T08:00:00Z", method: "cash", reviewedAt: "2026-10-31T04:00:00Z" }),
];
