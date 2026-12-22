import type { History, HistoryParams, HistoryRow, MonthView, SettlementMonth, SettlementPageData, Statement } from "@/lib/settlement-data";

// Invented figures for the dev previews of 6f (never written to any database). Whole taka only, so plain integer
// arithmetic is exact; the real pages get every amount and total from SQL.

const f = (n: number) => `${n}.00`;
type In = { col: number; inc: number; exp: number; sent: number; tagged: number; pend?: number; corr?: [number, number, number] };

// Jan..Dec 2026 for one institution. Each month: fees, other income, institution expenses, approved in the month,
// approved for the month's income (tag view).
const YEAR: In[] = [
  { col: 412000, inc: 3000, exp: 151000, sent: 250000, tagged: 250000 },
  { col: 398500, inc: 0, exp: 148200, sent: 240000, tagged: 250300 },
  { col: 405000, inc: 12000, exp: 162500, sent: 260000, tagged: 254500, corr: [1, 0, 1] },
  { col: 389000, inc: 0, exp: 140000, sent: 249000, tagged: 249000 },
  { col: 421500, inc: 5000, exp: 155500, sent: 271000, tagged: 271000 },
  { col: 401000, inc: 0, exp: 149000, sent: 252000, tagged: 252000 },
  { col: 377000, inc: 8000, exp: 160000, sent: 225000, tagged: 225000, corr: [0, 1, 0] },
  { col: 409000, inc: 0, exp: 151500, sent: 257500, tagged: 257500 },
  { col: 415500, inc: 2500, exp: 158000, sent: 260000, tagged: 260000 },
  { col: 398000, inc: 0, exp: 146000, sent: 252000, tagged: 230000 },
  { col: 402500, inc: 4000, exp: 150500, sent: 230000, tagged: 220000 },
  { col: 413500, inc: 0, exp: 160000, sent: 20000, tagged: 0, pend: 120000 },
];

export function sampleStatement(sample: boolean, year = 2026, thisMonth = "2026-12"): Statement {
  const zero = { income: "0.00", expenses: "0.00", net: "0.00", sent: "0.00", tagged: "0.00", remaining: "0.00", pendingTagged: "0.00" };
  const months: SettlementMonth[] = [];
  const opening = sample ? 185000 : 0;
  let bal = opening;
  const t = { income: 0, expenses: 0, net: 0, sent: 0, tagged: 0, remaining: 0, pend: 0 };
  const last = Number(thisMonth.slice(5, 7));
  for (let i = 0; i < last; i++) {
    const m = sample ? YEAR[i] : { col: 0, inc: 0, exp: 0, sent: 0, tagged: 0 };
    const income = m.col + m.inc, net = income - m.exp, closing = bal + net - m.sent, rem = net - m.tagged;
    months.push({
      month: `${year}-${String(i + 1).padStart(2, "0")}`, opening: f(bal), collections: f(m.col), otherIncome: f(m.inc), income: f(income),
      expenses: f(m.exp), net: f(net), sent: f(m.sent), closing: f(closing), tagged: f(m.tagged), remaining: f(rem),
      pendingTagged: f(m.pend ?? 0), voids: m.corr?.[0] ?? 0, reversals: m.corr?.[1] ?? 0, laterTagged: m.corr?.[2] ?? 0,
    });
    t.income += income; t.expenses += m.exp; t.net += net; t.sent += m.sent; t.tagged += m.tagged; t.remaining += rem; t.pend += m.pend ?? 0;
    bal = closing;
  }
  // remaining before the year + remaining in the year = Available (the invariant the SQL test checks).
  const before = bal - t.remaining;
  const pending = sample ? 120000 : 0;
  return {
    from: `${year}-01`, to: thisMonth, opening: f(opening), remainingBefore: f(before), months,
    totals: sample ? { income: f(t.income), expenses: f(t.expenses), net: f(t.net), sent: f(t.sent), tagged: f(t.tagged),
      remaining: f(t.remaining), pendingTagged: f(t.pend) } : zero,
    available: f(bal), pending: f(pending), canRemit: f(bal - pending),
  };
}

