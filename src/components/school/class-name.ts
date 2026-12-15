import type { Locale } from "@/i18n/config";

/** A class name in the reader's language: Bangla name in bn when the institution filled it in, else the name. */
export function className(c: { name: string; name_bn?: string | null }, locale: string): string {
  return (locale as Locale) === "bn" && c.name_bn?.trim() ? c.name_bn.trim() : c.name;
}

/** Class levels (019 `classes_level_valid`); labels are `school.classes.levels.*`. */
export const LEVELS = ["ssc_voc", "hsc_bmt", "degree", "masters"] as const;
export type Level = (typeof LEVELS)[number];
