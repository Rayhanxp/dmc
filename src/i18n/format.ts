// Dates and names per language. Digits are always Latin (0-9), the time zone is always Asia/Dhaka.
// Money is not here: formatBDT (src/lib/money.ts) is the same in both languages.
import type { Locale } from "./config";

const TAG: Record<Locale, string> = { bn: "bn-BD-u-nu-latn", en: "en-GB" };
const TZ = "Asia/Dhaka";

const fmt = (locale: Locale, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(TAG[locale], { timeZone: TZ, ...o });
const toDate = (d: Date | string | number) => (d instanceof Date ? d : new Date(d));

// Bengali short month names are clipped ("ডিসে,"), so Bengali uses the full month name.
const MONTH: Record<Locale, "short" | "long"> = { bn: "long", en: "short" };

/** 14 Dec 2026 · 14 ডিসেম্বর, 2026 */
export function formatDate(d: Date | string | number, locale: Locale): string {
  return fmt(locale, { day: "numeric", month: MONTH[locale], year: "numeric" }).format(toDate(d));
}

/** Wednesday, 16 December 2026 · বুধবার, 16 ডিসেম্বর, 2026 (a Dhaka calendar day "YYYY-MM-DD"; headings only) */
export function formatLongDate(day: string, locale: Locale): string {
  return fmt(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T12:00:00+06:00`));
}

/** 14 Dec · 14 ডিসেম্বর (no year: for lists where the year is clear from context) */
export function formatDayMonth(d: Date | string | number, locale: Locale): string {
  return fmt(locale, { day: "numeric", month: MONTH[locale] }).format(toDate(d));
}

/** 14 Dec 2026, 10:12 · 14 ডিসেম্বর, 2026 · 10:12 */
export function formatDateTime(d: Date | string | number, locale: Locale): string {
  const x = toDate(d);
  return `${formatDate(x, locale)}${locale === "bn" ? " · " : ", "}${fmt(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(x)}`;
}

/** 14:20 (24-hour, Dhaka time) */
export function formatTime(d: Date | string | number, locale: Locale): string {
  return fmt(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(toDate(d));
}

/** "2026-01-01".."2026-12-14" → 1 Jan 2026 – 14 Dec 2026; a single day → that date. Dates are Dhaka calendar days. */
export function formatRange(from: string, to: string, locale: Locale): string {
  const d = (s: string) => formatDate(`${s}T12:00:00+06:00`, locale);
  return from === to ? d(from) : `${d(from)} – ${d(to)}`;
}

/** "2026-12" → Dec 2026 · ডিসেম্বর 2026 */
export function formatMonth(ym: string, locale: Locale): string {
  const [y, m] = ym.split("-").map(Number);
  return fmt(locale, { month: MONTH[locale], year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** "2026-12" → Dec · ডিসেম্বর (no year: the month grid shows the year in its title) */
export function formatMonthName(ym: string, locale: Locale): string {
  const [y, m] = ym.split("-").map(Number);
  return fmt(locale, { month: MONTH[locale] }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** English uses `name`; Bengali uses `name_bn` when it is filled in, else `name`. */
export function institutionName(i: { name: string; name_bn?: string | null }, locale: Locale): string {
  return locale === "bn" && i.name_bn?.trim() ? i.name_bn.trim() : i.name;
}
