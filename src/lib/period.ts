// Date ranges for the Super Admin overview. Pure (no server imports) so it is unit-tested directly.
// Every date is an Asia/Dhaka calendar day as "YYYY-MM-DD". Bangladesh has no DST: Dhaka = UTC+6 always.

export const PERIODS = ["today", "week", "month", "year", "custom"] as const;
export type PeriodKey = (typeof PERIODS)[number];

export type Period = {
  key: PeriodKey;
  from: string;
  to: string;
  /** The same dates one year earlier (for "vs same period last year"). */
  prevFrom: string;
  prevTo: string;
  /** Year shown by the monthly charts: the year of `to`. */
  year: number;
  /** Custom dates were missing or wrong; the default period is used instead. */
  invalid?: boolean;
};

const DAY = 86_400_000;
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Today in Dhaka, "YYYY-MM-DD". */
export function dhakaToday(now: number = Date.now()): string {
  return new Date(now + 6 * 3_600_000).toISOString().slice(0, 10);
}

const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A real calendar date (rejects 2026-02-30). */
export function isIsoDate(s: unknown): s is string {
  return typeof s === "string" && ISO.test(s) && fromUtc(toUtc(s)) === s;
}

/** Same day one year earlier; 29 Feb becomes 28 Feb. */
export function minusYear(d: string): string {
  const y = +d.slice(0, 4) - 1, m = d.slice(5, 7), day = d.slice(8, 10);
  const cand = `${String(y).padStart(4, "0")}-${m}-${day}`;
  return isIsoDate(cand) ? cand : `${String(y).padStart(4, "0")}-${m}-28`;
}

/** Days between two dates, inclusive of both. */
export const daysInclusive = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY) + 1;

/** The week starts on Saturday (Bangladesh calendar). */
export function weekStart(d: string): string {
  const dow = new Date(toUtc(d)).getUTCDay(); // 0 = Sunday … 6 = Saturday
  return fromUtc(toUtc(d) - ((dow + 1) % 7) * DAY);
}

const MAX_DAYS = 3660; // about ten years

function build(key: PeriodKey, from: string, to: string, invalid?: boolean): Period {
  return { key, from, to, prevFrom: minusYear(from), prevTo: minusYear(to), year: +to.slice(0, 4), ...(invalid ? { invalid } : {}) };
}

/**
 * Reads ?p=today|week|month|year|custom&from=&to= . Unknown keys mean "year".
 * Custom: both dates required, from ≤ to, at most ten years; a `to` after today becomes today.
 * A bad custom range falls back to "year" and is flagged `invalid` so the page can say so.
 */
export function resolvePeriod(q: { p?: string; from?: string; to?: string }, today: string): Period {
  const key = (PERIODS as readonly string[]).includes(q.p ?? "") ? (q.p as PeriodKey) : "year";
  switch (key) {
    case "today": return build(key, today, today);
    case "week": return build(key, weekStart(today), today);
    case "month": return build(key, `${today.slice(0, 7)}-01`, today);
    case "custom": {
      const { from } = q;
      let { to } = q;
      if (isIsoDate(from) && isIsoDate(to)) {
        if (to > today) to = today;
        if (from <= to && daysInclusive(from, to) <= MAX_DAYS) return build("custom", from, to);
      }
      return build("year", `${today.slice(0, 4)}-01-01`, today, true);
    }
    default: return build("year", `${today.slice(0, 4)}-01-01`, today);
  }
}

/** Whole calendar days (Asia/Dhaka) from a timestamp to `today` (YYYY-MM-DD); null for a missing or bad timestamp.
 *  Used by the 30-day warning before reversing an approval. */
export function daysSince(at: string | null, today: string): number | null {
  const ms = at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? Math.max(0, daysInclusive(dhakaToday(ms), today) - 1) : null;
}
