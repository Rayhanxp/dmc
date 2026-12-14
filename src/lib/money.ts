// BDT with lakh grouping (12,45,000). Amounts arrive as NUMERIC strings from Postgres.
// Formatting works on the decimal string (BigInt paisa), never on a JS float, so large values stay exact.

/** NUMERIC string/number → paisa (BigInt), half-up rounded to 2 decimals. Returns null for non-numbers. */
export function toPaisa(value: number | string | null | undefined): bigint | null {
  if (value === null || value === undefined || value === "") return null;
  const s = typeof value === "number" ? (Number.isFinite(value) ? value.toFixed(2) : "") : value.trim();
  const m = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  const frac = (m[3] ?? "").padEnd(3, "0");
  let p = BigInt(m[2] || "0") * 100n + BigInt(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) p += 1n;
  return m[1] === "-" ? -p : p;
}

function group(intDigits: string): string {
  // Indian grouping: last 3, then pairs.
  if (intDigits.length <= 3) return intDigits;
  const last3 = intDigits.slice(-3);
  const rest = intDigits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${last3}`;
}

/**
 * "৳ 12,45,000" for whole taka, "৳ 1,500.50" when there are paisa (always two decimals then, never "1,500.5").
 * Negative: "−৳ 500".
 */
export function formatBDT(value: number | string | null | undefined, opts?: { fixed?: boolean }): string {
  const p = toPaisa(value);
  if (p === null) return "৳ —";
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const taka = (abs / 100n).toString();
  const paisa = abs % 100n;
  const body = `৳ ${group(taka)}${paisa || opts?.fixed ? `.${paisa.toString().padStart(2, "0")}` : ""}`;
  return neg ? `−${body}` : body;
}

/**
 * Tables, totals (tfoot), receipts and statements: always two decimals ("৳ 12,45,000.00"), so columns line up
 * and paisa are never hidden. KPI cards and running text keep formatBDT.
 */
export function formatBDTFixed(value: number | string | null | undefined): string {
  return formatBDT(value, { fixed: true });
}

/** Shorthand for small cards on phones only: ৳ 43.5L, ৳ 1.2Cr, ৳ 85,000 (below a lakh stays exact). */
export function formatBDTShort(value: number | string | null | undefined): string {
  const p = toPaisa(value);
  if (p === null) return "৳ —";
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const sign = neg ? "−" : "";
  const one = (n: bigint, unit: bigint, suffix: string) => {
    const tenths = (n * 10n + unit / 2n) / unit; // rounded to 1 decimal
    const s = `${tenths / 10n}${tenths % 10n ? `.${tenths % 10n}` : ""}`;
    return `${sign}৳ ${s}${suffix}`;
  };
  if (abs >= 1_00_00_000_00n) return one(abs, 1_00_00_000_00n, "Cr");
  if (abs >= 1_00_000_00n) return one(abs, 1_00_000_00n, "L");
  return sign + formatBDT(abs.toString().replace(/(\d{2})$/, ".$1"));
}
