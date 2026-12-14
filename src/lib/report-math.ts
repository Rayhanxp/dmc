// Pure report arithmetic (no server/DB imports) so it can be unit-tested directly with Node.
// Money is always exact: NUMERIC strings → BigInt paisa via src/lib/money.ts, never Number().
import { subMoney, sumMoney } from "./money.ts";

/** "2026-12" → "2027-01". */
export const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

export type MonthlyRow = { month: string; collections: string; other_income: string; expenses: string; net: string };

/**
 * Adds per-institution monthly rows into one row per month, exactly (BigInt paisa, never Number()).
 * Every month from..to is present, zero when empty. Money comes back as NUMERIC-style strings ("1234.50").
 */
export function sumMonthly(rows: { month: string; collections: string | number | null; other_income: string | number | null; expenses: string | number | null }[], from: string, to: string): MonthlyRow[] {
  const map = new Map<string, { collections: (string | number | null)[]; other_income: (string | number | null)[]; expenses: (string | number | null)[] }>();
  for (let m = from; m <= to; m = nextMonth(m)) map.set(m, { collections: [], other_income: [], expenses: [] });
  for (const r of rows) {
    const e = map.get(r.month.slice(0, 7));
    if (e) { e.collections.push(r.collections); e.other_income.push(r.other_income); e.expenses.push(r.expenses); }
  }
  return [...map.entries()].map(([month, v]) => {
    const collections = sumMoney(v.collections), other_income = sumMoney(v.other_income), expenses = sumMoney(v.expenses);
    return { month, collections, other_income, expenses, net: subMoney(sumMoney([collections, other_income]), expenses) };
  });
}
