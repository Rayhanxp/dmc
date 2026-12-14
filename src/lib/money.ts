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

/** Paisa (BigInt) → NUMERIC-style decimal string with two decimals: 123450n → "1234.50", -5n → "-0.05". Exact. */
export function fromPaisa(p: bigint): string {
  const neg = p < 0n;
  const abs = neg ? -p : p;
  return `${neg ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

/** Like toPaisa, but null/undefined/"" mean 0 and anything unparseable throws: money is never silently dropped. */
function paisaOrThrow(value: number | string | null | undefined): bigint {
  if (value === null || value === undefined || value === "") return 0n;
  const p = toPaisa(value);
  if (p === null) throw new Error(`invalid money value: ${JSON.stringify(value)}`);
  return p;
}

/**
 * Exact sum of money values (NUMERIC strings from Postgres) via BigInt paisa. Never use Number()/+ on money:
 * 0.1 + 0.2 !== 0.3 in floating point. Returns a decimal string, e.g. sumMoney(["0.1", "0.2"]) === "0.30".
 */
export function sumMoney(values: Iterable<number | string | null | undefined>): string {
  let total = 0n;
  for (const v of values) total += paisaOrThrow(v);
  return fromPaisa(total);
}

/** Exact a − b. */
export function subMoney(a: number | string | null | undefined, b: number | string | null | undefined): string {
  return fromPaisa(paisaOrThrow(a) - paisaOrThrow(b));
}

/** Exact comparison for sorting: negative, 0 or positive (like a - b, without floats). */
export function compareMoney(a: number | string | null | undefined, b: number | string | null | undefined): number {
  const d = paisaOrThrow(a) - paisaOrThrow(b);
  return d < 0n ? -1 : d > 0n ? 1 : 0;
}

/**
 * Display-only number for chart geometry (bar heights, axis ticks). Never feed the result back into money maths
 * or totals; amounts shown as text still go through formatBDT on the exact string.
 */
export function moneyToChartNumber(value: number | string | null | undefined): number {
  return Number(fromPaisa(paisaOrThrow(value)));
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

/** a × 1000 / b rounded half away from zero, as tenths of a percent (BigInt, exact). */
function tenthsOfPercent(a: bigint, b: bigint): bigint {
  const n = a * 1000n, neg = (n < 0n) !== (b < 0n);
  const an = n < 0n ? -n : n, ab = b < 0n ? -b : b;
  const q = (an * 2n + ab) / (ab * 2n);
  return neg ? -q : q;
}
const pctText = (t: bigint) => { const a = t < 0n ? -t : t; return `${t < 0n ? "-" : ""}${a / 10n}.${a % 10n}`; };

/** part as a share of whole: percentOf("378", "1000") === "37.8". Null when whole is 0 (no meaningful share). Exact. */
export function percentOf(part: number | string | null | undefined, whole: number | string | null | undefined): string | null {
  const w = paisaOrThrow(whole);
  return w === 0n ? null : pctText(tenthsOfPercent(paisaOrThrow(part), w));
}

/** Change from prev to cur: percentChange("1124", "1000") === "+12.4". Null when prev is 0 (no base to compare with). */
export function percentChange(cur: number | string | null | undefined, prev: number | string | null | undefined): string | null {
  const p = paisaOrThrow(prev);
  if (p === 0n) return null;
  const t = tenthsOfPercent(paisaOrThrow(cur) - p, p);
  return t > 0n ? `+${pctText(t)}` : pctText(t);
}
