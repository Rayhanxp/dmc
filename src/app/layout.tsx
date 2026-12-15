import type { Metadata, Viewport } from "next";
import { bengali, inter } from "./fonts";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { getThemePref } from "@/lib/theme/server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("appName"), description: t("appDescription") };
}
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F6FA" },
    { media: "(prefers-color-scheme: dark)", color: "#0A0F1F" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The theme is rendered on the server from the cookie, so there is no flash. "system" leaves the attribute off
  // and the CSS follows prefers-color-scheme.
  const [pref, locale, t] = await Promise.all([getThemePref(), getLocale(), getTranslations("common")]);
  // docs/STAGING.md: the staging project sets NEXT_PUBLIC_KOSH_ENV=staging, so nobody mistakes it for the real app.
  const staging = process.env.NEXT_PUBLIC_KOSH_ENV === "staging";
  return (
    <html lang={locale} data-theme={pref === "system" ? undefined : pref} className={`${inter.variable} ${bengali.variable}`} suppressHydrationWarning>
      {/* Client components get the current language's messages only (next-intl passes them from here). */}
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        {staging && <div className="env-badge" role="note">{t("stagingBadge")}</div>}
      </body>
    </html>
  );
}
