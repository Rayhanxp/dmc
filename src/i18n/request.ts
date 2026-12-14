import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";
import { getSessionLanguage } from "@/lib/auth";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "./config";

/**
 * Which language a request renders in (no URL prefix):
 *   signed in  → profiles.preferred_language (follows the user across devices), else the cookie
 *   signed out → the `kosh-lang` cookie, else Bengali
 * The profile comes from the per-request cached session, so pages pay no extra query.
 */
export async function resolveLocale(): Promise<Locale> {
  const fromProfile = await getSessionLanguage();
  if (isLocale(fromProfile)) return fromProfile;
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(fromCookie) ? fromCookie : DEFAULT_LOCALE;
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return { locale, timeZone: "Asia/Dhaka", messages: (await import(`./messages/${locale}.json`)).default };
});