const R = (n: number, o: Partial<HistoryRow>): HistoryRow => ({
  id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`, psNo: `PS-DMC-001-${String(240 - n).padStart(6, "0")}`,
  institutionId: "00000000-0000-4000-8000-000000000001", instCode: "DMC-001", instName: "Dhaka Management College", instNameBn: "ঢাকা ম্যানেজমেন্ট কলেজ",
  amount: "250000.00", forMonth: "2026-11", tagged: true, method: "bank", reference: `TRX${900120 + n}`, paidOn: "2026-12-02", note: null,
  status: "approved", submittedAt: "2026-12-02T05:00:00Z", approvedAt: "2026-12-03T06:00:00Z", reviewNote: null, reversedAt: null,
  reversalReason: null, ...o,
});
const ROWS: HistoryRow[] = [
  R(1, { amount: "120000.00", forMonth: "2026-12", status: "pending", approvedAt: null, paidOn: "2026-12-18", method: "bkash", reference: "8K3JD72LQ" }),
  R(2, { amount: "20000.00", forMonth: "2026-10", paidOn: "2026-12-10", approvedAt: "2026-12-11T04:00:00Z", method: "cash", reference: null }),
  R(3, { amount: "220000.00", forMonth: "2026-11", paidOn: "2026-12-02" }),
  R(4, { amount: "15000.00", forMonth: "2026-11", status: "rejected", approvedAt: null, reviewNote: "Reference does not match the bank slip" }),
  R(5, { amount: "230000.00", forMonth: "2026-10", paidOn: "2026-11-03", approvedAt: "2026-11-04T05:00:00Z" }),
  R(6, { amount: "40000.00", forMonth: "2026-07", paidOn: "2026-07-21", approvedAt: "2026-07-22T05:00:00Z", status: "reversed",
    reversedAt: "2026-08-02T05:00:00Z", reversalReason: "Duplicate entry for the same transfer" }),
  R(7, { amount: "260000.00", forMonth: "2026-09", paidOn: "2026-10-02", approvedAt: "2026-10-03T05:00:00Z", method: "nagad", reference: "NG55102" }),
  R(8, { amount: "249000.00", forMonth: "2026-04", tagged: false, paidOn: "2026-04-28", approvedAt: "2026-04-29T05:00:00Z", reference: null, method: "cash" }),
];

export function sampleHistory(sample: boolean, p: HistoryParams, showInst = false): History {
  if (!sample) return { rows: [], count: 0, totalAmount: "0.00" };
  const rows = ROWS.filter((r) => (p.status === "all" || r.status === p.status)
    && (!p.month || (p.by === "for" ? r.forMonth === p.month : (r.approvedAt ?? "").startsWith(p.month))))
    .map((r, i) => (showInst && i % 2 ? { ...r, instCode: "WTI-002", instName: "Western Technical Institute", instNameBn: "ওয়েস্টার্ন টেকনিক্যাল ইনস্টিটিউট" } : r));
  const total = rows.filter((r) => r.status === "approved").reduce((s, r) => s + Number.parseInt(r.amount, 10), 0);
  return { rows, count: rows.length, totalAmount: f(total) };
}

export function samplePage(sample: boolean, hp: HistoryParams, month = "2026-12"): SettlementPageData {
  const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(Date.UTC(2026, 11 - i, 1)); return d.toISOString().slice(0, 7); });
  const window = Array.from({ length: 36 }, (_, i) => { const d = new Date(Date.UTC(2026, 11 - i, 1)); return d.toISOString().slice(0, 7); });
  return { st: sampleStatement(sample), month: window.includes(month) ? month : "2026-12", window, thisMonth: "2026-12", h: sampleHistory(sample, hp), hp, months };
}

const INSTS: [string, string, string | null, number][] = [
  ["Dhaka Management College", "DMC-001", "ঢাকা ম্যানেজমেন্ট কলেজ", 1], ["Western Technical Institute", "WTI-002", "ওয়েস্টার্ন টেকনিক্যাল ইনস্টিটিউট", 0.62],
  ["Victoria Technical College", "VTC-003", "ভিক্টোরিয়া টেকনিক্যাল কলেজ", 0.48],
  ["Valuka Business Management College", "VBM-004", "ভালুকা বিজনেস ম্যানেজমেন্ট কলেজ", 0.35],
  ["Uttara Management College", "UMC-005", "উত্তরা ম্যানেজমেন্ট কলেজ", 0.27],
];
export function sampleMonthView(sample: boolean, month = "2026-11"): MonthView {
  const rows = INSTS.map(([name, code, nameBn, k], i) => {
    const s = (n: number) => (sample ? Math.round(n * k / 100) * 100 : 0);
    // The last two had no activity this month (6i: they fold into one muted line); their cash just stays.
    const quiet = i >= 3 ? 0 : 1;
    const opening = s(185000), income = quiet * s(406500), expenses = quiet * s(150500), sent = quiet * s(230000), tagged = quiet * s(220000),
      pending = i === 0 && sample ? 120000 : 0;
    const net = income - expenses;
    return {
      id: `00000000-0000-4000-8000-00000000000${i + 1}`, name, nameBn, code, status: "active",
      opening: f(opening), income: f(income), expenses: f(expenses), net: f(net), sent: f(sent), closing: f(opening + net - sent),
      tagged: f(tagged), remaining: f(net - tagged), remainingBefore: "0.00", pending: f(pending), pendingTagged: "0.00", corrections: i === 2 && sample ? 2 : 0,
    };
  });
  const sum = (k: "opening" | "income" | "expenses" | "net" | "sent" | "closing" | "tagged" | "remaining" | "pending") =>
    f(rows.reduce((a, r) => a + Number.parseInt(r[k], 10), 0));
  return { month, rows, total: { opening: sum("opening"), income: sum("income"), expenses: sum("expenses"), net: sum("net"), sent: sum("sent"),
    closing: sum("closing"), tagged: sum("tagged"), remaining: sum("remaining"), pending: sum("pending") } };
}
