import type { Locale } from "@/i18n/config";

/** A class name in the reader's language: Bangla name in bn when the institution filled it in, else the name. */
export function className(c: { name: string; name_bn?: string | null }, locale: string): string {
  return (locale as Locale) === "bn" && c.name_bn?.trim() ? c.name_bn.trim() : c.name;
}

/** Class levels (019 `classes_level_valid`); labels are `school.classes.levels.*`. */
export const LEVELS = ["ssc_voc", "hsc_bmt", "degree", "masters"] as const;
export type Level = (typeof LEVELS)[number];

/** A fee category name in the reader's language (Bangla name in bn when set). Receipts/PDFs always use `name` (English). */
export function feeName(f: { name: string; nameBn?: string | null }, locale: string): string {
  return (locale as Locale) === "bn" && f.nameBn?.trim() ? f.nameBn.trim() : f.name;
}
/** The other-language name, shown small under the main one (null when there is none or it is the same). */
export function feeOtherName(f: { name: string; nameBn?: string | null }, locale: string): string | null {
  const main = feeName(f, locale);
  const other = main === f.name ? f.nameBn?.trim() || null : f.name;
  return other && other !== main ? other : null;
}
