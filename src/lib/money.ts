// BDT with lakh grouping (12,45,000). Amounts are strings/numbers from NUMERIC columns.
const fmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export function formatBDT(value: number | string): string {
  return `৳ ${fmt.format(Number(value))}`;
}
