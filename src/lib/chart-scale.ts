// Axis scale for the CSS bar charts. Pure, display only: inputs come from moneyToChartNumber (never fed back into money).

/** A "nice" axis: four equal steps from 0 to top, top ≥ max. Steps are 1, 2, 2.5, 3 or 5 × 10^k. */
export function chartScale(max: number): { top: number; ticks: number[] } {
  if (!(max > 0) || !Number.isFinite(max)) return { top: 4, ticks: [4, 3, 2, 1, 0] };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 3, 5, 10].map((m) => m * pow).find((s) => s >= raw - 1e-9) ?? 10 * pow;
  const top = step * 4;
  return { top, ticks: [top, step * 3, step * 2, step, 0] };
}

const trim = (n: number) => (Math.round(n * 10) / 10).toString();

/** Short axis label in lakh/crore: 1200000 → "12L", 250000 → "2.5L", 50000 → "50k", 0 → "0". */
export function axisLabel(n: number): string {
  if (n >= 1e7) return `${trim(n / 1e7)}Cr`;
  if (n >= 1e5) return `${trim(n / 1e5)}L`;
  if (n >= 1e3) return `${trim(n / 1e3)}k`;
  return trim(n);
}

/** Bar height in px for `value` on an axis of `top`, at least 2px for any non-zero value so it stays visible. */
export function barPx(value: number, top: number, height: number): number {
  if (!(value > 0) || !(top > 0)) return 0;
  return Math.max(2, Math.round((value / top) * height));
}
