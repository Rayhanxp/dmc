// Locale settings shared by server and client code (no server-only imports here).
export const LOCALES = ["bn", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "bn";
/** Cookie that holds the language before login (and mirrors profiles.preferred_language after). */
export const LOCALE_COOKIE = "kosh-lang";
export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);
