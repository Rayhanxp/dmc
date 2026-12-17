// Pure report arithmetic (no server/DB imports) so it can be unit-tested directly with Node.
// Money is always exact: NUMERIC strings → BigInt paisa via src/lib/money.ts, never Number().

/** "2026-12" → "2027-01". */
export const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

const shift = (m: string, n: number) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

/** Quick month ranges for the Reports period control (6a). The default (no from/to in the URL) is "last6". */
export const REPORT_PRESETS = ["month", "last6", "year", "last12"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];
/** `now` = the current Dhaka month, "YYYY-MM". */
export function presetRange(k: ReportPreset, now: string): { from: string; to: string } {
  switch (k) {
    case "month": return { from: now, to: now };
    case "last6": return { from: shift(now, -5), to: now };
    case "year": return { from: `${now.slice(0, 4)}-01`, to: now };
    case "last12": return { from: shift(now, -11), to: now };
  }
}
/** Which preset a range is (first match wins: in January "This month" and "This year" are the same), or "custom". */
export function presetOf(from: string, to: string, now: string): ReportPreset | "custom" {
  return REPORT_PRESETS.find((k) => { const r = presetRange(k, now); return r.from === from && r.to === to; }) ?? "custom";
}
